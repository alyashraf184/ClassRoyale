import express, { Router } from 'express';
import mongoose from 'mongoose';
import { requireAuth, requireRole } from '../middleware/auth.js';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import User from '../models/User.js';
import { planCourseImport } from '../validation/courseImport.js';
import { planCourseWorkbookImport } from '../validation/courseWorkbookImport.js';
import { checkPrerequisites, checkSemesterOrder, validateCourseFields } from '../validation/courseValidation.js';

const router = Router();

router.use(requireAuth, requireRole('administrator'));

router.get('/', async (_request, response) => {
  const courses = await Course.find()
    .select('code name creditHours type faculty majors recommendedSemester offeringSeasons prerequisites')
    .sort({ recommendedSemester: 1, code: 1 }).lean();
  return response.json({ courses });
});

// Req 128: the file is validated as a whole first; nothing is written unless every row is valid.
router.post('/import',
  express.raw({ type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', limit: '2mb' }),
  express.text({ type: () => true, limit: '2mb' }), async (request, response) => {
  if (typeof request.body !== 'string' && !Buffer.isBuffer(request.body)) {
    return response.status(400).json({ error: 'Send CSV text or an XLSX workbook.' });
  }

  const existingCourses = await Course.find().select('code creditHours recommendedSemester prerequisites').lean();
  const { errors, courses } = Buffer.isBuffer(request.body)
    ? await planCourseWorkbookImport(request.body, existingCourses)
    : planCourseImport(request.body, existingCourses);
  if (errors.length) {
    return response.status(400).json({
      error: 'The file was not imported. Fix the problems below and upload it again.',
      errors,
    });
  }

  const existingByCode = new Map(existingCourses.map((course) => [course.code, course]));
  const creditChanges = courses.filter((course) => existingByCode.has(course.code)
    && existingByCode.get(course.code).creditHours !== course.creditHours);
  if (creditChanges.length) {
    const offeredCourseIds = new Set((await CourseOffering.distinct('course', {
      course: { $in: creditChanges.map((course) => existingByCode.get(course.code)._id) },
    })).map(String));
    const blockedCodes = creditChanges
      .filter((course) => offeredCourseIds.has(String(existingByCode.get(course.code)._id)))
      .map((course) => course.code);
    if (blockedCodes.length) {
      return response.status(409).json({
        error: `Credit hours cannot be changed while course offerings exist: ${blockedCodes.join(', ')}. Update or remove the offerings first.`,
      });
    }
  }

  const existingCodes = new Set(existingCourses.map((course) => course.code));
  await Course.bulkWrite(courses.map((course) => ({
    updateOne: {
      filter: { code: course.code },
      update: {
        $set: course,
        $unset: { lectureSlots: '', tutorialSlots: '', labSlots: '' },
      },
      upsert: true,
    },
  })));

  const updated = courses.filter((course) => existingCodes.has(course.code)).length;
  return response.json({ imported: courses.length, created: courses.length - updated, updated });
});

router.get('/:courseId', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.courseId)) {
    return response.status(404).json({ error: 'Course not found.' });
  }

  const course = await Course.findById(request.params.courseId)
    .select('code name creditHours type faculty majors recommendedSemester offeringSeasons prerequisites')
    .lean();
  if (!course) return response.status(404).json({ error: 'Course not found.' });

  const [prerequisiteCourses, requiredBy] = await Promise.all([
    Course.find({ code: { $in: course.prerequisites } }).select('code name').sort({ code: 1 }).lean(),
    Course.find({ prerequisites: course.code }).select('code name').sort({ code: 1 }).lean(),
  ]);

  return response.json({ course, prerequisiteCourses, requiredBy });
});

