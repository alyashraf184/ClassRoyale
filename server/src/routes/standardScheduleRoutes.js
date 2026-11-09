import { Router } from 'express';
import User from '../models/User.js';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import Term from '../models/Term.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { assertScheduleHasNoClashes } from '../services/timetableDistribution.js';
import { snapshotGroup, meetingsOf } from '../services/scheduleMeetings.js';
import { notifyScheduleProcessed } from '../services/studentNotificationService.js';

const router = Router();

const STAFF_ROLES = ['coordinator', 'administrator'];
const STUDENT_ROLES = ['normal_student', 'advising_student'];

function normalizeCourses(courses) {
  if (!Array.isArray(courses)) return [];
  return courses.map((item) => ({
    courseOffering: item.courseOffering,
    lectureGroup: item.lectureGroup || null,
    tutorialGroup: item.tutorialGroup || null,
    labGroup: item.labGroup || null,
  }));
}

async function validateTemplateCourses(courses, termId) {
  const normalized = normalizeCourses(courses);
  const seen = new Set();
  const resolved = [];

  for (const item of normalized) {
    if (!item.courseOffering) throw new Error('Every template course needs a course offering.');

    const offering = await CourseOffering.findOne({
      _id: item.courseOffering,
      term: termId,
      isPublished: true,
    }).populate('course', 'code name creditHours');

    if (!offering) {
      throw new Error('Every selected course offering must belong to the selected term and be published.');
    }

    const courseId = String(offering.course._id);
    if (seen.has(courseId)) {
      throw new Error(`Course ${offering.course.code} appears more than once in the template.`);
    }
    seen.add(courseId);

    const pickGroup = (type, groupNumber) => {
      if (!groupNumber) return null;
      const group = offering.groups.find(
        (candidate) => candidate.type === type && candidate.groupNumber === groupNumber,
      );
      if (!group) throw new Error(`${type} group ${groupNumber} is not available for ${offering.course.code}.`);
      return group;
    };

    const lecture = pickGroup('Lecture', item.lectureGroup);
    const tutorial = pickGroup('Tutorial', item.tutorialGroup);
    const lab = pickGroup('Lab', item.labGroup);

    for (const [type, selected] of [['Lecture', lecture], ['Tutorial', tutorial], ['Lab', lab]]) {
      if (offering.groups.some((g) => g.type === type) && !selected) {
        throw new Error(`Select a ${type.toLowerCase()} group for ${offering.course.code}.`);
      }
      if (selected && meetingsOf(selected).length !== offering[`${type.toLowerCase()}Slots`]) throw new Error(`Every weekly ${type.toLowerCase()} meeting must be assigned for ${offering.course.code}.`);
    }

    resolved.push({ offering, course: offering.course, lecture, tutorial, lab });
  }

  assertScheduleHasNoClashes(resolved);
  return resolved;
}

function slotSnapshot(group) {
  return snapshotGroup(group);
}

function buildProcessedSchedule(template, resolvedCourses) {
  return resolvedCourses.map(({ offering, course, lecture, tutorial, lab }) => ({
    course: course._id,
    courseCode: course.code,
    courseName: course.name,
    creditHours: course.creditHours,
    lecture: slotSnapshot(lecture),
    tutorial: slotSnapshot(tutorial),
    lab: slotSnapshot(lab),
  }));
}

async function changeAssignedCounts(template, delta) {
  for (const item of template.courses) {
    const offering = await CourseOffering.findById(item.courseOffering);
    if (!offering) continue;
    for (const [type, number] of [['Lecture', item.lectureGroup], ['Tutorial', item.tutorialGroup], ['Lab', item.labGroup]]) {
      if (!number) continue;
      const group = offering.groups.find((g) => g.type === type && g.groupNumber === number);
      if (group) group.assignedCount = Math.max(0, group.assignedCount + delta);
    }
    await offering.save();
  }
}

router.use(requireAuth, requireRole(...STAFF_ROLES));

