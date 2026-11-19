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
