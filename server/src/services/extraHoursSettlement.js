import CourseOffering from '../models/CourseOffering.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import Term from '../models/Term.js';
import { SLOT_TYPES } from './scheduleMeetings.js';

// Requirements 91-92: once an approved extra-hours request is settled (paid now, or deferred to
// the next installment) its hours AND courses apply. The hours raise the allowance through
// courseApprovals (draftCreditHours.js); this adds the courses themselves to the student's open
// draft for the request's term, so the Advisor only has to assign their groups. Courses already
// in the draft (for example bachelor-project companions) are left as they are. Runs inside the
// settlement's transaction, so a payment and its courses are applied together or not at all.
export async function applySettledCourses(request, session = null) {
  const draft = await ScheduleDraft.findOne({ student: request.student, term: request.term, finalizedAt: null })
    .sort({ updatedAt: -1, _id: -1 }).session(session);
  if (!draft) return { applied: [], skipped: request.courses.map((course) => course.courseCode), reason: 'no-open-draft' };

  const present = new Set(draft.courses.map((course) => String(course.course)));
  const applied = [];
  const skipped = [];
  const additions = [];
  for (const course of request.courses) {
    if (present.has(String(course.course))) continue;
    const offering = await CourseOffering.findOne({ term: request.term, course: course.course, isPublished: true })
      .sort({ _id: 1 }).session(session).lean();
    if (!offering) { skipped.push(course.courseCode); continue; }
    additions.push({
      course: course.course, courseCode: course.courseCode, courseName: course.courseName, creditHours: course.creditHours,
      requiredSlotTypes: SLOT_TYPES.filter(([, , count]) => offering[count] > 0).map(([type]) => type),
    });
    applied.push(course.courseCode);
  }
  if (additions.length) {
    await ScheduleDraft.updateOne({ _id: draft._id, finalizedAt: null }, { $push: { courses: { $each: additions } } }, { session, runValidators: true });
  }
  return { applied, skipped, draftId: draft._id, reason: null };
}

// Requirement 92: the installment a deferred charge is added to. The university bills an
// installment at the start of each term, so it is the first term starting after the request's.
export async function nextInstallmentFor(termId, session = null) {
  const term = await Term.findById(termId).select('name termStart').session(session).lean();
  const next = term
    ? await Term.findOne({ termStart: { $gt: term.termStart } }).sort({ termStart: 1 }).select('name termStart').session(session).lean()
    : null;
  return next
    ? { label: `${next.name} first installment`, term: next._id, dueDate: next.termStart }
    : { label: 'Next university installment', term: null, dueDate: null };
}
