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
import CourseOffering from '../src/models/CourseOffering.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import SchedulingPreference from '../src/models/SchedulingPreference.js';
import { createSchedulingPreferenceRouter } from '../src/routes/schedulingPreferenceRoutes.js';
import { cairoDateOf, hasTermEnded, isAdvisingOpen } from '../src/services/advisingDeadlineService.js';
import { validatePreferenceShape } from '../src/validation/schedulingPreferenceValidation.js';

const day = (value) => new Date(`${value}T00:00:00.000Z`);
const ranked = (items) => items.map((item, index) => ({ ...item, rank: index + 1 }));

// These rules need no database.
test('requirement 57: the advising deadline ends with the deadline date in Cairo', async (t) => {
  await t.test('summer time (UTC+3): open until 23:59:59 Cairo, closed from midnight', () => {
    const term = { advisingDeadline: day('2026-10-20'), termEnd: day('2027-01-31') };
    assert.equal(cairoDateOf(new Date('2026-10-20T20:59:59Z')), '2026-10-20');
    assert.equal(isAdvisingOpen(term, new Date('2026-10-01T00:00:00Z')), true);
    assert.equal(isAdvisingOpen(term, new Date('2026-10-19T21:00:00Z')), true);
    assert.equal(isAdvisingOpen(term, new Date('2026-10-20T20:59:59Z')), true);
    // 21:00 UTC is already 00:00 on the 21st in Cairo; a fixed UTC+2 offset would still say open.
    assert.equal(isAdvisingOpen(term, new Date('2026-10-20T21:00:00Z')), false);
    assert.equal(isAdvisingOpen(term, new Date('2026-10-20T21:30:00Z')), false);
  });

  await t.test('winter time (UTC+2): the boundary moves by one hour', () => {
    const term = { advisingDeadline: day('2027-03-01'), termEnd: day('2027-06-30') };
    assert.equal(isAdvisingOpen(term, new Date('2027-03-01T21:59:59Z')), true);
    assert.equal(isAdvisingOpen(term, new Date('2027-03-01T22:00:00Z')), false);
  });

  await t.test('a term ends after its last date in Cairo', () => {
    const term = { advisingDeadline: day('2026-10-20'), termEnd: day('2027-01-31') };
    assert.equal(hasTermEnded(term, new Date('2027-01-31T21:59:59Z')), false);
    assert.equal(hasTermEnded(term, new Date('2027-01-31T22:00:00Z')), true);
  });
});

