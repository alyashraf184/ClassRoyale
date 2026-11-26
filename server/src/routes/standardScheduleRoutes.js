import { Router } from 'express';
import User from '../models/User.js';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import Term from '../models/Term.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import SwapRequest from '../models/SwapRequest.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { buildProcessedSchedule, normalizeCourses, validateTemplateCourses } from '../services/standardScheduleService.js';
import { notifyScheduleProcessed } from '../services/studentNotificationService.js';
import { STUDENT_MAJORS } from '../utils/majors.js';
import { databaseError, sendError } from '../utils/userFacingError.js';
import { cycleDescription, isOnCycle, studyGroupCount, studyGroupProblem } from '../utils/studyGroups.js';

const router = Router();

const STAFF_ROLES = ['coordinator', 'administrator'];
const STUDENT_ROLES = ['normal_student', 'advising_student'];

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

// Requirements 28-29: a template belongs to one of the term's study groups, and every course it
// registers must be an offering open to that major and semester.
// `previous` is the template being edited: an older off-cycle template can keep its semester.
const templateName = (termDoc, major, semester, studyGroup) => `${major} semester ${semester}, group ${studyGroup} in ${termDoc.name}`;
const DUPLICATE_TEMPLATE = 'A template for that term, major, semester and study group already exists. Edit that template instead.';

async function templateProblem(termDoc, { major, semester, studyGroup, courses }, previous = null) {
  if (!STUDENT_MAJORS.includes(major)) return `Major must be one of: ${STUDENT_MAJORS.join(', ')}.`;
  const semesterNumber = Number(semester);
  if (!Number.isInteger(semesterNumber) || semesterNumber < 1 || semesterNumber > 10) return 'Semester must be from 1 to 10.';
  const unchanged = previous && String(previous.term) === String(termDoc._id) && previous.semester === semesterNumber;
  if (!isOnCycle(termDoc.season, semesterNumber) && !unchanged) {
    return `${cycleDescription(termDoc.season)}, so normal students aren't in semester ${semesterNumber} in ${termDoc.name}.`;
  }
  const groupProblem = studyGroupProblem(termDoc, major, semesterNumber, studyGroup);
  if (groupProblem) return groupProblem;
  const existing = await StandardScheduleTemplate.exists({
    term: termDoc._id, major, semester: semesterNumber, studyGroup: String(studyGroup).trim(),
    ...(previous ? { _id: { $ne: previous._id } } : {}),
  });
  if (existing) return `A template for ${templateName(termDoc, major, semesterNumber, String(studyGroup).trim())} already exists. Edit that template instead.`;
  const ids = (courses ?? []).map((item) => item.courseOffering?._id ?? item.courseOffering).filter(Boolean);
  const offerings = await CourseOffering.find({ _id: { $in: ids } }).populate('course', 'code').lean();
  const closed = offerings.find((offering) => !offering.eligibleMajors?.includes(major)
    || !offering.eligibleSemesters?.includes(semesterNumber));
  if (closed) return `${closed.course?.code ?? 'A selected course'} isn't open to ${major} semester ${semesterNumber}; check its offering's eligible majors and semesters.`;
  return null;
}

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
    sendError(res, error, 'loading standard schedule templates', 500);
  }
});

router.post('/templates', async (req, res) => {
  try {
    const { term, major, semester, studyGroup, courses = [], isPublished = false } = req.body;
    const termDoc = await Term.findById(term);
    if (!termDoc) return res.status(400).json({ error: 'Selected academic term does not exist.' });
    const problem = await templateProblem(termDoc, { major: String(major ?? '').trim(), semester, studyGroup: String(studyGroup ?? '').trim(), courses });
    if (problem) return res.status(400).json({ error: problem });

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
    const friendly = databaseError(error, DUPLICATE_TEMPLATE);
    res.status(friendly?.status ?? 400).json({ error: friendly?.message ?? error.message });
  }
});

