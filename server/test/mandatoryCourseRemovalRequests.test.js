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
import Term from '../src/models/Term.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import AdvisingRequest from '../src/models/AdvisingRequest.js';
import MandatoryCourseRemoval from '../src/models/MandatoryCourseRemoval.js';
import MandatoryCourseRemovalRequest from '../src/models/MandatoryCourseRemovalRequest.js';
import mandatoryCandidateRouter from '../src/routes/mandatoryCandidateRoutes.js';
import mandatoryCourseRemovalRequestRouter from '../src/routes/mandatoryCourseRemovalRequestRoutes.js';

test('requirement 64: Advisors submit eligible mandatory-course removal requests for Coordinator review', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([
      User.init(), Course.init(), Term.init(), AdvisorMembership.init(), AcademicRecord.init(),
      ScheduleDraft.init(), AdvisingRequest.init(), MandatoryCourseRemoval.init(), MandatoryCourseRemovalRequest.init(),
    ]);
    const createUser = (name, role, extra = {}) => User.create({
      fullName: name,
      email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`,
      passwordHash: 'private',
      role,
      ...extra,
    });
    const advisor = await createUser('Removal Advisor', 'advisor');
    const inactiveMemberAdvisor = await createUser('Inactive Member Advisor', 'advisor');
    const coordinator = await createUser('Removal Coordinator', 'coordinator');
    const admin = await createUser('Removal Admin', 'administrator');
    const normalStudent = await createUser('Normal Viewer', 'normal_student', { studentProfile: { studentId: '64-99001' } });
    const student = await createUser('Request Student', 'advising_student', { studentProfile: { studentId: '64-99002', major: 'CSEN' } });
    const student156Hours = await createUser('156 Hour Student', 'advising_student', { studentProfile: { studentId: '64-99003' } });
    const student157Hours = await createUser('157 Hour Student', 'advising_student', { studentProfile: { studentId: '64-99005' } });
    const student168Hours = await createUser('168 Hour Student', 'advising_student', { studentProfile: { studentId: '64-99004' } });
    const studentThreeFailures = await createUser('Three Failure Student', 'advising_student', { studentProfile: { studentId: '64-99006' } });
    await AdvisorMembership.create({ advisor: advisor._id, status: 'active' });
    await AdvisorMembership.create({ advisor: inactiveMemberAdvisor._id, status: 'removed' });

    const createCourse = (code, creditHours = 4) => Course.create({
      code, name: `${code} Course`, creditHours, type: 'core', faculty: 'CSEN',
      recommendedSemester: 1, offeringSeasons: ['Winter'],
    });
    const regularFail = await createCourse('CSEN 102');
    const firstMakeupFail = await createCourse('MATH 103');
    const pairedCourse = await createCourse('CSEN 202');
    const unrelatedCourse = await createCourse('PHYS 101');
    const passedCourses = await Promise.all(Array.from({ length: 14 }, (_, index) => (
      createCourse(`HIST ${100 + index}`, 12)
    )));
    const passedElevenHours = await createCourse('HIST 200', 11);
    const passedTwoHours = await createCourse('HIST 201', 2);
    const record = (owner, course, grade, extra = {}) => ({
      student: owner._id,
      course: course._id,
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      status: 'completed',
      grade,
      termName: 'Winter 2025',
      ...extra,
    });
    await AcademicRecord.create([
      record(student, regularFail, 4.7),
      record(student, firstMakeupFail, 4.5, { examPeriod: 'first_makeup' }),
      ...passedCourses.slice(0, 13).map((course) => record(student156Hours, course, 2.0)),
      record(student156Hours, regularFail, 4.7),
      ...passedCourses.slice(0, 12).map((course) => record(student157Hours, course, 2.0)),
      record(student157Hours, passedElevenHours, 2.0),
      record(student157Hours, passedTwoHours, 2.0),
      record(student157Hours, regularFail, 4.7),
      ...passedCourses.map((course) => record(student168Hours, course, 2.0)),
      record(student168Hours, regularFail, 4.7),
      record(studentThreeFailures, regularFail, 4.7),
      record(studentThreeFailures, firstMakeupFail, 4.5, { examPeriod: 'first_makeup' }),
      record(studentThreeFailures, unrelatedCourse, 4.7),
    ]);
    const term = await Term.create({
      name: 'Winter 2026', season: 'Winter', year: 2026,
      termStart: new Date('2025-10-01'), termEnd: new Date('2026-01-31'),
      teachingStart: new Date('2025-10-01'), teachingEnd: new Date('2026-01-01'),
      advisingDeadline: new Date('2025-10-15'), swapDeadline: new Date('2025-10-15'),
    });
    await ScheduleDraft.create({
      student: student._id,
      term: term._id,
      courses: [
        { course: regularFail._id, courseCode: regularFail.code, courseName: regularFail.name, creditHours: regularFail.creditHours },
        { course: pairedCourse._id, courseCode: pairedCourse.code, courseName: pairedCourse.name, creditHours: pairedCourse.creditHours },
      ],
    });

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (request, response) => { request.session.userId = request.params.id; response.sendStatus(204); });
    app.use('/api/mandatory-candidates', mandatoryCandidateRouter);
    app.use('/api/mandatory-course-removal-requests', mandatoryCourseRemovalRequestRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    async function call(method, path, auth, body) {
      const response = await fetch(`${base}/api${path}`, {
        method,
        headers: {
          ...(auth ? { Cookie: auth } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, body: await response.json() };
    }
    const advisorCookie = await cookieFor(advisor);
    const options = (target, auth = advisorCookie) => call('GET', `/mandatory-course-removal-requests/students/${target._id}/options`, auth);

    await t.test('reason eligibility is checked against makeup attempts, completed hours and draft course pairs', async () => {
      const mainOptions = await options(student);
      assert.equal(mainOptions.status, 200);
      assert.deepEqual(Object.keys(mainOptions.body).sort(), ['completedHours', 'courses', 'failedCourseCount']);
      assert.equal(mainOptions.body.failedCourseCount, 2);
      const byCode = new Map(mainOptions.body.courses.map((course) => [course.courseCode, course]));
      assert.equal(byCode.get('CSEN 102').reasons.find((reason) => reason.type === 'first_makeup').available, true);
      assert.equal(byCode.get('CSEN 102').reasons.find((reason) => reason.type === 'restricted_course_pair').available, true);
      assert.equal(byCode.get('MATH 103').reasons.find((reason) => reason.type === 'first_makeup').available, false);
      assert.equal(byCode.get('MATH 103').reasons.find((reason) => reason.type === 'second_makeup').available, true);
      assert.equal(byCode.get('CSEN 102').reasons.find((reason) => reason.type === 'second_makeup').available, false);

      const boundary = await options(student156Hours);
      const boundaryCourse = boundary.body.courses.find((course) => course.courseCode === regularFail.code);
      assert.equal(boundary.body.completedHours, 156);
      assert.equal(boundaryCourse.reasons.find((reason) => reason.type === 'completed_hours').available, false);
      assert.equal(boundaryCourse.reasons.find((reason) => reason.type === 'restricted_course_pair').available, false);
      const exactThreshold = await options(student157Hours);
      assert.equal(exactThreshold.body.completedHours, 157);
      assert.equal(exactThreshold.body.courses[0].reasons.find((reason) => reason.type === 'completed_hours').available, false);
      const aboveBoundary = await options(student168Hours);
      const aboveBoundaryCourse = aboveBoundary.body.courses.find((course) => course.courseCode === regularFail.code);
      assert.equal(aboveBoundary.body.completedHours, 168);
      assert.equal(aboveBoundaryCourse.reasons.find((reason) => reason.type === 'completed_hours').available, true);
      const tooManyFailures = await options(studentThreeFailures);
      assert.equal(tooManyFailures.body.failedCourseCount, 3);
      assert.equal(tooManyFailures.body.courses.find((course) => course.courseCode === firstMakeupFail.code)
        .reasons.find((reason) => reason.type === 'second_makeup').available, false);
    });

    await t.test('request creation stores a reviewable snapshot and pending projection without removing the candidate', async () => {
      const requestBody = { courseId: String(regularFail._id), reasonType: 'first_makeup', reason: 'Student is eligible for a makeup exam.' };
      const response = await call('POST', `/mandatory-course-removal-requests/students/${student._id}`, advisorCookie, requestBody);
      assert.equal(response.status, 201);
      assert.deepEqual(response.body.request, { id: response.body.request.id, status: 'pending', courseCode: regularFail.code });
      const saved = await MandatoryCourseRemovalRequest.findById(response.body.request.id).lean();
      assert.equal(saved.studentName, student.fullName);
      assert.equal(saved.studentId, student.studentProfile.studentId);
      assert.equal(saved.courseName, regularFail.name);
      assert.equal(saved.requestedBy.fullName, advisor.fullName);
      assert.equal(saved.reasonType, 'first_makeup');
      assert.equal(saved.reason, requestBody.reason);
      assert.equal(saved.status, 'pending');
      assert.equal(await AdvisingRequest.countDocuments({
        student: student._id, type: 'mandatory_course_removal', status: 'pending',
        sourceModel: 'MandatoryCourseRemovalRequest', sourceId: saved._id,
      }), 1);
      const refreshedOptions = await options(student);
      assert.equal(refreshedOptions.body.courses.find((course) => course.courseCode === regularFail.code).pendingRequest, true);
      const candidates = await call('GET', `/mandatory-candidates/students/${student._id}`, advisorCookie);
      assert.ok(candidates.body.mandatory.some((course) => course.courseCode === regularFail.code));
      assert.equal(candidates.body.removalApproved.some((course) => course.courseCode === regularFail.code), false);
    });

    await t.test('invalid reasons, non-candidates and duplicate pending requests are rejected', async () => {
      const payload = (courseId, reasonType = 'first_makeup', reason = 'A valid reason text.') => ({ courseId: String(courseId), reasonType, reason });
      const disallowed = await call('POST', `/mandatory-course-removal-requests/students/${student._id}`, advisorCookie,
        payload(firstMakeupFail._id, 'first_makeup'));
      assert.equal(disallowed.status, 409);
      const notCandidate = await call('POST', `/mandatory-course-removal-requests/students/${student._id}`, advisorCookie,
        payload(unrelatedCourse._id));
      assert.equal(notCandidate.status, 400);
      const shortReason = await call('POST', `/mandatory-course-removal-requests/students/${student._id}`, advisorCookie,
        payload(firstMakeupFail._id, 'second_makeup', 'No.'));
      assert.equal(shortReason.status, 400);
      const longReason = await call('POST', `/mandatory-course-removal-requests/students/${student._id}`, advisorCookie,
        payload(firstMakeupFail._id, 'second_makeup', 'x'.repeat(501)));
      assert.equal(longReason.status, 400);
      const invalidReasonType = await call('POST', `/mandatory-course-removal-requests/students/${student._id}`, advisorCookie,
        payload(firstMakeupFail._id, 'unknown'));
      assert.equal(invalidReasonType.status, 400);
      const duplicate = await call('POST', `/mandatory-course-removal-requests/students/${student._id}`, advisorCookie,
        payload(regularFail._id));
      assert.equal(duplicate.status, 409);
      assert.equal(await MandatoryCourseRemovalRequest.countDocuments({ student: student._id }), 1);
    });

    await t.test('the Coordinator receives the selected standard reason or the custom explanation', async () => {
      const endpoint = `/mandatory-course-removal-requests/students/${studentThreeFailures._id}`;
      const custom = { courseId: String(firstMakeupFail._id), reasonType: 'other' };
      const courseOptions = (await options(studentThreeFailures)).body.courses.find((item) => item.courseId === custom.courseId);
      assert.deepEqual(courseOptions.reasons.filter((item) => item.available).map((item) => item.type), ['other']);
      for (const reason of [undefined, '    ', 'x'.repeat(501)]) {
        assert.equal((await call('POST', endpoint, advisorCookie, { ...custom, reason })).status, 400);
      }
      const reviewer = await cookieFor(coordinator);
      for (const [payload, expected] of [
        [{ courseId: String(regularFail._id), reasonType: 'first_makeup' }, 'Eligible for the first makeup exam'],
        [{ ...custom, reason: '  Course equivalency is under review.  ' }, 'Course equivalency is under review.'],
      ]) {
        const created = await call('POST', endpoint, advisorCookie, payload);
        assert.equal(created.status, 201);
        const details = await call('GET', `/mandatory-course-removal-requests/${created.body.request.id}`, reviewer);
        assert.equal(details.body.request.reason, expected);
        assert.equal(details.body.request.reasonType, payload.reasonType);
        assert.equal(details.body.request.status, 'pending');
      }
    });

    await t.test('Advisor membership, role, authentication and target checks are enforced', async () => {
      const target = `/mandatory-course-removal-requests/students/${student._id}/options`;
      assert.equal((await call('GET', target, null)).status, 401);
      for (const viewer of [coordinator, admin, normalStudent, student]) {
        assert.equal((await call('GET', target, await cookieFor(viewer))).status, 403);
      }
      assert.equal((await call('GET', target, await cookieFor(inactiveMemberAdvisor))).status, 403);
      for (const id of ['invalid', String(new mongoose.Types.ObjectId())]) {
        assert.equal((await call('GET', `/mandatory-course-removal-requests/students/${id}/options`, advisorCookie)).status, 404);
      }
      const nonStudent = await call('GET', `/mandatory-course-removal-requests/students/${advisor._id}/options`, advisorCookie);
      assert.equal(nonStudent.status, 404);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
