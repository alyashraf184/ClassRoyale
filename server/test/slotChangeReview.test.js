import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSlotChangeDecision, mayReviewSlotChange } from '../src/services/slotChangeReviewService.js';
import { compareSlotAlternatives, buildStaffFilter, parseStaffQuery } from '../src/services/slotChangeService.js';

const revision = new Date().toISOString();

test('slot-change decisions: approve needs a replacement group, notes are optional and capped', () => {
  assert.deepEqual(validateSlotChangeDecision({ status: 'approved', revision, groupNumber: ' 3 ' }), { status: 'approved', note: '', revision, groupNumber: '3' });
  assert.equal(validateSlotChangeDecision({ status: 'rejected', revision, note: '  Full.  ' }).note, 'Full.');
  for (const body of [null, [], { status: 'pending', revision }, { status: 'approved', revision }, { status: 'rejected' },
    { status: 'rejected', revision: 'stale' }, { status: 'rejected', revision, note: {} },
    { status: 'rejected', revision, note: 'a'.repeat(501) }]) {
    assert.throws(() => validateSlotChangeDecision(body), { status: 400 });
  }
});

test('review permission belongs to the assigned Advisor or a Coordinator for active advising students', () => {
  const student = { role: 'advising_student', isActive: true, studentProfile: { assignedAdvisor: 'own' } };
  assert.equal(mayReviewSlotChange({ id: 'own', role: 'advisor' }, student), true);
  assert.equal(mayReviewSlotChange({ id: 'other', role: 'advisor' }, student), false);
  assert.equal(mayReviewSlotChange({ role: 'coordinator' }, student), true);
  assert.equal(mayReviewSlotChange({ role: 'administrator' }, student), false);
  assert.equal(mayReviewSlotChange({ role: 'coordinator' }, { ...student, isActive: false }), false);
  assert.equal(mayReviewSlotChange({ role: 'coordinator' }, { ...student, role: 'normal_student' }), false);
});

test('alternatives report seats and clashes with the rest of the schedule, ignoring the slot being replaced', () => {
  const meeting = (day, startTime, endTime) => ({ day, startTime, endTime, room: 'C7.01' });
  const courses = [
    { course: 'a', courseCode: 'CSEN 501', lab: { groupNumber: '1', meetings: [meeting('Sunday', '08:15', '09:45')] } },
    { course: 'b', courseCode: 'MATH 501', lecture: { groupNumber: '1', meetings: [meeting('Monday', '10:00', '11:30')] } },
  ];
  const offering = { groups: [
    { type: 'Lab', groupNumber: '1', maxCapacity: 20, assignedCount: 20, meetings: [meeting('Sunday', '08:15', '09:45')] },
    { type: 'Lab', groupNumber: '2', maxCapacity: 20, assignedCount: 5, meetings: [meeting('Sunday', '08:15', '09:45')] },
    { type: 'Lab', groupNumber: '3', maxCapacity: 20, assignedCount: 20, meetings: [meeting('Tuesday', '08:15', '09:45')] },
    { type: 'Lab', groupNumber: '4', maxCapacity: 20, assignedCount: 1, meetings: [meeting('Monday', '10:00', '11:30')] },
  ] };
  const result = compareSlotAlternatives({ courses, courseId: 'a', componentType: 'lab', offering });
  assert.equal(result.current.groupNumber, '1');
  const byGroup = Object.fromEntries(result.alternatives.map((group) => [group.groupNumber, group]));
  assert.deepEqual(Object.keys(byGroup), ['2', '3', '4']);
  assert.equal(byGroup[2].clashFree, true); // same time as the slot it replaces: not a clash
  assert.equal(byGroup[3].hasSeats, false);
  assert.equal(byGroup[4].clashes[0].courseCode, 'MATH 501');
});

test('staff filters can narrow to one student', () => {
  const studentId = '64b7f0c2a1b2c3d4e5f60718';
  const { problems, query } = parseStaffQuery({ student: studentId, status: 'pending' });
  assert.deepEqual(problems, []);
  const filter = buildStaffFilter({ query });
  assert.equal(String(filter.$and[0].student), studentId);
  assert.deepEqual(parseStaffQuery({ student: 'nope' }).problems, ['Select a valid student.']);
});
