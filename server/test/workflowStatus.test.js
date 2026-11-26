import assert from 'node:assert/strict';
import test from 'node:test';
import User from '../src/models/User.js';
import {
  ADVISING_STUDENT_WORKFLOW_STATUSES,
  NORMAL_STUDENT_WORKFLOW_STATUSES,
  deriveBlockingStep,
  deriveWorkflowStatus,
  isWorkflowStatusAllowed,
} from '../src/utils/workflowStatus.js';

test('workflow status constraints are role-specific', async () => {
  for (const status of NORMAL_STUDENT_WORKFLOW_STATUSES) {
    assert.equal(isWorkflowStatusAllowed('normal_student', status), true);
    assert.equal(isWorkflowStatusAllowed('advising_student', status), false);
  }
  for (const status of ADVISING_STUDENT_WORKFLOW_STATUSES) {
    assert.equal(isWorkflowStatusAllowed('advising_student', status), true);
    assert.equal(isWorkflowStatusAllowed('normal_student', status), false);
  }

  const normalStudent = new User({
    fullName: 'Normal Student',
    email: 'normal@student.guc.edu.eg',
    passwordHash: 'private',
    role: 'normal_student',
    studentProfile: { scheduleStatus: 'Not Started' },
  });
  const advisingStudent = new User({
    fullName: 'Advising Student',
    email: 'advising@student.guc.edu.eg',
    passwordHash: 'private',
    role: 'advising_student',
    studentProfile: { scheduleStatus: 'Swap Completed' },
  });
  await assert.rejects(normalStudent.validate(), /not valid for role "normal_student"/);
  await assert.rejects(advisingStudent.validate(), /not valid for role "advising_student"/);
});

test('workflow statuses are derived from completed schedule and draft state', () => {
  const normal = { role: 'normal_student', studentProfile: {} };
  // A normal student without a standard schedule group is "Not Assigned", even with a stale stored status.
  assert.equal(deriveWorkflowStatus(normal), 'Not Assigned');
  assert.equal(deriveBlockingStep('Not Assigned'), 'Standard group assignment');
  assert.equal(deriveWorkflowStatus({ ...normal, studentProfile: { scheduleStatus: 'Swap Completed' } }), 'Not Assigned');
  assert.equal(deriveWorkflowStatus({ ...normal, studentProfile: { standardScheduleGroup: 'template-id' } }), 'Schedule Assigned');
  assert.equal(deriveWorkflowStatus({
    ...normal,
    studentProfile: { processedSchedule: { processedAt: new Date() } },
  }), 'Schedule Assigned');
  assert.equal(deriveWorkflowStatus({
    ...normal,
    studentProfile: { scheduleStatus: 'Swap Expired', standardScheduleGroup: 'template-id' },
  }), 'Swap Expired');

  const advising = { role: 'advising_student', studentProfile: {} };
  assert.equal(deriveWorkflowStatus(advising), 'Not Started');
  // Nobody has created the draft yet, so the advisor is what the student is waiting on.
  assert.equal(deriveBlockingStep('Not Started'), 'Create schedule draft');
  assert.equal(deriveWorkflowStatus(advising, { updatedAt: new Date(), finalizedAt: null }), 'Draft');
  assert.equal(deriveWorkflowStatus(advising, {
    updatedAt: new Date(),
    readyForStudentReviewAt: new Date(),
    readyForStudentReviewBy: 'advisor-id',
    finalizedAt: null,
  }), 'Ready for Student Review');
  assert.equal(deriveWorkflowStatus({
    ...advising,
    studentProfile: { processedSchedule: { processedAt: new Date('2026-01-01') } },
  }), 'Processed');
  assert.equal(deriveWorkflowStatus({
    ...advising,
    studentProfile: { processedSchedule: { processedAt: new Date('2026-01-01') } },
  }, { updatedAt: new Date('2026-02-01'), finalizedAt: null }), 'Reopened');
  assert.equal(deriveWorkflowStatus({
    ...advising,
    studentProfile: { processedSchedule: { processedAt: new Date('2026-02-01') } },
  }, { updatedAt: new Date('2026-01-01'), finalizedAt: null }), 'Processed');
  assert.equal(deriveWorkflowStatus({
    ...advising,
    studentProfile: { scheduleStatus: 'Awaiting Payment Choice' },
  }), 'Not Started');
  assert.equal(deriveWorkflowStatus({
    ...advising,
    studentProfile: { scheduleStatus: 'Advisor review required' },
  }), 'Not Started');
});

test('blocking steps are derived from workflow status, not stored profile text', () => {
  assert.equal(deriveBlockingStep('Schedule Assigned'), null);
  assert.equal(deriveBlockingStep('Processed'), null);
  assert.equal(deriveBlockingStep('Swap Request Open'), 'Awaiting confirmation');
  assert.equal(deriveBlockingStep('Change Request Pending'), 'Awaiting confirmation');
  assert.equal(deriveBlockingStep('Pending Approval'), 'Awaiting advisor approval');
  assert.equal(deriveBlockingStep('Ready to Process'), 'Schedule processing');
  assert.equal(deriveBlockingStep('unknown'), null);
});

test('normal-student swap lifecycle statuses are supported', () => {
  for (const status of ['Swap Request Open', 'Swap Completed', 'Swap Withdrawn', 'Swap Expired']) {
    assert.equal(deriveWorkflowStatus({
      role: 'normal_student',
      studentProfile: { scheduleStatus: status, standardScheduleGroup: 'template-id' },
    }), status);
  }
});

test('59 advising status follows open approvals and settlement actions', () => {
  const student = { role: 'advising_student', studentProfile: { scheduleStatus: 'Processed' } };
  const draft = { updatedAt: new Date(), readyForStudentReviewAt: new Date(), readyForStudentReviewBy: 'advisor' };
  for (const [payment, expected] of [['Pending', 'Pending Approval'], ['Awaiting Payment Choice', 'Awaiting Payment Choice'],
    ['Deferred', 'Deferred to Next Installment'], ['Paid', 'Ready to Process']]) {
    assert.equal(deriveWorkflowStatus(student, draft, [], [{ status: payment }]), expected);
  }
  assert.equal(deriveWorkflowStatus(student, draft, [{ type: 'mandatory_course_removal' }]), 'Pending Approval');
  assert.equal(deriveWorkflowStatus(student, draft, [{ type: 'slot_change' }]), 'Change Request Pending');
});