test('requirement 57: preference validation rules', async (t) => {
  const errors = (items, note) => validatePreferenceShape({ items: ranked(items), note }).fieldErrors;
  const offering = String(new mongoose.Types.ObjectId());

  await t.test('each type needs its own fields', () => {
    for (const item of [
      {}, { type: 'unknown' }, { type: 'prefer_day' }, { type: 'avoid_day', day: 'Friday' }, { type: 'day_off', day: 'sunday' },
      { type: 'prefer_time_range', startTime: '08:00' }, { type: 'avoid_time_range', day: 'Funday', startTime: '08:00', endTime: '10:00' },
      { type: 'prefer_time_range', startTime: '8:00', endTime: '10:00' }, { type: 'prefer_time_range', startTime: '24:00', endTime: '25:00' },
      { type: 'prefer_time_range', startTime: '10:00', endTime: '10:00' }, { type: 'avoid_time_range', startTime: '12:00', endTime: '09:00' },
      { type: 'preferred_group' }, { type: 'preferred_group', courseOffering: 'invalid', groupType: 'Lecture', groupNumber: 'L1' },
      { type: 'preferred_group', courseOffering: offering, groupType: 'Seminar', groupNumber: 'L1' },
      { type: 'preferred_group', courseOffering: offering, groupType: 'Lab', groupNumber: '  ' },
    ]) {
      assert.ok(errors([item])['items.0'], JSON.stringify(item));
    }
    assert.ok(validatePreferenceShape({ items: ['text', null] }).fieldErrors['items.1']);
    assert.ok(validatePreferenceShape({ items: [{ type: 'day_off', day: 'Sunday' }] }).fieldErrors['items.0']);
    assert.ok(validatePreferenceShape({ items: 'Sunday' }).fieldErrors.items);
    assert.ok(validatePreferenceShape({}).fieldErrors.items);
  });

  await t.test('valid items of every type pass and unused fields are null', () => {
    const result = validatePreferenceShape({ note: '  Morning classes please.  ', items: ranked([
      { type: 'day_off', day: 'Saturday' }, { type: 'prefer_day', day: 'Sunday' }, { type: 'avoid_day', day: 'Thursday' },
      { type: 'prefer_time_range', day: '', startTime: '08:30', endTime: '14:00' },
      { type: 'avoid_time_range', day: 'Monday', startTime: '16:00', endTime: '19:00' },
      { type: 'preferred_group', courseOffering: offering, groupType: 'Lecture', groupNumber: ' L1 ' },
    ]) });
    assert.deepEqual(result.fieldErrors, {});
    assert.equal(result.isValid, true);
    assert.equal(result.value.note, 'Morning classes please.');
    assert.equal(result.value.items[3].day, null);
    assert.equal(result.value.items[5].groupNumber, 'L1');
    assert.equal(result.value.items[0].startTime, null);
  });

  await t.test('ranks must be 1..N; the stored order follows the ranks', () => {
    const saturday = { type: 'day_off', day: 'Saturday' };
    const sunday = { type: 'prefer_day', day: 'Sunday' };
    for (const ranks of [[1, 3], [1, 1], [0, 1], [2, 3]]) {
      assert.ok(validatePreferenceShape({ items: [{ ...saturday, rank: ranks[0] }, { ...sunday, rank: ranks[1] }] }).fieldErrors.items, String(ranks));
    }
    assert.ok(validatePreferenceShape({ items: [{ ...saturday, rank: 1.5 }] }).fieldErrors['items.0']);
    const reordered = validatePreferenceShape({ items: [{ ...saturday, rank: 2 }, { ...sunday, rank: 1 }] });
    assert.equal(reordered.isValid, true);
    assert.deepEqual(reordered.value.items.map((item) => [item.rank, item.type]), [[1, 'prefer_day'], [2, 'day_off']]);
  });

  await t.test('duplicate items are rejected', () => {
    assert.ok(errors([{ type: 'avoid_day', day: 'Monday' }, { type: 'avoid_day', day: 'Monday' }])['items.1']);
    assert.ok(errors([{ type: 'prefer_time_range', startTime: '08:00', endTime: '10:00' }, { type: 'prefer_time_range', day: null, startTime: '08:00', endTime: '10:00' }])['items.1']);
    assert.ok(errors([
      { type: 'preferred_group', courseOffering: offering, groupType: 'Lab', groupNumber: 'B1' },
      { type: 'preferred_group', courseOffering: offering, groupType: 'Lab', groupNumber: 'B1' },
    ])['items.1']);
    assert.deepEqual(errors([{ type: 'avoid_day', day: 'Monday' }, { type: 'avoid_day', day: 'Tuesday' }]), {});
  });

  await t.test('contradictions are rejected on the lower-priority item', () => {
    const range = (type, dayName, startTime, endTime) => ({ type, day: dayName, startTime, endTime });
    for (const pair of [
      [{ type: 'prefer_day', day: 'Sunday' }, { type: 'avoid_day', day: 'Sunday' }],
      [{ type: 'avoid_day', day: 'Sunday' }, { type: 'prefer_day', day: 'Sunday' }],
      [{ type: 'day_off', day: 'Monday' }, { type: 'prefer_day', day: 'Monday' }],
      [{ type: 'prefer_time_range', day: 'Monday', startTime: '08:00', endTime: '10:00' }, { type: 'day_off', day: 'Monday' }],
      [range('prefer_time_range', 'Tuesday', '08:00', '12:00'), range('avoid_time_range', 'Tuesday', '11:00', '13:00')],
      [range('avoid_time_range', null, '08:00', '12:00'), range('prefer_time_range', 'Tuesday', '11:59', '13:00')],
      [range('prefer_time_range', null, '08:00', '12:00'), range('avoid_time_range', null, '09:00', '10:00')],
    ]) {
      const result = errors(pair);
      assert.match(result['items.1'] ?? '', /conflicts with your priority 1/, JSON.stringify(pair));
      assert.equal(result['items.0'], undefined);
    }
    // Not contradictions: different days, touching ranges, a day off that is also avoided,
    // and an any-day preferred range next to a day off.
    for (const pair of [
      [{ type: 'prefer_day', day: 'Sunday' }, { type: 'avoid_day', day: 'Monday' }],
      [range('prefer_time_range', 'Tuesday', '08:00', '12:00'), range('avoid_time_range', 'Tuesday', '12:00', '14:00')],
      [range('prefer_time_range', 'Tuesday', '08:00', '12:00'), range('avoid_time_range', 'Wednesday', '08:00', '12:00')],
      [{ type: 'day_off', day: 'Monday' }, { type: 'avoid_day', day: 'Monday' }],
      [{ type: 'day_off', day: 'Monday' }, range('prefer_time_range', null, '08:00', '12:00')],
      [{ type: 'day_off', day: 'Monday' }, range('avoid_time_range', 'Monday', '08:00', '12:00')],
    ]) {
      assert.deepEqual(errors(pair), {}, JSON.stringify(pair));
    }
  });

  await t.test('at most 20 items and a note of at most 500 characters', () => {
    const many = (count) => Array.from({ length: count }, (_, index) => ({ type: 'avoid_time_range', startTime: '08:00', endTime: `${String(9 + (index % 10)).padStart(2, '0')}:${String(index).padStart(2, '0')}` }));
    assert.deepEqual(errors(many(20)), {});
    assert.ok(errors(many(21)).items);
    assert.deepEqual(errors([], 'x'.repeat(500)), {});
    assert.ok(errors([], 'x'.repeat(501)).note);
    assert.ok(errors([], 42).note);
  });
});

