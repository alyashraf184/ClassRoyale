const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function isCompleteDraft(draft) {
  if (!draft || draft.finalizedAt || !draft.validatedAt || !draft.requiredCourses?.length || !draft.courses?.length) return false;
  if (draft.validationIssues?.some((issue) => issue.blocking !== false)) return false;
  const ids = draft.courses.map((course) => String(course.course));
  if (new Set(ids).size !== ids.length || draft.requiredCourses.some((id) => !ids.includes(String(id)))) return false;
  const slots = [];
  for (const course of draft.courses) {
    if (!course.courseCode || !course.courseName || !course.requiredSlotTypes?.length) return false;
    for (const type of course.requiredSlotTypes) {
      if (!['lecture', 'tutorial', 'lab'].includes(type)) return false;
      const slot = course[type];
      if (!slot?.groupNumber || !slot.room || !days.includes(slot.day) || !time.test(slot.startTime) || !time.test(slot.endTime) || slot.startTime >= slot.endTime) return false;
    }
    for (const type of ['lecture', 'tutorial', 'lab']) {
      const slot = course[type];
      if (slot?.day) slots.push(slot);
    }
  }
  return !slots.some((slot, index) => slots.slice(index + 1).some((other) => slot.day === other.day && slot.startTime < other.endTime && other.startTime < slot.endTime));
}

export function selectVisibleSchedule(student, draft, staff = false) {
  const processed = student.studentProfile?.processedSchedule;
  if (processed?.processedAt && (!draft || new Date(processed.processedAt) >= new Date(draft.updatedAt))) return { ...processed, status: 'processed' };
  if (student.role === 'advising_student' && draft && !draft.finalizedAt) {
    if (staff || (draft.readyForStudentReviewAt && draft.readyForStudentReviewBy && isCompleteDraft(draft))) {
      return { ...draft, status: draft.readyForStudentReviewAt ? 'ready_for_student_review' : 'draft' };
    }
  }
  return processed?.processedAt ? { ...processed, status: 'processed' } : null;
}
