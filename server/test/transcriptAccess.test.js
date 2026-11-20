import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import User from '../src/models/User.js';
import router from '../src/routes/academicHistoryRoutes.js';

function transcriptSamples(t) {
  const id = () => new mongoose.Types.ObjectId();
  function user(fullName, role, studentId) {
    return { _id: id(), fullName, role, isActive: true, studentProfile: { studentId, major: 'CSEN' } };
  }
  const own = user('Lea Stone', 'advising_student', '64-00123');
  const empty = user('Sam Rose', 'advising_student', '64-00456');
  const advisor = user('Alex Moss', 'advisor'), coordinator = user('Mia Jones', 'coordinator');
  const course = id();
  const results = [
    ['Spring 2025', 'regular', 2], ['Winter 2025', 'regular', 5], ['Winter 2025', 'first_makeup', 4.3],
    ['Winter 2025', 'second_makeup', 2], ['Spring 2026', 'regular', 2], ['Summer 2026', 'regular', 3],
  ].map(([termName, examPeriod, grade]) => ({
    student: own._id, course, courseCode: 'MATH 103', courseName: 'Mathematics I',
    creditHours: 4, status: 'completed', termName, examPeriod, grade,
  }));
  t.mock.method(User.collection, 'findOne', async (query) =>
    [own, empty, advisor, coordinator].find((u) => u._id.equals(query._id) && (!query.role || u.role === query.role)) ?? null);
  t.mock.method(AdvisorMembership.collection, 'findOne', async (query) => query.advisor.equals(advisor._id) ? { _id: id() } : null);
  t.mock.method(AcademicRecord.collection, 'find', (query) => ({
    toArray: async () => results.filter((r) => r.student.equals(query.student) && r.status === query.status),
  }));
  function get(url, actor) {
    return new Promise((resolve, reject) => {
      const req = { method: 'GET', url, session: { userId: actor?._id } };
      const headers = {};
      const res = { statusCode: 200, status(code) { this.statusCode = code; return this; },
        set(key, value) { Object.assign(headers, typeof key === 'string' ? { [key]: value } : key); return this; },
        json(body) { resolve({ status: this.statusCode, headers, body }); },
        end(body) { resolve({ status: this.statusCode, headers, body }); } };
      router.handle(req, res, (err) => reject(err || new Error('Transcript route missing')));
    });
  }
  return { own, empty, advisor, coordinator, get };
}

test('55 the transcript routes isolate students and select the requested year and exam periods', async (t) => {
  const { own, empty, advisor, coordinator, get } = transcriptSamples(t);
  assert.deepEqual((await get('/me/transcripts', own)).body.years, ['2025-2026', '2024-2025']);
  assert.deepEqual((await get('/me/transcripts', empty)).body.years, []);
  const path = '/students/' + own._id + '/transcripts/2025-2026';
  assert.equal((await get(path, empty)).status, 403);
  assert.equal((await get('/me/transcripts/2025-2026', empty)).status, 404);
  for (const [url, actor] of [['/me/transcripts/2025-2026', own], [path, advisor], [path, coordinator]]) {
    const result = await get(url, actor);
    assert.equal(result.status, 200);
    const transcript = result.body.transcript;
    assert.equal(transcript.student.fullName, own.fullName);
    assert.deepEqual(transcript.seasons.map((row) => row.season), ['Winter', 'Spring', 'Summer']);
    assert.deepEqual(['regular', 'firstMakeup', 'secondMakeup'].map((p) => transcript.seasons[0][p][0].grade), [5, 4.3, 2]);
    assert.equal(transcript.totals.earnedHours, 4);
  }
  assert.equal((await get('/me/transcripts/2024-2025', own)).body.transcript.seasons[0].termName, 'Spring 2025');
});

test('56 students download their own displayed year and both staff roles can download a selected student', async (t) => {
  const { own, empty, advisor, coordinator, get } = transcriptSamples(t);
  const staffPath = '/students/' + own._id + '/transcripts/2025-2026/pdf';
  assert.equal((await get(staffPath, empty)).status, 403);
  assert.equal((await get('/me/transcripts/2025-2026/pdf', empty)).status, 404);
  for (const [url, actor, year] of [['/me/transcripts/2024-2025/pdf', own, '2024-2025'],
    [staffPath, advisor, '2025-2026'], [staffPath, coordinator, '2025-2026']]) {
    const result = await get(url, actor);
    assert.equal(result.status, 200);
    assert.equal(result.headers['Content-Disposition'], 'attachment; filename="transcript-64-00123-' + year + '.pdf"');
    assert.equal(result.headers['Content-Type'], 'application/pdf');
    assert.equal(result.body.byteLength, Number(result.headers['Content-Length']));
    assert.equal(result.body.subarray(0, 5).toString(), '%PDF-');
  }
});
