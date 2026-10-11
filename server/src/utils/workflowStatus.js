export const NORMAL_STUDENT_WORKFLOW_STATUSES = [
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

export function deriveWorkflowStatus(student, activeDraft = null) {
  const profile = student.studentProfile ?? {};
  if (isWorkflowStatusAllowed(student.role, profile.scheduleStatus)) {
    return profile.scheduleStatus;
  }

  if (student.role === 'normal_student') {
    if (profile.processedSchedule?.processedAt || profile.standardScheduleGroup) {
      return 'Schedule Assigned';
    }
    return null;
  }
  if (student.role !== 'advising_student') return null;
  if (student.role !== 'advising_student') return null;

  const processedAt = profile.processedSchedule?.processedAt;
  if (activeDraft && !activeDraft.finalizedAt) {
    if (processedAt && new Date(processedAt) >= new Date(activeDraft.updatedAt)) {
      return 'Processed';
    }
    if (activeDraft.readyForStudentReviewAt && activeDraft.readyForStudentReviewBy) {
      return 'Ready for Student Review';
    }
    if (processedAt && new Date(activeDraft.updatedAt) > new Date(processedAt)) {
      return 'Reopened';
    }
    return 'Draft';
  }

  if (processedAt) return 'Processed';
  return 'Not Started';
}
