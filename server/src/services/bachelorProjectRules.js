import mongoose from 'mongoose';
import Course from '../models/Course.js';

export const MAX_BACHELOR_PROJECT_COURSES = 4;
export const MAX_BACHELOR_PROJECT_CORE_COURSES = 2;
export const MAX_BACHELOR_PROJECT_HUMANITIES_COURSES = 2;

function isListedHumanities(course) {
  const code = String(course.code ?? '').trim();
  const name = String(course.name ?? '').trim();
  return /^DE(?:\s|$)/i.test(code)
    || /\bgerman\b/i.test(name)
    || /\bseminar\b/i.test(name)
    || /\bintroduction to management\b/i.test(name)
    || /\bproject management\b/i.test(name);
}

export async function assessBachelorProjectCourseMix(courses) {
  const courseIds = [...new Set((courses ?? []).map((course) => String(course.course))
    .filter((courseId) => mongoose.isValidObjectId(courseId)))];
  const catalogue = await Course.find({ _id: { $in: courseIds } }).select('type code name').lean();
  const courseById = new Map(catalogue.map((course) => [String(course._id), course]));
  const missingCourse = (courses ?? []).some((course) => !courseById.has(String(course.course)));
  const unlistedHumanities = catalogue.some((course) => course.type === 'huma' && !isListedHumanities(course));
  const coreCount = (courses ?? []).filter((course) => courseById.get(String(course.course))?.type === 'core').length;
  const humanitiesCount = (courses ?? []).filter((course) => isListedHumanities(courseById.get(String(course.course)) ?? {})).length;
  const issues = [];

  if (missingCourse) issues.push('Every course in a bachelor-project schedule must still exist in the catalogue.');
  if (unlistedHumanities) issues.push('Only German courses, Seminar, Introduction to Management and Project Management may accompany a bachelor project as humanities.');
  if ((courses ?? []).length > MAX_BACHELOR_PROJECT_COURSES) {
    issues.push(`A bachelor-project schedule can include at most ${MAX_BACHELOR_PROJECT_COURSES} other courses.`);
  }
  if (coreCount > MAX_BACHELOR_PROJECT_CORE_COURSES) {
    issues.push(`A bachelor-project schedule can include at most ${MAX_BACHELOR_PROJECT_CORE_COURSES} core courses.`);
  }
  if (humanitiesCount > MAX_BACHELOR_PROJECT_HUMANITIES_COURSES) {
    issues.push(`A bachelor-project schedule can include at most ${MAX_BACHELOR_PROJECT_HUMANITIES_COURSES} humanities courses.`);
  }
  if (humanitiesCount > 0) {
    issues.push('Humanities courses require approved and paid extra hours; the extra-hours approval and payment workflow is not available yet.');
  }

  return { courseCount: courses?.length ?? 0, coreCount, humanitiesCount, issues };
}

export function bachelorProjectCourseIssueMessage(assessment) {
  return assessment.issues[0] ?? null;
}
