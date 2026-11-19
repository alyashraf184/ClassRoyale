import test from 'node:test';
import assert from 'node:assert/strict';
import { removalReasons } from '../src/services/mandatoryCourseRemovalRequestService.js';

test('64 validates makeup stage, the 157-hour threshold, and proposed restricted pairs', () => {
  const options = (period, count, hours, code = 'PHYST 301', other = 'PHYSP 301', inTerm = true) =>
    removalReasons({ status: 'completed', grade: 5, examPeriod: period }, count, hours, code, [other], inTerm);
  assert.equal(options('regular', 3, 157).first_makeup, true);
  for (const count of [0, 1, 2, 3]) assert.equal(options('first_makeup', count, 157).second_makeup, [1, 2].includes(count));
  assert.equal(options('second_makeup', 1, 158).second_makeup, false);
  assert.equal(options('regular', 3, 157).completed_hours, false);
  assert.equal(options('regular', 3, 158).completed_hours, true);
  for (const [left, right] of [['PHYST 301', 'PHYSP 301'], ['CSEN401', 'CS 201'], ['MATH 103', 'MATH203']]) {
    assert.equal(options('regular', 1, 100, left, right).restricted_course_pair, true);
    assert.equal(options('regular', 1, 100, left, right, false).restricted_course_pair, false);
  }
  assert.equal(options('regular', 1, 100, 'MATH 103', 'DE 201').restricted_course_pair, false);
});
