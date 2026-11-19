// What each advising-student scenario has in Winter 2026, besides its academic history
// (history.js). `draft`:
//   rfr            complete draft, validated and marked Ready for Student Review by `reviewer`
//   complete       complete and valid draft, not marked
//   incomplete     complete draft with one lab slot removed (blocking issue, hidden from student)
//   clash          complete draft with one slot moved onto another meeting (blocking issue)
//   mandatoryOnly  only the mandatory courses selected and assigned
//   processed      processed schedule (processed, reopened, processed again)
//   reopened       processed, then reopened: back to an open draft
// `stored` is the workflow status for the states the code does not derive from a draft.
// Extra-hours requests without a `code` ask for the first course that did not fit the allowance.
export const SCENARIOS = {
  model: {
    reasons: ['unattended_courses'], draft: 'rfr', reviewer: 'karim', preferences: true,
    slotChanges: [{ status: 'approved', component: 'tutorial' }, { status: 'rejected', component: 'lab' }],
    exitExam: { status: 'approved', code: 'CSEN 702', reasonType: 'no_valid_placement',
      explanation: 'CSEN 702 is offered only in Winter and the Winter term of the final year is already at the 24-hour limit.' },
    plan: { status: 'accepted', advisor: 'karim' },
    wallet: [{ amount: 4200, label: 'Refund of Winter installment overpayment', sourceModel: 'InstallmentOverpayment', reference: 'INST-W26-0193' }],
  },
  probation2: { reasons: ['probation'], preferences: true },
  probation1: { reasons: ['probation'] },
  rfrRejected: { reasons: ['transfer'], draft: 'rfr', reviewer: 'karim', slotChanges: [{ status: 'rejected', component: 'tutorial' }] },
  changePending: {
    reasons: ['transfer'], draft: 'rfr', reviewer: 'karim', stored: 'Change Request Pending',
    slotChanges: [{ status: 'pending', component: 'lab' }, { status: 'approved', component: 'tutorial' }, { status: 'withdrawn', component: 'lecture' }],
  },
  pendingApproval: { reasons: ['transfer'], draft: 'rfr', reviewer: 'karim', stored: 'Pending Approval', extraHours: { status: 'Pending' } },
  awaitingPayment: {
    reasons: ['failed_courses'], draft: 'rfr', reviewer: 'mariamElSayed', stored: 'Awaiting Payment Choice',
    extraHours: { status: 'Awaiting Payment Choice' },
    wallet: [{ amount: 5000, label: 'Refund of cancelled Summer 2026 course', sourceModel: 'SummerCourseCancellation', reference: 'SUM26-RF-2231' }],
  },
  deferred: {
    reasons: ['failed_courses'], draft: 'rfr', reviewer: 'omarKhalil', stored: 'Deferred to Next Installment',
    extraHours: { status: 'Deferred', settlementOption: 'Installment' },
    wallet: [{ amount: 300, label: 'Refund of duplicate transcript fee', sourceModel: 'TranscriptFeeRefund', reference: 'TRN-2026-0412' }],
  },
  processed: { reasons: ['transfer'], draft: 'processed' },
  reopened: { reasons: ['transfer'], draft: 'reopened' },
  rfrCoordinator: {
    reasons: ['transfer'], draft: 'rfr', reviewer: 'nadia',
    extraHours: { status: 'Rejected', code: 'DMET 502', note: 'Rejected: DMET 502 belongs to semester 7 of the CSEN plan, and students not graduating within a year may add at most three hours.' },
  },
  rfrAdvisor: { reasons: ['undeclared_major'], draft: 'rfr', reviewer: 'ahmedHassan' },
  incompleteLab: { reasons: ['transfer'], draft: 'incomplete' },
  completeUnmarked: { reasons: ['transfer'], draft: 'complete' },
  clash: { reasons: ['unattended_courses'], draft: 'clash', extraHours: { status: 'Withdrawn', code: 'DMET 502' } },
  readyToProcess: {
    reasons: ['transfer'], draft: 'rfr', reviewer: 'karim', stored: 'Ready to Process',
    extraHours: { status: 'Paid', settlementOption: 'Gateway' },
  },
  eligibleCourses: { reasons: ['transfer'], preferences: true },
  transcriptMakeups: { reasons: ['transfer'] },
  noRecords: { reasons: ['transfer'] },
  planSubmitted: { reasons: ['transfer'], plan: { status: 'submitted', advisor: 'karim' } },
  planRejectedExitPending: {
    reasons: ['transfer'],
    exitExam: { status: 'pending', code: 'CSEN 704', reasonType: 'no_valid_placement',
      explanation: 'CSEN 704 is offered only in Winter and the final Winter term is already full with the remaining semester 9 courses.' },
    plan: { status: 'rejected', advisor: 'karim',
      note: 'CSEN 704 is still unassigned. Wait for the exit-exam decision or place it in a valid term, then resubmit.' },
  },
  planDraftExitRejected: {
    reasons: ['transfer'],
    exitExam: { status: 'rejected', code: 'DMET 703', reasonType: 'not_offered',
      explanation: 'DMET 703 cannot be repeated before graduation.',
      note: 'DMET 703 is offered in Winter 2026 and the Winter term still has room: place it there instead.' },
    plan: { status: 'draft', advisor: 'ahmedHassan', partial: true },
  },
  bachelorEligible: { reasons: ['transfer'] },
  bachelorIneligible: { reasons: ['failed_courses'] },
  failedSeason: {
    reasons: ['failed_courses'], draft: 'mandatoryOnly',
    removals: [
      { code: 'MATH 301', status: 'pending', reasonType: 'first_makeup',
        reason: 'Eligible for the first makeup exam of MATH 301, so it should not be mandatory yet.' },
      { code: 'ELCT 301', status: 'rejected', reasonType: 'completed_hours',
        reason: 'Requesting deferral of ELCT 301 because of the student\'s completed hours.',
        note: 'Rejected: the student has far fewer than 157 completed hours, so ELCT 301 stays mandatory.' },
      { code: 'PHYSP 301', status: 'approved', reasonType: 'restricted_course_pair',
        reason: 'PHYSP 301 would be taken with PHYST 301 and MATH 301 in the same term, a restricted Physics/Math pair.',
        note: 'Approved: defer PHYSP 301 to a later term.' },
    ],
  },
  unattended: {
    reasons: ['unattended_courses'], preferences: true,
    removals: [{ code: 'PHYS 202', status: 'pending', reasonType: 'restricted_course_pair',
      reason: 'PHYS 202 would be taken together with PHYST 301, a restricted Physics pair in the same term.' }],
  },
  undeclared: { reasons: ['undeclared_major'] },
  noAdvisor: { reasons: ['transfer'] },
  inactive: { reasons: ['transfer'] },
};

export function expectedStatus(scenario) {
  if (scenario.stored) return scenario.stored;
  if (scenario.draft === 'rfr') return 'Ready for Student Review';
  if (scenario.draft === 'processed') return 'Processed';
  if (scenario.draft) return 'Draft';
  return 'Not Started';
}

// Requirement 83 prices: EGP 1,000 per repeated-course hour, EGP 800 per new-course hour.
export const REPEAT_RATE_MINOR = 100000;
export const NEW_RATE_MINOR = 80000;
