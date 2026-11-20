import { createHash } from 'node:crypto';
import { SLOT_TYPES, meetingsOf, allCourseMeetings } from './scheduleMeetings.js';
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const id = (value) => String(value?._id ?? value);
export function validMeeting(slot) {
  return !!slot?.room && days.includes(slot.day) && time.test(slot.startTime) && time.test(slot.endTime) && slot.startTime < slot.endTime;
}
const canonical = (meetings) => meetings.map(({ day, startTime, endTime, room }) => [day, startTime, endTime, room]).sort();
export function draftFingerprint(draft, offerings = []) {
  const courses = (draft.courses ?? []).map((course) => ({ course: id(course.course), code: course.courseCode, name: course.courseName,
    slots: SLOT_TYPES.map(([type]) => ({ type, group: course[type]?.groupNumber ?? null, meetings: canonical(meetingsOf(course[type])) })) }));
  const sources = offerings.map((o) => ({ id: id(o._id), course: id(o.course), published: o.isPublished,
    counts: SLOT_TYPES.map(([, , count]) => o[count]), groups: o.groups.map((g) => ({ type: g.type, number: g.groupNumber,
      meetings: canonical(meetingsOf(g)) })) })).sort((a, b) => a.id.localeCompare(b.id));
  return createHash('sha256').update(JSON.stringify({ term: id(draft.term), courses,
    required: (draft.requiredCourses ?? []).map(id).sort(),
    mandatoryCourseSelectionCompleted: draft.mandatoryCourseSelectionCompleted === true,
    bachelorProjectSeason: draft.bachelorProject?.season ?? null,
    issues: (draft.validationIssues ?? []).map((issue) => ({ message: issue.message, blocking: issue.blocking })), sources })).digest('hex');
}
export function isCompleteDraft(draft, offerings = null, { requireValidation = true } = {}) {
  if (!draft || draft.finalizedAt || (requireValidation && !draft.validatedAt) || !Array.isArray(draft.courses)
    || (!draft.courses.length && !draft.bachelorProject?.season)) return false;
  if (draft.validationIssues?.some((issue) => issue.blocking !== false)) return false;
  const ids = draft.courses.map((course) => id(course.course));
  if (new Set(ids).size !== ids.length || (draft.requiredCourses ?? []).some((courseId) => !ids.includes(id(courseId)))) return false;
  for (const course of draft.courses) {
    if (!course.courseCode || !course.courseName) return false;
    const offering = offerings?.find((o) => id(o.course) === id(course.course) && id(o.term) === id(draft.term));
    if (offerings && (!offering || !offering.isPublished)) return false;
    const requiredTypes = offering ? SLOT_TYPES.filter(([, , field]) => offering[field] > 0).map(([type]) => type) : course.requiredSlotTypes;
    if (!requiredTypes?.length) return false;
    for (const [type, label, count] of SLOT_TYPES) {
      const slot = course[type];
      if (requiredTypes.includes(type) && !slot?.groupNumber) return false;
      if (!slot) continue;
      if (!slot.groupNumber || !meetingsOf(slot).every(validMeeting)) return false;
      if (offering) {
        const group = offering.groups.find((g) => g.type === label && g.groupNumber === slot.groupNumber);
        if (!group || meetingsOf(slot).length !== offering[count] || meetingsOf(group).length !== offering[count]) return false;
        if (JSON.stringify(canonical(meetingsOf(slot))) !== JSON.stringify(canonical(meetingsOf(group)))) return false;
      }
    }
  }
  const slots = allCourseMeetings(draft.courses);
  return !slots.some((slot, index) => slots.slice(index + 1).some((other) => slot.day === other.day && slot.startTime < other.endTime && other.startTime < slot.endTime));
}
export function hasCurrentReview(draft, offerings = []) {
  if (!draft?.readyForStudentReviewAt || !draft.readyForStudentReviewBy || !isCompleteDraft(draft, offerings)) return false;
  const fingerprint = draftFingerprint(draft, offerings);
  return draft.reviewFingerprint === fingerprint && draft.validatedFingerprint === fingerprint;
}
export function selectVisibleSchedule(student, draft, staff = false, offerings = []) {
  const processed = student.studentProfile?.processedSchedule;
  const projectOnly = processed?.bachelorProject?.season && processed.courses?.length === 0;
  const meetings = allCourseMeetings(processed?.courses ?? []);
  const usable = processed?.processedAt && (projectOnly || (meetings.length && meetings.every(validMeeting)));
  if (usable && (!draft || new Date(processed.processedAt) >= new Date(draft.updatedAt))) return { ...processed, status: 'processed' };
  if (student.role === 'advising_student' && draft && !draft.finalizedAt) {
    const ready = hasCurrentReview(draft, offerings);
    if (staff || ready) return { ...draft, status: ready ? 'ready_for_student_review' : 'draft' };
  }
  return usable ? { ...processed, status: 'processed' } : null;
}
