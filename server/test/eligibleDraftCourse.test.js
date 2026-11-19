import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import { planEligibleAddition } from '../src/services/eligibleDraftCourse.js';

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
