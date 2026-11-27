import mongoose from 'mongoose';
import { courseApprovals } from './draftCreditHours.js';
import Course from '../models/Course.js';

export const MAX_BACHELOR_PROJECT_COURSES = 4;
export const MAX_BACHELOR_PROJECT_CORE_COURSES = 2;
export const MAX_BACHELOR_PROJECT_HUMANITIES_COURSES = 2;

export function isListedHumanities(course) {
  const code = String(course.code ?? '').trim();
  const name = String(course.name ?? '').trim();
  return /^DE(?:\s|$)/i.test(code)
    || /\bgerman\b/i.test(name)
    || /\bseminar\b/i.test(name)
    || /\bintroduction to management\b/i.test(name)
    || /\bproject management\b/i.test(name);
}

export async function assessBachelorProjectCourseMix(courses, draft, allowance, session = null) {
  const courseIds = [...new Set((courses ?? []).map((course) => String(course.course))
    .filter((courseId) => mongoose.isValidObjectId(courseId)))];
  if (!courseIds.length && !courses?.length) return checkProjectCompanions([], [], {});
  const catalogue = await Course.find({ _id: { $in: courseIds } }).select('type code name creditHours').session(session).lean();
  const settled = draft ? await courseApprovals(draft, allowance, session, true) : {};
  return checkProjectCompanions(courses, catalogue, settled);
}

export function checkProjectCompanions(courses, catalogue, settled) {
  const courseById = new Map(catalogue.map((course) => [String(course._id), course]));
  const missingCourse = (courses ?? []).some((course) => !courseById.has(String(course.course)));
  const unlistedHumanities = catalogue.some((course) => course.type === 'huma' && !isListedHumanities(course));
  const coreCount = catalogue.filter((course) => course.type === 'core' && !isListedHumanities(course)).length;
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
  if (catalogue.some((course) => course.type === 'elective' && !isListedHumanities(course))) {
    issues.push('Choose core courses or one of the listed humanities courses.');
  }
  if (catalogue.some((course) => (settled[course._id] ?? 0) < course.creditHours)) {
    issues.push('Companion courses require approved and paid extra hours or an approved installment arrangement for each course.');
  }

  return { courseCount: courses?.length ?? 0, coreCount, humanitiesCount, issues };
}

export function bachelorProjectCourseIssueMessage(assessment) {
  return assessment.issues[0] ?? null;
}
