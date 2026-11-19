import assert from 'node:assert/strict';
import test from 'node:test';
import { eligibleCourseRows } from '../src/services/eligibleOtherCoursesService.js';

test('70 eligible offerings exclude mandatory, passed and blocked courses and deduplicate sections', () => {
  const course = (code, prerequisites = []) => ({ course: { _id: code, code, prerequisites, creditHours: 4 } });
  const offerings = [course('MATH 301'), course('CS 201', ['CS 101']), course('CS 201', ['CS 101']),
    course('DMET 403', ['DMET 303']), course('DE 101'), course('AS 102')];
  const rows = eligibleCourseRows(offerings, new Set(['MATH 301']), new Set(['DE 101']), new Set(['CS 101', 'AS 102']));
  assert.deepEqual(rows.map((item) => item.code), ['CS 201']);
  assert.deepEqual(rows[0].prerequisites, [{ code: 'CS 101', passed: true }]);
});
