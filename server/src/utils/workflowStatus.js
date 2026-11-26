// 'Not Assigned' covers normal students without a standard schedule group (never assigned, or unassigned).
export const NORMAL_STUDENT_WORKFLOW_STATUSES = [
  'Not Assigned',
  'Schedule Assigned',
  'Swap Request Open',
  'Swap Completed',
  'Swap Withdrawn',
  'Swap Expired',
];

export const ADVISING_STUDENT_WORKFLOW_STATUSES = [
  'Not Started',
  'Draft',
  'Ready for Student Review',
  'Change Request Pending',
  'Pending Approval',
  'Awaiting Payment Choice',
  'Deferred to Next Installment',
  'Ready to Process',
  'Processed',
  'Reopened',
];

export const STUDENT_WORKFLOW_STATUSES = [
  ...NORMAL_STUDENT_WORKFLOW_STATUSES,
  ...ADVISING_STUDENT_WORKFLOW_STATUSES,
];

const BLOCKING_STEP_BY_STATUS = new Map([
  ['Not Assigned', 'Standard group assignment'],
  // An advisor has to create the advising student's schedule draft.
  ['Not Started', 'Create schedule draft'],
  ['Swap Request Open', 'Awaiting confirmation'],
  ['Draft', 'Complete schedule draft'],
  ['Ready for Student Review', 'Student review'],
  ['Change Request Pending', 'Awaiting confirmation'],
  ['Pending Approval', 'Awaiting advisor approval'],
  ['Awaiting Payment Choice', 'Awaiting payment choice'],
  ['Deferred to Next Installment', 'Deferred to next installment'],
  ['Ready to Process', 'Schedule processing'],
  ['Reopened', 'Update schedule draft'],
]);

export function deriveBlockingStep(status) {
  return BLOCKING_STEP_BY_STATUS.get(status) ?? null;
}

export function blockingStepsForRole(role) {
  const statuses = role === 'normal_student'
    ? NORMAL_STUDENT_WORKFLOW_STATUSES
    : role === 'advising_student'
      ? ADVISING_STUDENT_WORKFLOW_STATUSES
      : [];
  return [...new Set(statuses.map(deriveBlockingStep).filter(Boolean))];
}

export function isWorkflowStatusAllowed(role, status) {
  if (role === 'normal_student') return NORMAL_STUDENT_WORKFLOW_STATUSES.includes(status);
  if (role === 'advising_student') return ADVISING_STUDENT_WORKFLOW_STATUSES.includes(status);
  return false;
}

export function deriveWorkflowStatus(student, activeDraft = null, pending = [], settlements = []) {
  const profile = student.studentProfile ?? {};
  if (student.role === 'normal_student') {
    // Without a group there is no schedule, whatever an older stored status says.
    if (!profile.standardScheduleGroup && !profile.processedSchedule?.processedAt) return 'Not Assigned';
    // The swap and assignment actions keep the stored status current (open, withdrawn, completed, expired).
    if (isWorkflowStatusAllowed(student.role, profile.scheduleStatus) && profile.scheduleStatus !== 'Not Assigned') {
      return profile.scheduleStatus;
    }
    return 'Schedule Assigned';
  }
  if (student.role !== 'advising_student') return null;

  const processedAt = profile.processedSchedule?.processedAt;
  if (processedAt && (!activeDraft || new Date(processedAt) >= new Date(activeDraft.updatedAt))) return 'Processed';
  if (pending.some((item) => item.type === 'slot_change')) return 'Change Request Pending';
  if (pending.length || settlements.some((item) => item.status === 'Pending')) return 'Pending Approval';
  if (settlements.some((item) => ['Approved', 'Awaiting Payment Choice'].includes(item.status))) return 'Awaiting Payment Choice';
  if (settlements.some((item) => item.status === 'Deferred')) return 'Deferred to Next Installment';
  if (activeDraft && !activeDraft.finalizedAt) {
    if (settlements.some((item) => item.status === 'Paid') && activeDraft.readyForStudentReviewAt) return 'Ready to Process';
    if (activeDraft.readyForStudentReviewAt && activeDraft.readyForStudentReviewBy) {
      return 'Ready for Student Review';
    }
    if (activeDraft.workflowHistory?.at(-1)?.action === 'reopened' || (processedAt && new Date(activeDraft.updatedAt) > new Date(processedAt))) {
      return 'Reopened';
    }
    return 'Draft';
  }

  if (processedAt) return 'Processed';
  return 'Not Started';
}
