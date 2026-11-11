import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import User from '../src/models/User.js';
import CourseOffering from '../src/models/CourseOffering.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import { assignDraftGroups, assertNoAssignmentOverlaps } from '../src/services/draftAssignmentService.js';

const meeting = (day, startTime = '08:00', endTime = '10:00') => ({ day, startTime, endTime, room: 'H1' });
test('assignment overlap checks repeated meetings, same-course types and adjacent boundaries', () => {
  const lecture = { groupNumber: '1', meetings: [meeting('Sunday'), meeting('Tuesday')] };
  const lab = { groupNumber: '1', ...meeting('Tuesday', '09:00', '11:00') };
  assert.throws(() => assertNoAssignmentOverlaps([{ lecture, lab }]), /overlap/);
  assert.throws(() => assertNoAssignmentOverlaps([{ lecture }, { lab }]), /overlap/);
  assert.doesNotThrow(() => assertNoAssignmentOverlaps([{ lecture, lab: { ...lab, startTime: '10:00' } }]));
});

test('atomic assignments: final seat race, rollback, stale revision and seat release', async () => {
  const database = 'bt_' + randomUUID().replaceAll('-', '');
  try {
    await connectToTestDatabase(database);
    const id = () => new mongoose.Types.ObjectId();
    const term = id(), course = id(), offeringId = id();
    const groups = ['Sunday', 'Monday', 'Tuesday'].map((day, index) => ({ _id: id(), type: index === 2 ? 'Lab' : 'Lecture',
      groupNumber: String(index + 1), ...meeting(day), maxCapacity: 1, assignedCount: index === 2 ? 1 : 0 }));
    await CourseOffering.collection.insertOne({ _id: offeringId, term, course, isPublished: true, lectureSlots: 1, tutorialSlots: 0, labSlots: 1, groups });
    const students = await User.create([1, 2].map((n) => ({ fullName: `Student ${n}`, email: `assignment${n}@guc.edu.eg`, passwordHash: 'unused', role: 'advising_student' })));
    const drafts = await ScheduleDraft.create(students.map((student) => ({ student: student._id, term,
      courses: [{ course, courseCode: 'TEST 101', courseName: 'Assignment test', creditHours: 4 }] })));
    const body = (draft, lectureGroup, labGroup = '') => ({ revision: draft.updatedAt.toISOString(), courses: [{ course: String(course), lectureGroup, labGroup }] });
    const outcomes = await Promise.allSettled(drafts.map((draft, i) => assignDraftGroups(students[i]._id, body(draft, '1'), String(course))));
    assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 1);
    const winner = outcomes.findIndex((r) => r.status === 'fulfilled');
    const loser = 1 - winner;
    assert.equal(outcomes[loser].reason.status, 409);
    assert.equal((await CourseOffering.findById(offeringId)).groups[0].assignedCount, 1);
    assert.equal((await ScheduleDraft.findById(drafts[loser]._id)).courses[0].lecture?.groupNumber, undefined);
    const current = await ScheduleDraft.findById(drafts[winner]._id);
    // Acquiring lecture 2 must roll back when the lab is full.
    await assert.rejects(assignDraftGroups(students[winner]._id, body(current, '2', '3')), { status: 409 });
    assert.equal((await CourseOffering.findById(offeringId)).groups[1].assignedCount, 0);
    assert.equal((await ScheduleDraft.findById(current._id)).courses[0].lecture.groupNumber, '1');
    await assert.rejects(assignDraftGroups(students[winner]._id, { ...body(current, '2'), revision: 'stale' }), { status: 409 });
    await assignDraftGroups(students[winner]._id, body(current, '2'));
    const updated = await CourseOffering.findById(offeringId);
    assert.equal(updated.groups[0].assignedCount, 0);
    assert.equal(updated.groups[1].assignedCount, 1);
    const latest = await ScheduleDraft.findById(current._id);
    await assignDraftGroups(students[winner]._id, body(latest, '2'));
    assert.equal((await CourseOffering.findById(offeringId)).groups[1].assignedCount, 1);
  } finally { await dropTestDatabase(database); }
});
