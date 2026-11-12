import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import MandatoryCourseRemovalRequest from '../src/models/MandatoryCourseRemovalRequest.js';
import mandatoryCourseRemovalRequestRouter from '../src/routes/mandatoryCourseRemovalRequestRoutes.js';

test('requirement 65: Coordinators can view all mandatory-course removal requests', async () => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), Course.init(), MandatoryCourseRemovalRequest.init()]);
    const createUser = (name, role) => User.create({
      fullName: name,
      email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`,
      passwordHash: 'private',
      role,
    });
    const coordinator = await createUser('List Coordinator', 'coordinator');
    const advisor = await createUser('List Advisor', 'advisor');
    const admin = await createUser('List Admin', 'administrator');
    const course = await Course.create({
      code: 'CSEN 102', name: 'Introduction to Computer Science', creditHours: 6,
      type: 'core', faculty: 'MET', recommendedSemester: 1, offeringSeasons: ['Winter'],
    });
    const student = await createUser('List Student', 'advising_student');
    const submittedAt = new Date('2026-01-15T10:00:00.000Z');
    await MandatoryCourseRemovalRequest.create([
      {
        student: student._id, studentId: '64-00123', studentName: student.fullName,
        course: course._id, courseCode: course.code, courseName: course.name,
        requestedBy: { user: advisor._id, fullName: advisor.fullName, email: advisor.email },
        reasonType: 'first_makeup', reason: 'Eligible for the first makeup exam.',
        status: 'pending', createdAt: submittedAt,
      },
      {
        student: student._id, studentId: '64-00123', studentName: student.fullName,
        course: course._id, courseCode: course.code, courseName: course.name,
        requestedBy: { user: advisor._id, fullName: advisor.fullName, email: advisor.email },
        reasonType: 'completed_hours', reason: 'Completed more than 157 credit hours.',
        status: 'approved', createdAt: new Date(submittedAt.getTime() - 1000),
      },
    ]);

    const app = express();
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (request, response) => { request.session.userId = request.params.id; response.sendStatus(204); });
    app.use('/api/mandatory-course-removal-requests', mandatoryCourseRemovalRequestRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    async function list(auth) {
      const response = await fetch(`${base}/api/mandatory-course-removal-requests`, {
        headers: auth ? { Cookie: auth } : {},
      });
      return { status: response.status, body: await response.json() };
    }

    assert.equal((await list(null)).status, 401);
    assert.equal((await list(await cookieFor(advisor))).status, 403);
    assert.equal((await list(await cookieFor(admin))).status, 403);
    const response = await list(await cookieFor(coordinator));
    assert.equal(response.status, 200);
    assert.equal(response.body.requests.length, 2);
    assert.deepEqual(response.body.requests.map((request) => request.status), ['pending', 'approved']);
    const first = response.body.requests[0];
    assert.deepEqual(first, {
      id: first.id,
      studentId: '64-00123',
      studentName: student.fullName,
      courseCode: course.code,
      courseName: course.name,
      requestedBy: { fullName: advisor.fullName },
      reasonType: 'first_makeup',
      status: 'pending',
      submittedAt: submittedAt.toISOString(),
    });
    assert.equal(Object.prototype.hasOwnProperty.call(first, 'reason'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(first.requestedBy, 'email'), false);
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
