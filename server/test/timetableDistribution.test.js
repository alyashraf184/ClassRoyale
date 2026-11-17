import test from 'node:test';
import assert from 'node:assert/strict';
import CourseOffering from '../src/models/CourseOffering.js';
import { assertScheduleHasNoClashes, distributeOfferingGroups, slotsOverlap, groupKey, TEACHING_DAYS } from '../src/services/timetableDistribution.js';

function offering(index, extra = {}) {
  return { _id: `offering-${index}`, term: 'term', eligibleMajors: ['CSEN', 'DMET'], eligibleSemesters: [1],
    instructors: [`teacher-${index}`], groups: ['Lecture', 'Tutorial'].map((type) => ({ type, groupNumber: '1',
      room: `room-${index}`, maxCapacity: 35, assignedCount: index, day: 'Sunday', startTime: '08:00', endTime: '10:00' })), ...extra };
}

test('distributes a cohort across weekdays and several time blocks without clashes', () => {
  const input = Array.from({ length: 5 }, (_, index) => offering(index));
  const before = structuredClone(input);
  const plans = distributeOfferingGroups(input);
  const groups = plans.flatMap((plan) => plan.groups);
  assert.equal(new Set(groups.map((group) => group.day)).size, 5);
  assert.ok(new Set(groups.map((group) => group.startTime)).size > 1);
  assert.ok(groups.every((group) => TEACHING_DAYS.includes(group.day) && group.endTime <= '17:15'));
  for (const [index, group] of groups.entries()) {
    assert.ok(!groups.slice(index + 1).some((other) => slotsOverlap(group, other)));
  }
  assert.deepEqual(input, before);
  assert.deepEqual(distributeOfferingGroups(input), plans);
  plans.forEach((plan, index) => plan.groups.forEach((group, groupIndex) => {
    for (const field of ['type', 'groupNumber', 'room', 'assignedCount', 'maxCapacity']) {
      assert.equal(group[field], input[index].groups[groupIndex][field]);
    }
  }));
});

test('different cohorts and group numbers cannot double book a room or instructor', () => {
  const input = Array.from({ length: 6 }, (_, index) => offering(index, {
    eligibleMajors: [index % 2 ? 'CSEN' : 'DMET'], eligibleSemesters: [index + 1],
    instructors: ['shared-teacher'], groups: [{ ...offering(index).groups[0], groupNumber: String(index), room: 'shared-room' }],
  }));
  const groups = distributeOfferingGroups(input).flatMap((plan) => plan.groups);
  assert.equal(new Set(groups.map((group) => `${group.day}|${group.startTime}`)).size, groups.length);
});

test('actual mixed group selections remain clash free and separate terms can reuse resources', () => {
  const a = offering(1, { eligibleSemesters: [1] });
  const b = offering(2, { eligibleSemesters: [7] });
  const selection = [groupKey(a._id, a.groups[0]), groupKey(b._id, b.groups[1])];
  const [first, second] = distributeOfferingGroups([a, b], [selection]);
  assert.ok(!slotsOverlap(first.groups[0], second.groups[1]));
  const clones = Array.from({ length: 25 }, (_, index) => offering(index, {
    term: `term-${index}`, instructors: ['teacher'], groups: [{ ...a.groups[0], room: 'room' }],
  }));
  assert.equal(distributeOfferingGroups(clones).length, 25);
});

test('fails before writing when available teaching blocks cannot hold a shared resource', () => {
  const input = Array.from({ length: 21 }, (_, index) => offering(index, {
    instructors: ['teacher'], groups: [offering(index).groups[0]],
  }));
  assert.throws(() => distributeOfferingGroups(input), /Cannot fit|Unable to distribute/);
});

test('repeated distribution emits the exact weekly count and checks clashes across every meeting', () => {
  const input = Array.from({ length: 3 }, (_, index) => offering(index, { lectureSlots: 2, tutorialSlots: 1, labSlots: 0 }));
  const plans = distributeOfferingGroups(input, [], { repeated: true });
  const meetings = plans.flatMap((plan) => plan.groups.flatMap((g) => {
    assert.equal(g.meetings.length, g.type === 'Lecture' ? 2 : 1);
    return g.meetings;
  }));
  assert.equal(meetings.length, 9);
  for (const [index, meeting] of meetings.entries()) assert.ok(!meetings.slice(index + 1).some((other) => slotsOverlap(meeting, other)));
  assert.throws(() => assertScheduleHasNoClashes([{ courseCode: 'A', lecture: { groupNumber: '1', meetings: [meetings[0], meetings[1]] },
    tutorial: { groupNumber: '1', meetings: [meetings[1]] } }]), /Timetable clash/);
});

test('template clash validation catches overlap across courses and within a course', () => {
  const lecture = { day: 'Sunday', startTime: '08:00', endTime: '10:00' };
  const tutorial = { day: 'Sunday', startTime: '09:00', endTime: '11:00' };
  assert.throws(() => assertScheduleHasNoClashes([{ courseCode: 'CS1', lecture, tutorial }]), /Timetable clash/);
  assert.throws(() => assertScheduleHasNoClashes([{ courseCode: 'CS1', lecture }, { courseCode: 'CS2', tutorial }]), /CS1 lecture and CS2 tutorial/);
  assert.doesNotThrow(() => assertScheduleHasNoClashes([{ courseCode: 'CS1', lecture, tutorial: { ...tutorial, startTime: '10:00' } }]));
  const doc = new CourseOffering({ groups: [{ ...lecture, type: 'Lecture', groupNumber: '1', room: 'H1', maxCapacity: 35 },
    { ...tutorial, type: 'Tutorial', groupNumber: '1', room: 'H2', maxCapacity: 35 }] });
  assert.throws(() => assertScheduleHasNoClashes([{ courseCode: 'CS1', lecture: doc.groups[0], tutorial: doc.groups[1] }]), /Timetable clash/);
});
