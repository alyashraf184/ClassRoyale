import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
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
      type: 'core', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'],
    });
    const secondCourse = await Course.create({
      code: 'MATH 101', name: 'Introduction to Mathematics', creditHours: 4,
      type: 'core', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'],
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
        status: 'approved', responseNote: 'Approved after review.', decidedBy: coordinator._id,
        decidedByName: coordinator.fullName, decidedAt: new Date('2026-01-16T10:00:00.000Z'),
        createdAt: new Date('2026-01-14T10:00:00.000Z'),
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
    async function list(auth, search = '', filters = {}) {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      for (const [key, values] of Object.entries(filters)) {
        for (const value of [values].flat()) params.append(key, value);
      }
      const queryString = params.toString();
      const query = queryString ? `?${queryString}` : '';
      const response = await fetch(`${base}/api/mandatory-course-removal-requests${query}`, {
        headers: auth ? { Cookie: auth } : {},
      });
      return { status: response.status, body: await response.json() };
    }
    async function details(auth, id) {
      const response = await fetch(`${base}/api/mandatory-course-removal-requests/${id}`, {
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
    assert.deepEqual(response.body.advisors.map((item) => item.fullName), ['List Advisor', 'Second Advisor']);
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
    await t.test('requirement 67: Advisor, status and inclusive submission-date filters combine', async () => {
      const auth = await cookieFor(coordinator);
      const advisorOnly = await list(auth, '', { advisorId: String(advisor._id) });
      assert.deepEqual(advisorOnly.body.requests.map((request) => request.status), ['pending']);
      const statusOnly = await list(auth, '', { status: 'approved' });
      assert.deepEqual(statusOnly.body.requests.map((request) => request.status), ['approved']);
      const bothAdvisors = [String(advisor._id), String(secondAdvisor._id)];
      const bothStatuses = ['pending', 'approved'];
      const multi = await list(auth, '', { advisorId: bothAdvisors, status: bothStatuses });
      assert.deepEqual(multi.body.requests.map((request) => request.status), bothStatuses);
      const narrowed = await list(auth, '', { advisorId: String(secondAdvisor._id), status: bothStatuses });
      assert.deepEqual(narrowed.body.requests.map((request) => request.status), ['approved']);
      assert.equal((await list(auth, '', { status: ['approved', 'unknown'] })).status, 400);
      const dateOnly = await list(auth, '', { from: '2026-01-15', to: '2026-01-15' });
      assert.deepEqual(dateOnly.body.requests.map((request) => request.status), ['pending']);
      const combined = await list(auth, 'second', {
        advisorId: String(secondAdvisor._id), status: 'approved', from: '2026-01-14', to: '2026-01-14',
      });
      assert.deepEqual(combined.body.requests.map((request) => request.status), ['approved']);
      assert.equal((await list(auth, '', { status: 'unknown' })).status, 400);
      assert.equal((await list(auth, '', { advisorId: 'invalid' })).status, 400);
      assert.equal((await list(auth, '', { from: '2026-02-31' })).status, 400);
      assert.equal((await list(auth, '', { from: '2026-01-15', to: '2026-01-14' })).status, 400);
    });
    await t.test('requirement 68: Coordinators can open minimal details from a request ID', async () => {
      const auth = await cookieFor(coordinator);
      const approvedRequestId = response.body.requests[1].id;
      assert.equal((await details(null, approvedRequestId)).status, 401);
      assert.equal((await details(await cookieFor(advisor), approvedRequestId)).status, 403);
      const result = await details(auth, approvedRequestId);
      assert.equal(result.status, 200);
      assert.deepEqual(result.body.request, {
        id: approvedRequestId,
        student: { fullName: secondStudent.fullName, studentId: '64-00456' },
        course: { code: secondCourse.code, name: secondCourse.name },
        requestedBy: { fullName: secondAdvisor.fullName, email: secondAdvisor.email },
        reasonType: 'completed_hours',
        reason: 'Completed more than 157 credit hours.',
        status: 'approved',
        responseNote: 'Approved after review.',
        decidedByName: coordinator.fullName,
        decidedAt: '2026-01-16T10:00:00.000Z',
        submittedAt: '2026-01-14T10:00:00.000Z',
      });
      assert.equal((await details(auth, 'invalid')).status, 404);
      assert.equal((await details(auth, String(new mongoose.Types.ObjectId()))).status, 404);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