router.get('/templates', async (req, res) => {
  try {
    const filter = {};
    if (req.query.termId) filter.term = req.query.termId;
    if (req.query.major) filter.major = req.query.major;
    if (req.query.semester) filter.semester = Number(req.query.semester);

    const templates = await StandardScheduleTemplate.find(filter)
      .populate('term', 'name season year')
      .populate({
        path: 'courses.courseOffering',
        populate: { path: 'course', select: 'code name creditHours' },
      })
      .sort({ major: 1, semester: 1, studyGroup: 1 });

    res.json({ templates });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/templates', async (req, res) => {
  try {
    const { term, major, semester, studyGroup, courses = [], isPublished = false } = req.body;
    const termDoc = await Term.findById(term);
    if (!termDoc) return res.status(400).json({ error: 'Selected academic term does not exist.' });

    const resolved = await validateTemplateCourses(courses, term);
    const template = await StandardScheduleTemplate.create({
      term, major: String(major).trim(), semester: Number(semester),
      studyGroup: String(studyGroup).trim(),
      courses: normalizeCourses(courses),
      isPublished: Boolean(isPublished),
    });

    const populated = await StandardScheduleTemplate.findById(template._id)
      .populate('term', 'name season year')
      .populate({ path: 'courses.courseOffering', populate: { path: 'course', select: 'code name creditHours' } });

    res.status(201).json({ template: populated });
  } catch (error) {
    const status = error.code === 11000 ? 409 : 400;
    res.status(status).json({ error: error.message });
  }
});

router.put('/templates/:id', async (req, res) => {
  try {
    const template = await StandardScheduleTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ error: 'Schedule template not found.' });

    const term = req.body.term || template.term;
    const resolved = await validateTemplateCourses(req.body.courses ?? template.courses, term);

    template.term = term;
    if (req.body.major !== undefined) template.major = String(req.body.major).trim();
    if (req.body.semester !== undefined) template.semester = Number(req.body.semester);
    if (req.body.studyGroup !== undefined) template.studyGroup = String(req.body.studyGroup).trim();
    if (req.body.courses !== undefined) template.courses = normalizeCourses(req.body.courses);
    if (req.body.isPublished !== undefined) template.isPublished = Boolean(req.body.isPublished);

    await template.save();

    const populated = await StandardScheduleTemplate.findById(template._id)
      .populate('term', 'name season year')
      .populate({ path: 'courses.courseOffering', populate: { path: 'course', select: 'code name creditHours' } });
    res.json({ template: populated });
  } catch (error) {
    const status = error.code === 11000 ? 409 : 400;
    res.status(status).json({ error: error.message });
  }
});

router.patch('/templates/:id/publish', async (req, res) => {
  try {
    const template = await StandardScheduleTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ error: 'Schedule template not found.' });
    if (typeof req.body.isPublished !== 'boolean') {
      return res.status(400).json({ error: 'isPublished must be a boolean.' });
    }
    if (req.body.isPublished) await validateTemplateCourses(template.courses, template.term);
    template.isPublished = req.body.isPublished;
    await template.save();
    res.json({ template });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.get('/students', async (req, res) => {
  try {
    const query = { role: { $in: ['normal_student'] } };
    if (req.query.search) {
      const value = String(req.query.search).trim();
      query.$or = [
        { fullName: new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
        { email: new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
        { 'studentProfile.studentId': new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
      ];
    }
    const students = await User.find(query)
      .select('fullName email studentProfile')
      .populate('studentProfile.standardScheduleGroup', 'major semester studyGroup term isPublished');
    res.json({
      students: students.map((student) => ({
        id: student._id,
        fullName: student.fullName,
        email: student.email,
        studentId: student.studentProfile?.studentId || '',
        major: student.studentProfile?.major || '',
        currentSemester: student.studentProfile?.currentSemester || '',
        standardScheduleGroup: student.studentProfile?.standardScheduleGroup || null,
      })),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.patch('/students/:studentId/standard-group', async (req, res) => {
  try {
    const student = await User.findOne({ _id: req.params.studentId, role: 'normal_student' });
    if (!student) return res.status(404).json({ error: 'Normal student not found.' });

    const studyGroup = String(req.body.studyGroup || '').trim();
    if (!['1', '2', '3'].includes(studyGroup)) {
      return res.status(400).json({ error: 'Select a standard schedule group from 1 to 3.' });
    }

    const major = student.studentProfile?.major;
    const semesterNumber = Number(String(student.studentProfile?.currentSemester || '').match(/\d+/)?.[0]);
    if (!major || !semesterNumber) {
      return res.status(400).json({ error: 'The student must have a valid major and semester before assignment.' });
    }

    const templates = await StandardScheduleTemplate.find({
      isPublished: true,
      major,
      semester: semesterNumber,
      studyGroup,
    }).populate('term').populate({ path: 'courses.courseOffering', populate: { path: 'course' } });

    const template = templates.sort((left, right) =>
      new Date(right.term?.termStart || 0) - new Date(left.term?.termStart || 0),
    )[0];
    if (!template) return res.status(400).json({ error: 'A published standard schedule template for this student group does not exist.' });

    const oldId = student.studentProfile?.standardScheduleGroup;
    const resolved = await validateTemplateCourses(template.courses, template.term._id);
    if (oldId && String(oldId) === String(template._id)) {
      return res.json({
        message: 'Student is already assigned to this standard schedule group.',
        studentId: student._id,
        templateId: template._id,
      });
    }
    if (oldId && String(oldId) !== String(template._id)) {
      const oldTemplate = await StandardScheduleTemplate.findById(oldId);
      if (oldTemplate) await changeAssignedCounts(oldTemplate, -1);
    }

    student.studentProfile.standardScheduleGroup = template._id;
    student.studentProfile.processedSchedule = {
      processedAt: new Date(),
      templateId: template._id,
      term: template.term._id,
      groupNumber: template.studyGroup,
      courses: buildProcessedSchedule(template, resolved),
    };
    student.studentProfile.scheduleStatus = 'Schedule Assigned';
    await student.save();

    await changeAssignedCounts(template, 1);
    await notifyScheduleProcessed(student._id, student.studentProfile.processedSchedule.processedAt);

    res.json({
      message: 'Student assigned to the standard schedule group and their processed schedule was created.',
      studentId: student._id,
      templateId: template._id,
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

export default router;
