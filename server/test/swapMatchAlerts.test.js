import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import SwapRequest from '../src/models/SwapRequest.js';
import StandardScheduleTemplate from '../src/models/StandardScheduleTemplate.js';
import Subscription from '../src/models/SwapMatchSubscription.js';
import Delivery from '../src/models/SwapMatchDelivery.js';
import router from '../src/routes/swapMatchAlertRoutes.js';
import { scanSwapMatchAlerts, swapMatchEmail, startSwapMatchAlertWorker } from '../src/services/swapMatchAlertService.js';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';

test('swap email is anonymous, points to eligible requests and explains availability', () => {
  const mail = swapMatchEmail({ email: 'student@student.guc.edu.eg', group: '2', deliveryId: 'delivery', clientOrigin: 'https://portal.example.edu/base' });
  assert.equal(mail.to, 'student@student.guc.edu.eg');
  assert.match(mail.text, /https:\/\/portal.example.edu\/#\/swap-requests\/eligible/);
  assert.match(mail.text, /does not reserve/);
  assert.match(mail.text, /withdraw it before accepting/);
  assert.match(mail.text, /Turn them off/);
  assert.equal(mail.messageId, '<swap-match-delivery@classroyale.local>');
  assert.throws(() => swapMatchEmail({ clientOrigin: 'javascript:bad' }));
});

test('worker stop prevents further scans', async () => {
  let scans = 0;
  const stop = startSwapMatchAlertWorker({ intervalMs: 10, scan: async () => { scans += 1; } });
  stop();
  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(scans, 1);
});

test('opt-in routes and swap matching use isolated data, never real email', async (t) => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`;
  await connectToTestDatabase(database);
  let server;
  try {
    await Promise.all([Subscription.init(), Delivery.init()]);
    const objectId = () => new mongoose.Types.ObjectId();
    const now = new Date('2026-11-01T10:00:00Z');
    const term = objectId(), ownTemplate = objectId(), otherTemplate = objectId();
    const student = objectId(), requester = objectId(), advisor = objectId(), inactive = objectId();
    const schedule = (templateId, groupNumber) => ({ term, templateId, groupNumber, processedAt: now, courses: [{ courseCode: 'CS101' }] });
    await Term.collection.insertOne({ _id: term, termStart: new Date('2026-11-20'), swapDeadline: new Date('2026-11-19') });
    await StandardScheduleTemplate.collection.insertMany([
      { _id: ownTemplate, term, studyGroup: '1', major: 'CSEN', semester: 1 },
      { _id: otherTemplate, term, studyGroup: '2', major: 'CSEN', semester: 1 },
    ]);
    await User.collection.insertMany([
      { _id: student, email: 'viewer@student.guc.edu.eg', role: 'normal_student', isActive: true, studentProfile: { processedSchedule: schedule(ownTemplate, '1') } },
      { _id: requester, email: 'requester@student.guc.edu.eg', role: 'normal_student', isActive: true, studentProfile: { processedSchedule: schedule(otherTemplate, '2') } },
      { _id: advisor, email: 'advisor@guc.edu.eg', role: 'advisor', isActive: true },
      { _id: inactive, email: 'inactive@student.guc.edu.eg', role: 'normal_student', isActive: false },
    ]);
    const request = await SwapRequest.create({ student: requester, term, currentGroup: '2', currentTemplate: otherTemplate,
      courseCodes: ['CS101'], currentSchedule: schedule(otherTemplate, '2').courses,
      desiredGroups: [{ template: ownTemplate, groupNumber: '1' }], status: 'Open' });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.session = { userId: req.headers['x-test-user'], destroy() {} }; next(); });
    app.use('/alerts', router);
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    async function call(actor, method = 'GET', body) {
      const result = await fetch(`http://127.0.0.1:${server.address().port}/alerts/me`, { method,
        headers: { ...(actor ? { 'x-test-user': String(actor) } : {}), 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: result.status, body: await result.json() };
    }
    await t.test('default is off; signed-out, inactive and other roles cannot change settings', async () => {
      assert.equal((await call(null)).status, 401);
      assert.equal((await call(inactive)).status, 401);
      assert.equal((await call(advisor, 'PUT', { enabled: true })).status, 403);
      assert.equal((await call(student)).body.enabled, false);
      assert.equal((await call(student, 'PUT', { enabled: 'true' })).status, 400);
      assert.equal((await call(student, 'PUT', { enabled: true, student: requester })).status, 400);
      assert.equal(await Subscription.countDocuments(), 0);
    });
    const messages = [];
    const scan = (at = now, sender = async (mail) => messages.push(mail)) => scanSwapMatchAlerts({ now: at, sendEmail: sender });
    await t.test('no opt-in means no mail; opted-in exact eligible match sends once', async () => {
      assert.equal((await scan()).sent, 0);
      assert.equal((await call(student, 'PUT', { enabled: true })).body.enabled, true);
      assert.equal((await scan()).sent, 1);
      assert.equal((await scan()).sent, 0);
      assert.equal(messages.length, 1);
      assert.equal(messages[0].email, 'viewer@student.guc.edu.eg');
      assert.equal(messages[0].group, '2');
      assert.ok((await call(student)).body.lastSentAt);
      assert.equal((await call(requester)).body.enabled, false);
      assert.equal((await call(student)).body.student, undefined);
    });
    await t.test('simultaneous scans claim one delivery', async () => {
      await Delivery.deleteMany({}); messages.length = 0;
      await Promise.all([scan(), scan()]);
      assert.equal(messages.length, 1);
      assert.equal(await Delivery.countDocuments({ sentAt: { $ne: null } }), 1);
    });
    await t.test('mail failure backs off and retries without marking sent', async () => {
      await Delivery.deleteMany({}); messages.length = 0;
      const failure = await scan(now, async () => { throw new Error('SMTP unavailable'); });
      assert.equal(failure.failed, 1);
      assert.equal((await call(student)).body.deliveryFailed, true);
      assert.equal(await Delivery.countDocuments({ sentAt: { $ne: null } }), 0);
      assert.equal((await scan()).sent, 0);
      assert.equal((await scan(new Date(now.getTime() + 180_000))).sent, 1);
      assert.equal((await call(student)).body.deliveryFailed, false);
    });
    await t.test('opt-out, inactive account, wrong subjects/cohort, closed request and deadline suppress mail', async () => {
      await Delivery.deleteMany({}); messages.length = 0;
      await call(student, 'PUT', { enabled: false }); assert.equal((await scan()).sent, 0);
      await call(student, 'PUT', { enabled: true });
      await User.updateOne({ _id: student }, { $set: { isActive: false } }); assert.equal((await scan()).sent, 0);
      await User.updateOne({ _id: student }, { $set: { isActive: true } });
      await User.updateOne({ _id: requester }, { $set: { isActive: false } }); assert.equal((await scan()).sent, 0);
      await User.updateOne({ _id: requester }, { $set: { isActive: true } });
      await User.updateOne({ _id: requester }, { $set: { 'studentProfile.processedSchedule.courses': [{ courseCode: 'OTHER' }] } });
      assert.equal((await scan()).sent, 0);
      await User.updateOne({ _id: requester }, { $set: { 'studentProfile.processedSchedule.courses': [{ courseCode: 'CS101' }] } });
      await StandardScheduleTemplate.collection.updateOne({ _id: otherTemplate }, { $set: { major: 'DMET' } });
      assert.equal((await scan()).sent, 0);
      await StandardScheduleTemplate.collection.updateOne({ _id: otherTemplate }, { $set: { major: 'CSEN' } });
      await SwapRequest.updateOne({ _id: request._id }, { $set: { status: 'Withdrawn' } }); assert.equal((await scan()).sent, 0);
      await SwapRequest.updateOne({ _id: request._id }, { $set: { status: 'Open' } });
      const closed = await scan(new Date('2026-11-20T10:00:00Z'));
      assert.equal(closed.sent, 0);
      assert.equal(closed.failed, 0);
      assert.equal((await SwapRequest.findById(request._id).lean()).status, 'Open');
      assert.equal(messages.length, 0);
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await dropTestDatabase(database);
  }
});