async function findCourseProblem(body, previousCode = null) {
  const { fieldErrors, value, isValid } = validateCourseFields(body);
  if (isValid) {
    const prerequisiteError = await checkPrerequisites(value.prerequisites, value.code, previousCode);
    if (prerequisiteError) fieldErrors.prerequisites = prerequisiteError;
    else Object.assign(fieldErrors, await checkSemesterOrder(value, previousCode));
  }
  if (Object.keys(fieldErrors).length) {
    return { error: 'Please correct the highlighted fields.', fieldErrors };
  }
  return { value };
}

function duplicateCodeResponse(response, code) {
  return response.status(409).json({
    error: `A course with code ${code} already exists.`,
    fieldErrors: { code: 'This course code already exists.' },
  });
}

router.post('/', async (request, response) => {
  const problem = await findCourseProblem(request.body);
  if (problem.error) return response.status(400).json(problem);

  try {
    const course = await Course.create(problem.value);
    return response.status(201).json({ course });
  } catch (error) {
    if (error.code === 11000) return duplicateCodeResponse(response, problem.value.code);
    throw error;
  }
});

router.put('/:courseId', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.courseId)) {
    return response.status(404).json({ error: 'Course not found.' });
  }
  const existing = await Course.findById(request.params.courseId).select('code creditHours').lean();
  if (!existing) return response.status(404).json({ error: 'Course not found.' });

  const problem = await findCourseProblem(request.body, existing.code);
  if (problem.error) return response.status(400).json(problem);
  if (problem.value.creditHours !== existing.creditHours
    && await CourseOffering.exists({ course: existing._id })) {
    return response.status(409).json({
      error: 'Credit hours cannot be changed while course offerings exist. Update or remove the offerings first.',
    });
  }

  try {
    const course = await Course.findByIdAndUpdate(
      request.params.courseId,
      { $set: problem.value },
      { new: true, runValidators: true },
    ).lean();

    // Keep other courses' prerequisite lists pointing at this course after a code change.
    if (existing.code !== course.code) {
      await Course.updateMany(
        { prerequisites: existing.code },
        { $set: { 'prerequisites.$[old]': course.code } },
        { arrayFilters: [{ old: existing.code }] },
      );
    }
    return response.json({ course });
  } catch (error) {
    if (error.code === 11000) return duplicateCodeResponse(response, problem.value.code);
    throw error;
  }
});

router.delete('/:courseId', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.courseId)) {
    return response.status(404).json({ error: 'Course not found.' });
  }
  const course = await Course.findById(request.params.courseId).select('code name').lean();
  if (!course) return response.status(404).json({ error: 'Course not found.' });

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const offeringIds = await CourseOffering.find({ course: course._id })
        .distinct('_id').session(session);

      if (offeringIds.length) {
        await StandardScheduleTemplate.updateMany(
          { 'courses.courseOffering': { $in: offeringIds } },
          { $pull: { courses: { courseOffering: { $in: offeringIds } } } },
          { session },
        );
      }

      await User.updateMany(
        {
          role: { $in: ['normal_student', 'advising_student'] },
          'studentProfile.processedSchedule.courses': {
            $elemMatch: { $or: [{ course: course._id }, { courseCode: course.code }] },
          },
        },
        {
          $pull: {
            'studentProfile.processedSchedule.courses': {
              $or: [{ course: course._id }, { courseCode: course.code }],
            },
          },
        },
        { session },
      );

      await ScheduleDraft.updateMany(
        {
          $or: [
            { 'courses.course': course._id },
            { 'courses.courseCode': course.code },
            { requiredCourses: course._id },
          ],
        },
        {
          $pull: {
            courses: { $or: [{ course: course._id }, { courseCode: course.code }] },
            requiredCourses: course._id,
          },
        },
        { session },
      );

      await Course.updateMany(
        { prerequisites: course.code },
        { $pull: { prerequisites: course.code } },
        { session },
      );
      await CourseOffering.deleteMany({ course: course._id }, { session });
      await Course.deleteOne({ _id: course._id }, { session });
    });
  } finally {
    await session.endSession();
  }

  return response.json({ deleted: { _id: course._id, code: course.code, name: course.name } });
});

export default router;
