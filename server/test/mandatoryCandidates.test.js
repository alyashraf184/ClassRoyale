import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import Term from '../src/models/Term.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import MandatoryCourseRemoval from '../src/models/MandatoryCourseRemoval.js';
import academicHistoryRouter from '../src/routes/academicHistoryRoutes.js';
import mandatoryCandidateRouter from '../src/routes/mandatoryCandidateRoutes.js';
import { termOrderOf } from '../src/services/academicHistoryService.js';

// Needs no database.
test('requirement 61: term order follows the academic year, then the exam period', () => {
  const order = (termName, examPeriod) => termOrderOf({ termName, examPeriod });
  assert.ok(order('Winter 2025') < order('Spring 2026'));
  assert.ok(order('Spring 2026') < order('Summer 2026'));
  assert.ok(order('Summer 2026') < order('Winter 2026'));
  // Winter and Spring of one calendar year: Spring belongs to the earlier academic year.
  assert.ok(order('Spring 2025') < order('Winter 2025'));
  assert.ok(order('Winter 2025', 'regular') < order('Winter 2025', 'first_makeup'));
  assert.ok(order('Winter 2025', 'first_makeup') < order('Winter 2025', 'second_makeup'));
  assert.ok(order('Winter 2025', 'second_makeup') < order('Spring 2026'));
  assert.equal(order('Winter 2025'), termOrderOf({ term: { season: 'Winter', year: 2025 } }));
  assert.equal(order('Transfer credit'), null);
  assert.equal(termOrderOf({}), null);
});

