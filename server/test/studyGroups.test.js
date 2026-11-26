import assert from 'node:assert/strict';
import test from 'node:test';
import {
  studyGroupCount, studyGroupProblem, studyGroupReductionProblem, studyGroupsCoveringTemplates, validateStudyGroups,
} from '../src/utils/studyGroups.js';
import { validateTermInput } from '../src/validation/termValidation.js';

const term = {
  name: 'Winter 2026',
  studyGroups: [
    { major: 'CSEN', semester: 3, count: 3 },
    { major: 'DMET', semester: 3, count: 1 },
  ],
};

test('study groups drop blank or zero counts and reject bad rows', () => {
  assert.deepEqual(validateStudyGroups([
    { major: 'CSEN', semester: 3, count: '3' },
    { major: 'DMET', semester: 4, count: 0 },
    { major: 'DMET', semester: 5, count: '' },
  ]).studyGroups, [{ major: 'CSEN', semester: 3, count: 3 }]);
  assert.equal(validateStudyGroups(undefined).studyGroups, undefined);
  assert.match(validateStudyGroups([{ major: 'MET', semester: 3, count: 1 }]).error, /valid major/);
  assert.match(validateStudyGroups([{ major: 'CSEN', semester: 3, count: 21 }]).error, /between 0 and 20/);
  assert.match(validateStudyGroups([
    { major: 'CSEN', semester: 3, count: 1 }, { major: 'CSEN', semester: 3, count: 2 },
  ]).error, /more than once/);
});

test('templates and assignments must use one of the term study groups (requirements 28-30)', () => {
  assert.equal(studyGroupCount(term, 'CSEN', '3'), 3);
  assert.equal(studyGroupProblem(term, 'CSEN', 3, '2'), null);
  assert.match(studyGroupProblem(term, 'CSEN', 3, '6'), /has groups 1–3 in Winter 2026, so group 6 doesn't exist/);
  assert.match(studyGroupProblem(term, 'DMET', 3, '2'), /has only group 1/);
  assert.match(studyGroupProblem(term, 'DMET', 5, '1'), /no study groups for DMET semester 5/);
  assert.match(studyGroupProblem(term, 'CSEN', 3, 'A'), /whole number/);
});

test('study groups cannot drop below a group that has a template', () => {
  const templates = [{ major: 'CSEN', semester: 3, studyGroup: '3' }];
  assert.equal(studyGroupReductionProblem([{ major: 'CSEN', semester: 3, count: 3 }], templates), null);
  assert.match(studyGroupReductionProblem([{ major: 'CSEN', semester: 3, count: 2 }], templates), /template for group 3, so it needs at least 3 study groups/);
  assert.match(studyGroupReductionProblem([], templates), /at least 3/);
});

test('backfilled study groups cover every template and keep larger counts', () => {
  assert.deepEqual(studyGroupsCoveringTemplates(
    [{ major: 'CSEN', semester: 3, count: 2 }, { major: 'DMET', semester: 1, count: 2 }],
    [{ major: 'CSEN', semester: 3, studyGroup: '3' }, { major: 'DMET', semester: 1, studyGroup: '1' }, { major: 'CSEN', semester: 2, studyGroup: '3' }],
  ), [
    { major: 'CSEN', semester: 2, count: 3 },
    { major: 'CSEN', semester: 3, count: 3 },
    { major: 'DMET', semester: 1, count: 2 },
  ]);
});

test('term input carries study groups only when given', () => {
  const dates = {
    season: 'Winter', year: '2026', termStart: '2026-12-05', termEnd: '2027-04-10', teachingStart: '2026-12-05',
    teachingEnd: '2027-03-25', advisingDeadline: '2026-12-12', swapDeadline: '2026-12-05',
  };
  assert.equal('studyGroups' in validateTermInput(dates).value, false);
  assert.deepEqual(validateTermInput({ ...dates, studyGroups: [{ major: 'DMET', semester: 1, count: 2 }] }).value.studyGroups,
    [{ major: 'DMET', semester: 1, count: 2 }]);
  assert.ok(validateTermInput({ ...dates, studyGroups: 'three' }).fieldErrors.studyGroups);
});

test('study groups follow the semester cycle: odd in Winter, even in Spring, none in Summer', async () => {
  const { isOnCycle, offCycleStudyGroupProblem, termSemesters } = await import('../src/utils/studyGroups.js');
  assert.deepEqual(termSemesters('Winter'), [1, 3, 5, 7, 9]);
  assert.deepEqual(termSemesters('Spring'), [2, 4, 6, 8, 10]);
  assert.equal(isOnCycle('Winter', 3), true);
  assert.equal(isOnCycle('Winter', 2), false);
  assert.equal(isOnCycle('Summer', 1), false);
  assert.equal(offCycleStudyGroupProblem([{ major: 'CSEN', semester: 3, count: 3 }], 'Winter'), null);
  assert.match(offCycleStudyGroupProblem([{ major: 'CSEN', semester: 2, count: 2 }], 'Winter'),
    /Winter terms run the odd semesters \(1, 3, 5, 7, 9\), so CSEN semester 2 can't have study groups/);
  assert.match(offCycleStudyGroupProblem([{ major: 'DMET', semester: 1, count: 1 }], 'Summer'), /Summer terms have no standard study groups/);
  // Older off-cycle rows the term already had may stay (and be cleared).
  assert.equal(offCycleStudyGroupProblem([{ major: 'CSEN', semester: 2, count: 3 }], 'Winter', [{ major: 'CSEN', semester: 2, count: 3 }]), null);
});
