import assert from 'node:assert/strict';
import test from 'node:test';
import CourseOffering from '../src/models/CourseOffering.js';
import { validateEligibleSemesters, validateOfferingGroups, validateGroupMeetingCounts } from '../src/validation/courseOfferingGroupValidation.js';

test('course offering group validation', async (t) => {
  await t.test('new offerings start unpublished until an administrator publishes them', () => {
    assert.equal(new CourseOffering().isPublished, false);
  });

  const group = {
    type: 'Lecture', groupNumber: 'L1', day: 'Sunday',
    startTime: '08:00', endTime: '10:00', room: 'H1', maxCapacity: '30', assignedCount: 12,
  };

  await t.test('normalizes group details and initializes assigned count on the server', () => {
    const result = validateOfferingGroups([group]);
    assert.equal(result.error, null);
    assert.deepEqual(result.groups, [{
      type: 'Lecture', groupNumber: 'L1', day: 'Sunday',
      startTime: '08:00', endTime: '10:00', room: 'H1', maxCapacity: 30, assignedCount: 0,
    }]);
  });

  await t.test('requires at least one complete group and rejects invalid details', () => {
    assert.match(validateOfferingGroups([]).error, /at least one/);
    assert.match(validateOfferingGroups([{ ...group, type: 'Seminar' }]).error, /Lecture, Tutorial or Lab/);
    assert.match(validateOfferingGroups([{ ...group, endTime: '07:00' }]).error, /end must be later/);
    assert.match(validateOfferingGroups([{ ...group, maxCapacity: 0 }]).error, /positive whole number/);
    assert.match(validateOfferingGroups([group, group]).error, /listed more than once/);
  });

  await t.test('eligible semesters are unique integers between 1 and 10', () => {
    assert.deepEqual(validateEligibleSemesters([1, 5]), { error: null, semesters: [1, 5] });
    assert.match(validateEligibleSemesters([]).error, /Choose one or more/);
    assert.match(validateEligibleSemesters([1, 1]).error, /only be selected once/);
    assert.match(validateEligibleSemesters([11]).error, /from 1 to 10/);
  });
  await t.test('requires every weekly meeting and rejects overlapping or malformed extra meetings', () => {
    const meetings = [group, { ...group, day: 'Tuesday' }];
    const result = validateOfferingGroups([{ ...group, meetings }]);
    assert.equal(result.error, null);
    assert.equal(result.groups[0].meetings.length, 2);
    assert.equal(validateGroupMeetingCounts(result.groups, { lectureSlots: 2, tutorialSlots: 0, labSlots: 0 }), null);
    assert.match(validateGroupMeetingCounts(result.groups, { lectureSlots: 3, tutorialSlots: 0, labSlots: 0 }), /exactly 3/);
    assert.match(validateOfferingGroups([{ ...group, meetings: [group, group] }]).error, /overlap/);
    assert.match(validateOfferingGroups([{ ...group, meetings: [group, { ...group, startTime: 'bad' }] }]).error, /valid day/);
  });
});

test('groups of a type with no weekly sessions are rejected', () => {
  const lecture = { type: 'Lecture', groupNumber: '1', day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H1', maxCapacity: 30 };
  const tutorial = { ...lecture, type: 'Tutorial', room: 'C3.101' };
  const offering = { lectureSlots: 1, tutorialSlots: 0, labSlots: 0 };
  assert.equal(validateGroupMeetingCounts([lecture], offering), null);
  assert.match(validateGroupMeetingCounts([lecture, tutorial], offering), /no weekly tutorial sessions, so remove its tutorial groups/);
});
