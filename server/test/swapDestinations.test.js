import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Notification from '../src/models/Notification.js';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import { eligibleSwapDestinations } from '../src/services/swapDestinationService.js';
import { createStudentNotification } from '../src/services/studentNotificationService.js';
const slot = (type, day) => ({ type, groupNumber: '1', day, startTime: '09:00', endTime: '10:00', room: 'C1' });
const entry = (code) => ({ lectureGroup: '1', tutorialGroup: '1', labGroup: '1', courseOffering: { term: 'term', isPublished: true, course: { code, name: code }, groups: [slot('Lecture', 'Sunday'), slot('Tutorial', 'Monday'), slot('Lab', 'Tuesday')].map((meeting) => ({ ...meeting, startTime: code === 'A' ? '10:00' : '09:00', endTime: code === 'A' ? '11:00' : '10:00' })) } });
const template = (codes = ['B', 'A']) => ({ _id: 'other', term: 'term', isPublished: true, studyGroup: '2', courses: codes.map(entry) });
const schedule = { processedAt: new Date(), term: 'term', templateId: 'own', courses: [{ courseCode: 'A' }, { courseCode: 'B' }] };
test('requirement 34: exact subjects, same term, published complete destinations', () => {
  const result = eligibleSwapDestinations(schedule, [template()]);
  assert.equal(result.length, 1); assert.equal(result[0].courses[0].lab.room, 'C1');
  for (const invalid of [template(['A']), template(['A', 'B', 'C']), template(['A', 'C']), template(['A', 'A']), { ...template(), term: 'other' }, { ...template(), isPublished: false }, { ...template(), _id: 'own' }]) assert.deepEqual(eligibleSwapDestinations(schedule, [invalid]), []);
  const incomplete = template(); incomplete.courses[0].labGroup = null;
  assert.deepEqual(eligibleSwapDestinations(schedule, [incomplete]), []);
  const deleted = template(); deleted.courses[0].courseOffering = null;
  assert.deepEqual(eligibleSwapDestinations(schedule, [deleted]), []);
  const unpublished = template(); unpublished.courses[0].courseOffering.isPublished = false;
  assert.deepEqual(eligibleSwapDestinations(schedule, [unpublished]), []);
  assert.deepEqual(eligibleSwapDestinations({ ...schedule, processedAt: null }, [template()]), []);
});

test('swap events create one persisted notification per event', async () => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  await connectToTestDatabase(databaseName);
  try {
    await Promise.all([User.init(), Notification.init()]);
    const student = await User.create({
      fullName: 'Swap Student',
      email: `swap.${databaseName}@student.guc.edu.eg`,
      passwordHash: 'private',
      role: 'normal_student',
    });
    const input = {
      userId: student._id,
      title: 'Schedule swap request opened',
      message: 'Your request was submitted.',
      eventKey: `swap-request:${new mongoose.Types.ObjectId()}:open`,
    };
    const first = await createStudentNotification(input);
    const second = await createStudentNotification(input);
    assert.equal(String(first._id), String(second._id));
    assert.equal(await Notification.countDocuments({ userId: student._id }), 1);
  } finally {
    await dropTestDatabase(databaseName);
  }
});
