import test from 'node:test';
import assert from 'node:assert/strict';
import { draftCreditHours, courseApprovals } from '../src/services/draftCreditHours.js';

test('63 mandatory courses consume the base allowance and only the approved course may exceed it', async () => {
  const mandatory = [{ course: 'm1', creditHours: 12 }, { course: 'm2', creditHours: 12 }];
  const proposed = [...mandatory, { course: 'other', creditHours: 4 }];
  assert.equal(draftCreditHours(mandatory, 24, {}).remaining, 0);
  assert.equal(draftCreditHours(proposed, 24, { unrelated: 4 }).exceedsAllowance, true);
  assert.equal(draftCreditHours(proposed, 24, { other: 3 }).exceedsAllowance, true);
  assert.equal(draftCreditHours(proposed, 24, { other: 4 }).exceedsAllowance, false);
  assert.deepEqual(await courseApprovals({}, { canReceiveIncrease: false }), {});
});

test('73 summaries show selected, base, approved extra used and remaining hours at every edit', () => {
  const mandatory = { course: 'mandatory', creditHours: 6 }, extra = { course: 'paid', creditHours: 4 };
  const approved = { paid: 4, unrelated: 9 };
  for (const [courses, selected, used, remaining] of [
    [[], 0, 0, 6], [[mandatory], 6, 0, 0], [[mandatory, extra], 10, 4, 0], [[extra], 4, 4, 6],
  ]) {
    assert.deepEqual(draftCreditHours(courses, 6, approved), { selected, allowed: 6, extra: used, remaining, exceedsAllowance: false });
  }
  assert.equal(draftCreditHours([], null, {}).remaining, null);
});
