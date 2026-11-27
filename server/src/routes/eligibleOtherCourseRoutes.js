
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
import { planEligibleAddition } from '../services/eligibleDraftCourse.js';
import { courseApprovals } from '../services/draftCreditHours.js';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import { assessBachelorProjectCourseMix } from '../services/bachelorProjectRules.js';
import { releaseCourseSeats } from '../services/releaseCourseSeats.js';
import { notifyReversalNeeded } from '../services/coordinatorNotificationService.js';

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

      const offering = await CourseOffering.findOne({ term: termId, course: course._id, isPublished: true,
        eligibleMajors: eligible.student.major, eligibleSemesters: eligible.student.currentSemester,
      }).sort({ _id: 1 }).session(session);
      if (!offering) throw Object.assign(new Error('A matching published offering is required.'), { status: 409 });
      const approvals = await courseApprovals(draft, overview.creditHourAllowance, session);
      const nextCourses = planEligibleAddition(draft, revision, course, offering, allowedHours, approvals);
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

// Requirements 70-71: add the student's semester-plan courses in one step. Every eligible core
// or humanities course recommended for the student's current semester that is not in the draft
// is added in plan (code) order while it fits the allowance and, with a bachelor project, its
// course-mix limits. Electives are left for the advisor to choose. One transaction, one revision.
router.post('/students/:id/terms/:termId/plan-courses', async (request, response) => {
  const { id: studentId, termId } = request.params;
  const revision = request.body?.revision;
  if (!mongoose.isValidObjectId(studentId) || !mongoose.isValidObjectId(termId)) {
    return response.status(400).json({ error: 'Invalid student or term.' });
  }
  if (typeof revision !== 'string' || !revision) return response.status(400).json({ error: 'A draft revision is required.' });

  try {
    const eligible = await getEligibleOtherCourses(studentId, termId);
    if (!eligible?.term) return response.status(404).json({ error: 'No eligible courses are available for this term.' });
    const overview = await buildAdvisingStudentOverview(studentId);
    const allowedHours = overview?.creditHourAllowance?.allowedHours;
    if (allowedHours == null) return response.status(400).json({ error: 'The student credit-hour allowance is unavailable.' });
    const planRows = eligible.courses.filter((course) => course.recommendedSemester === eligible.student.currentSemester
      && course.type !== 'elective');

    const result = await mongoose.connection.transaction(async (session) => {
      const draft = await ScheduleDraft.findOne({ student: studentId, term: termId, finalizedAt: null })
        .sort({ updatedAt: -1, _id: -1 }).session(session);
      if (!draft) throw Object.assign(new Error('Open draft schedule not found for this term.'), { status: 404 });
      if (draft.updatedAt.toISOString() !== revision) throw Object.assign(new Error('The draft changed. Refresh and try again.'), { status: 409 });
      if (!draft.mandatoryCourseSelectionCompleted) throw Object.assign(new Error('Confirm the mandatory courses first.'), { status: 400 });

      const approvals = await courseApprovals(draft, overview.creditHourAllowance, session);
      let courses = draft.courses.map((row) => row.toObject());
      const added = [];
      const skipped = [];
      for (const row of planRows) {
        if (courses.some((existing) => existing.courseCode.toUpperCase() === row.code.toUpperCase())) continue;
        const course = await Course.findOne({ code: row.code }).session(session);
        const offering = course && await CourseOffering.findOne({ term: termId, course: course._id, isPublished: true,
          eligibleMajors: eligible.student.major, eligibleSemesters: eligible.student.currentSemester,
        }).sort({ _id: 1 }).session(session);
        if (!offering) { skipped.push({ code: row.code, reason: 'No matching published offering.' }); continue; }
        try {
          const next = planEligibleAddition({ ...draft.toObject(), updatedAt: draft.updatedAt, courses }, revision, course, offering, allowedHours, approvals);
          if (draft.bachelorProject?.season) {
            const mix = await assessBachelorProjectCourseMix(next, draft, overview.creditHourAllowance, session);
            if (mix.issues.length) { skipped.push({ code: row.code, reason: mix.issues[0] }); continue; }
          }
          courses = next;
          added.push(row.code);
        } catch (error) {
          if (!error.status) throw error;
          skipped.push({ code: row.code, reason: error.message });
        }
      }
      if (added.length) {
        const update = await ScheduleDraft.updateOne({ _id: draft._id, updatedAt: draft.updatedAt, finalizedAt: null },
          { $set: { courses } }, { session, runValidators: true });
        if (!update.matchedCount) throw Object.assign(new Error('The draft changed. Refresh and try again.'), { status: 409 });
      }
      return { added, skipped };
    });

    const message = result.added.length
      ? `Added ${result.added.join(', ')}.`
      : 'No plan courses were added.';
    return response.status(result.added.length ? 201 : 200).json({ message, ...result });
  } catch (error) {
    if (error.status) return response.status(error.status).json({ error: error.message });
    console.error('Unable to add plan courses:', error.message);
    return response.status(500).json({ error: 'Unable to add the plan courses. No changes were saved.' });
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

      await releaseCourseSeats(termId, courseToRemove, session);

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

      return { draftId: draft._id, courseId: courseToRemove.course };
    });

    // Requirement 120: a removed course that paid or deferred extra hours cover needs reversal.
    await notifyReversalNeeded(studentId, [result.courseId]);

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
