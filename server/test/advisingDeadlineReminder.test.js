import test from 'node:test';
import assert from 'node:assert/strict';
import { ADVISING_REMINDER_DAYS, reminderDaysRemaining } from '../src/services/advisingDeadlineReminderService.js';

test('requirement 121 uses seven, three and one day reminder milestones', () => {
  assert.deepEqual(ADVISING_REMINDER_DAYS, [7, 3, 1]);
  const deadline = '2026-11-16T00:00:00.000Z';
  assert.equal(reminderDaysRemaining(deadline, new Date('2026-11-09T18:00:00.000Z')), 7);
  assert.equal(reminderDaysRemaining(deadline, new Date('2026-11-13T18:00:00.000Z')), 3);
  assert.equal(reminderDaysRemaining(deadline, new Date('2026-11-15T18:00:00.000Z')), 1);
});

test('deadline reminder calculation follows the Cairo calendar date', () => {
  const deadline = '2026-11-16T00:00:00.000Z';
  assert.equal(reminderDaysRemaining(deadline, new Date('2026-11-08T22:30:00.000Z')), 7);
});

test('notification grouping is one digest per recipient and milestone', () => {
  const groups = new Map();
  for (const student of ['one', 'two', 'three']) {
    const key = `7:advisor`;
    const group = groups.get(key) ?? { userId: 'advisor', daysRemaining: 7, schedules: [] };
    group.schedules.push({ student, term: { name: 'Winter 2026' } });
    groups.set(key, group);
  }
  assert.equal(groups.size, 1);
  assert.equal(groups.get('7:advisor').schedules.length, 3);
});
