import test from 'node:test';
import assert from 'node:assert/strict';
import { clonePlan, emptyPlan, addSandboxCourse, chooseSandboxGroup, inspectSandbox } from '../../client/src/sandbox/sandboxSimulation.js';

const meeting = (day = 'Sunday', startTime = '08:15', endTime = '09:45', room = 'H1') => ({ day, startTime, endTime, room });
const group = (type = 'Lecture', number = '1', meetings = [meeting()], remainingCapacity = 5) => ({ type, groupNumber: number, meetings, remainingCapacity });
const offer = (course = 'c1', extra = {}) => ({ id: `o-${course}`, course, courseCode: course.toUpperCase(), courseName: course, creditHours: 6,
  requiredTypes: ['lecture'], meetingCounts: { lecture: 1, tutorial: 0, lab: 0 }, groups: [group()], ...extra });
const assigned = (offering) => chooseSandboxGroup(addSandboxCourse(emptyPlan(), offering), offering.course, 'lecture', offering.groups[0]);

test('Plan A, Plan B and baseline use independent copies including recurring sessions and project', () => {
  const baseline = { ...assigned(offer()), bachelorProject: { season: 'Winter' } };
  const a = clonePlan(baseline), b = clonePlan(baseline);
  a.courses[0].lecture.meetings[0].room = 'CHANGED'; a.bachelorProject.season = 'Spring';
  assert.equal(b.courses[0].lecture.meetings[0].room, 'H1'); assert.equal(baseline.bachelorProject.season, 'Winter');
  assert.equal(b.bachelorProject.season, 'Winter');
});
test('adding, duplicate prevention, clearing and selecting groups never mutate input', () => {
  const source = emptyPlan(), offering = offer();
  const added = addSandboxCourse(source, offering);
  assert.equal(source.courses.length, 0); assert.equal(addSandboxCourse(added, offering).courses.length, 1);
  const selected = chooseSandboxGroup(added, offering.course, 'lecture', offering.groups[0]);
  assert.equal(added.courses[0].lecture, null); selected.courses[0].lecture.meetings[0].room = 'CHANGED';
  assert.equal(offering.groups[0].meetings[0].room, 'H1');
  assert.equal(chooseSandboxGroup(selected, 'c1', 'lecture', undefined).courses[0].lecture, null);
  assert.deepEqual(chooseSandboxGroup(added, 'c1', '__proto__', offering.groups[0]), added);
  assert.deepEqual(emptyPlan(), { courses: [], bachelorProject: null });
});
test('all required components are checked, including recurring meeting counts and stale groups', () => {
  const offering = offer('c1', { requiredTypes: ['lecture', 'lab'], meetingCounts: { lecture: 2, lab: 1 }, groups: [group('Lecture', '1', [meeting(), meeting('Tuesday')])] });
  const plan = assigned(offering); plan.courses[0].lecture.meetings.pop();
  const checks = inspectSandbox(plan, [offering]);
  assert.ok(checks.issues.some((issue) => issue.kind === 'missing' && issue.message.includes('lab')));
  assert.ok(checks.issues.some((issue) => issue.kind === 'changed'));
  plan.courses[0].lecture.groupNumber = 'deleted';
  assert.ok(inspectSandbox(plan, [offering]).issues.some((issue) => issue.kind === 'unavailable'));
});
test('clashes include every recurring meeting, with adjacent sessions allowed', () => {
  const a = offer('c1', { meetingCounts: { lecture: 2 }, groups: [group('Lecture', '1', [meeting(), meeting('Tuesday')])] });
  const b = offer('c2', { groups: [group('Lecture', '2', [meeting('Tuesday', '09:00', '10:00')])] });
  let plan = addSandboxCourse(assigned(a), b); plan = chooseSandboxGroup(plan, 'c2', 'lecture', b.groups[0]);
  assert.equal(inspectSandbox(plan, [a, b]).issues.filter((issue) => issue.kind === 'clash').length, 1);
  const adjacent = group('Lecture', '2', [meeting('Tuesday', '09:45', '10:30')]); b.groups = [adjacent];
  plan = chooseSandboxGroup(plan, 'c2', 'lecture', adjacent);
  assert.equal(inspectSandbox(plan, [a, b]).issues.filter((issue) => issue.kind === 'clash').length, 0);
});
test('full groups can be simulated with warnings; existing assigned groups are distinguished', () => {
  const offering = offer('c1', { groups: [group('Lecture', '1', [meeting()], 0)] }), plan = assigned(offering);
  assert.ok(inspectSandbox(plan, [offering]).issues.some((issue) => issue.kind === 'capacity'));
  assert.equal(inspectSandbox(plan, [offering], {}, clonePlan(plan)).issues.some((issue) => issue.kind === 'capacity'), false);
  offering.groups[0].remainingCapacity = null;
  assert.match(inspectSandbox(plan, [offering]).issues.find((issue) => issue.kind === 'capacity').message, /unknown/);
});
test('credit checks use only settled extra hours for selected courses and cap each approval', () => {
  const offering = offer(), plan = assigned(offering);
  assert.ok(inspectSandbox(plan, [offering], { allowed: 5, approvedByCourse: { other: 10 } }).issues.some((issue) => issue.kind === 'credits'));
  const result = inspectSandbox(plan, [offering], { allowed: 0, approvedByCourse: { c1: 100 } });
  assert.equal(result.extra, 6); assert.equal(result.issues.length, 0);
  assert.equal(inspectSandbox(plan, [offering], { allowed: null }).allowed, null);
});
test('campus days and gaps merge overlaps without counting overnight gaps', () => {
  const a = offer(), b = offer('c2', { groups: [group('Lecture', '2', [meeting('Sunday', '11:45', '13:15')])] });
  const plan = chooseSandboxGroup(addSandboxCourse(assigned(a), b), 'c2', 'lecture', b.groups[0]);
  const { metrics } = inspectSandbox(plan, [a, b]);
  assert.equal(metrics.campusDays, 1); assert.equal(metrics.gapMinutes, 120); assert.equal(metrics.courseCredits, 12);
});
test('missing offering, invalid times, duplicate courses and unknown credits are explicit', () => {
  const offering = offer(), plan = assigned(offering);
  plan.courses[0].creditHours = null; plan.courses[0].lecture.meetings[0].startTime = '25:00';
  plan.courses.push(clonePlan(plan).courses[0]);
  const result = inspectSandbox(plan, []);
  assert.equal(result.metrics.courseCredits, null); assert.equal(result.metrics.gapMinutes, null);
  for (const kind of ['unavailable', 'invalid', 'duplicate']) assert.ok(result.issues.some((issue) => issue.kind === kind));
});
test('empty and project-only plans do not invent classes, credits or project approval', () => {
  assert.equal(inspectSandbox(emptyPlan()).metrics.campusDays, 0);
  const result = inspectSandbox({ courses: [], bachelorProject: { season: 'Winter' } });
  assert.equal(result.metrics.courseCredits, 0); assert.equal(result.issues[0].kind, 'project');
});
