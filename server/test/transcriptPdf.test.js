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
import { renderTranscriptPdf, transcriptPdfFilename } from '../src/services/transcriptPdfService.js';

function assertPdf(buffer) {
  assert.ok(Buffer.isBuffer(buffer));
  assert.equal(buffer.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(buffer.includes('%%EOF'));
}
const pageCount = (buffer) => buffer.toString('latin1').match(/\/Type \/Page(?!s)/g).length;

// The renderer needs no database: it only receives the transcript object.
test('requirement 56: renderTranscriptPdf turns a requirement 55 transcript into a PDF', async (t) => {
  const row = (courseCode, grade, passed) => ({ courseCode, courseName: 'Mathematics I', creditHours: 4, grade, passed });
  const withMakeups = {
    student: { fullName: 'Alpha Student', studentId: '64-12345', major: 'CSEN' },
    academicYear: '2025-2026',
    seasons: [
      { season: 'Winter', termName: 'Winter 2025', regular: [row('MATH 103', 5, false)], firstMakeup: [row('MATH 103', 4.3, false)],
        secondMakeup: [row('MATH 103', 3, true)], totals: { attemptedHours: 4, earnedHours: 4, gpa: 4.1 } },
      { season: 'Spring', termName: 'Spring 2026', regular: [row('CSEN 202', 2, true)], totals: { attemptedHours: 4, earnedHours: 4, gpa: 2 } },
    ],
    totals: { attemptedHours: 8, earnedHours: 8, gpa: 3.58 },
  };

  await t.test('a transcript with makeup sections', async () => {
    const pdf = await renderTranscriptPdf(withMakeups);
    assertPdf(pdf);
    assert.equal(pageCount(pdf), 1);
  });

  await t.test('a transcript without makeup sections', async () => {
    assertPdf(await renderTranscriptPdf({ ...withMakeups, seasons: [withMakeups.seasons[1]] }));
  });

  await t.test('missing values are printed instead of failing', async () => {
    assertPdf(await renderTranscriptPdf({
      student: { fullName: 'Missing Profile Student', studentId: null, major: null }, academicYear: '2025-2026',
      seasons: [{ season: 'Summer', termName: 'Summer 2026', regular: [{ courseCode: 'PHYS 101', courseName: null, creditHours: null, grade: null, passed: false }],
        totals: { attemptedHours: 0, earnedHours: 0, gpa: null } }],
      totals: { attemptedHours: 0, earnedHours: 0, gpa: null },
    }));
  });

  await t.test('a long transcript continues on further pages', async () => {
    const regular = Array.from({ length: 90 }, (_, index) => row(`CSEN ${100 + index}`, 2, true));
    const [winter, spring] = withMakeups.seasons;
    const transcript = { ...withMakeups, seasons: [winter, { ...spring, regular }] };
    const pdf = await renderTranscriptPdf(transcript);
    assertPdf(pdf);
    assert.ok(pageCount(pdf) > 1);
    assert.equal(pageCount(await renderTranscriptPdf(transcript, winter)), 1, 'a Winter download excludes the Spring pages');
  });

  await t.test('file names keep only letters, digits, hyphens and underscores', () => {
    assert.equal(transcriptPdfFilename(withMakeups), 'transcript-64-12345-2025-2026.pdf');
    for (const [studentId, expected] of [['A/B 7?".x_1', 'transcript-AB7x_1-2025-2026.pdf'], [null, 'transcript-student-2025-2026.pdf'], ['../..', 'transcript-student-2025-2026.pdf'], ['??', 'transcript-student-2025-2026.pdf']]) {
      assert.equal(transcriptPdfFilename({ student: { studentId }, academicYear: '2025-2026' }), expected);
    }
  });
});

test('requirement 56: download the displayed transcript as a PDF', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), Course.init(), Term.init(), AdvisorMembership.init(), AcademicRecord.init()]);
    const create = (name, role, extra = {}) => User.create({
      fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`, passwordHash: 'private', role, ...extra,
    });
    const advisor = await create('Advisor One', 'advisor');
    const removed = await create('Removed Advisor', 'advisor');
    const coordinator = await create('Coordinator', 'coordinator');
    const admin = await create('Admin', 'administrator');
    const normal = await create('Normal Student', 'normal_student', { studentProfile: { studentId: '64-99999', major: 'CSEN' } });
    await AdvisorMembership.create([{ advisor: advisor._id, status: 'active' }, { advisor: removed._id, status: 'removed' }]);
    const own = await create('Alpha Student', 'advising_student', { studentProfile: { studentId: '64-12345', major: 'CSEN', assignedAdvisor: advisor._id } });
    const oddId = await create('Beta Student', 'advising_student', { studentProfile: { studentId: '07-0001', major: 'DMET' } });
    const incomplete = await create('Missing Profile Student', 'advising_student');
    const inactiveStudent = await create('Inactive Student', 'advising_student', { isActive: false, studentProfile: { studentId: '64-55555' } });

    const maths = await Course.create({ code: 'MATH 103', name: 'Mathematics I', creditHours: 4, type: 'core', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'] });
    const record = (student, extra = {}) => ({
      student: student._id, course: maths._id, courseCode: maths.code, courseName: maths.name, creditHours: maths.creditHours, status: 'completed', ...extra,
    });
    await AcademicRecord.create([
      record(own, { termName: 'Winter 2025', grade: 5.0 }),
      record(own, { termName: 'Winter 2025', examPeriod: 'first_makeup', grade: 4.3 }),
      record(own, { termName: 'Winter 2025', examPeriod: 'second_makeup', grade: 3.0 }),
      record(own, { termName: 'Spring 2026', grade: 2.0 }),
      record(oddId, { termName: 'Spring 2026', grade: 1.7 }),
      record(incomplete, { termName: 'Summer 2026', grade: 2.3 }),
      record(inactiveStudent, { termName: 'Winter 2025', grade: 1.0 }),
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
    async function get(path, auth, accept = '*/*') {
      const response = await fetch(`${base}/api/academic-history${path}`, { headers: { Accept: accept, ...(auth && { Cookie: auth }) } });
      const type = response.headers.get('content-type') ?? '';
      const buffer = Buffer.from(await response.arrayBuffer());
      return { status: response.status, type, headers: response.headers, buffer, body: type.includes('application/json') ? JSON.parse(buffer.toString()) : null };
    }
    const advisorCookie = await cookieFor(advisor);
    const ownCookie = await cookieFor(own);
    const pdf = (student, year = '2025-2026', auth = advisorCookie) => get(`/students/${student._id}/transcripts/${year}/pdf`, auth);
    function assertDownload(result, filename) {
      assert.equal(result.status, 200);
      assert.equal(result.type, 'application/pdf');
      assert.equal(result.headers.get('content-disposition'), `attachment; filename="${filename}"`);
      assert.equal(result.headers.get('cache-control'), 'no-store');
      assert.equal(Number(result.headers.get('content-length')), result.buffer.length);
      assertPdf(result.buffer);
    }
    function assertJsonError(result, status, error) {
      assert.equal(result.status, status);
      assert.ok(result.type.includes('application/json'));
      assert.ok(!result.buffer.includes('%PDF-'));
      if (error) assert.equal(result.body.error, error);
    }

    await t.test('an Advising Student downloads only their own transcript', async () => {
      assertDownload(await get('/me/transcripts/2025-2026/pdf', ownCookie), 'transcript-64-12345-2025-2026.pdf');
      // A supplied id is ignored: the session decides whose transcript is produced.
      assertDownload(await get(`/me/transcripts/2025-2026/pdf?id=${oddId._id}&studentId=${oddId._id}`, ownCookie), 'transcript-64-12345-2025-2026.pdf');
      for (const target of [own, oddId]) assertJsonError(await pdf(target, '2025-2026', ownCookie), 403);
    });

    await t.test('only Advising Students may use the /me PDF route', async () => {
      for (const [user, expected] of [[null, 401], [normal, 403], [advisor, 403], [coordinator, 403], [admin, 403], [inactiveStudent, 401]]) {
        assertJsonError(await get('/me/transcripts/2025-2026/pdf', user ? await cookieFor(user) : null), expected);
      }
    });

    await t.test('student and staff downloads support an attended semester and the browser PDF transport', async () => {
      for (const [endpoint, auth] of [['/me', ownCookie], [`/students/${own._id}`, advisorCookie]]) {
        const path = `${endpoint}/transcripts/2025-2026/pdf`;
        const filename = 'transcript-64-12345-2025-2026-Winter.pdf';
        assertDownload(await get(`${path}?season=Winter`, auth), filename);
        const result = await get(`${path}?season=Winter`, auth, 'application/json');
        assert.equal(result.status, 200);
        assert.equal(result.body.filename, filename);
        assert.equal(result.headers.get('cache-control'), 'no-store');
        assertPdf(Buffer.from(result.body.data, 'base64'));
        assertJsonError(await get(`${path}?season=Summer`, auth), 404);
        assertJsonError(await get(`${path}?season=invalid`, auth), 400);
      }
    });

    await t.test('active Advisors and Coordinators download any advising student; everyone else is refused', async () => {
      for (const viewer of [advisor, coordinator]) {
        const auth = await cookieFor(viewer);
        assertDownload(await pdf(own, '2025-2026', auth), 'transcript-64-12345-2025-2026.pdf');
        assertDownload(await pdf(inactiveStudent, '2025-2026', auth), 'transcript-64-55555-2025-2026.pdf');
      }
      for (const [user, expected] of [[null, 401], [admin, 403], [normal, 403], [removed, 403]]) {
        assertJsonError(await pdf(own, '2025-2026', user ? await cookieFor(user) : null), expected);
      }
    });

    await t.test('targets that are not advising students return 404', async () => {
      for (const id of [normal._id, advisor._id, new mongoose.Types.ObjectId(), 'invalid']) {
        assertJsonError(await get(`/students/${id}/transcripts/2025-2026/pdf`, advisorCookie), 404, 'Advising student not found.');
      }
    });

    await t.test('file names use valid student IDs and fall back to "student"', async () => {
      assertDownload(await pdf(oddId), 'transcript-07-0001-2025-2026.pdf');
      assertDownload(await pdf(incomplete), 'transcript-student-2025-2026.pdf');
    });

    await t.test('invalid years return 400 and unattended years 404, as JSON', async () => {
      for (const year of ['2025', '2025-2027', 'abcd-efgh', '2025-2026x']) {
        for (const result of [await pdf(own, year), await get(`/me/transcripts/${year}/pdf`, ownCookie)]) {
          assertJsonError(result, 400, 'Select a valid academic year such as 2025-2026.');
        }
      }
      for (const result of [await pdf(own, '2023-2024'), await get('/me/transcripts/2023-2024/pdf', ownCookie)]) {
        assertJsonError(result, 404, 'No transcript for this academic year.');
      }
    });

    await t.test('the requirement 55 JSON routes are unchanged', async () => {
      const result = await get('/me/transcripts/2025-2026', ownCookie);
      assert.equal(result.status, 200);
      assert.deepEqual(Object.keys(result.body.transcript).sort(), ['academicYear', 'seasons', 'student', 'totals']);
      assert.deepEqual(Object.keys(result.body.transcript.seasons[0]).sort(), ['firstMakeup', 'regular', 'season', 'secondMakeup', 'termName', 'totals']);
      assert.deepEqual((await get('/me/transcripts', ownCookie)).body, { years: ['2025-2026'] });
      assertJsonError(await get('/me/transcripts/2025', ownCookie), 400, 'Select a valid academic year such as 2025-2026.');
    });

    await t.test('membership removal revokes Advisor downloads, including existing sessions', async () => {
      await AdvisorMembership.updateOne({ advisor: advisor._id }, { $set: { status: 'removed' } });
      assertJsonError(await pdf(own), 403);
      await AdvisorMembership.updateOne({ advisor: advisor._id }, { $set: { status: 'active' } });
      assertDownload(await pdf(own), 'transcript-64-12345-2025-2026.pdf');
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
