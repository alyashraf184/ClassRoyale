import ExtraHoursRequest from '../models/ExtraHoursRequest.js';

// Requirements 91-92: approved extra hours apply only once they are settled, paid (wallet or
// gateway) or deferred to the next installment. An approval still awaiting the student's
// payment choice does not raise the allowance. (The last parameter is kept for old callers.)
export async function courseApprovals(draft, allowance, session = null, _settledOnly = true) {
  if (!allowance?.canReceiveIncrease) return {};
  const statuses = ['Paid', 'Deferred'];
  const requests = await ExtraHoursRequest.find({ student: draft.student, term: draft.term?._id ?? draft.term,
    status: { $in: statuses } }).select('courses.course courses.creditHours').session(session).lean();
  const approvals = {};
  for (const request of requests) {
    for (const { course, creditHours } of request.courses) {
      approvals[course] = Math.max(approvals[course] ?? 0, creditHours);
    }
  }
  return approvals;
}

export function draftCreditHours(courses, allowedHours, approvals) {
  let selected = 0;
  let extra = 0;
  for (const { course, creditHours } of courses) {
    selected += creditHours;
    extra += Math.min(creditHours, approvals[course] ?? 0);
  }
  return { selected, allowed: allowedHours, extra,
    remaining: allowedHours == null ? null : Math.max(0, allowedHours + extra - selected),
    exceedsAllowance: allowedHours != null && selected > allowedHours + extra };
}
