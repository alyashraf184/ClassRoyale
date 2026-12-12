import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import SchedulingPreference from '../src/models/SchedulingPreference.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import SwapRequest from '../src/models/SwapRequest.js';
import router from '../src/routes/deadlineRescueRoutes.js';
import { buildDeadlineRescue, deadlineTiming } from '../src/services/deadlineRescueService.js';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';

const now = new Date('2026-12-10T10:00:00Z');
const term = { _id: 'term', name: 'Winter 2026', termStart: '2026-12-15', termEnd: '2027-04-01',
  teachingStart: '2026-12-16', teachingEnd: '2027-03-25', advisingDeadline: '2026-12-12', swapDeadline: '2026-12-20' };
const advising = { role: 'advising_student', studentProfile: {} };
const normal = { role: 'normal_student', studentProfile: { processedSchedule: { term: 'term', processedAt: now } } };
const view = (extra = {}) => buildDeadlineRescue({ student: advising, term, now, ...extra });

test('deadline countdown uses Cairo calendar days, including summer offset and inclusive final date', () => {
  assert.equal(deadlineTiming('2026-12-12', now).daysRemaining, 2);
  assert.equal(deadlineTiming('2026-12-10', new Date('2026-12-10T21:59:59Z')).state, 'today');
  assert.equal(deadlineTiming('2026-12-10', new Date('2026-12-10T22:00:00Z')).state, 'closed');
  assert.equal(deadlineTiming('2026-07-10', new Date('2026-07-10T21:00:00Z')).state, 'closed');
  assert.equal(deadlineTiming(null, now).state, 'undated');
  assert.equal(deadlineTiming('bad-date', now).date, null);
});

test('normal students see swap cutoff before term start, not advising deadlines', () => {
  const result = view({ student: normal });
  assert.equal(result.deadlines.length, 1);
  assert.equal(result.deadlines[0].date, '2026-12-14');
  assert.equal(result.deadlines[0].configuredSwapDate, '2026-12-20');
  assert.equal(result.deadlines[0].action.destination, 'swap-requests');
  const earlier = view({ student: normal, term: { ...term, swapDeadline: '2026-12-11' } });
  assert.equal(earlier.deadlines[0].date, '2026-12-11');
  const closed = view({ student: normal, now: new Date('2026-12-15T10:00:00Z') }).deadlines[0];
  assert.equal(closed.state, 'closed'); assert.equal(closed.action.destination, 'swap-requests/mine');
  assert.match(closed.blocker, /window has closed/);
});

test('advising blockers distinguish staff preparation, student review and pending slot decisions', () => {
  assert.equal(view().deadlines.find((item) => item.id === 'advising').owner, 'advisor');
  const draft = { updatedAt: now, readyForStudentReviewAt: now, readyForStudentReviewBy: 'advisor' };
  const review = view({ draft }).deadlines.find((item) => item.id === 'advising');
  assert.equal(review.owner, 'student'); assert.equal(review.action.destination, 'schedule');
  const pending = view({ draft, pendingSlots: 2 }).deadlines.find((item) => item.id === 'advising');
  assert.equal(pending.owner, 'advisor'); assert.match(pending.blocker, /2 slot-change requests/);
  assert.equal(pending.action.destination, 'slot-changes');
  assert.equal(view({ draft, pendingApprovals: 1 }).deadlines.find((item) => item.id === 'advising').owner, 'advisor');
});

test('processed schedule and saved preferences are completed rather than overdue; reopened drafts are outstanding', () => {
  const student = { role: 'advising_student', studentProfile: { processedSchedule: { term: 'term', processedAt: now } } };
  const result = view({ student, preferences: { items: [{ rank: 1 }] }, now: new Date('2026-12-20') });
  assert.equal(result.summary.completed, 2); assert.equal(result.summary.closed, 0);
  assert.equal(view({ student, draft: { updatedAt: new Date('2026-12-21') }, now: new Date('2026-12-22') }).deadlines.find((item) => item.id === 'advising').state, 'closed');
});

test('payment choices have no invented deadline; only stored installment dates are countdowns', () => {
  const result = view({ draft: { updatedAt: now }, payments: [
    { _id: 'approved', term: 'term', status: 'Awaiting Payment Choice' },
    { _id: 'deferred', term: 'term', status: 'Deferred', installment: { label: 'Second installment' } },
    { _id: 'dated', term: 'term', status: 'Deferred', installment: { label: 'First installment', dueDate: '2026-12-11' } },
  ] });
  assert.equal(result.tasks.length, 1); assert.equal(result.tasks[0].date, undefined);
  assert.equal(result.deadlines.find((item) => item.id === 'installment-deferred').state, 'undated');
  assert.equal(result.deadlines.find((item) => item.id === 'installment-dated').daysRemaining, 1);
  assert.equal(result.deadlines.find((item) => item.id === 'advising').action.destination, 'student-extra-hours');
});

