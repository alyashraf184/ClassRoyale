import { TERM_SLOTS } from '../models/GraduationPlan.js';

export const DEFAULT_CREDIT_HOUR_LIMIT = 34;
const SLOT_SEASON = { winter: 'Winter', spring: 'Spring', summer: 'Summer' };
const SLOT_ORDER = Object.fromEntries(TERM_SLOTS.map((slot, index) => [slot, index]));

// Pure function: given the student's remaining courses (from buildAcademicHistory), the
// Advisor's proposed course-to-term-slot assignments, the per-term credit-hour limit and the
// course code (if any) covered by an approved exit exam, work out whether the plan is valid
// and ready to submit. Nothing here touches the database, so it is easy to test and reuse
// between create (103), update (104) and submit (107).
// inProgressCodes: courses the student is taking now. They finish before the plan's terms
// begin, so they count as completed prerequisites (requirement 103).
export function evaluatePlanAssignments({ remaining, assignments, limit, exitExamCourseCode = null, inProgressCodes = [] }) {
  const remainingByCode = new Map(remaining.map((course) => [course.code, course]));
  const inProgress = new Set(inProgressCodes.map((code) => String(code).toUpperCase()));
  const satisfied = (prerequisite) => prerequisite.passed || inProgress.has(String(prerequisite.code).toUpperCase());
  const fieldErrors = {};
  const seenCodes = new Set();
  const assignmentsByCode = new Map();

  assignments.forEach((assignment, index) => {
    const code = typeof assignment?.courseCode === 'string' ? assignment.courseCode.trim().toUpperCase() : '';
    const termSlot = assignment?.termSlot;
    if (!remainingByCode.has(code)) {
      fieldErrors[`assignments.${index}`] = `${code || 'This course'} is not a remaining course for this student.`;
      return;
    }
    if (!TERM_SLOTS.includes(termSlot)) {
      fieldErrors[`assignments.${index}`] = `${code} must be assigned to winter, spring or summer.`;
      return;
    }
    if (seenCodes.has(code)) {
      fieldErrors[`assignments.${index}`] = `${code} is assigned more than once.`;
      return;
    }
    if (code === exitExamCourseCode) {
      fieldErrors[`assignments.${index}`] = `${code} is covered by an approved exit exam and cannot also be assigned to a term.`;
      return;
    }
    seenCodes.add(code);
    assignmentsByCode.set(code, termSlot);
  });

  if (Object.keys(fieldErrors).length) {
    return { isValid: false, fieldErrors };
  }

  const issues = [];
  const perSlot = Object.fromEntries(TERM_SLOTS.map((slot) => [slot, { creditHours: 0, limit, courses: [] }]));
  const courseEligibility = [];

  for (const course of remaining) {
    const assignedSlot = assignmentsByCode.get(course.code) ?? null;
    const coveredByExitExam = course.code === exitExamCourseCode;

    const eligibleSlots = TERM_SLOTS.filter((slot) => {
      if (!course.offeringSeasons.includes(SLOT_SEASON[slot])) return false;
      return course.prerequisites.every((prerequisite) => {
        if (satisfied(prerequisite)) return true;
        const prerequisiteSlot = assignmentsByCode.get(prerequisite.code);
        return prerequisiteSlot != null && SLOT_ORDER[prerequisiteSlot] < SLOT_ORDER[slot];
      });
    });
    courseEligibility.push({
      code: course.code, name: course.name, creditHours: course.creditHours,
      assignedSlot, coveredByExitExam, eligibleSlots,
    });

    if (!assignedSlot) continue;

    if (!course.offeringSeasons.includes(SLOT_SEASON[assignedSlot])) {
      issues.push(`${course.code} is not offered in ${SLOT_SEASON[assignedSlot]}.`);
      continue;
    }
    const unmetPrerequisites = course.prerequisites.filter((prerequisite) => {
      if (satisfied(prerequisite)) return false;
      const prerequisiteSlot = assignmentsByCode.get(prerequisite.code);
      return !(prerequisiteSlot != null && SLOT_ORDER[prerequisiteSlot] < SLOT_ORDER[assignedSlot]);
    });
    if (unmetPrerequisites.length) {
      issues.push(`${course.code} needs ${unmetPrerequisites.map((item) => item.code).join(', ')} completed first, or assigned to an earlier term in this plan.`);
      continue;
    }
    perSlot[assignedSlot].creditHours += course.creditHours;
    perSlot[assignedSlot].courses.push({ code: course.code, name: course.name, creditHours: course.creditHours });
  }

  for (const slot of TERM_SLOTS) {
    if (perSlot[slot].creditHours > limit) {
      issues.push(`The ${slot} term has ${perSlot[slot].creditHours} assigned credit hours, which exceeds the ${limit}-hour limit.`);
    }
  }

  const unassigned = courseEligibility.filter((course) => !course.assignedSlot && !course.coveredByExitExam);
  const canSubmit = issues.length === 0 && unassigned.length === 0;

  return {
    isValid: true,
    fieldErrors: {},
    issues,
    perSlot,
    courseEligibility,
    unassigned: unassigned.map(({ code, name, creditHours, eligibleSlots }) => ({ code, name, creditHours, eligibleSlots })),
    canSubmit,
  };
}
