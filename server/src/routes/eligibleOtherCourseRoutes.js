
import { Router } from 'express';
import mongoose from 'mongoose';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  getEligibleOtherCourses,
  listEligibleCourseTerms,
} from '../services/eligibleOtherCoursesService.js';
import { buildMandatoryCandidates } from '../services/mandatoryCandidatesService.js';
import { buildAdvisingStudentOverview } from '../services/advisingStudentOverview.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import { courseApprovals, draftCreditHours } from '../services/draftCreditHours.js';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import { assessBachelorProjectCourseMix } from '../services/bachelorProjectRules.js';
import { SLOT_TYPES } from '../services/scheduleMeetings.js';

const router = Router();

router.use(requireAuth, requireRole('advisor', 'coordinator'));

router.get('/students/:id/terms', async (request, response) => {
  const result = await listEligibleCourseTerms(request.params.id);

  if (!result) {
    return response.status(404).json({
      error: 'Advising student not found.',
    });
  }

  return response.json(result);
});

router.get('/students/:id/terms/:termId', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.termId)) {
    return response.status(404).json({
      error: 'No eligible offerings are available for this term.',
    });
  }

  const result = await getEligibleOtherCourses(
    request.params.id,
    request.params.termId
  );

  if (!result) {
    return response.status(404).json({
      error: 'Advising student not found.',
    });
  }

  if (!result.term) {
    return response.status(404).json({
      error: 'No eligible offerings are available for this term.',
    });
  }

  return response.json(result);
});

// Requirement 71: Add an eligible non-mandatory course to an open draft.
router.post('/students/:id/terms/:termId/courses', async (request, response) => {
  const studentId = request.params.id;
  const termId = request.params.termId;
  const courseCode = String(request.body?.courseCode || '').trim();
  const revision = request.body?.revision;

  if (!mongoose.isValidObjectId(studentId)
      || !mongoose.isValidObjectId(termId)) {
    return response.status(400).json({
      error: 'Invalid student or term.',
    });
  }

  if (!courseCode || typeof revision !== 'string') {
    return response.status(400).json({
      error: 'Course code and draft revision are required.',
    });
  }

  try {
    const eligible = await getEligibleOtherCourses(studentId, termId);

    if (!eligible?.term) {
      return response.status(404).json({
        error: 'No eligible courses are available for this term.',
      });
    }

    const selectedCourse = eligible.courses.find(
      (course) => course.code.toUpperCase() === courseCode.toUpperCase()
    );

    if (!selectedCourse) {
      return response.status(400).json({
        error: 'This course is not eligible for this student and term.',
      });
    }

    const mandatory = await buildMandatoryCandidates(studentId);

    if (!mandatory) {
      return response.status(404).json({
        error: 'Student mandatory-course information is unavailable.',
      });
    }

    const isMandatory = mandatory.mandatory.some(
      (course) => course.courseCode.toUpperCase()
        === selectedCourse.code.toUpperCase()
    );

    if (isMandatory) {
      return response.status(400).json({
        error: 'Mandatory courses must be added through mandatory-course selection.',
      });
    }

    const overview = await buildAdvisingStudentOverview(studentId);
    const allowedHours = overview?.creditHourAllowance?.allowedHours;

    if (allowedHours == null) {
      return response.status(400).json({
        error: 'The student credit-hour allowance is unavailable.',
      });
    }

    const course = await Course.findOne({
      code: selectedCourse.code,
    });

    if (!course) {
      return response.status(404).json({
        error: 'Course not found.',
      });
    }

    const offering = await CourseOffering.findOne({
      term: termId,
      course: course._id,
      isPublished: true,
    });

    if (!offering) {
      return response.status(400).json({
        error: 'A published course offering is required.',
      });
    }

    const result = await mongoose.connection.transaction(async (session) => {
      const draft = await ScheduleDraft.findOne({
        student: studentId,
        term: termId,
        finalizedAt: null,
      }).sort({ updatedAt: -1, _id: -1 }).session(session);

      if (!draft) {
        throw Object.assign(
          new Error('Open draft schedule not found for this term.'),
          { status: 404 }
        );
      }

      if (draft.updatedAt.toISOString() !== revision) {
        throw Object.assign(
          new Error('The draft changed. Refresh and try again.'),
          { status: 409 }
        );
      }

      if (!draft.mandatoryCourseSelectionCompleted) {
        throw Object.assign(
          new Error('Complete mandatory-course selection first.'),
          { status: 400 }
        );
      }

      const alreadyAdded = draft.courses.some(
        (item) => String(item.course) === String(course._id)
          || item.courseCode?.toUpperCase() === selectedCourse.code.toUpperCase()
      );

      if (alreadyAdded) {
        throw Object.assign(
          new Error('This course is already in the draft schedule.'),
          { status: 409 }
        );
      }

      const approvals = await courseApprovals(draft, overview.creditHourAllowance, session);
      const credits = draftCreditHours([...draft.courses, { course: course._id, creditHours: course.creditHours }], allowedHours, approvals);

      if (credits.exceedsAllowance) {
        throw Object.assign(
          new Error('Adding this course would exceed the credit-hour allowance.'),
          { status: 400 }
        );
      }

      const requiredSlotTypes = SLOT_TYPES
        .filter(([, , count]) => offering[count] > 0)
        .map(([type]) => type);

      const nextCourses = [
        ...draft.courses.map((item) => item.toObject()),
        {
          course: course._id,
          courseCode: course.code,
          courseName: course.name,
          creditHours: course.creditHours,
          requiredSlotTypes,
        },
      ];
      if (draft.bachelorProject?.season) {
        const mix = await assessBachelorProjectCourseMix(nextCourses, draft, overview.creditHourAllowance, session);
        if (mix.issues.length) throw Object.assign(new Error(mix.issues[0]), { status: 409 });
      }

      const update = await ScheduleDraft.updateOne(
        {
          _id: draft._id,
          updatedAt: draft.updatedAt,
          finalizedAt: null,
        },
        {
          $set: { courses: nextCourses },
        },
        {
          session,
          runValidators: true,
        }
      );

      if (!update.matchedCount) {
        throw Object.assign(
          new Error('The draft changed. Refresh and try again.'),
          { status: 409 }
        );
      }

      return { draftId: draft._id };
    });

    return response.status(201).json({
      message: 'Course added to the open draft schedule.',
      draftId: result.draftId,
    });

  } catch (error) {
    if (error.status) {
      return response.status(error.status).json({
        error: error.message,
      });
    }

    console.error('Unable to add eligible course:', error.message);

    return response.status(500).json({
      error: 'Unable to add the course. No changes were saved.',
    });
  }
});