test('requirement 61: failed and unattended courses as mandatory-course candidates', async (t) => {
  const databaseName = `batates_req61_test_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await mongoose.connect(`mongodb://127.0.0.1:27017/${databaseName}`, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([User.init(), Course.init(), Term.init(), AdvisorMembership.init(), AcademicRecord.init(), MandatoryCourseRemoval.init()]);
    const create = (name, role, extra = {}) => User.create({
      fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`, passwordHash: 'private', role, ...extra,
    });
    const advisor = await create('Advisor One', 'advisor');
    const otherAdvisor = await create('Advisor Two', 'advisor');
    const removed = await create('Removed Advisor', 'advisor');
    const coordinator = await create('Coordinator', 'coordinator');
    const admin = await create('Admin', 'administrator');
    const normal = await create('Normal Student', 'normal_student', { studentProfile: { studentId: '64-99999' } });
    await AdvisorMembership.create([
      { advisor: advisor._id, status: 'active' }, { advisor: otherAdvisor._id, status: 'active' }, { advisor: removed._id, status: 'removed' },
    ]);
    const own = await create('Alpha Student', 'advising_student', { studentProfile: {
      studentId: '64-12345', major: 'Computer Science', assignedAdvisor: advisor._id, scheduleStatus: 'PRIVATE-STATUS', academicStanding: 'PRIVATE-STANDING',
    } });
    const second = await create('Beta Student', 'advising_student', { studentProfile: { studentId: '64-23456', major: 'DMET', assignedAdvisor: otherAdvisor._id } });
    const clean = await create('Missing Profile Student', 'advising_student');
    const inactiveStudent = await create('Inactive Student', 'advising_student', { isActive: false });

    const course = (code, name, creditHours, recommendedSemester, extra = {}) => Course.create({
      code, name, creditHours, type: 'core', faculty: 'MET', recommendedSemester, offeringSeasons: ['Winter'], ...extra,
    });
    const programming = await course('CSEN 102', 'Introduction to Computer Science', 6, 1);
    const maths = await course('MATH 103', 'Mathematics I', 4, 1, { offeringSeasons: ['Winter', 'Summer'] });
    const physics = await course('PHYS 101', 'Physics I', 2, 1);
    const chemistry = await course('CHEM 102', 'Engineering Chemistry', 2, 1);
    const humanities = await course('HUMA 101', 'Academic English', 2, 1);
    const programming2 = await course('CSEN 202', 'Introduction to Computer Programming', 6, 2, { prerequisites: ['CSEN 102'], offeringSeasons: ['Spring'] });
    const structures = await course('CSEN 301', 'Data Structures and Algorithms', 4, 3, { prerequisites: ['CSEN 202', 'MATH 103'] });
    const logic = await course('ELCT 201', 'Digital Logic Design', 4, 3);
    const lab = await course('CSEN 401', 'Computer Programming Lab', 4, 4, { offeringSeasons: ['Spring'] });
    const concepts = await course('CSEN 403', 'Concepts of Programming Languages', 4, 4, { offeringSeasons: ['Spring'] });
    const retired = await course('OLDC 100', 'Retired Course', 3, 2);

    const winter2024 = await Term.create({ name: 'Winter 2024', season: 'Winter', year: 2024,
      termStart: new Date('2024-10-01'), termEnd: new Date('2025-01-31'), teachingStart: new Date('2024-10-01'), teachingEnd: new Date('2025-01-01'),
      advisingDeadline: new Date('2024-10-15'), swapDeadline: new Date('2024-10-15'),
    });
    const record = (student, source, status, extra = {}) => ({
      student: student._id, course: source._id, courseCode: source.code, courseName: source.name, creditHours: source.creditHours, status, ...extra,
    });
    const completed = (source, termName, grade, extra = {}) => record(own, source, 'completed', { termName, grade, ...extra });
    await AcademicRecord.create([
      // Failed, then passed later: not a candidate.
      completed(programming, 'Winter 2023', 4.3), completed(programming, 'Spring 2024', 2.0),
      // Failed in the exam and its first makeup, never passed: mandatory.
      completed(maths, 'Winter 2023', 5.0), completed(maths, 'Winter 2023', 4.7, { examPeriod: 'first_makeup' }),
      // Failed, with a removal decided below.
      completed(chemistry, 'Winter 2023', 5.0), completed(logic, 'Spring 2024', 4.3),
      // Failed, then a passing attempt with no term (a transfer credit): cleared.
      completed(humanities, 'Winter 2023', 5.0), completed(humanities, 'Transfer credit', 2.3),
      // Passed after an unattended term (added later), so only the pass exists for now.
      completed(programming2, 'Spring 2025', 2.7),
      // Failed in a linked term, unattended later, and being taken now.
      record(own, structures, 'completed', { term: winter2024._id, grade: 5.0 }), record(own, structures, 'current', { termName: 'Winter 2025' }),
      // Passed first, failed a later retake: mandatory by the "no later pass" rule.
      completed(lab, 'Spring 2024', 2.0), completed(lab, 'Winter 2024', 4.3),
      // Failed in the exam, passed in the second makeup of the same term: cleared.
      completed(concepts, 'Spring 2025', 5.0), completed(concepts, 'Spring 2025', 3.7, { examPeriod: 'second_makeup' }),
      // Its course is deleted from the catalogue below.
      completed(retired, 'Winter 2023', 4.7),
      // Another student's failure must never leak into Alpha's candidates.
      record(second, physics, 'completed', { termName: 'Winter 2024', grade: 5.0 }),
    ]);
    await Course.deleteOne({ _id: retired._id });

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (req, res) => { req.session.userId = req.params.id; res.sendStatus(204); });
    app.use('/api/academic-history', academicHistoryRouter);
    app.use('/api/mandatory-candidates', mandatoryCandidateRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    async function call(method, path, auth, body) {
      const response = await fetch(`${base}/api${path}`, {
        method, headers: { ...(auth ? { Cookie: auth } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
      });
      const type = response.headers.get('content-type') ?? '';
      const buffer = Buffer.from(await response.arrayBuffer());
      return { status: response.status, type, disposition: response.headers.get('content-disposition'), buffer, body: type.includes('application/json') ? JSON.parse(buffer.toString()) : null };
    }
    const advisorCookie = await cookieFor(advisor);
    const candidates = (student, auth = advisorCookie) => call('GET', `/mandatory-candidates/students/${student._id}`, auth);
    const codes = (list) => list.map((row) => row.courseCode);

    // Requirement 54–56 output before any 'unattended' record exists.
    const history = () => call('GET', `/academic-history/students/${own._id}`, advisorCookie);
    const years = () => call('GET', `/academic-history/students/${own._id}/transcripts`, advisorCookie);
    const transcript = (year) => call('GET', `/academic-history/students/${own._id}/transcripts/${year}`, advisorCookie);
    const pdf = (year) => call('GET', `/academic-history/students/${own._id}/transcripts/${year}/pdf`, advisorCookie);
    const before = { history: (await history()).body, years: (await years()).body, transcript: (await transcript('2024-2025')).body, pdf: await pdf('2024-2025') };
    assert.equal(before.pdf.status, 200);

    await AcademicRecord.create([
      record(own, physics, 'unattended', { term: winter2024._id }),
      record(own, programming2, 'unattended', { termName: 'Spring 2024' }),
      record(own, structures, 'unattended', { termName: 'Spring 2025' }),
    ]);

    await t.test('unattended records leave requirements 54, 55 and 56 unchanged', async () => {
      assert.deepEqual((await history()).body, before.history);
      assert.deepEqual((await years()).body, before.years);
      assert.deepEqual((await transcript('2024-2025')).body, before.transcript);
      const after = await pdf('2024-2025');
      assert.deepEqual([after.status, after.type, after.disposition], [before.pdf.status, before.pdf.type, before.pdf.disposition]);
      assert.equal(after.buffer.subarray(0, 5).toString('latin1'), '%PDF-');
      // An unattended course is in none of the history lists except "remaining".
      const body = before.history.academicHistory;
      assert.ok(!body.completed.some((row) => row.courseCode === 'PHYS 101') && !body.current.some((row) => row.courseCode === 'PHYS 101'));
      assert.ok(body.remaining.some((row) => row.code === 'PHYS 101'));
      assert.ok(!JSON.stringify((await transcript('2024-2025')).body).includes('PHYS 101'));
    });

    await t.test('active Advisors and Coordinators may view any advising student; everyone else is refused', async () => {
      for (const viewer of [advisor, otherAdvisor, coordinator]) {
        const auth = await cookieFor(viewer);
        for (const target of [own, second, clean, inactiveStudent]) assert.equal((await candidates(target, auth)).status, 200);
      }
      for (const [user, expected] of [[null, 401], [admin, 403], [normal, 403], [removed, 403], [own, 403], [second, 403], [inactiveStudent, 401]]) {
        assert.equal((await candidates(own, user ? await cookieFor(user) : null)).status, expected);
      }
    });

    await t.test('targets that are not advising students return 404', async () => {
      for (const id of [normal._id, advisor._id, new mongoose.Types.ObjectId(), 'invalid']) {
        const result = await call('GET', `/mandatory-candidates/students/${id}`, advisorCookie);
        assert.equal(result.status, 404);
        assert.equal(result.body.error, 'Advising student not found.');
      }
    });

    await t.test('failed or unattended courses without a later pass are mandatory, ordered by semester then code', async () => {
      const { body } = await candidates(own);
      assert.deepEqual(body.student, { fullName: 'Alpha Student', studentId: '64-12345', major: 'Computer Science' });
      // Not candidates: CSEN 102 (failed then passed), CSEN 202 (unattended then passed),
      // HUMA 101 (cleared by an undated pass), CSEN 403 (passed in the second makeup).
      assert.deepEqual(codes(body.mandatory), ['CHEM 102', 'MATH 103', 'PHYS 101', 'CSEN 301', 'ELCT 201', 'CSEN 401', 'OLDC 100']);
      assert.deepEqual(body.removalApproved, []);
      assert.deepEqual(body.totals, { mandatoryCount: 7, mandatoryCreditHours: 23, removalApprovedCount: 0 });
      const row = (code) => body.mandatory.find((entry) => entry.courseCode === code);
      assert.deepEqual(row('MATH 103'), {
        courseCode: 'MATH 103', courseName: 'Mathematics I', creditHours: 4, reasons: ['failed'],
        lastAttempt: { termName: 'Winter 2023', grade: 4.7, status: 'completed' }, attemptsCount: 2,
        prerequisites: [], offeringSeasons: ['Winter', 'Summer'], currentlyEnrolled: false, inCatalogue: true,
      });
      assert.deepEqual(row('PHYS 101'), {
        courseCode: 'PHYS 101', courseName: 'Physics I', creditHours: 2, reasons: ['unattended'],
        lastAttempt: { termName: 'Winter 2024', grade: null, status: 'unattended' }, attemptsCount: 1,
        prerequisites: [], offeringSeasons: ['Winter'], currentlyEnrolled: false, inCatalogue: true,
      });
      // Failed and unattended across attempts: one entry with both reasons, still in progress.
      assert.deepEqual(row('CSEN 301'), {
        courseCode: 'CSEN 301', courseName: 'Data Structures and Algorithms', creditHours: 4, reasons: ['failed', 'unattended'],
        lastAttempt: { termName: 'Spring 2025', grade: null, status: 'unattended' }, attemptsCount: 2,
        prerequisites: [{ code: 'CSEN 202', passed: true }, { code: 'MATH 103', passed: false }], offeringSeasons: ['Winter'], currentlyEnrolled: true, inCatalogue: true,
      });
      // Passed first, failed a later retake.
      assert.deepEqual(row('CSEN 401').reasons, ['failed']);
      assert.deepEqual(row('CSEN 401').lastAttempt, { termName: 'Winter 2024', grade: 4.3, status: 'completed' });
      // Deleted from the catalogue: listed from the record's snapshots, after catalogue courses.
      assert.deepEqual(row('OLDC 100'), {
        courseCode: 'OLDC 100', courseName: 'Retired Course', creditHours: 3, reasons: ['failed'],
        lastAttempt: { termName: 'Winter 2023', grade: 4.7, status: 'completed' }, attemptsCount: 1,
        prerequisites: [], offeringSeasons: [], currentlyEnrolled: false, inCatalogue: false,
      });
    });

    await t.test('students without failed or unattended courses have no candidates', async () => {
      for (const target of [clean, inactiveStudent]) {
        const { body } = await candidates(target);
        assert.deepEqual([body.mandatory, body.removalApproved], [[], []]);
        assert.deepEqual(body.totals, { mandatoryCount: 0, mandatoryCreditHours: 0, removalApprovedCount: 0 });
      }
      assert.deepEqual((await candidates(clean)).body.student, { fullName: 'Missing Profile Student', studentId: null, major: null });
      assert.deepEqual(codes((await candidates(second)).body.mandatory), ['PHYS 101']);
    });

    const removal = (source, status, extra = {}) => ({
      student: own._id, course: source._id, courseCode: source.code, status, approvedAt: new Date('2025-09-01T09:00:00Z'),
      approvedBy: { user: coordinator._id, fullName: coordinator.fullName, role: coordinator.role }, ...extra,
    });

    await t.test('an approved removal moves the course out of the mandatory list; a revoked one does not', async () => {
      await MandatoryCourseRemoval.create([
        removal(chemistry, 'approved', { reason: 'Replaced in the updated study plan.' }),
        removal(logic, 'revoked', { reason: 'Approved by mistake.' }),
        // An approval for a course that is not a candidate, and one for another student, change nothing.
        removal(programming, 'approved'),
        { ...removal(maths, 'approved'), student: second._id },
      ]);
      const { body } = await candidates(own);
      assert.deepEqual(codes(body.mandatory), ['MATH 103', 'PHYS 101', 'CSEN 301', 'ELCT 201', 'CSEN 401', 'OLDC 100']);
      assert.deepEqual(codes(body.removalApproved), ['CHEM 102']);
      assert.deepEqual(body.removalApproved[0].removal, {
        approvedAt: '2025-09-01T09:00:00.000Z', approvedBy: { fullName: 'Coordinator', role: 'coordinator' }, reason: 'Replaced in the updated study plan.',
      });
      assert.deepEqual(body.removalApproved[0].reasons, ['failed']);
      assert.deepEqual(body.totals, { mandatoryCount: 6, mandatoryCreditHours: 21, removalApprovedCount: 1 });

      // Revoking the approval makes the course mandatory again.
      await MandatoryCourseRemoval.updateOne({ student: own._id, course: chemistry._id }, { $set: { status: 'revoked' } });
      const revoked = (await candidates(own)).body;
      assert.equal(codes(revoked.mandatory)[0], 'CHEM 102');
      assert.deepEqual(revoked.totals, { mandatoryCount: 7, mandatoryCreditHours: 23, removalApprovedCount: 0 });
      // A new approval is a new document next to the revoked one.
      await MandatoryCourseRemoval.create(removal(chemistry, 'approved'));
      assert.deepEqual(codes((await candidates(own)).body.removalApproved), ['CHEM 102']);
      assert.equal((await candidates(own)).body.removalApproved[0].removal.reason, null);
    });

    await t.test('a later pass clears a candidate', async () => {
      await AcademicRecord.create(completed(maths, 'Summer 2024', 3.3));
      const { body } = await candidates(own);
      assert.ok(!codes(body.mandatory).includes('MATH 103'));
      // MATH 103 is now a passed prerequisite of CSEN 301.
      assert.deepEqual(body.mandatory.find((entry) => entry.courseCode === 'CSEN 301').prerequisites, [{ code: 'CSEN 202', passed: true }, { code: 'MATH 103', passed: true }]);
      assert.deepEqual(body.totals, { mandatoryCount: 5, mandatoryCreditHours: 17, removalApprovedCount: 1 });
    });

    await t.test('record and removal rules are validated', async () => {
      await assert.rejects(AcademicRecord.create(record(clean, physics, 'unattended', { termName: 'Winter 2024', grade: 5.0 })));
      await assert.rejects(AcademicRecord.create(record(clean, physics, 'unattended')));
      await assert.rejects(AcademicRecord.create(record(clean, physics, 'unattended', { termName: 'Sometime' })));
      assert.equal(await AcademicRecord.countDocuments({ student: clean._id }), 0);
      // At most one approval in force per student and course; revoked records are history.
      await assert.rejects(MandatoryCourseRemoval.create(removal(chemistry, 'approved')));
      await MandatoryCourseRemoval.create(removal(chemistry, 'revoked'));
      await assert.rejects(MandatoryCourseRemoval.create(removal(physics, 'pending')));
      await assert.rejects(MandatoryCourseRemoval.create(removal(physics, 'approved', { reason: 'x'.repeat(501) })));
    });

    await t.test('the feature is read-only: no write routes, and reading changes nothing', async () => {
      const snapshot = async () => [
        await AcademicRecord.collection.find().sort({ _id: 1 }).toArray(), await MandatoryCourseRemoval.collection.find().sort({ _id: 1 }).toArray(),
        await User.collection.find().sort({ _id: 1 }).toArray(), await Course.collection.find().sort({ _id: 1 }).toArray(),
      ];
      const stored = await snapshot();
      for (const viewer of [advisor, coordinator]) {
        const auth = await cookieFor(viewer);
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
          for (const path of [`/mandatory-candidates/students/${own._id}`, `/mandatory-candidates/students/${own._id}/removals`, '/mandatory-candidates/removals']) {
            const result = await call(method, path, auth, method === 'DELETE' ? undefined : { course: String(physics._id), status: 'approved' });
            assert.equal(result.status, 404, `${method} ${path}`);
          }
        }
        await candidates(own, auth);
        await candidates(clean, auth);
      }
      assert.deepEqual(await snapshot(), stored);
    });

    await t.test('no private fields are returned', async () => {
      for (const result of [await candidates(own), await candidates(own, await cookieFor(coordinator))]) {
        assert.deepEqual(Object.keys(result.body).sort(), ['mandatory', 'removalApproved', 'student', 'totals']);
        assert.deepEqual(Object.keys(result.body.student).sort(), ['fullName', 'major', 'studentId']);
        const text = JSON.stringify(result.body);
        for (const secret of ['passwordHash', 'private', 'PRIVATE', 'advisorAssignment', 'studentProfile', '_id', '"user"', '@guc.edu.eg', String(own._id), String(coordinator._id), String(chemistry._id)]) {
          assert.ok(!text.includes(secret), `response must not contain ${secret}`);
        }
      }
    });

    await t.test('membership removal revokes Advisor access, including existing sessions', async () => {
      await AdvisorMembership.updateOne({ advisor: advisor._id }, { $set: { status: 'removed' } });
      assert.equal((await candidates(own)).status, 403);
      await AdvisorMembership.updateOne({ advisor: advisor._id }, { $set: { status: 'active' } });
      assert.equal((await candidates(own)).status, 200);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (mongoose.connection.readyState === 1) {
      assert.equal(mongoose.connection.name, databaseName);
      assert.match(databaseName, /^batates_req61_test_[a-f0-9]{32}$/);
      await mongoose.connection.dropDatabase();
    }
    await mongoose.disconnect();
  }
});
