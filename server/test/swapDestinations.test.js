import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Notification from '../src/models/Notification.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import CourseOffering from '../src/models/CourseOffering.js';
import StandardScheduleTemplate from '../src/models/StandardScheduleTemplate.js';
import SwapRequest from '../src/models/SwapRequest.js';
import destinationRoutes from '../src/routes/swapDestinationRoutes.js';
import swapRequestRoutes from '../src/routes/swapRequestRoutes.js';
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

test('Group 1 can submit, reload and withdraw requests for Groups 2 and 3', async () => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`;
  await connectToTestDatabase(database);
  let server;
  try {
    const future = new Date(Date.now() + 14 * 86400000);
    const { insertedId: term } = await Term.collection.insertOne({ name: 'Swap test', termStart: future, swapDeadline: future });
    const { insertedId: course } = await Course.collection.insertOne({ code: 'CS101', name: 'Programming' });
    const { insertedId: offering } = await CourseOffering.collection.insertOne({
      term, course, isPublished: true, groups: [slot('Lecture', 'Sunday')],
    });
    const templates = await StandardScheduleTemplate.create(['1', '2', '3'].map((studyGroup) => ({
      term, major: 'CSEN', semester: 1, studyGroup, isPublished: true,
      courses: [{ courseOffering: offering, lectureGroup: '1' }],
    })));
    const [source, ...destinations] = templates;
    const student = await User.create({
      fullName: 'Swap Student', email: 'swap@student.guc.edu.eg', passwordHash: 'unused', role: 'normal_student',
      studentProfile: { processedSchedule: { processedAt: new Date(), term, templateId: source._id,
        groupNumber: '1', courses: [{ courseCode: 'CS101', courseName: 'Programming' }] } },
    });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.session = { userId: student._id }; next(); });
    const path = '/api/student-schedule/me/swap-destinations';
    app.use(path, destinationRoutes);
    app.use('/api/swap-requests', swapRequestRoutes);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const submit = (destination) => fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ destinationTemplateId: destination.id }),
    });
    assert.equal((await submit(source)).status, 400);
    for (const destination of destinations) {
      const response = await submit(destination);
      const { request } = await response.json();
      assert.equal(response.status, 201);
      assert.equal(request.status, 'Open');
      assert.equal(request.destinationTemplate, destination.id);
      const stored = await SwapRequest.findById(request.id).lean();
      assert.equal(String(stored.currentTemplate), source.id);
      assert.deepEqual(stored.courseCodes, ['CS101']);
      const { requests } = await (await fetch(base + '/api/swap-requests/mine')).json();
      const open = requests.find((row) => row.status === 'Open');
      assert.equal(open.currentGroup, '1');
      assert.deepEqual(open.desiredGroups, [{ id: destination.id, groupNumber: destination.studyGroup }]);
      assert.equal((await (await fetch(base + path)).json()).request._id, request.id);
      assert.equal((await submit(destination)).status, 409);
      const withdrawn = await fetch(base + path, { method: 'DELETE' });
      assert.equal(withdrawn.status, 200);
      assert.equal((await withdrawn.json()).request.status, 'Withdrawn');
      assert.equal((await (await fetch(base + path)).json()).request, null);
    }
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await dropTestDatabase(database);
  }
});
