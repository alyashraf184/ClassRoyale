import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSchedules, snapshotSchedule } from '../../client/src/comparison/scheduleComparison.js';

const meeting = (day = 'Sunday', startTime = '08:15', endTime = '09:45', room = 'H1') => ({ day, startTime, endTime, room });
const slot = (groupNumber = '1', meetings = [meeting()]) => ({ groupNumber, meetings });
const course = (extra = {}) => ({ course: 'course-1', courseCode: 'CSEN 501', courseName: 'Databases', creditHours: 6, lecture: slot(), ...extra });
const schedule = (courses = [course()], extra = {}) => ({ courses, ...extra });

test('identical snapshots, copied objects and reordered courses/meetings produce no changes', () => {
  const first = course({ lecture: slot('1', [meeting(), meeting('Tuesday')]) });
  const second = course({ courseCode: 'CSEN 502', course: 'course-2', tutorial: slot() });
  const before = schedule([first, second]);
  const after = schedule([second, { ...first, lecture: slot('1', [...first.lecture.meetings].reverse()) }]);
  assert.deepEqual(compareSchedules(before, after).changes, []);
  assert.deepEqual(compareSchedules(snapshotSchedule(before), before).changes, []);
});

test('captures all recurring sessions and detects moved times, room changes and group-only changes', () => {
  const before = schedule();
  const moved = compareSchedules(before, schedule([course({ lecture: slot('2', [meeting('Tuesday'), meeting('Thursday')]) })]));
  assert.equal(moved.changes.length, 1); assert.equal(moved.changes[0].kind, 'moved');
  assert.match(moved.changes[0].afterText, /Tuesday/); assert.match(moved.changes[0].afterText, /Thursday/);
  assert.equal(moved.highlights['CSEN 501:lecture'], 'moved');
  const room = compareSchedules(before, schedule([course({ lecture: slot('1', [meeting('Sunday', '08:15', '09:45', 'H2')]) })]));
  assert.equal(room.changes[0].kind, 'changed'); assert.match(room.changes[0].afterText, /H2/);
  assert.equal(compareSchedules(before, schedule([course({ lecture: slot('2') })])).changes[0].kind, 'changed');
});

test('course additions/removals and component assignment/removal are explicit', () => {
  const added = compareSchedules(schedule([]), schedule());
  assert.deepEqual(added.changes.map((change) => [change.type, change.kind]), [['course', 'added'], ['lecture', 'added']]);
  assert.equal(added.afterMetrics.courseCredits, 6);
  const removed = compareSchedules(schedule(), schedule([]));
  assert.deepEqual(removed.changes.map((change) => change.kind), ['removed', 'removed']);
  const component = compareSchedules(schedule(), schedule([course({ lecture: null, lab: slot('3') })]));
  assert.deepEqual(component.changes.map((change) => [change.type, change.kind]), [['lecture', 'removed'], ['lab', 'added']]);
});

test('credits and bachelor project changes are included without inventing project credits', () => {
  const comparison = compareSchedules(schedule(), schedule([course({ creditHours: 4 })], { bachelorProject: { season: 'Spring' } }));
  assert.equal(comparison.beforeMetrics.courseCredits, 6); assert.equal(comparison.afterMetrics.courseCredits, 4);
  assert.equal(comparison.changes.find((change) => change.type === 'credits').kind, 'changed');
  assert.equal(comparison.changes.find((change) => change.type === 'project').afterText, 'Spring');
  const changed = compareSchedules(schedule([], { bachelorProject: { season: 'Winter' } }), schedule([], { bachelorProject: { season: 'Spring' } }));
  assert.equal(changed.changes[0].kind, 'changed');
});

test('gap minutes merge overlapping/nested sessions and do not count time between different days', () => {
  const input = schedule([course({ lecture: slot('1', [meeting('Sunday', '08:00', '12:00'), meeting('Sunday', '09:00', '10:00'), meeting('Sunday', '13:00', '14:00'), meeting('Monday')]) })]);
  const { beforeMetrics } = compareSchedules(input, input);
  assert.equal(beforeMetrics.gapMinutes, 60); assert.equal(beforeMetrics.campusDays, 2);
  const adjacent = schedule([course({ lecture: slot('1', [meeting('Sunday', '08:00', '10:00'), meeting('Sunday', '10:00', '11:00')]) })]);
  assert.equal(compareSchedules(adjacent, adjacent).beforeMetrics.gapMinutes, 0);
});

test('legacy single meetings compare with recurring form and missing credits remain unknown', () => {
  const legacy = schedule([course({ creditHours: undefined, lecture: { groupNumber: '1', ...meeting() } })]);
  assert.equal(compareSchedules(legacy, schedule([course({ creditHours: undefined })])).changes.length, 0);
  assert.equal(compareSchedules(legacy, legacy).beforeMetrics.courseCredits, null);
  const invalid = schedule([course({ lecture: slot('1', [meeting('Sunday', 'bad', '09:45')]) })]);
  assert.equal(compareSchedules(invalid, invalid).beforeMetrics.gapMinutes, null);
});

test('baseline is an independent memory snapshot and comparison does not mutate source schedules', () => {
  const source = schedule();
  const baseline = snapshotSchedule(source);
  const original = JSON.stringify(baseline);
  source.courses[0].lecture.meetings[0].room = 'NEW';
  assert.equal(JSON.stringify(baseline), original);
  const changedSource = JSON.stringify(source);
  assert.equal(compareSchedules(baseline, source).changes.length, 1);
  assert.equal(JSON.stringify(source), changedSource);
  assert.equal(JSON.stringify(baseline), original);
});
