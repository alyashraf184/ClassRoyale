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
import CourseOffering from '../src/models/CourseOffering.js';
import StandardScheduleTemplate from '../src/models/StandardScheduleTemplate.js';
import academicHistoryRouter from '../src/routes/academicHistoryRoutes.js';

test('requirement 54: academic history for advising students, Advisors and Coordinators', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), Course.init(), Term.init(), AdvisorMembership.init(), AcademicRecord.init(), StandardScheduleTemplate.init()]);
    const create = (name, role, extra = {}) => User.create({
      fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`, passwordHash: 'private', role, ...extra,
    });
    const advisor = await create('Advisor One', 'advisor');
    const otherAdvisor = await create('Advisor Two', 'advisor');
    const removed = await create('Removed Advisor', 'advisor');
    const coordinator = await create('Coordinator', 'coordinator');
    const admin = await create('Admin', 'administrator');
    const normal = await create('Normal Student', 'normal_student', { studentProfile: { studentId: '64-99999', major: 'CSEN' } });
    await AdvisorMembership.create([
      { advisor: advisor._id, status: 'active' }, { advisor: otherAdvisor._id, status: 'active' },
      { advisor: removed._id, status: 'removed' },
    ]);
    const own = await create('Alpha Student', 'advising_student', { studentProfile: {
      studentId: '64-12345', major: 'CSEN', currentSemester: 'Semester 5', assignedAdvisor: advisor._id,
      academicStanding: 'PRIVATE-STANDING', scheduleStatus: 'Draft',
    } });
    const empty = await create('Beta Student', 'advising_student', { studentProfile: { studentId: '64-23456', major: 'DMET' } });
    const incomplete = await create('Missing Profile Student', 'advising_student');
    const inactiveStudent = await create('Inactive Student', 'advising_student', { isActive: false, studentProfile: { major: 'CSEN' } });

    const course = (code, name, creditHours, recommendedSemester, extra = {}) => Course.create({
      code, name, creditHours,
      type: 'core', faculty: 'CSEN', recommendedSemester, offeringSeasons: ['Winter'], ...extra,
    });
    const programming = await course('CSEN 102', 'Introduction to Computer Science', 6, 1);
    const maths = await course('MATH 103', 'Mathematics I', 4, 1, { offeringSeasons: ['Winter', 'Summer'] });
    const physics = await course('PHYS 101', 'Physics I', 2, 1);
    const programming2 = await course('CSEN 202', 'Introduction to Computer Programming', 6, 2, { prerequisites: ['CSEN 102'], offeringSeasons: ['Spring'] });
    await course('CSEN 301', 'Data Structures and Algorithms', 4, 3, { prerequisites: ['CSEN 202'] });
    await course('CSEN 401', 'Computer Programming Lab', 4, 4, { prerequisites: ['CSEN 301', 'MATH 103'], offeringSeasons: ['Spring', 'Summer'] });
    await course('DMET 101', 'Introduction to Media Engineering', 4, 1, { faculty: 'DMET' });
    // A CSEN-owned course shared by both programmes.
    await course('MATH 501', 'Discrete Mathematics', 4, 5, { majors: ['CSEN', 'DMET'] });

    const winter2024 = await Term.create({ name: 'Winter 2024', season: 'Winter', year: 2024,
      termStart: new Date('2024-10-01'), termEnd: new Date('2025-01-31'), teachingStart: new Date('2024-10-01'), teachingEnd: new Date('2025-01-01'),
      advisingDeadline: new Date('2024-10-15'), swapDeadline: new Date('2024-10-15'),
    });
    const record = (student, source, status, extra = {}) => ({
      student: student._id, course: source._id, courseCode: source.code, courseName: source.name, creditHours: source.creditHours, status, ...extra,
    });
    await AcademicRecord.create([
      // Failed first attempt, then a passing retake of the same course.
      record(own, programming, 'completed', { term: winter2024._id, grade: 4.3 }),
      record(own, programming, 'completed', { termName: 'Spring 2025', grade: 2.0 }),
      // Passed twice: its hours count once.
      record(own, maths, 'completed', { term: winter2024._id, grade: 1.0 }),
      record(own, maths, 'completed', { termName: 'Summer 2025', grade: 0.7 }),
      // Failed and never passed: it remains.
      record(own, physics, 'completed', { termName: 'Spring 2025', grade: 5.0 }),
      record(own, programming2, 'current', { termName: 'Winter 2025' }),
      // Another student's record must never leak into Alpha's history.
      record(inactiveStudent, physics, 'completed', { termName: 'Spring 2025', grade: 1.3 }),
    ]);

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (req, res) => { req.session.userId = req.params.id; res.sendStatus(204); });
    app.use('/api/academic-history', academicHistoryRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    async function get(path, auth) {
      const response = await fetch(`${base}/api/academic-history${path}`, { headers: auth ? { Cookie: auth } : {} });
      return { status: response.status, body: await response.json() };
    }
    const advisorCookie = await cookieFor(advisor);
    const ownCookie = await cookieFor(own);
    const history = (student, auth = advisorCookie) => get(`/students/${student._id}`, auth);

    await t.test('an Advising Student reads only their own history', async () => {
      const mine = await get('/me', ownCookie);
      assert.equal(mine.status, 200);
      assert.equal(mine.body.academicHistory.student.id, String(own._id));
      // A supplied id is ignored: the session decides whose history is returned.
      const supplied = await get(`/me?id=${empty._id}&studentId=${empty._id}`, ownCookie);
      assert.equal(supplied.body.academicHistory.student.id, String(own._id));
      assert.equal((await history(empty, ownCookie)).status, 403);
      assert.equal((await history(own, ownCookie)).status, 403);
    });

    await t.test('only Advising Students may use /me', async () => {
      for (const [user, expected] of [[null, 401], [normal, 403], [advisor, 403], [coordinator, 403], [admin, 403], [inactiveStudent, 401]]) {
        assert.equal((await get('/me', user ? await cookieFor(user) : null)).status, expected);
      }
    });

    await t.test('active Advisors and Coordinators may open any advising student; everyone else is refused', async () => {
      for (const target of [own, empty, incomplete, inactiveStudent]) {
        for (const viewer of [advisor, otherAdvisor, coordinator]) {
          const result = await history(target, await cookieFor(viewer));
          assert.equal(result.status, 200);
          assert.equal(result.body.academicHistory.student.id, String(target._id));
        }
      }
      for (const [user, expected] of [[null, 401], [admin, 403], [normal, 403], [removed, 403]]) {
        assert.equal((await history(own, user ? await cookieFor(user) : null)).status, expected);
      }
    });

    await t.test('targets that are not advising students return 404', async () => {
      for (const id of [normal._id, advisor._id, new mongoose.Types.ObjectId(), 'invalid']) {
        const result = await get(`/students/${id}`, advisorCookie);
        assert.equal(result.status, 404);
        assert.equal(result.body.error, 'Advising student not found.');
      }
    });

    await t.test('header shows the advisor, major, GPA, completed hours and current semester', async () => {
      const { student, summary, programMajor } = (await history(own)).body.academicHistory;
      assert.deepEqual(student, {
        id: String(own._id), fullName: 'Alpha Student', email: own.email, studentId: '64-12345', major: 'CSEN',
        currentSemester: 'Semester 5', assignedAdvisor: { fullName: advisor.fullName, email: advisor.email },
      });
      assert.equal(programMajor, 'CSEN');
      // Latest result per course: CSEN 102 retake 2.0×6, MATH 103 second pass 0.7×4, PHYS 5.0×2.
      // (12 + 2.8 + 10) / 12 credit hours = 2.0666…
      assert.equal(summary.gpa, 2.07);
      // CSEN 102 (6) + MATH 103 (4): the retake and the second pass add nothing, the failures add nothing.
      assert.equal(summary.completedHours, 10);
    });

    await t.test('completed courses are newest first with grades; current courses carry no grade', async () => {
      const { completed, current } = (await get('/me', ownCookie)).body.academicHistory;
      assert.deepEqual(completed.map((row) => [row.courseCode, row.termName, row.grade, row.passed]), [
        ['MATH 103', 'Summer 2025', 0.7, true],
        ['CSEN 102', 'Spring 2025', 2, true],
        ['PHYS 101', 'Spring 2025', 5, false],
        ['CSEN 102', 'Winter 2024', 4.3, false],
        ['MATH 103', 'Winter 2024', 1, true],
      ]);
      assert.deepEqual(Object.keys(completed[0]).sort(), ['courseCode', 'courseName', 'creditHours', 'examPeriod', 'grade', 'passed', 'termName', 'transferCredit']);
      assert.deepEqual(current, [{ courseCode: 'CSEN 202', courseName: 'Introduction to Computer Programming', creditHours: 6, termName: 'Winter 2025' }]);
    });

    await t.test('remaining courses exclude passed and current courses, keep failed ones and show their details', async () => {
      const { remaining } = (await history(own)).body.academicHistory;
      assert.deepEqual(remaining, [
        { code: 'PHYS 101', name: 'Physics I', creditHours: 2, prerequisites: [], offeringSeasons: ['Winter'], recommendedSemester: 1 },
        { code: 'CSEN 301', name: 'Data Structures and Algorithms', creditHours: 4,
          prerequisites: [{ code: 'CSEN 202', passed: false }], offeringSeasons: ['Winter'], recommendedSemester: 3 },
        { code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4,
          prerequisites: [{ code: 'CSEN 301', passed: false }, { code: 'MATH 103', passed: true }], offeringSeasons: ['Spring', 'Summer'], recommendedSemester: 4 },
        { code: 'MATH 501', name: 'Discrete Mathematics', creditHours: 4, prerequisites: [], offeringSeasons: ['Winter'], recommendedSemester: 5 },
      ]);
    });

    await t.test('processed enrollments appear immediately and reconcile with records for the same course and term', async () => {
      const student = await create('Enrolled Student', 'advising_student', { studentProfile: { major: 'CSEN' } });
      const year = new Date().getUTCFullYear() + 1;
      const term = await Term.create({ name: `Winter ${year}`, year, season: 'Winter',
        termStart: `${year}-10-01`, teachingStart: `${year}-10-01`, termEnd: `${year + 1}-01-31`,
        teachingEnd: `${year + 1}-01-15`, advisingDeadline: `${year}-10-15`, swapDeadline: `${year}-10-15`,
      });
      const courses = [programming, programming2, maths, physics].map((course) => ({
        course: course._id, courseCode: course.code, courseName: course.name, creditHours: course.creditHours,
      }));
      delete courses[0].course; // A legacy snapshot with only the course code.
      const schedule = { processedAt: new Date(), term: term._id, courses };
      await User.updateOne({ _id: student._id }, { $set: { 'studentProfile.processedSchedule': schedule } });
      const mine = await get('/me', await cookieFor(student));
      assert.equal(mine.status, 200);
      const enrolled = mine.body.academicHistory;
      assert.deepEqual(enrolled.current, courses.map((course) => ({
        courseCode: course.courseCode, courseName: course.courseName, creditHours: course.creditHours, termName: term.name,
      })));
      assert.ok(enrolled.remaining.every((row) => !courses.some((course) => course.courseCode === row.code)));
      assert.deepEqual(enrolled.summary, { gpa: null, completedHours: 0 });

      await AcademicRecord.create([
        record(student, programming, 'current', { termName: term.name }),
        record(student, programming2, 'completed', { termName: term.name, grade: 2 }),
        record(student, maths, 'unattended', { term: term._id }),
        record(student, physics, 'completed', { term: winter2024._id, grade: 5 }),
      ]);
      const readCurrent = async () => (await history(student)).body.academicHistory.current.map((row) => row.courseCode);
      assert.deepEqual(await readCurrent(), [programming.code, physics.code]);
      await User.updateOne({ _id: student._id }, { $set: { 'studentProfile.processedSchedule.term': winter2024._id } });
      assert.deepEqual(await readCurrent(), [programming.code]);
      await User.updateOne({ _id: student._id }, { $set: { 'studentProfile.processedSchedule': { ...schedule, processedAt: null } } });
      assert.deepEqual(await readCurrent(), [programming.code]);
    });

    await t.test('a student without records gets empty lists and a null GPA', async () => {
      const result = (await history(empty)).body.academicHistory;
      assert.deepEqual(result.summary, { gpa: null, completedHours: 0 });
      assert.deepEqual(result.completed, []);
      assert.deepEqual(result.current, []);
      assert.equal(result.student.assignedAdvisor, null);
      assert.equal(result.programMajor, 'DMET');
      // The DMET programme includes its own courses and the shared CSEN-owned course, not CSEN-only ones.
      assert.deepEqual(result.remaining.map((row) => row.code), ['DMET 101', 'MATH 501']);
    });

    await t.test('missing profile data has no remaining-program list and only CSEN/DMET majors validate', async () => {
      const missing = (await history(incomplete)).body.academicHistory;
      for (const key of ['studentId', 'major', 'currentSemester', 'assignedAdvisor']) assert.equal(missing.student[key], null);
      assert.equal(missing.programMajor, null);
      assert.deepEqual(missing.remaining, []);
      await assert.rejects(create('Unsupported Major', 'advising_student', { studentProfile: { major: 'Engineering' } }));
      const invalidTemplate = new StandardScheduleTemplate({
        term: new mongoose.Types.ObjectId(), major: 'Engineering', semester: 1, studyGroup: '1',
      });
      await assert.rejects(invalidTemplate.validate());
      const invalidOffering = new CourseOffering({
        course: new mongoose.Types.ObjectId(), term: new mongoose.Types.ObjectId(), eligibleMajors: ['Engineering'],
      });
      await assert.rejects(invalidOffering.validate(), (error) => Boolean(error.errors['eligibleMajors.0']));
      assert.equal((await history(inactiveStudent)).body.academicHistory.summary.completedHours, 2);
    });

    await t.test('no private fields are returned and reading changes nothing', async () => {
      await User.collection.updateOne({ _id: own._id }, { $set: { privateGraduationPlan: { secret: 'draft-only-to-creator' } } });
      const before = await User.collection.findOne({ _id: own._id });
      const recordsBefore = await AcademicRecord.countDocuments();
      for (const result of [await history(own), await history(own, await cookieFor(coordinator)), await get('/me', ownCookie)]) {
        const body = result.body.academicHistory;
        assert.deepEqual(Object.keys(body).sort(), ['completed', 'current', 'programMajor', 'remaining', 'student', 'summary']);
        assert.deepEqual(Object.keys(body.student).sort(), ['assignedAdvisor', 'currentSemester', 'email', 'fullName', 'id', 'major', 'studentId']);
        assert.deepEqual(Object.keys(body.student.assignedAdvisor).sort(), ['email', 'fullName']);
        const text = JSON.stringify(result.body);
        for (const secret of ['passwordHash', 'private', 'PRIVATE', 'advisorAssignment', 'studentProfile', 'draft-only', '_id', String(advisor._id)]) {
          assert.ok(!text.includes(secret), `response must not contain ${secret}`);
        }
      }
      assert.deepEqual(await User.collection.findOne({ _id: own._id }), before);
      assert.equal(await AcademicRecord.countDocuments(), recordsBefore);
    });

    await t.test('records require a grade only when completed, on the GUC scale', async () => {
      await assert.rejects(AcademicRecord.create(record(empty, physics, 'completed')));
      await assert.rejects(AcademicRecord.create(record(empty, physics, 'current', { grade: 2.0 })));
      for (const grade of [0.5, 5.5]) await assert.rejects(AcademicRecord.create(record(empty, physics, 'completed', { grade })));
      await assert.rejects(AcademicRecord.create(record(empty, physics, 'withdrawn')));
      assert.equal(await AcademicRecord.countDocuments({ student: empty._id }), 0);
    });

    await t.test('membership removal revokes Advisor access, including existing sessions', async () => {
      await AdvisorMembership.updateOne({ advisor: advisor._id }, { $set: { status: 'removed' } });
      assert.equal((await history(own)).status, 403);
      await AdvisorMembership.updateOne({ advisor: advisor._id }, { $set: { status: 'active' } });
      assert.equal((await history(own)).status, 200);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
