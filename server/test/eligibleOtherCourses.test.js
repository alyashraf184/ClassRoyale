import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import session from 'express-session';
import test from 'node:test';
import mongoose from 'mongoose';
import { connectToTestDatabase } from './mongoTestDatabase.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import Course from '../src/models/Course.js';
import CourseOffering from '../src/models/CourseOffering.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import studentScheduleRoutes from '../src/routes/studentScheduleRoutes.js';
import eligibleOtherCourseRoutes from '../src/routes/eligibleOtherCourseRoutes.js';

test('requirement 70: eligible courses use published offerings, term seasons, progress and passed prerequisites', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([
      AcademicRecord.init(), AdvisorMembership.init(), Course.init(), CourseOffering.init(), Term.init(), User.init(),
    ]);

    const createUser = (name, role, extra = {}) => User.create({
      fullName: name,
      email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`,
      passwordHash: 'private',
      role,
      ...extra,
    });
    const advisor = await createUser('Active Advisor', 'advisor');
    const coordinator = await createUser('Coordinator', 'coordinator');
    const inactiveAdvisor = await createUser('Inactive Advisor', 'advisor');
    const administrator = await createUser('Administrator', 'administrator');
    const normalStudent = await createUser('Normal Student', 'normal_student');
    const student = await createUser('Advising Student', 'advising_student', { studentProfile: {
      studentId: '64-12345', major: 'CSEN', currentSemester: 'Semester 3',
    } });
    const studentWithoutProgress = await createUser('Student Without Progress', 'advising_student', { studentProfile: { major: 'CSEN' } });
    await AdvisorMembership.create([
      { advisor: advisor._id, status: 'active' },
      { advisor: inactiveAdvisor._id, status: 'removed' },
    ]);

    const term = async (name, season, year, start, end) => Term.create({
      name, season, year,
      termStart: new Date(start), termEnd: new Date(end),
      teachingStart: new Date(start), teachingEnd: new Date(end),
      advisingDeadline: new Date(start), swapDeadline: new Date(start),
    });
    const winter = await term('Winter 2098', 'Winter', 2098, '2098-10-01', '2099-01-31');
    const spring = await term('Spring 2099', 'Spring', 2099, '2099-02-01', '2099-05-31');
    const course = (code, extra = {}) => Course.create({
      code, name: `${code} Course`, creditHours: 2, type: 'core', faculty: 'CSEN',
      recommendedSemester: 3, offeringSeasons: ['Winter'], ...extra,
    });
    const [available, passed, failed, blocked, prerequisite, springOnly, seasonMismatch, unpublished, wrongMajor, wrongSemester] = await Promise.all([
      course('AVAILABLE 101', { offeringSeasons: ['Winter', 'Spring'] }),
      course('PASSED 101'),
      course('FAILED 101'),
      course('BLOCKED 101', { prerequisites: ['MISSING 100'] }),
      course('PREREQ 101', { prerequisites: ['INTRO 100'] }),
      course('SPRING 101', { offeringSeasons: ['Spring'] }),
      course('MISMATCH 101', { offeringSeasons: ['Spring'] }),
      course('UNPUBLISHED 101'),
      course('WRONG MAJOR 101'),
      course('WRONG SEMESTER 101'),
    ]);
    const intro = await course('INTRO 100');
    const offering = (source, targetTerm, options = {}) => CourseOffering.create({
      course: source._id,
      term: targetTerm._id,
      lectureSlots: 1,
      isPublished: options.isPublished ?? true,
      eligibleMajors: options.eligibleMajors ?? ['CSEN'],
      eligibleSemesters: options.eligibleSemesters ?? [3],
    });
    await Promise.all([
      offering(available, winter), offering(available, spring),
      offering(passed, winter), offering(failed, winter), offering(blocked, winter),
      offering(prerequisite, winter), offering(intro, winter), offering(springOnly, spring),
      offering(seasonMismatch, winter), offering(unpublished, winter, { isPublished: false }),
      offering(wrongMajor, winter, { eligibleMajors: ['DMET'] }),
      offering(wrongSemester, winter, { eligibleSemesters: [4] }),
    ]);
    const record = (source, grade) => ({
      student: student._id, course: source._id, courseCode: source.code, courseName: source.name,
      creditHours: source.creditHours, status: 'completed', grade,
    });
    await AcademicRecord.create([
      record(passed, 4.0),
      record(failed, 4.7),
      record(intro, 3.0),
    ]);

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (request, response) => { request.session.userId = request.params.id; response.sendStatus(204); });
    app.use('/api/student-schedule', studentScheduleRoutes);
    app.use('/api/eligible-other-courses', eligibleOtherCourseRoutes);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api/eligible-other-courses/students`;
    async function cookieFor(user) {
      const response = await fetch(`${base.replace('/api/eligible-other-courses/students', '')}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    const advisorCookie = await cookieFor(advisor);
    async function get(path, cookie = advisorCookie) {
      const response = await fetch(`${base}/${path}`, { headers: cookie ? { Cookie: cookie } : {} });
      return { status: response.status, body: await response.json() };
    }

    const terms = await get(`${student._id}/terms`);
    assert.equal(terms.status, 200);
    assert.deepEqual(terms.body.terms.map((item) => item.name), ['Spring 2099', 'Winter 2098']);
    assert.deepEqual(terms.body.student, {
      fullName: 'Advising Student', studentId: '64-12345', major: 'CSEN', currentSemester: 3,
    });

    const winterCourses = await get(`${student._id}/terms/${winter._id}`);
    assert.equal(winterCourses.status, 200);
    assert.deepEqual(winterCourses.body.courses.map((item) => item.code), ['AVAILABLE 101', 'PREREQ 101']);
    assert.equal(winterCourses.body.courses.some((item) => item.code === 'PASSED 101'), false);
    assert.equal(winterCourses.body.courses.some((item) => item.code === 'BLOCKED 101'), false);
    assert.equal(winterCourses.body.courses.some((item) => item.code === 'MISMATCH 101'), false);
    assert.deepEqual(winterCourses.body.courses.find((item) => item.code === 'PREREQ 101').prerequisites, [
      { code: 'INTRO 100', passed: true },
    ]);

    const springCourses = await get(`${student._id}/terms/${spring._id}`);
    assert.equal(springCourses.status, 200);
    assert.deepEqual(springCourses.body.courses.map((item) => item.code), ['AVAILABLE 101', 'SPRING 101']);

    const draft = await ScheduleDraft.create({ student: student._id, term: winter._id, courses: [] });
    async function mutate(method, suffix, payload, cookie = advisorCookie) {
      const response = await fetch(base + '/' + student._id + '/terms/' + winter._id + '/courses' + suffix, {
        method, headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      return response.status;
    }
    await t.test('71 add an eligible course only after mandatory selection and reject stale edits', async () => {
      const body = { revision: draft.updatedAt.toISOString(), courseCode: available.code };
      assert.equal(await mutate('POST', '', body), 400);
      await ScheduleDraft.updateOne({ _id: draft._id }, { $set: { mandatoryCourseSelectionCompleted: true } });
      body.revision = (await ScheduleDraft.findById(draft._id)).updatedAt.toISOString();
      assert.equal(await mutate('POST', '', { ...body, courseCode: blocked.code }), 400);
      assert.equal(await mutate('POST', '', { ...body, courseCode: failed.code }), 400);
      assert.equal(await mutate('POST', '', body, await cookieFor(student)), 403);
      assert.equal(await mutate('POST', '', body, await cookieFor(coordinator)), 201);
      assert.equal(await mutate('POST', '', body), 409);
      assert.deepEqual((await ScheduleDraft.findById(draft._id)).courses.map((row) => row.courseCode), [available.code]);
    });

    await t.test('72 staff can remove a selected non-mandatory course after publication changes', async () => {
      const saved = await ScheduleDraft.findById(draft._id);
      const path = '/' + encodeURIComponent(available.code);
      const body = { revision: saved.updatedAt.toISOString() };
      await CourseOffering.updateMany({ course: available._id }, { $set: { isPublished: false } });
      assert.equal(await mutate('DELETE', path, body, await cookieFor(student)), 403);
      assert.equal(await mutate('DELETE', path, { revision: 'stale' }), 409);
      assert.equal(await mutate('DELETE', '/' + encodeURIComponent(failed.code), body), 400);
      assert.equal(await mutate('DELETE', path, body), 200);
      assert.equal((await ScheduleDraft.findById(draft._id)).courses.length, 0);
    });
    await t.test('73 draft totals refresh after an addition and removal', async () => {
      const url = base.replace('/eligible-other-courses/students', '/student-schedule/students') + '/' + student._id + '/current';
      async function readDraft() {
        const response = await fetch(url, { headers: { Cookie: advisorCookie } });
        assert.equal(response.status, 200);
        return (await response.json()).review;
      }
      const before = await readDraft();
      assert.deepEqual(before.creditHours, { selected: 0, allowed: 26, extra: 0, remaining: 26, exceedsAllowance: false });
      assert.equal(await mutate('POST', '', { courseCode: prerequisite.code, revision: before.revision }), 201);
      const after = await readDraft();
      assert.deepEqual(after.creditHours, { selected: 2, allowed: 26, extra: 0, remaining: 24, exceedsAllowance: false });
      assert.equal(await mutate('DELETE', '/' + encodeURIComponent(prerequisite.code), { revision: after.revision }), 200);
      assert.deepEqual((await readDraft()).creditHours, before.creditHours);
    });
    const missingProgress = await get(`${studentWithoutProgress._id}/terms`);
    assert.equal(missingProgress.status, 200);
    assert.deepEqual(missingProgress.body.terms, []);
    assert.match(missingProgress.body.availabilityMessage, /current semester/);

    for (const id of [normalStudent._id, new mongoose.Types.ObjectId(), 'invalid']) {
      assert.equal((await get(`${id}/terms`)).status, 404);
    }
    assert.equal((await get(`${student._id}/terms/${new mongoose.Types.ObjectId()}`)).status, 404);

    for (const viewer of [advisor, coordinator]) {
      const cookie = await cookieFor(viewer);
      assert.equal((await get(`${student._id}/terms`, cookie)).status, 200);
    }
    for (const [viewer, expected] of [
      [null, 401], [administrator, 403], [normalStudent, 403], [inactiveAdvisor, 403], [student, 403],
    ]) {
      assert.equal((await get(`${student._id}/terms`, viewer ? await cookieFor(viewer) : null)).status, expected);
    }
  } finally {
    if (server) {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
    if (mongoose.connection.readyState === 1) {
      for (const collection of await mongoose.connection.db.collections()) {
        await collection.deleteMany({});
      }
      await mongoose.disconnect();
    }
  }
});