router.put('/templates/:id', async (req, res) => {
  try {
    const template = await StandardScheduleTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ error: 'Schedule template not found.' });

    const term = req.body.term || template.term;
    const termDoc = await Term.findById(term);
    if (!termDoc) return res.status(400).json({ error: 'Selected academic term does not exist.' });
    const problem = await templateProblem(termDoc, {
      major: req.body.major !== undefined ? String(req.body.major).trim() : template.major,
      semester: req.body.semester ?? template.semester,
      studyGroup: req.body.studyGroup !== undefined ? String(req.body.studyGroup).trim() : template.studyGroup,
      courses: req.body.courses ?? template.courses,
    }, template);
    if (problem) return res.status(400).json({ error: problem });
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
    const friendly = databaseError(error, DUPLICATE_TEMPLATE);
    res.status(friendly?.status ?? 400).json({ error: friendly?.message ?? error.message });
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
    if (!req.body.isPublished && template.isPublished) {
      // Assigned students' schedules come from this template: unpublishing would hide their schedules
      // and remove the group from swaps while they stay assigned (the rule offerings follow, req. 27).
      const assigned = await User.countDocuments({ role: 'normal_student', 'studentProfile.standardScheduleGroup': template._id });
      if (assigned) {
        return res.status(409).json({
          error: `${assigned} student${assigned === 1 ? ' is' : 's are'} assigned to ${template.major} semester ${template.semester}, group ${template.studyGroup}. Move or unassign ${assigned === 1 ? 'them' : 'them all'} on the Assign students tab before unpublishing.`,
        });
      }
    }
    template.isPublished = req.body.isPublished;
    await template.save();
    res.json({ template });
  } catch (error) {
    sendError(res, error, 'publishing the template', 400);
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
    sendError(res, error, 'loading normal students', 500);
  }
});

router.patch('/students/:studentId/standard-group', async (req, res) => {
  try {
    const student = await User.findOne({ _id: req.params.studentId, role: 'normal_student' });
    if (!student) return res.status(404).json({ error: 'Normal student not found.' });

    const studyGroup = String(req.body.studyGroup || '').trim();
    if (!/^[1-9]d*$/.test(studyGroup)) {
      return res.status(400).json({ error: 'Select a standard schedule group.' });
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
    if (!isOnCycle(template.term.season, semesterNumber)) {
      return res.status(400).json({ error: `${cycleDescription(template.term.season)}; this student is in semester ${semesterNumber}, so they need an advisor-built schedule instead.` });
    }
    if (Number(studyGroup) > studyGroupCount(template.term, major, semesterNumber)) {
      return res.status(400).json({ error: studyGroupProblem(template.term, major, semesterNumber, studyGroup) });
    }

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
    sendError(res, error, 'assigning the student', 400);
  }
});

// Removes a normal student's standard schedule group (the reverse of the assignment above): their
// processed schedule is cleared and the template's seats are released.
router.delete('/students/:studentId/standard-group', async (req, res) => {
  try {
    const student = await User.findOne({ _id: req.params.studentId, role: 'normal_student' });
    if (!student) return res.status(404).json({ error: 'Normal student not found.' });
    const templateId = student.studentProfile?.standardScheduleGroup;
    if (!templateId) return res.status(400).json({ error: `${student.fullName} isn't assigned to a standard schedule group.` });
    if (await SwapRequest.exists({ student: student._id, status: 'Open' })) {
      return res.status(409).json({ error: `${student.fullName} has an open swap request from this group. It must be withdrawn or expire before they can be unassigned.` });
    }

    const template = await StandardScheduleTemplate.findById(templateId);
    if (template) await changeAssignedCounts(template, -1);
    student.studentProfile.standardScheduleGroup = null;
    student.studentProfile.processedSchedule = { processedAt: null, templateId: null, term: null, groupNumber: null, courses: [] };
    student.studentProfile.scheduleStatus = undefined;
    await student.save();

    res.json({ message: `${student.fullName} was unassigned; they have no standard schedule until they're assigned again.`, studentId: student._id });
  } catch (error) {
    sendError(res, error, 'unassigning the student', 400);
  }
});

export default router;
