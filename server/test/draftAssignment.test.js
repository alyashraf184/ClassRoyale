import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { connectToTestDatabase } from './mongoTestDatabase.js';
import User from '../src/models/User.js';
import CourseOffering from '../src/models/CourseOffering.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import { assignDraftGroups, assertNoAssignmentOverlaps } from '../src/services/draftAssignmentService.js';

const meeting = (day, startTime = '08:00', endTime = '10:00') => ({ day, startTime, endTime, room: 'H1' });
test('assignment overlap checks repeated meetings, same-course types and adjacent boundaries', () => {
  const lecture = { groupNumber: '1', meetings: [meeting('Sunday'), meeting('Tuesday')] };
  const lab = { groupNumber: '1', ...meeting('Tuesday', '09:00', '11:00') };
  assert.throws(() => assertNoAssignmentOverlaps([{ lecture, lab }]), /overlap/);
  assert.throws(() => assertNoAssignmentOverlaps([
    { courseCode: 'CS 101', lecture },
    { courseCode: 'CS 102', lab },
  ]), /CS 101 lecture group 1.*CS 102 lab group 1/);
  assert.doesNotThrow(() => assertNoAssignmentOverlaps([{ lecture, lab: { ...lab, startTime: '10:00' } }]));
  assert.doesNotThrow(() => assertNoAssignmentOverlaps([{ lecture, tutorial: meeting('Sunday', '09:00', '11:00') }]));

  const existingConflicts = [
    { courseCode: 'MATH 501', tutorial: { groupNumber: '2', ...meeting('Monday', '08:15', '09:45') } },
    { courseCode: 'CSEN 503', lecture: { groupNumber: '3', ...meeting('Monday', '08:15', '09:45') } },
  ];
  assert.doesNotThrow(() => assertNoAssignmentOverlaps(existingConflicts, existingConflicts));
  assert.throws(() => assertNoAssignmentOverlaps([
    ...existingConflicts,
    { courseCode: 'ELCT 101', lecture: { groupNumber: '1', ...meeting('Monday', '09:00', '10:00') } },
  ], existingConflicts), /MATH 501 tutorial group 2.*ELCT 101 lecture group 1/);
});

test('individual slot changes reject unsupported types and empty groups before accessing the database', async () => {
  const student = new mongoose.Types.ObjectId().toString();
  const course = new mongoose.Types.ObjectId().toString();
  await assert.rejects(assignDraftGroups(student, { groupNumber: '1' }, course, { type: 'exam' }), { status: 400 });
  for (const groupNumber of ['', ' ', null, 1, {}]) {
    await assert.rejects(assignDraftGroups(student, { groupNumber }, course, { type: 'lecture' }), { status: 400 });
  }
});

test('atomic assignments: final seat race, rollback, stale revision and seat release', async () => {
  const database = 'bt_' + randomUUID().replaceAll('-', '');
  try {
    await connectToTestDatabase(database);
    const id = () => new mongoose.Types.ObjectId();
    const term = id(), course = id(), offeringId = id();
    const groups = ['Sunday', 'Monday', 'Tuesday'].map((day, index) => ({ type: index === 2 ? 'Lab' : 'Lecture',
      groupNumber: String(index + 1), ...meeting(day), maxCapacity: 1, assignedCount: index === 2 ? 1 : 0 }));
    await CourseOffering.collection.insertOne({ _id: offeringId, term, course, isPublished: true, lectureSlots: 1, tutorialSlots: 0, labSlots: 1, groups });
    assert.ok((await CourseOffering.collection.findOne({ _id: offeringId })).groups.every((group) => !group._id));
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

    // Requirements 77–78: each slot can change or be removed independently.
    const slotCourse = id(), slotOffering = id();
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    const slotGroups = ['Lecture', 'Tutorial', 'Lab'].flatMap((type, i) => ['A', 'B'].map((groupNumber, j) => ({
      type, groupNumber, ...meeting(days[i * 2 + j]), maxCapacity: 1, assignedCount: 0,
    })));
    await CourseOffering.collection.insertOne({ _id: slotOffering, term, course: slotCourse, isPublished: true,
      lectureSlots: 1, tutorialSlots: 1, labSlots: 1, groups: slotGroups });
    await ScheduleDraft.updateOne({ _id: drafts[loser]._id }, { $push: { courses: {
      course: slotCourse, courseCode: 'TEST 102', courseName: 'Independent slots', creditHours: 6,
    } } });
    const read = () => ScheduleDraft.findById(drafts[loser]._id);
    const updateSlot = async (type, groupNumber, remove = false, revision) => assignDraftGroups(students[loser]._id,
      { revision: revision ?? (await read()).updatedAt.toISOString(), groupNumber }, String(slotCourse), { type, remove });
    for (const type of ['lecture', 'tutorial', 'lab']) await updateSlot(type, 'A');
    await assert.rejects(updateSlot('unknown', 'B'), { status: 400 });
    await assert.rejects(updateSlot('lab', ''), { status: 400 });
    for (const [index, type] of ['lecture', 'tutorial', 'lab'].entries()) {
      const before = await read();
      await ScheduleDraft.updateOne({ _id: before._id }, { $set: { readyForStudentReviewAt: new Date(), validatedAt: new Date() } });
      const ready = await read();
      await updateSlot(type, 'B');
      let after = await read();
      assert.equal(after.readyForStudentReviewAt, null);
      assert.equal(after.validatedAt, null);
      assert.equal(after.courses[1][type].groupNumber, 'B');
      for (const other of ['lecture', 'tutorial', 'lab'].filter((t) => t !== type)) {
        assert.deepEqual(after.courses[1][other].toObject(), before.courses[1][other].toObject());
      }
      assert.deepEqual(after.courses[0].toObject(), before.courses[0].toObject());
      let offering = await CourseOffering.findById(slotOffering);
      assert.equal(offering.groups[index * 2].assignedCount, 0);
      assert.equal(offering.groups[index * 2 + 1].assignedCount, 1);
      await assert.rejects(updateSlot(type, undefined, true, ready.updatedAt.toISOString()), { status: 409 });
      await updateSlot(type, undefined, true);
      after = await read();
      assert.equal(after.courses[1][type]?.groupNumber, undefined);
      offering = await CourseOffering.findById(slotOffering);
      assert.equal(offering.groups[index * 2 + 1].assignedCount, 0);
      await updateSlot(type, undefined, true);
      assert.equal((await CourseOffering.findById(slotOffering)).groups[index * 2 + 1].assignedCount, 0);
      // Restore before testing the next type's independent mutation.
      await updateSlot(type, 'A');
    }
  } finally {
    if (mongoose.connection.readyState === 1) {
      for (const collection of await mongoose.connection.db.collections()) {
        await collection.deleteMany({});
      }
      await mongoose.disconnect();
    }
  }
});