test('requirement 57: Advising Students submit and update scheduling preferences', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), Course.init(), Term.init(), CourseOffering.init(), AdvisorMembership.init(), SchedulingPreference.init()]);
    const create = (name, role, extra = {}) => User.create({
      fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`, passwordHash: 'private', role, ...extra,
    });
    const advisor = await create('Advisor One', 'advisor');
    const coordinator = await create('Coordinator', 'coordinator');
    const admin = await create('Admin', 'administrator');
    const normal = await create('Normal Student', 'normal_student', { studentProfile: { studentId: '64-99999' } });
    await AdvisorMembership.create({ advisor: advisor._id, status: 'active' });
    const own = await create('Alpha Student', 'advising_student', { studentProfile: {
      studentId: '64-12345', major: 'CSEN', assignedAdvisor: advisor._id, scheduleStatus: 'Processed', blockingStep: 'Advisor review',
      processedSchedule: { processedAt: new Date('2026-09-01'), groupNumber: 'G1', courses: [{ courseCode: 'CSEN 301', creditHours: 6 }] },
    } });
    const other = await create('Beta Student', 'advising_student', { studentProfile: { studentId: '64-23456' } });
    const inactiveStudent = await create('Inactive Student', 'advising_student', { isActive: false });

    const term = (name, season, year, termStart, termEnd, advisingDeadline) => Term.create({
      name, season, year, termStart: day(termStart), termEnd: day(termEnd), teachingStart: day(termStart), teachingEnd: day(termEnd),
      advisingDeadline: day(advisingDeadline), swapDeadline: day(advisingDeadline),
    });
    const ended = await term('Spring 2026', 'Spring', 2026, '2026-02-15', '2026-06-30', '2026-03-01');
    const winter = await term('Winter 2026', 'Winter', 2026, '2026-10-01', '2027-01-31', '2026-10-20');
    const spring = await term('Spring 2027', 'Spring', 2027, '2027-02-15', '2027-06-30', '2027-03-01');

    const course = (code, name) => Course.create({ code, name, creditHours: 6, type: 'core', faculty: 'CSEN', recommendedSemester: 5, offeringSeasons: ['Winter'] });
    const databases = await course('CSEN 501', 'Databases I');
    const networks = await course('CSEN 503', 'Introduction to Communication Networks');
    const group = (type, groupNumber, dayName, startTime, endTime, assignedCount = 0) => ({ type, groupNumber, day: dayName, startTime, endTime, room: 'SECRET-ROOM', maxCapacity: 30, assignedCount });
    const published = await CourseOffering.create({ course: databases._id, term: winter._id, isPublished: true, instructors: ['SECRET-INSTRUCTOR'],
      lectureSlots: 2, tutorialSlots: 1, labSlots: 0,
      groups: [group('Lecture', 'L1', 'Sunday', '08:15', '09:45', 7), group('Tutorial', 'T1', 'Monday', '10:00', '11:30', 3)] });
    await assert.rejects(
      CourseOffering.create({ course: databases._id, term: winter._id, lectureSlots: 2, tutorialSlots: 0, labSlots: 0 }),
      /exactly 3/,
    );
    const unpublished = await CourseOffering.create({ course: networks._id, term: winter._id, isPublished: false, lectureSlots: 3, groups: [group('Lecture', 'L1', 'Tuesday', '08:15', '09:45')] });
    const otherTerm = await CourseOffering.create({ course: networks._id, term: spring._id, isPublished: true, lectureSlots: 3, groups: [group('Lecture', 'L1', 'Tuesday', '08:15', '09:45')] });

    let clock = new Date('2026-10-10T10:00:00Z');
    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (req, res) => { req.session.userId = req.params.id; res.sendStatus(204); });
    app.use('/api/scheduling-preferences', createSchedulingPreferenceRouter({ now: () => clock }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    async function call(method, path, auth, body) {
      const response = await fetch(`${base}/api/scheduling-preferences${path}`, {
        method, headers: { ...(auth ? { Cookie: auth } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, body: await response.json() };
    }
    const ownCookie = await cookieFor(own);
    const otherCookie = await cookieFor(other);
    const read = (termDoc = winter, auth = ownCookie) => call('GET', `/me/terms/${termDoc._id}`, auth);
    const save = (items, extra = {}, termDoc = winter, auth = ownCookie) => call('PUT', `/me/terms/${termDoc._id}`, auth, { items: ranked(items), ...extra });
    const groupItem = (offering, groupType = 'Lecture', groupNumber = 'L1', extra = {}) => ({ type: 'preferred_group', courseOffering: String(offering._id), groupType, groupNumber, ...extra });
    const fullSet = [
      { type: 'day_off', day: 'Saturday' }, { type: 'prefer_day', day: 'Sunday' }, { type: 'avoid_day', day: 'Thursday' },
      { type: 'prefer_time_range', day: null, startTime: '08:30', endTime: '14:00' },
      { type: 'avoid_time_range', day: 'Monday', startTime: '16:00', endTime: '19:00' },
      groupItem(published, 'Lecture', 'L1', { courseCode: 'FAKE 999', courseName: 'Client-supplied name' }),
    ];

    await t.test('only Advising Students may use scheduling preferences', async () => {
      for (const [user, expected] of [[null, 401], [normal, 403], [advisor, 403], [coordinator, 403], [admin, 403], [inactiveStudent, 401]]) {
        const auth = user ? await cookieFor(user) : null;
        assert.equal((await call('GET', '/me/terms', auth)).status, expected);
        assert.equal((await read(winter, auth)).status, expected);
        assert.equal((await save(fullSet, { expectedVersion: 0 }, winter, auth)).status, expected);
      }
      assert.equal(await SchedulingPreference.countDocuments(), 0);
    });

    await t.test('lists terms that have not ended, newest first, with their deadline state', async () => {
      const result = await call('GET', '/me/terms', ownCookie);
      assert.equal(result.status, 200);
      assert.deepEqual(result.body.terms, [
        { id: String(spring._id), name: 'Spring 2027', advisingDeadline: '2027-03-01T00:00:00.000Z', isOpen: true, hasPreferences: false },
        { id: String(winter._id), name: 'Winter 2026', advisingDeadline: '2026-10-20T00:00:00.000Z', isOpen: true, hasPreferences: false },
      ]);
    });

    await t.test('a term opens with no preferences and the picker options', async () => {
      const result = await read();
      assert.equal(result.status, 200);
      assert.deepEqual(result.body.term, { id: String(winter._id), name: 'Winter 2026', season: 'Winter', year: 2026, advisingDeadline: '2026-10-20T00:00:00.000Z' });
      assert.equal(result.body.isOpen, true);
      assert.equal(result.body.preferences, null);
      assert.deepEqual(result.body.options.days, ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']);
      // Only published offerings in the selected term are available; capacity, rooms and instructors stay private.
      assert.deepEqual(result.body.options.offerings, [
        { id: String(published._id), courseCode: 'CSEN 501', courseName: 'Databases I', groups: [
          { groupType: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:15', endTime: '09:45' },
          { groupType: 'Tutorial', groupNumber: 'T1', day: 'Monday', startTime: '10:00', endTime: '11:30' },
        ] },
      ]);
    });

    await t.test('unknown, invalid and ended terms return 404', async () => {
      for (const id of [ended._id, new mongoose.Types.ObjectId(), 'invalid']) {
        assert.equal((await call('GET', `/me/terms/${id}`, ownCookie)).status, 404);
        const result = await call('PUT', `/me/terms/${id}`, ownCookie, { items: [], expectedVersion: 0 });
        assert.equal(result.status, 404);
        assert.equal(result.body.error, 'Term not found.');
      }
    });

    const profileBefore = await User.collection.findOne({ _id: own._id });
    const offeringsBefore = await CourseOffering.collection.find().sort({ _id: 1 }).toArray();

    await t.test('creates a ranked set with one item of every type; names are resolved on the server', async () => {
      const result = await save(fullSet, { note: '  I commute from Alexandria.  ', expectedVersion: 0, student: String(other._id), studentId: String(other._id) });
      assert.equal(result.status, 200);
      const saved = result.body.preferences;
      assert.deepEqual(saved.items.map((item) => [item.rank, item.type]), [[1, 'day_off'], [2, 'prefer_day'], [3, 'avoid_day'], [4, 'prefer_time_range'], [5, 'avoid_time_range'], [6, 'preferred_group']]);
      assert.deepEqual(saved.items[0], { type: 'day_off', rank: 1, day: 'Saturday', startTime: null, endTime: null, courseOffering: null, groupType: null, groupNumber: null, courseCode: null, courseName: null });
      assert.deepEqual(saved.items[3], { type: 'prefer_time_range', rank: 4, day: null, startTime: '08:30', endTime: '14:00', courseOffering: null, groupType: null, groupNumber: null, courseCode: null, courseName: null });
      assert.deepEqual(saved.items[5], { type: 'preferred_group', rank: 6, day: null, startTime: null, endTime: null, courseOffering: String(published._id), groupType: 'Lecture', groupNumber: 'L1', courseCode: 'CSEN 501', courseName: 'Databases I' });
      assert.equal(saved.note, 'I commute from Alexandria.');
      assert.equal(saved.version, 1);
      assert.equal(saved.submittedAt, clock.toISOString());
      assert.ok(saved.updatedAt);
      assert.deepEqual((await read()).body.preferences, saved);
      // The body's student ids were ignored: the document belongs to the session user.
      assert.equal(await SchedulingPreference.countDocuments({ student: own._id, term: winter._id }), 1);
      assert.equal(await SchedulingPreference.countDocuments({ student: other._id }), 0);
    });

    await t.test('updates replace the set, re-rank it and keep one document per student and term', async () => {
      const first = (await read()).body.preferences;
      const result = await call('PUT', `/me/terms/${winter._id}`, ownCookie, { expectedVersion: 1, note: '', items: [
        { type: 'avoid_day', day: 'Thursday', rank: 2 }, { type: 'prefer_day', day: 'Sunday', rank: 1 },
      ] });
      assert.equal(result.status, 200);
      assert.deepEqual(result.body.preferences.items.map((item) => [item.rank, item.type, item.day]), [[1, 'prefer_day', 'Sunday'], [2, 'avoid_day', 'Thursday']]);
      assert.equal(result.body.preferences.version, 2);
      assert.equal(result.body.preferences.note, '');
      assert.equal(result.body.preferences.submittedAt, first.submittedAt);
      assert.equal(await SchedulingPreference.countDocuments({ student: own._id, term: winter._id }), 1);
      await assert.rejects(SchedulingPreference.create({ student: own._id, term: winter._id }));
      assert.equal((await call('GET', '/me/terms', ownCookie)).body.terms.find((row) => row.id === String(winter._id)).hasPreferences, true);
    });

    await t.test('a stale or missing version is a conflict and changes nothing', async () => {
      for (const expectedVersion of [0, 1, 7, undefined]) {
        const result = await save([{ type: 'day_off', day: 'Monday' }], { expectedVersion });
        assert.equal(result.status, 409);
        assert.equal(result.body.error, 'Your preferences were changed elsewhere. Reload and try again.');
      }
      for (const expectedVersion of [-1, 1.5, '2', {}]) assert.equal((await save([], { expectedVersion })).status, 400);
      assert.equal((await read()).body.preferences.version, 2);
      // Two first saves at once: one wins, the other is told to reload.
      const results = await Promise.all([1, 2].map(() => save([{ type: 'day_off', day: 'Monday' }], { expectedVersion: 0 }, spring)));
      assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
      assert.equal(await SchedulingPreference.countDocuments({ student: own._id, term: spring._id }), 1);
    });

    await t.test('each student reads and writes only their own preferences', async () => {
      assert.equal((await read(winter, otherCookie)).body.preferences, null);
      const result = await save([{ type: 'day_off', day: 'Tuesday' }], { expectedVersion: 0 }, winter, otherCookie);
      assert.equal(result.status, 200);
      assert.equal(result.body.preferences.version, 1);
      assert.deepEqual((await read()).body.preferences.items.map((item) => item.day), ['Sunday', 'Thursday']);
      assert.deepEqual((await read(winter, otherCookie)).body.preferences.items.map((item) => item.day), ['Tuesday']);
      assert.equal(await SchedulingPreference.countDocuments({ term: winter._id }), 2);
    });

    await t.test('invalid input returns 400 with per-item errors and saves nothing', async () => {
      const result = await save([{ type: 'prefer_day', day: 'Sunday' }, { type: 'avoid_day', day: 'Sunday' }, { type: 'day_off', day: 'Friday' }], { expectedVersion: 2, note: 'x'.repeat(501) });
      assert.equal(result.status, 400);
      assert.equal(result.body.error, 'Please correct the highlighted preferences.');
      assert.deepEqual(Object.keys(result.body.fieldErrors).sort(), ['items.1', 'items.2', 'note']);
      assert.equal((await call('PUT', `/me/terms/${winter._id}`, ownCookie, { expectedVersion: 2, items: [{ type: 'day_off', day: 'Monday', rank: 1 }, { type: 'day_off', day: 'Tuesday', rank: 3 }] })).body.fieldErrors.items, 'Ranks must run from 1 to 2 with no gaps or duplicates.');
      assert.ok((await save(Array.from({ length: 21 }, (_, index) => ({ type: 'avoid_time_range', startTime: '08:00', endTime: `09:${String(index).padStart(2, '0')}` })), { expectedVersion: 2 })).body.fieldErrors.items);
      assert.equal((await call('PUT', `/me/terms/${winter._id}`, ownCookie, { expectedVersion: 2 })).status, 400);
      assert.equal((await read()).body.preferences.version, 2);
    });

    await t.test('a preferred group must exist on an offering of the same term', async () => {
      for (const item of [
        groupItem(otherTerm), groupItem({ _id: new mongoose.Types.ObjectId() }),
        groupItem(published, 'Lab', 'L1'), groupItem(published, 'Lecture', 'L9'), groupItem(published, 'Tutorial', 'L1'),
      ]) {
        const result = await save([item], { expectedVersion: 2 });
        assert.equal(result.status, 400, JSON.stringify(item));
        assert.ok(result.body.fieldErrors['items.0']);
      }
      // The same offering is valid in its own term.
      const springVersion = (await read(spring)).body.preferences.version;
      const result = await save([groupItem(otherTerm), groupItem(published)], { expectedVersion: springVersion }, spring);
      assert.equal(result.status, 400);
      assert.deepEqual(Object.keys(result.body.fieldErrors), ['items.1']);
      assert.equal((await save([groupItem(otherTerm)], { expectedVersion: springVersion }, spring)).body.preferences.items[0].courseCode, 'CSEN 503');
      const unpublishedResult = await save([groupItem(unpublished)], { expectedVersion: 2 }, winter);
      assert.equal(unpublishedResult.status, 400);
      assert.match(unpublishedResult.body.fieldErrors['items.0'], /published course offering/);
    });

    await t.test('an empty set clears the preferences while the term is open', async () => {
      const result = await save([], { expectedVersion: 1, note: '' }, winter, otherCookie);
      assert.equal(result.status, 200);
      assert.deepEqual(result.body.preferences.items, []);
      assert.equal(result.body.preferences.version, 2);
      assert.equal((await call('GET', '/me/terms', otherCookie)).body.terms.find((row) => row.id === String(winter._id)).hasPreferences, false);
    });

    await t.test('saving has no side effects on the profile, schedules, offerings or capacity', async () => {
      assert.deepEqual(await User.collection.findOne({ _id: own._id }), profileBefore);
      assert.deepEqual(await CourseOffering.collection.find().sort({ _id: 1 }).toArray(), offeringsBefore);
      assert.equal((await CourseOffering.findById(published._id)).groups[0].assignedCount, 7);
    });

    await t.test('responses contain no private fields', async () => {
      for (const result of [await read(), await call('GET', '/me/terms', ownCookie), await save([{ type: 'day_off', day: 'Saturday' }], { expectedVersion: 2 })]) {
        const text = JSON.stringify(result.body);
        for (const secret of ['passwordHash', 'private', 'SECRET', 'maxCapacity', 'assignedCount', 'studentProfile', '_id', '"student"', String(own._id), own.email]) {
          assert.ok(!text.includes(secret), `response must not contain ${secret}`);
        }
      }
      assert.deepEqual(Object.keys((await read()).body).sort(), ['isOpen', 'options', 'preferences', 'term']);
      assert.deepEqual(Object.keys((await read()).body.preferences).sort(), ['items', 'note', 'submittedAt', 'updatedAt', 'version']);
    });

    await t.test('the deadline: writable until the end of the deadline date in Cairo, then read-only', async () => {
      // 20 October 2026 is in Egyptian summer time (UTC+3): the date ends at 21:00 UTC.
      clock = new Date('2026-10-20T20:59:59Z');
      const lastMinute = await save([{ type: 'day_off', day: 'Wednesday' }], { expectedVersion: 3 });
      assert.equal(lastMinute.status, 200);
      assert.equal((await read()).body.isOpen, true);

      clock = new Date('2026-10-20T21:00:00Z');
      const late = await save([{ type: 'day_off', day: 'Thursday' }], { expectedVersion: 4 });
      assert.equal(late.status, 409);
      assert.equal(late.body.error, 'The advising deadline for this term has passed. Preferences can no longer be changed.');
      // A closed term refuses a first save too, and reading still works.
      assert.equal((await save([{ type: 'day_off', day: 'Thursday' }], { expectedVersion: 0 }, winter, await cookieFor(await create('Gamma Student', 'advising_student')))).status, 409);
      assert.equal((await save([], { expectedVersion: 2 }, winter, otherCookie)).status, 409);
      const closed = await read();
      assert.equal(closed.status, 200);
      assert.equal(closed.body.isOpen, false);
      assert.deepEqual(closed.body.preferences.items.map((item) => item.day), ['Wednesday']);
      assert.equal(closed.body.preferences.version, 4);
      const terms = (await call('GET', '/me/terms', ownCookie)).body.terms;
      assert.deepEqual(terms.map((row) => [row.name, row.isOpen]), [['Spring 2027', true], ['Winter 2026', false]]);

      // Once the term itself has ended it is no longer listed or readable.
      clock = new Date('2027-02-01T00:00:00Z');
      assert.deepEqual((await call('GET', '/me/terms', ownCookie)).body.terms.map((row) => row.name), ['Spring 2027']);
      assert.equal((await read()).status, 404);
      clock = new Date('2026-10-10T10:00:00Z');
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
