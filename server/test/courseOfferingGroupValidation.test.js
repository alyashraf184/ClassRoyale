import assert from 'node:assert/strict';
import test from 'node:test';
import CourseOffering from '../src/models/CourseOffering.js';
import { validateEligibleSemesters, validateOfferingGroups } from '../src/validation/courseOfferingGroupValidation.js';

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
});
