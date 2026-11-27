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
import academicHistoryRouter from '../src/routes/academicHistoryRoutes.js';
import { academicYearFor } from '../src/services/academicHistoryService.js';

test('requirement 55: transcripts per attended academic year', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), Course.init(), Term.init(), AdvisorMembership.init(), AcademicRecord.init()]);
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

    const course = (code, name, creditHours) => Course.create({
      code, name, creditHours,
      type: 'core', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'],
    });
    const programming = await course('CSEN 102', 'Introduction to Computer Science', 6);
    const maths = await course('MATH 103', 'Mathematics I', 4);
    const physics = await course('PHYS 101', 'Physics I', 2);
    const programming2 = await course('CSEN 202', 'Introduction to Computer Programming', 6);

    // Linked term: season and year come from the Term, not from a term name.
    const winter2025 = await Term.create({ name: 'Winter 2025', season: 'Winter', year: 2025,
      termStart: new Date('2025-10-01'), termEnd: new Date('2026-01-31'), teachingStart: new Date('2025-10-01'), teachingEnd: new Date('2026-01-01'),
      advisingDeadline: new Date('2025-10-15'), swapDeadline: new Date('2025-10-15'),
    });
    const record = (student, source, status, extra = {}) => ({
      student: student._id, course: source._id, courseCode: source.code, courseName: source.name, creditHours: source.creditHours, status, ...extra,
    });
    await AcademicRecord.create([
      // Academic year 2025-2026: Winter 2025, Spring 2026 and Summer 2026.
      record(own, maths, 'completed', { term: winter2025._id, grade: 5.0 }),
      record(own, maths, 'completed', { term: winter2025._id, examPeriod: 'first_makeup', grade: 4.3 }),
      record(own, maths, 'completed', { term: winter2025._id, examPeriod: 'second_makeup', grade: 3.0 }),
      record(own, physics, 'completed', { term: winter2025._id, examPeriod: 'regular', grade: 1.0 }),
      record(own, programming2, 'completed', { termName: 'Spring 2026', grade: 2.0 }),
      record(own, physics, 'completed', { termName: ' summer 2026 ', grade: 0.7 }),
      // In progress: never on a transcript, and Winter 2026 alone does not make 2026-2027 attended.
      record(own, programming, 'current', { termName: 'Winter 2026' }),
      // No term and no "Season Year" name: the year cannot be determined.
      record(own, programming, 'completed', { termName: 'Transfer credit', grade: 1.3 }),
      // Another student's result must never leak into Alpha's transcript.
      record(inactiveStudent, physics, 'completed', { termName: 'Spring 2026', grade: 1.7 }),
    ]);
    // A requirement 54 document written before examPeriod existed: Spring 2025 belongs to 2024-2025.
    await AcademicRecord.collection.insertOne({ ...record(own, programming, 'completed', { termName: 'Spring 2025', grade: 2.0 }), term: null, createdAt: new Date(), updatedAt: new Date() });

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
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return { status: response.status, body: await response.json() };
    }
    const advisorCookie = await cookieFor(advisor);
    const ownCookie = await cookieFor(own);
    const years = (student, auth = advisorCookie) => get(`/students/${student._id}/transcripts`, auth);
    const transcript = (student, year, auth = advisorCookie) => get(`/students/${student._id}/transcripts/${year}`, auth);

    await t.test('the academic-year rule: Winter starts a year, Spring and Summer end it', () => {
      assert.equal(academicYearFor('Winter', 2025), '2025-2026');
      assert.equal(academicYearFor('Spring', 2026), '2025-2026');
      assert.equal(academicYearFor('Summer', 2026), '2025-2026');
      // Boundary: Winter and Spring of one calendar year are different academic years.
      assert.equal(academicYearFor('Spring', 2025), '2024-2025');
      for (const [season, year] of [['Autumn', 2025], ['Winter', '2025'], [undefined, 2025], ['Winter', null]]) {
        assert.equal(academicYearFor(season, year), null);
      }
    });

    await t.test('an Advising Student reads only their own transcripts', async () => {
      const list = await get('/me/transcripts', ownCookie);
      assert.equal(list.status, 200);
      assert.deepEqual(list.body, { years: ['2025-2026', '2024-2025'] });
      const mine = await get('/me/transcripts/2025-2026', ownCookie);
      assert.equal(mine.status, 200);
      assert.equal(mine.body.transcript.student.studentId, '64-12345');
      // A supplied id is ignored: the session decides whose transcript is returned.
      const supplied = await get(`/me/transcripts/2025-2026?id=${inactiveStudent._id}&studentId=${inactiveStudent._id}`, ownCookie);
      assert.deepEqual(supplied.body, mine.body);
      for (const target of [own, empty]) {
        assert.equal((await years(target, ownCookie)).status, 403);
        assert.equal((await transcript(target, '2025-2026', ownCookie)).status, 403);
      }
    });

    await t.test('only Advising Students may use the /me transcript routes', async () => {
      for (const [user, expected] of [[null, 401], [normal, 403], [advisor, 403], [coordinator, 403], [admin, 403], [inactiveStudent, 401]]) {
        const auth = user ? await cookieFor(user) : null;
        assert.equal((await get('/me/transcripts', auth)).status, expected);
        assert.equal((await get('/me/transcripts/2025-2026', auth)).status, expected);
      }
    });

    await t.test('active Advisors and Coordinators may open any advising student; everyone else is refused', async () => {
      for (const viewer of [advisor, otherAdvisor, coordinator]) {
        const auth = await cookieFor(viewer);
        for (const target of [own, empty, incomplete, inactiveStudent]) assert.equal((await years(target, auth)).status, 200);
        assert.equal((await transcript(own, '2025-2026', auth)).status, 200);
        assert.equal((await transcript(inactiveStudent, '2025-2026', auth)).status, 200);
      }
      for (const [user, expected] of [[null, 401], [admin, 403], [normal, 403], [removed, 403]]) {
        const auth = user ? await cookieFor(user) : null;
        assert.equal((await years(own, auth)).status, expected);
        assert.equal((await transcript(own, '2025-2026', auth)).status, expected);
      }
    });

    await t.test('targets that are not advising students return 404', async () => {
      for (const id of [normal._id, advisor._id, new mongoose.Types.ObjectId(), 'invalid']) {
        for (const path of [`/students/${id}/transcripts`, `/students/${id}/transcripts/2025-2026`]) {
          const result = await get(path, advisorCookie);
          assert.equal(result.status, 404);
          assert.equal(result.body.error, 'Advising student not found.');
        }
      }
    });

    await t.test('the year list holds only attended years, newest first', async () => {
      // 2026-2027 has only a current course and "Transfer credit" has no year: neither is listed.
      assert.deepEqual((await years(own)).body, { years: ['2025-2026', '2024-2025'] });
      assert.deepEqual((await years(inactiveStudent)).body, { years: ['2025-2026'] });
      for (const target of [empty, incomplete]) assert.deepEqual((await years(target)).body, { years: [] });
    });

    await t.test('a transcript groups Winter, Spring and Summer with makeup sections only where present', async () => {
      const result = (await transcript(own, '2025-2026')).body.transcript;
      assert.deepEqual(result.student, { fullName: 'Alpha Student', studentId: '64-12345', major: 'CSEN' });
      assert.equal(result.academicYear, '2025-2026');
      assert.deepEqual(result.seasons.map((season) => [season.season, season.termName]), [['Winter', 'Winter 2025'], ['Spring', 'Spring 2026'], ['Summer', 'Summer 2026']]);
      const [winter, spring, summer] = result.seasons;
      assert.deepEqual(winter.regular, [
        { courseCode: 'MATH 103', courseName: 'Mathematics I', creditHours: 4, grade: 5, passed: false },
        { courseCode: 'PHYS 101', courseName: 'Physics I', creditHours: 2, grade: 1, passed: true },
      ]);
      assert.deepEqual(winter.firstMakeup, [{ courseCode: 'MATH 103', courseName: 'Mathematics I', creditHours: 4, grade: 4.3, passed: false }]);
      assert.deepEqual(winter.secondMakeup, [{ courseCode: 'MATH 103', courseName: 'Mathematics I', creditHours: 4, grade: 3, passed: true }]);
      assert.deepEqual(Object.keys(winter).sort(), ['firstMakeup', 'regular', 'season', 'secondMakeup', 'termName', 'totals']);
      for (const season of [spring, summer]) assert.deepEqual(Object.keys(season).sort(), ['regular', 'season', 'termName', 'totals']);
      assert.deepEqual(spring.regular.map((row) => row.courseCode), ['CSEN 202']);
      assert.deepEqual(summer.regular.map((row) => row.courseCode), ['PHYS 101']);
      // Current and undated records appear nowhere.
      assert.ok(!JSON.stringify(result).includes('CSEN 102'));
    });

    await t.test('totals and GPA follow the requirement 54 rules', async () => {
      const result = (await transcript(own, '2025-2026')).body.transcript;
      const [winter, spring, summer] = result.seasons.map((season) => season.totals);
      // MATH 103 is examined three times but attempted and earned once: 4 + 2 hours.
      // A makeup replaces the exam it makes up for: the second makeup 3.0×4 and PHYS 1.0×2 / 6 = 2.333…
      assert.deepEqual(winter, { attemptedHours: 6, earnedHours: 6, gpa: 2.33 });
      assert.deepEqual(spring, { attemptedHours: 6, earnedHours: 6, gpa: 2 });
      assert.deepEqual(summer, { attemptedHours: 2, earnedHours: 2, gpa: 0.7 });
      // PHYS 101 is attempted in two terms (2 + 2) but earned once: 4 + 2 + 6 hours.
      // Latest result per course in the year: MATH 3.0×4, PHYS (Summer retake) 0.7×2, CSEN 202 2.0×6.
      // 25.4 / 12 = 2.116…
      assert.deepEqual(result.totals, { attemptedHours: 14, earnedHours: 12, gpa: 2.12 });
      const failedOnly = await AcademicRecord.create(record(empty, maths, 'completed', { termName: 'Winter 2030', grade: 4.7 }));
      assert.deepEqual((await transcript(empty, '2030-2031')).body.transcript.totals, { attemptedHours: 4, earnedHours: 0, gpa: 4.7 });
      await AcademicRecord.deleteOne({ _id: failedOnly._id });
    });

    await t.test('season-to-year boundary: Spring 2025 is 2024-2025, Winter 2025 is 2025-2026', async () => {
      const result = (await transcript(own, '2024-2025')).body.transcript;
      assert.deepEqual(result.seasons.map((season) => season.termName), ['Spring 2025']);
      // A document without examPeriod is a regular result.
      assert.deepEqual(result.seasons[0].regular, [{ courseCode: 'CSEN 102', courseName: 'Introduction to Computer Science', creditHours: 6, grade: 2, passed: true }]);
      assert.deepEqual(result.totals, { attemptedHours: 6, earnedHours: 6, gpa: 2 });
      assert.ok(!JSON.stringify(result).includes('MATH 103'));
    });

    await t.test('invalid academic years return 400; valid but unattended years return 404', async () => {
      for (const year of ['2025', '2025-2027', '2026-2025', 'abcd-efgh', '2025-2026x', '25-26', '2025_2026']) {
        for (const result of [await transcript(own, year), await get(`/me/transcripts/${year}`, ownCookie)]) {
          assert.equal(result.status, 400);
          assert.equal(result.body.error, 'Select a valid academic year such as 2025-2026.');
        }
      }
      for (const year of ['2026-2027', '2023-2024', '1999-2000']) {
        for (const result of [await transcript(own, year), await get(`/me/transcripts/${year}`, ownCookie)]) {
          assert.equal(result.status, 404);
          assert.equal(result.body.error, 'No transcript for this academic year.');
        }
      }
      assert.equal((await transcript(empty, '2025-2026')).status, 404);
    });

    await t.test('no private fields are returned and reading changes nothing', async () => {
      const before = await User.collection.findOne({ _id: own._id });
      const recordsBefore = await AcademicRecord.countDocuments();
      for (const result of [await transcript(own, '2025-2026'), await transcript(own, '2025-2026', await cookieFor(coordinator)), await get('/me/transcripts/2025-2026', ownCookie), await years(own)]) {
        const text = JSON.stringify(result.body);
        for (const secret of ['passwordHash', 'private', 'PRIVATE', 'advisorAssignment', 'studentProfile', '_id', String(own._id), String(advisor._id), own.email]) {
          assert.ok(!text.includes(secret), `response must not contain ${secret}`);
        }
      }
      const body = (await transcript(own, '2025-2026')).body.transcript;
      assert.deepEqual(Object.keys(body).sort(), ['academicYear', 'seasons', 'student', 'totals']);
      assert.deepEqual(Object.keys(body.student).sort(), ['fullName', 'major', 'studentId']);
      const missing = (await years(incomplete)).body;
      assert.deepEqual(missing, { years: [] });
      assert.deepEqual(await User.collection.findOne({ _id: own._id }), before);
      assert.equal(await AcademicRecord.countDocuments(), recordsBefore);
    });

    await t.test('requirement 54 history keeps its shape and uses the latest result of each course', async () => {
      const history = (await get('/me', ownCookie)).body.academicHistory;
      assert.deepEqual(Object.keys(history).sort(), ['completed', 'current', 'programMajor', 'remaining', 'student', 'summary']);
      assert.deepEqual(Object.keys(history.completed[0]).sort(), ['courseCode', 'courseName', 'creditHours', 'examPeriod', 'grade', 'passed', 'termName', 'transferCredit']);
      assert.equal(history.completed.length, 8);
      // Every attempt is still listed, but the GPA uses each course's latest result: MATH second
      // makeup 3.0×4, PHYS Summer 2026 0.7×2, CSEN 202 2.0×6 and CSEN 102 Spring 2025 2.0×6 (the
      // undated record sorts first). 37.4 / 18 = 2.077…
      assert.deepEqual(history.summary, { gpa: 2.08, completedHours: 18 });
    });

    await t.test('exam periods are validated and default to regular', async () => {
      await assert.rejects(AcademicRecord.create(record(empty, physics, 'completed', { grade: 2.0, examPeriod: 'third_makeup' })));
      const saved = await AcademicRecord.create(record(empty, physics, 'completed', { termName: 'Winter 2031', grade: 2.0 }));
      assert.equal(saved.examPeriod, 'regular');
      await AcademicRecord.deleteOne({ _id: saved._id });
    });

    await t.test('membership removal revokes Advisor access, including existing sessions', async () => {
      await AdvisorMembership.updateOne({ advisor: advisor._id }, { $set: { status: 'removed' } });
      assert.equal((await years(own)).status, 403);
      assert.equal((await transcript(own, '2025-2026')).status, 403);
      await AdvisorMembership.updateOne({ advisor: advisor._id }, { $set: { status: 'active' } });
      assert.equal((await years(own)).status, 200);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
