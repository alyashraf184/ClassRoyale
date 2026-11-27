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

const day = (value) => new Date(`${value}T00:00:00.000Z`);
const ranked = (items) => items.map((item, index) => ({ ...item, rank: index + 1 }));

test('requirement 58: Advisors and Coordinators view an advising student\'s scheduling preferences', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), Course.init(), Term.init(), CourseOffering.init(), AdvisorMembership.init(), SchedulingPreference.init()]);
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
      studentId: '64-12345', major: 'CSEN', currentSemester: 'Winter 2026', assignedAdvisor: advisor._id, scheduleStatus: 'Draft', academicStanding: 'PRIVATE-STANDING',
    } });
    const second = await create('Beta Student', 'advising_student', { studentProfile: { studentId: '64-23456', major: 'DMET', currentSemester: 'Winter 2026', assignedAdvisor: otherAdvisor._id } });
    const unassigned = await create('Gamma Student', 'advising_student', { studentProfile: { studentId: '64-34567', currentSemester: 'Winter 2026' } });
    const silent = await create('Missing Profile Student', 'advising_student');
    const inactiveStudent = await create('Inactive Student', 'advising_student', { isActive: false });

    const term = (name, season, year, termStart, termEnd, advisingDeadline) => Term.create({
      name, season, year, termStart: day(termStart), termEnd: day(termEnd), teachingStart: day(termStart), teachingEnd: day(termEnd),
      advisingDeadline: day(advisingDeadline), swapDeadline: day(advisingDeadline),
    });
    const ended = await term('Spring 2026', 'Spring', 2026, '2026-02-15', '2026-06-30', '2026-03-01');
    const winter = await term('Winter 2026', 'Winter', 2026, '2026-10-01', '2027-01-31', '2026-10-20');
    const spring = await term('Spring 2027', 'Spring', 2027, '2027-02-15', '2027-06-30', '2027-03-01');

    const databases = await Course.create({ code: 'CSEN 501', name: 'Databases I', creditHours: 6, type: 'core', faculty: 'CSEN', recommendedSemester: 5, offeringSeasons: ['Winter'] });
    const group = (type, groupNumber, dayName) => ({ type, groupNumber, day: dayName, startTime: '08:15', endTime: '09:45', room: 'SECRET-ROOM', maxCapacity: 30, assignedCount: 4 });
    const offering = await CourseOffering.create({ course: databases._id, term: winter._id, isPublished: true, lectureSlots: 2, tutorialSlots: 1, groups: [group('Lecture', 'L1', 'Sunday'), group('Tutorial', 'T1', 'Monday')] });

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
      const text = await response.text();
      return { status: response.status, type: response.headers.get('content-type') ?? '', body: text.startsWith('{') ? JSON.parse(text) : text };
    }
    const advisorCookie = await cookieFor(advisor);
    const ownCookie = await cookieFor(own);
    const terms = (student, auth = advisorCookie) => call('GET', `/students/${student._id}/terms`, auth);
    const view = (student, termDoc = winter, auth = advisorCookie) => call('GET', `/students/${student._id}/terms/${termDoc._id}`, auth);
    const studentSave = (auth, items, extra = {}, termDoc = winter) => call('PUT', `/me/terms/${termDoc._id}`, auth, { items: ranked(items), ...extra });
    const groupItem = (groupType, groupNumber) => ({ type: 'preferred_group', courseOffering: String(offering._id), groupType, groupNumber });

    // The student submits through the requirement 57 routes on the same router.
    const submitted = await studentSave(ownCookie, [
      { type: 'prefer_day', day: 'Sunday' }, groupItem('Lecture', 'L1'), groupItem('Tutorial', 'T1'),
      { type: 'avoid_time_range', day: null, startTime: '16:00', endTime: '19:00' }, { type: 'day_off', day: 'Saturday' },
    ], { note: 'I commute from Alexandria.', expectedVersion: 0 });
    assert.equal(submitted.status, 200);
    await SchedulingPreference.create({ student: own._id, term: ended._id, version: 1, submittedAt: new Date('2026-02-20T09:00:00Z'), items: [{ type: 'avoid_day', rank: 1, day: 'Thursday' }] });
    assert.equal((await studentSave(await cookieFor(second), [{ type: 'day_off', day: 'Monday' }], { expectedVersion: 0 })).status, 200);

    await t.test('active Advisors and Coordinators may view any advising student', async () => {
      for (const viewer of [advisor, otherAdvisor, coordinator]) {
        const auth = await cookieFor(viewer);
        for (const target of [own, second, unassigned, silent, inactiveStudent]) {
          assert.equal((await terms(target, auth)).status, 200);
          assert.equal((await view(target, winter, auth)).status, 200);
        }
      }
    });

    await t.test('everyone else is refused, including the student themself', async () => {
      for (const [user, expected] of [[null, 401], [admin, 403], [normal, 403], [removed, 403], [own, 403], [second, 403], [inactiveStudent, 401]]) {
        const auth = user ? await cookieFor(user) : null;
        assert.equal((await terms(own, auth)).status, expected);
        assert.equal((await view(own, winter, auth)).status, expected);
      }
    });

    await t.test('targets that are not advising students, and unknown terms, return 404', async () => {
      for (const id of [normal._id, advisor._id, new mongoose.Types.ObjectId(), 'invalid']) {
        for (const path of [`/students/${id}/terms`, `/students/${id}/terms/${winter._id}`]) {
          const result = await call('GET', path, advisorCookie);
          assert.equal(result.status, 404);
          assert.equal(result.body.error, 'Advising student not found.');
        }
      }
      for (const termId of [new mongoose.Types.ObjectId(), 'invalid']) {
        const result = await call('GET', `/students/${own._id}/terms/${termId}`, advisorCookie);
        assert.equal(result.status, 404);
        assert.equal(result.body.error, 'Term not found.');
      }
    });

    await t.test('the term list shows submitted terms plus current and upcoming terms, newest first', async () => {
      const stored = await SchedulingPreference.findOne({ student: own._id, term: winter._id }).lean();
      const past = await SchedulingPreference.findOne({ student: own._id, term: ended._id }).lean();
      assert.deepEqual((await terms(own)).body.terms, [
        { id: String(spring._id), name: 'Spring 2027', advisingDeadline: '2027-03-01T00:00:00.000Z', isOpen: true, hasPreferences: false, processed: false, schedulingTerm: false, updatedAt: null },
        { id: String(winter._id), name: 'Winter 2026', advisingDeadline: '2026-10-20T00:00:00.000Z', isOpen: true, hasPreferences: true, processed: false, schedulingTerm: true, updatedAt: stored.updatedAt.toISOString() },
        { id: String(ended._id), name: 'Spring 2026', advisingDeadline: '2026-03-01T00:00:00.000Z', isOpen: false, hasPreferences: true, processed: false, schedulingTerm: false, updatedAt: past.updatedAt.toISOString() },
      ]);
      // A student who submitted nothing still has the current and upcoming terms listed.
      assert.deepEqual((await terms(silent)).body.terms.map((row) => [row.name, row.hasPreferences, row.updatedAt]), [['Spring 2027', false, null], ['Winter 2026', false, null]]);
    });

    await t.test('preferences come back in priority order with the note and both timestamps, without the version', async () => {
      const stored = await SchedulingPreference.findOne({ student: own._id, term: winter._id }).lean();
      const result = await view(own);
      assert.deepEqual(result.body.student, { fullName: 'Alpha Student', studentId: '64-12345', major: 'CSEN' });
      assert.deepEqual(result.body.term, { id: String(winter._id), name: 'Winter 2026', season: 'Winter', year: 2026, advisingDeadline: '2026-10-20T00:00:00.000Z' });
      assert.equal(result.body.isOpen, true);
      const { preferences } = result.body;
      assert.deepEqual(Object.keys(preferences).sort(), ['items', 'note', 'submittedAt', 'updatedAt']);
      assert.deepEqual(preferences.items.map((item) => [item.rank, item.type]), [[1, 'prefer_day'], [2, 'preferred_group'], [3, 'preferred_group'], [4, 'avoid_time_range'], [5, 'day_off']]);
      assert.deepEqual(preferences.items[0], { type: 'prefer_day', rank: 1, day: 'Sunday', startTime: null, endTime: null, groupType: null, groupNumber: null, courseCode: null, courseName: null });
      assert.deepEqual(preferences.items[1], { type: 'preferred_group', rank: 2, day: null, startTime: null, endTime: null, groupType: 'Lecture', groupNumber: 'L1', courseCode: 'CSEN 501', courseName: 'Databases I', currentlyAvailable: true });
      assert.equal(preferences.note, 'I commute from Alexandria.');
      assert.equal(preferences.submittedAt, clock.toISOString());
      assert.equal(preferences.updatedAt, stored.updatedAt.toISOString());
      // Every permitted viewer sees the same thing.
      for (const viewer of [otherAdvisor, coordinator]) assert.deepEqual((await view(own, winter, await cookieFor(viewer))).body, result.body);
      // An ended term's preferences stay readable.
      assert.deepEqual((await view(own, ended)).body.preferences.items.map((item) => [item.type, item.day]), [['avoid_day', 'Thursday']]);
      assert.equal((await view(own, ended)).body.isOpen, false);
    });

    await t.test('a student without preferences returns 200 with preferences: null', async () => {
      for (const target of [silent, unassigned, inactiveStudent]) {
        const result = await view(target);
        assert.equal(result.status, 200);
        assert.equal(result.body.preferences, null);
      }
      assert.deepEqual((await view(silent)).body.student, { fullName: 'Missing Profile Student', studentId: null, major: null });
      assert.equal((await view(own, spring)).body.preferences, null);
      // A set the student cleared reads as nothing submitted.
      const cookie = await cookieFor(unassigned);
      assert.equal((await studentSave(cookie, [{ type: 'day_off', day: 'Monday' }], { expectedVersion: 0 })).status, 200);
      assert.equal((await view(unassigned)).body.preferences.items.length, 1);
      assert.equal((await studentSave(cookie, [], { expectedVersion: 1, note: '' })).status, 200);
      assert.equal((await view(unassigned)).body.preferences, null);
      assert.equal((await terms(unassigned)).body.terms.find((row) => row.id === String(winter._id)).hasPreferences, false);
    });

    await t.test('currentlyAvailable follows the offering term, publication status and groups', async () => {
      const available = async () => (await view(own)).body.preferences.items.filter((item) => item.type === 'preferred_group').map((item) => [item.groupNumber, item.currentlyAvailable]);
      assert.deepEqual(await available(), [['L1', true], ['T1', true]]);
      await CourseOffering.updateOne({ _id: offering._id }, { $pull: { groups: { groupNumber: 'T1' } } });
      assert.deepEqual(await available(), [['L1', true], ['T1', false]]);
      await CourseOffering.updateOne({ _id: offering._id }, { $set: { isPublished: false } });
      assert.deepEqual(await available(), [['L1', false], ['T1', false]]);
      await CourseOffering.updateOne({ _id: offering._id }, { $set: { isPublished: true, term: spring._id } });
      assert.deepEqual(await available(), [['L1', false], ['T1', false]]);
      await CourseOffering.updateOne({ _id: offering._id }, { $set: { term: winter._id } });
      assert.deepEqual(await available(), [['L1', true], ['T1', false]]);
      // Only preferred-group items carry the flag.
      assert.ok((await view(own)).body.preferences.items.filter((item) => item.type !== 'preferred_group').every((item) => !('currentlyAvailable' in item)));
    });

    await t.test('staff access is read-only: no write routes, and reading changes nothing', async () => {
      const preferencesBefore = await SchedulingPreference.collection.find().sort({ _id: 1 }).toArray();
      const usersBefore = await User.collection.find().sort({ _id: 1 }).toArray();
      const offeringsBefore = await CourseOffering.collection.find().sort({ _id: 1 }).toArray();
      for (const viewer of [advisor, coordinator]) {
        const auth = await cookieFor(viewer);
        for (const method of ['PUT', 'DELETE', 'POST', 'PATCH']) {
          for (const path of [`/students/${own._id}/terms/${winter._id}`, `/students/${own._id}/terms`, `/students/${own._id}`]) {
            const result = await call(method, path, auth, method === 'DELETE' ? undefined : { items: [], note: 'changed by staff', expectedVersion: 1 });
            assert.equal(result.status, 404, `${method} ${path}`);
            assert.ok(result.type.includes('application/json'));
          }
        }
        // The student routes stay closed to staff as well.
        assert.equal((await call('PUT', `/me/terms/${winter._id}`, auth, { items: [], expectedVersion: 0 })).status, 403);
        await terms(own, auth);
        await view(own, winter, auth);
        await view(own, ended, auth);
        await view(silent, winter, auth);
      }
      assert.deepEqual(await SchedulingPreference.collection.find().sort({ _id: 1 }).toArray(), preferencesBefore);
      assert.deepEqual(await User.collection.find().sort({ _id: 1 }).toArray(), usersBefore);
      assert.deepEqual(await CourseOffering.collection.find().sort({ _id: 1 }).toArray(), offeringsBefore);
      assert.equal(await SchedulingPreference.countDocuments({ student: silent._id }), 0);
    });

    await t.test('no private fields are returned', async () => {
      for (const result of [await view(own), await terms(own), await view(own, winter, await cookieFor(coordinator))]) {
        const text = JSON.stringify(result.body);
        for (const secret of ['passwordHash', 'private', 'PRIVATE', 'SECRET', 'version', 'maxCapacity', 'assignedCount', 'studentProfile', 'courseOffering', '_id', String(own._id), String(offering._id), own.email, advisor.email]) {
          assert.ok(!text.includes(secret), `response must not contain ${secret}`);
        }
      }
      assert.deepEqual(Object.keys((await view(own)).body).sort(), ['isOpen', 'preferences', 'student', 'term']);
    });

    await t.test('after the student updates, staff see the new order and the new update time', async () => {
      const before = (await view(own)).body.preferences;
      clock = new Date('2026-10-12T08:00:00Z');
      const updated = await studentSave(ownCookie, [{ type: 'day_off', day: 'Saturday' }, groupItem('Lecture', 'L1'), { type: 'prefer_day', day: 'Sunday' }], { note: 'Updated note.', expectedVersion: 1 });
      assert.equal(updated.status, 200);
      const after = (await view(own)).body.preferences;
      assert.deepEqual(after.items.map((item) => [item.rank, item.type]), [[1, 'day_off'], [2, 'preferred_group'], [3, 'prefer_day']]);
      assert.equal(after.note, 'Updated note.');
      assert.equal(after.submittedAt, before.submittedAt);
      assert.equal(after.updatedAt, updated.body.preferences.updatedAt);
      assert.ok(new Date(after.updatedAt) > new Date(before.updatedAt));
      assert.equal((await terms(own)).body.terms.find((row) => row.id === String(winter._id)).updatedAt, after.updatedAt);
      // The student's own view (requirement 57) is unchanged in shape.
      assert.deepEqual(Object.keys((await call('GET', `/me/terms/${winter._id}`, ownCookie)).body.preferences).sort(), ['items', 'note', 'submittedAt', 'updatedAt', 'version']);
    });

    await t.test('staff can still read after the deadline, and membership removal revokes access', async () => {
      clock = new Date('2026-10-20T21:00:00Z');
      const closed = await view(own);
      assert.equal(closed.status, 200);
      assert.equal(closed.body.isOpen, false);
      assert.equal(closed.body.preferences.items.length, 3);
      await AdvisorMembership.updateOne({ advisor: advisor._id }, { $set: { status: 'removed' } });
      assert.equal((await view(own)).status, 403);
      assert.equal((await terms(own)).status, 403);
      await AdvisorMembership.updateOne({ advisor: advisor._id }, { $set: { status: 'active' } });
      assert.equal((await view(own)).status, 200);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
