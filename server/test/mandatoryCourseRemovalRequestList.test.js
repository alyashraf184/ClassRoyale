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

test('requirements 65–66: Coordinator removal-request list and search', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), Course.init(), MandatoryCourseRemovalRequest.init()]);
    const createUser = (name, role, extra = {}) => User.create({
      fullName: name,
      email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`,
      passwordHash: 'private',
      role,
      ...extra,
    });
    const coordinator = await createUser('List Coordinator', 'coordinator');
    const advisor = await createUser('List Advisor', 'advisor');
    const secondAdvisor = await createUser('Second Advisor', 'advisor');
    const admin = await createUser('List Admin', 'administrator');
    const course = await Course.create({
      code: 'CSEN 102', name: 'Introduction to Computer Science', creditHours: 6,
      type: 'core', faculty: 'MET', recommendedSemester: 1, offeringSeasons: ['Winter'],
    });
    const secondCourse = await Course.create({
      code: 'MATH 101', name: 'Introduction to Mathematics', creditHours: 4,
      type: 'core', faculty: 'MET', recommendedSemester: 1, offeringSeasons: ['Winter'],
    });
    const student = await createUser('List Student', 'advising_student', { studentProfile: { studentId: '64-00123' } });
    const secondStudent = await createUser('Second List Student', 'advising_student', { studentProfile: { studentId: '64-00456' } });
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
        student: secondStudent._id, studentId: '64-00456', studentName: secondStudent.fullName,
        course: secondCourse._id, courseCode: secondCourse.code, courseName: secondCourse.name,
        requestedBy: { user: secondAdvisor._id, fullName: secondAdvisor.fullName, email: secondAdvisor.email },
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
    async function list(auth, search = '') {
      const query = search ? `?${new URLSearchParams({ search })}` : '';
      const response = await fetch(`${base}/api/mandatory-course-removal-requests${query}`, {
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

    await t.test('requirement 66: search matches student ID, course code, Advisor name or email literally', async () => {
      const searches = [
        ['64-00123', 1],
        ['csen 102', 1],
        ['list advisor', 1],
        [secondAdvisor.email, 1],
        ['CSEN.*', 0],
      ];
      for (const [term, expectedCount] of searches) {
        const result = await list(await cookieFor(coordinator), term);
        assert.equal(result.status, 200);
        assert.equal(result.body.requests.length, expectedCount, `search term: ${term}`);
      }
      assert.equal((await list(await cookieFor(coordinator), 'x'.repeat(255))).status, 400);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
