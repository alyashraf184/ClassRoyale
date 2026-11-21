import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import { releaseCourseSeats } from '../src/services/releaseCourseSeats.js';
import CourseOffering from '../src/models/CourseOffering.js';
import { planEligibleAddition, removableDraftCourses } from '../src/services/eligibleDraftCourse.js';

test('71 appends the eligible offering once and preserves the draft on invalid edits', () => {
  const course = { _id: new mongoose.Types.ObjectId(), code: 'CSEN 501', name: 'Theory of Computation', creditHours: 6 };
  const offering = { lectureSlots: 1, tutorialSlots: 2, labSlots: 0 };
  const draft = new ScheduleDraft({ student: new mongoose.Types.ObjectId(), term: new mongoose.Types.ObjectId(),
    updatedAt: new Date(), mandatoryCourseSelectionCompleted: true });
  const revision = draft.updatedAt.toISOString();
  const plan = () => planEligibleAddition(draft, revision, course, offering, 6, {});
  const next = plan();
  assert.equal(next[0].courseCode, course.code);
  assert.deepEqual(next[0].requiredSlotTypes, ['lecture', 'tutorial']);
  assert.equal(draft.courses.length, 0);
  assert.throws(() => planEligibleAddition(draft, 'old', course, offering, 6, {}), { status: 409 });
  assert.throws(() => planEligibleAddition(draft, revision, course, offering, 4, {}), /allowance/);
  draft.courses = next;
  assert.throws(plan, /already/);
  draft.courses = [];
  draft.requiredCourses = [course._id];
  assert.throws(plan, /required/);
  draft.mandatoryCourseSelectionCompleted = false;
  assert.throws(plan, /mandatory-course selection/);
});

test('72 an unpublished selection remains removable, and mandatory or required selections stay protected', async (t) => {
  const draft = { requiredCourses: ['required'], courses: [
    { course: 'chosen', courseCode: 'CS 301' }, { course: 'required', courseCode: 'CS 302' }, { course: 'failed', courseCode: 'CS 303' },
  ] };
  assert.deepEqual(removableDraftCourses(draft, [{ courseCode: 'CS 303' }]), [draft.courses[0]]);
  const slot = { groupNumber: 'L1', room: 'C1', day: 'Sunday', startTime: '08:00', endTime: '10:00' };
  const group = { ...slot, type: 'Lecture' };
  t.mock.method(CourseOffering, 'find', (filter) => {
    assert.deepEqual(filter, { term: 'winter', course: 'chosen' });
    return { select() { return this; }, session() { return this; }, async lean() {
      return [{ _id: 'old', groups: [{ ...group, _id: 'other', room: 'C2' }] }, { _id: 'right', groups: [group] }];
    } };
  });
  const update = t.mock.method(CourseOffering, 'updateOne', async (filter, change) => {
    assert.equal(filter._id, 'right');
    assert.equal(filter['groups.0.type'], 'Lecture');
    assert.equal(filter['groups.0.groupNumber'], 'L1');
    assert.deepEqual(filter['groups.0.assignedCount'], { $gt: 0 });
    assert.deepEqual(change, { $inc: { 'groups.0.assignedCount': -1 } });
    return { matchedCount: 1 };
  });
  await releaseCourseSeats('winter', { ...draft.courses[0], lecture: slot }, null);
  assert.equal(update.mock.callCount(), 1);
});
