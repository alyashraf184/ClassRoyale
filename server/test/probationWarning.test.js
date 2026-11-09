import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import AcademicStanding from '../src/models/AcademicStanding.js';
import { hasTwoConsecutiveProbationSemesters, probationWarningEmail, recordAcademicStanding, warningDateForTerm } from '../src/services/probationWarningService.js';

const standing = (value, season = 'Spring', year = 2026, termStart = `${year}-05-01T00:00:00.000Z`) => ({
  standing: value,
  term: { season, year, termStart: new Date(termStart), termEnd: new Date(`${year}-08-01T00:00:00.000Z`) },
});

test('requirement 118 waits until one day after the latest probation semester ends', () => {
  const latest = standing('Probation', 'Winter', 2026, '2026-10-01T00:00:00.000Z');
  const previous = standing('Probation', 'Spring', 2026, '2026-03-01T00:00:00.000Z');
  assert.equal(hasTwoConsecutiveProbationSemesters([latest, previous]), true);
  const warningDate = warningDateForTerm(latest.term);
  assert.equal(warningDate.toISOString(), '2026-08-02T00:00:00.000Z');
  assert.equal(warningDate > new Date('2026-08-01T23:59:59.999Z'), true);
  assert.equal(warningDate <= new Date('2026-08-02T00:00:00.000Z'), true);
});

test('requirement 118 detects exactly two latest consecutive probation semesters', () => {
  assert.equal(hasTwoConsecutiveProbationSemesters([
    standing('Probation', 'Winter', 2026, '2026-10-01T00:00:00.000Z'),
    standing('Probation', 'Spring', 2026, '2026-03-01T00:00:00.000Z'),
  ]), true);
  assert.equal(hasTwoConsecutiveProbationSemesters([standing('Probation', 'Spring', 2026), standing('Good standing', 'Winter', 2026)]), false);
  assert.equal(hasTwoConsecutiveProbationSemesters([standing('Probation')]), false);
  assert.equal(hasTwoConsecutiveProbationSemesters([
    standing('Good standing', 'Summer', 2026, '2026-09-01T00:00:00.000Z'),
    standing('Probation', 'Spring', 2026, '2026-05-01T00:00:00.000Z'),
    standing('Probation', 'Winter', 2026, '2026-01-01T00:00:00.000Z'),
  ]), false);
  assert.equal(hasTwoConsecutiveProbationSemesters([
    standing('Probation', 'Spring', 2028, '2028-03-01T00:00:00.000Z'),
    standing('Probation', 'Winter', 2028, '2027-10-01T00:00:00.000Z'),
  ]), true);
});

test('requirement 118 warning identifies the second probation term and termination risk', () => {
  const email = probationWarningEmail(
    { _id: 'student-id', fullName: 'Advising Student', email: 'student@guc.edu.eg' },
    { _id: 'term-id', term: { name: 'Spring 2026' } },
  );
  assert.equal(email.to, 'student@guc.edu.eg');
  assert.match(email.subject, /academic standing/i);
  assert.match(email.text, /two consecutive semesters/i);
  assert.match(email.text, /termination from the university/i);
  assert.match(email.messageId, /student-id/);
});

test('requirement 118 sends once after the second recorded probation semester', { concurrency: false }, async () => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  await connectToTestDatabase(databaseName);
  try {
    await Promise.all([User.init(), Term.init(), AcademicStanding.init()]);
    const student = await User.create({
      fullName: 'Probation Student',
      email: `probation.${databaseName}@student.guc.edu.eg`,
      passwordHash: 'private',
      role: 'advising_student',
      studentProfile: { studentId: '55-1001' },
    });

    const makeTerm = (name, termStart, termEnd) => Term.create({
      name, season: name.split(' ')[0], year: Number(name.split(' ')[1]),
      termStart, termEnd, teachingStart: termStart,
      teachingEnd: termEnd, advisingDeadline: termStart, swapDeadline: termStart,
    });
    const first = await makeTerm('Winter 2026', new Date('2026-01-01'), new Date('2026-02-28'));
    const second = await makeTerm('Spring 2026', new Date('2026-05-01'), new Date('2026-08-31'));
    const sent = [];
    const sendEmail = async (user, standing) => sent.push(probationWarningEmail(user, standing));

    const firstResult = await recordAcademicStanding({ studentId: student._id, termId: first._id, standing: 'Probation', sendEmail });
    const secondResult = await recordAcademicStanding({ studentId: student._id, termId: second._id, standing: 'Probation', sendEmail });
    await recordAcademicStanding({ studentId: student._id, termId: second._id, standing: 'Probation', sendEmail });

    assert.equal(firstResult.warning.sent, false);
    assert.equal(secondResult.warning.sent, true);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /Spring 2026/);
    assert.equal(await AcademicStanding.countDocuments({ student: student._id, 'probationWarning.status': 'sent' }), 1);
  } finally {
    await dropTestDatabase(databaseName);
  }
});
