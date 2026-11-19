import test from 'node:test';
import assert from 'node:assert/strict';
import { checkProjectCompanions } from '../src/services/bachelorProjectRules.js';
import { courseApprovals } from '../src/services/draftCreditHours.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import { isCompleteDraft, selectVisibleSchedule } from '../src/services/scheduleVisibility.js';

test('60 project companions require settlement for each core and humanities course', async (t) => {
  const catalogue = ['Algorithms', 'Networks', 'German III', 'Project Management'].map((name, i) => ({
    _id: String(i), name, code: 'C ' + i, type: i < 3 ? 'core' : 'huma', creditHours: 4,
  }));
  const courses = catalogue.map((item) => ({ course: item._id, creditHours: 4 }));
  const settled = Object.fromEntries(courses.map((row) => [row.course, 4]));
  assert.deepEqual(checkProjectCompanions(courses, catalogue, settled), {
    courseCount: 4, coreCount: 2, humanitiesCount: 2, issues: [],
  });
  assert.match(checkProjectCompanions(courses, catalogue, { ...settled, 0: 3 }).issues.join(' '), /extra hours/);
  assert.match(checkProjectCompanions(courses, catalogue.map((c) => ({ ...c, name: 'Networks', type: 'core' })), settled).issues.join(' '), /at most 2 core/);
  assert.match(checkProjectCompanions(courses, catalogue.map((c) => ({ ...c, name: 'Seminar' })), settled).issues.join(' '), /at most 2 humanities/);
  t.mock.method(ExtraHoursRequest, 'find', (filter) => {
    assert.deepEqual(filter, { student: 'student', term: 'winter', status: { $in: ['Paid', 'Deferred'] } });
    return { select() { return this; }, session() { return this; }, async lean() { return [{ courses }]; } };
  });
  assert.deepEqual(await courseApprovals({ student: 'student', term: 'winter' }, { canReceiveIncrease: true }, null, true), settled);
});

test('60 a Winter or Spring project can be the only item in the schedule', () => {
  for (const season of ['Winter', 'Spring']) {
    const schedule = { courses: [], bachelorProject: { season }, processedAt: new Date() };
    assert.equal(isCompleteDraft(schedule, [], { requireValidation: false }), true);
    assert.equal(selectVisibleSchedule({ role: 'advising_student', studentProfile: { processedSchedule: schedule } }).status, 'processed');
  }
});