test('missing term returns an honest empty state; milestones are separate informational dates', () => {
  assert.deepEqual(view({ term: null }).deadlines, []);
  assert.equal(view({ term: null }).term, null);
  assert.equal(view().milestones.length, 4);
  assert.equal(view().deadlines.some((item) => item.id === 'teachingStart'), false);
});

test('student API is own-only, read-only and excludes private draft contents', async () => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`;
  await connectToTestDatabase(database);
  let server;
  try {
    const id = () => new mongoose.Types.ObjectId();
    const termId = id(), normalId = id(), advisingId = id(), inactiveId = id();
    const actualNow = new Date(), future = new Date(Date.now() + 7 * 86400000);
    await Term.collection.insertOne({ _id: termId, name: 'Rescue test term', termStart: future,
      termEnd: new Date(Date.now() + 90 * 86400000), teachingStart: future, teachingEnd: new Date(Date.now() + 80 * 86400000),
      advisingDeadline: future, swapDeadline: future });
    const staff = ['advisor', 'coordinator', 'administrator', 'teaching_assistant'].map((role) => ({ _id: id(), role, isActive: true, email: `${role}@guc.edu.eg` }));
    await User.collection.insertMany([
      { _id: normalId, role: 'normal_student', isActive: true, email: 'rescue.normal@student.guc.edu.eg', studentProfile: { processedSchedule: { term: termId, processedAt: actualNow } } },
      { _id: advisingId, role: 'advising_student', isActive: true, email: 'rescue.advising@student.guc.edu.eg' },
      { _id: inactiveId, role: 'normal_student', isActive: false, email: 'rescue.inactive@student.guc.edu.eg' }, ...staff,
    ]);
    await ScheduleDraft.collection.insertOne({ student: advisingId, term: termId, finalizedAt: null, updatedAt: actualNow,
      courses: [{ courseCode: 'PRIVATE-DRAFT' }], validationIssues: [{ message: 'PRIVATE-ISSUE' }] });
    await SchedulingPreference.collection.insertOne({ student: advisingId, term: termId, note: 'PRIVATE-PREFERENCE', items: [] });
    await ExtraHoursRequest.collection.insertOne({ student: advisingId, term: termId, status: 'Deferred', installment: { label: 'Second installment', dueDate: null } });
    await SwapRequest.collection.insertOne({ student: normalId, term: termId, status: 'Open' });
    const app = express(); app.use(express.json());
    app.use((req, _res, next) => { req.session = { userId: req.headers['x-test-user'], destroy() {} }; next(); });
    app.use('/rescue', router);
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    const call = (actor, path = '/me', method = 'GET') => fetch(`http://127.0.0.1:${server.address().port}/rescue${path}`, {
      method, headers: actor ? { 'x-test-user': String(actor) } : {},
    });
    assert.equal((await call(null)).status, 401); assert.equal((await call(inactiveId)).status, 401);
    for (const actor of staff) assert.equal((await call(actor._id)).status, 403);
    const normalResponse = await call(normalId, `/me?studentId=${advisingId}`);
    assert.equal(normalResponse.status, 200); assert.equal(normalResponse.headers.get('cache-control'), 'no-store');
    const normalBody = await normalResponse.json(); assert.equal(normalBody.deadlines.length, 1);
    assert.equal(normalBody.deadlines[0].id, 'schedule-swap');
    const advisingBody = await (await call(advisingId)).json();
    assert.equal(advisingBody.deadlines.some((item) => item.id === 'preferences' && item.state === 'completed'), true);
    assert.equal(advisingBody.deadlines.some((item) => item.id.startsWith('installment-') && item.state === 'undated'), true);
    assert.equal(JSON.stringify(advisingBody).includes('PRIVATE-'), false);
    assert.equal((await call(normalId, `/students/${advisingId}`)).status, 404);
    assert.equal((await call(normalId, '/me', 'POST')).status, 404);
    assert.equal((await SwapRequest.findOne({ student: normalId }).lean()).status, 'Open');
    assert.equal(await ScheduleDraft.countDocuments(), 1); assert.equal(await SchedulingPreference.countDocuments(), 1);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await dropTestDatabase(database);
  }
});