// Requirement 72: Remove a non-mandatory course from an open draft.
router.delete('/students/:id/terms/:termId/courses/:courseCode', async (request, response) => {
  const studentId = request.params.id;
  const termId = request.params.termId;
  const courseCode = String(request.params.courseCode || '').trim().toUpperCase();
  const revision = request.body?.revision;

  if (!mongoose.isValidObjectId(studentId)
      || !mongoose.isValidObjectId(termId)) {
    return response.status(400).json({
      error: 'Invalid student or term.',
    });
  }

  if (!courseCode || typeof revision !== 'string' || !revision) {
    return response.status(400).json({
      error: 'Course code and draft revision are required.',
    });
  }

  try {
    const mandatory = await buildMandatoryCandidates(studentId);

    if (!mandatory) {
      return response.status(404).json({
        error: 'Student mandatory-course information is unavailable.',
      });
    }

    const isMandatory = mandatory.mandatory.some(
      (item) => item.courseCode.toUpperCase() === courseCode
    );

    if (isMandatory) {
      return response.status(400).json({
        error: 'Mandatory courses cannot be removed here.',
      });
    }

    const result = await mongoose.connection.transaction(async (session) => {
      const draft = await ScheduleDraft.findOne({
        student: studentId,
        term: termId,
        finalizedAt: null,
      }).sort({ updatedAt: -1, _id: -1 }).session(session);

      if (!draft) {
        throw Object.assign(
          new Error('Open draft schedule not found for this term.'),
          { status: 404 }
        );
      }

      if (draft.updatedAt.toISOString() !== revision) {
        throw Object.assign(
          new Error('The draft changed. Refresh and try again.'),
          { status: 409 }
        );
      }

      const courseToRemove = draft.courses.find(
        (item) => item.courseCode?.toUpperCase() === courseCode
      );

      if (!courseToRemove) {
        throw Object.assign(
          new Error('This course is not in the open draft.'),
          { status: 404 }
        );
      }

      const isRequired = (draft.requiredCourses || []).some(
        (courseId) => String(courseId) === String(courseToRemove.course)
      );

      if (isRequired) {
        throw Object.assign(
          new Error('Required courses cannot be removed here.'),
          { status: 400 }
        );
      }

      // Return any assigned group seats before removing the course.
      const hasAssignedGroups = SLOT_TYPES.some(
        ([type]) => courseToRemove[type]?.groupNumber
      );

      if (hasAssignedGroups) {
        const offering = await CourseOffering.findOne({
          term: termId,
          course: courseToRemove.course,
        }).session(session);

        if (!offering) {
          throw Object.assign(
            new Error('The course offering could not be found.'),
            { status: 409 }
          );
        }

        for (const [type, label] of SLOT_TYPES) {
          const groupNumber = courseToRemove[type]?.groupNumber;
          if (!groupNumber) continue;

          const group = offering.groups.find(
            (item) => item.type === label
              && item.groupNumber === groupNumber
          );

          if (!group) {
            throw Object.assign(
              new Error('An assigned course group could not be found.'),
              { status: 409 }
            );
          }

          const update = await CourseOffering.updateOne(
            {
              _id: offering._id,
              groups: {
                $elemMatch: {
                  _id: group._id,
                  assignedCount: { $gt: 0 },
                },
              },
            },
            {
              $inc: { 'groups.$.assignedCount': -1 },
            },
            { session }
          );

          if (!update.matchedCount) {
            throw Object.assign(
              new Error('A group assignment changed. Refresh and try again.'),
              { status: 409 }
            );
          }
        }
      }

      const nextCourses = draft.courses
        .filter((item) => item.courseCode?.toUpperCase() !== courseCode)
        .map((item) => item.toObject());

      const update = await ScheduleDraft.updateOne(
        {
          _id: draft._id,
          updatedAt: draft.updatedAt,
          finalizedAt: null,
        },
        {
          $set: { courses: nextCourses },
        },
        {
          session,
          runValidators: true,
        }
      );

      if (!update.matchedCount) {
        throw Object.assign(
          new Error('The draft changed. Refresh and try again.'),
          { status: 409 }
        );
      }

      return { draftId: draft._id };
    });

    return response.json({
      message: 'Course removed from the open draft schedule.',
      draftId: result.draftId,
    });

  } catch (error) {
    if (error.status) {
      return response.status(error.status).json({
        error: error.message,
      });
    }

    console.error('Unable to remove course:', error.message);

    return response.status(500).json({
      error: 'Unable to remove the course. No changes were saved.',
    });
  }
});

router.use((_request, response) => {
  return response.status(404).json({ error: 'Not found.' });
});

router.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);

  console.error('Eligible other courses request failed:', error.message);

  return response.status(500).json({
    error: 'Unable to load eligible courses. Please try again.',
  });
});

export default router;
