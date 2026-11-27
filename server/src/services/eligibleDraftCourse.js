import { SLOT_TYPES } from './scheduleMeetings.js';
import { draftCreditHours } from './draftCreditHours.js';

export function planEligibleAddition(draft, revision, course, offering, allowance, approvals) {
  if (draft.updatedAt.toISOString() !== revision) throw Object.assign(new Error('The draft changed. Refresh and try again.'), { status: 409 });
  if (!draft.mandatoryCourseSelectionCompleted) throw Object.assign(new Error('Complete mandatory-course selection first.'), { status: 400 });
  if (draft.requiredCourses.some((id) => String(id) === String(course._id))) {
    throw Object.assign(new Error('This course is required in the draft.'), { status: 400 });
  }
  if (draft.courses.some((row) => String(row.course) === String(course._id) || row.courseCode.toUpperCase() === course.code)) {
    throw Object.assign(new Error('This course is already in the draft schedule.'), { status: 409 });
  }
  const addition = { course: course._id, courseCode: course.code, courseName: course.name, creditHours: course.creditHours,
    requiredSlotTypes: SLOT_TYPES.filter(([, , count]) => offering[count] > 0).map(([type]) => type) };
  // Rows may be Mongoose subdocuments or plain objects (when several courses are added in one go).
  const next = [...draft.courses.map((row) => (typeof row.toObject === 'function' ? row.toObject() : row)), addition];
  if (draftCreditHours(next, allowance, approvals).exceedsAllowance) {
    throw Object.assign(new Error('Adding this course would exceed the credit-hour allowance.'), { status: 400 });
  }
  return next;
}

export function removableDraftCourses(draft, mandatory) {
  const required = new Set((draft.requiredCourses ?? []).map(String));
  const mandatoryCodes = new Set(mandatory.map((row) => row.courseCode.toUpperCase()));
  return draft.courses.filter((row) => !required.has(String(row.course)) && !mandatoryCodes.has(row.courseCode?.toUpperCase()));
}
