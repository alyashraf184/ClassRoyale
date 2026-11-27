import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import { connectP7TestDatabase, dropP7TestDatabase, newP7TestDatabaseName } from './p7TestDatabase.js';
import User from '../src/models/User.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import ExtraHoursReversal, { MAX_REVERSAL_REASON_LENGTH } from '../src/models/ExtraHoursReversal.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import WalletTransaction from '../src/models/WalletTransaction.js';
import Notification from '../src/models/Notification.js';
import financialRecordRouter from '../src/routes/financialRecordRoutes.js';
import {
  ExtraHoursReversalError, readReversalReason, reversalEligibility,
} from '../src/services/extraHoursReversalService.js';
import { courseApprovals } from '../src/services/draftCreditHours.js';
import { postWalletTransaction } from '../src/services/walletService.js';

const id = () => new mongoose.Types.ObjectId();

test('requirement 102: which charges can be reversed', async (t) => {
  await t.test('a paid charge is refunded, an unpaid deferred charge is cancelled', () => {
    assert.deepEqual(reversalEligibility({ status: 'Paid', settlementOption: 'Wallet' }), { eligible: true, kind: 'refund', reason: null });
    assert.deepEqual(reversalEligibility({ status: 'Paid', settlementOption: 'Gateway' }), { eligible: true, kind: 'refund', reason: null });
    assert.deepEqual(reversalEligibility({ status: 'Deferred', settlementOption: 'Installment' }), { eligible: true, kind: 'cancellation', reason: null });
  });

  await t.test('anything else is not eligible, with a reason', () => {
    for (const request of [
      { status: 'Refunded', settlementOption: 'Wallet' },
      { status: 'Cancelled', settlementOption: 'Installment' },
      { status: 'Pending', settlementOption: null },
      { status: 'Awaiting Payment Choice', settlementOption: null },
      { status: 'Rejected', settlementOption: null },
      { status: 'Withdrawn', settlementOption: null },
      { status: 'Paid', settlementOption: 'Installment' },
      { status: 'Deferred', settlementOption: 'Wallet' },
      null,
    ]) {
      const result = reversalEligibility(request);
      assert.equal(result.eligible, false, JSON.stringify(request));
      assert.equal(result.kind, null);
      assert.ok(result.reason);
    }
    assert.match(reversalEligibility({ status: 'Refunded' }).reason, /already been refunded/);
    assert.match(reversalEligibility({ status: 'Cancelled' }).reason, /already been cancelled/);
  });

  await t.test('a reason is required and limited in length', () => {
    assert.equal(readReversalReason('  Student withdrew  '), 'Student withdrew');
    for (const value of [undefined, null, '', '   ', 5, ['x'], { $ne: '' }, 'x'.repeat(MAX_REVERSAL_REASON_LENGTH + 1)]) {
      assert.throws(() => readReversalReason(value), (error) => error instanceof ExtraHoursReversalError && error.code === 'INVALID_INPUT');
    }
  });
});

test('requirement 102: Coordinators and Administrators refund or cancel extra-hours charges', async (t) => {
  const databaseName = newP7TestDatabaseName();
  let server;
  try {
    await connectP7TestDatabase(databaseName);
    await Promise.all([User.init(), AdvisorMembership.init(), ExtraHoursRequest.init(), ExtraHoursReversal.init(),
      ScheduleDraft.init(), WalletTransaction.init(), Notification.init()]);
    const db = mongoose.connection.db;
    const create = (name, role, extra = {}) => User.create({
      fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`, passwordHash: 'private', role, ...extra,
    });
    const coordinator = await create('Coordinator', 'coordinator');
    const admin = await create('Admin', 'administrator');
    const advisor = await create('Advisor One', 'advisor');
    await AdvisorMembership.create({ advisor: advisor._id, status: 'active' });
    const student = await create('Alpha Student', 'advising_student', { studentProfile: { studentId: '64-12345', scheduleStatus: 'Draft' } });
    const otherStudent = await create('Beta Student', 'advising_student', { studentProfile: { studentId: '64-22222', scheduleStatus: 'Draft' } });

    const term = id();
    const finalTerm = id();
    const [csen501, csen503, csen601, dmet502] = [id(), id(), id(), id()];
    // Offerings with seats already counted for the groups the drafts hold.
    const offering = (course, termId, assigned) => ({
      _id: id(), term: termId, course, isPublished: true, lectureSlots: 1, tutorialSlots: 1, labSlots: 0,
      groups: [
        { type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'C1', maxCapacity: 30, assignedCount: assigned },
        { type: 'Tutorial', groupNumber: 'T1', day: 'Monday', startTime: '08:30', endTime: '10:00', room: 'C2', maxCapacity: 30, assignedCount: assigned },
      ],
    });
    await db.collection('courseofferings').insertMany([
      offering(csen501, term, 5), offering(csen503, term, 0), offering(csen601, term, 2), offering(dmet502, finalTerm, 1),
    ]);
    const seatsOf = async (course, termId = term) => {
      const found = await db.collection('courseofferings').findOne({ course, term: termId });
      return found.groups.map((group) => group.assignedCount);
    };
    const draftCourse = (course, code, creditHours) => ({
      course, courseCode: code, courseName: code, creditHours,
      lecture: { groupNumber: 'L1', day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'C1' },
      tutorial: { groupNumber: 'T1', day: 'Monday', startTime: '08:30', endTime: '10:00', room: 'C2' },
    });
    const draft = await ScheduleDraft.create({
      student: student._id, term,
      courses: [draftCourse(csen501, 'CSEN 501', 6), draftCourse(csen503, 'CSEN 503', 4), draftCourse(csen601, 'CSEN 601', 4)],
      requiredCourses: [csen601],
      validatedAt: new Date(), validatedFingerprint: 'checked',
    });
    await ScheduleDraft.create({
      student: student._id, term: finalTerm, courses: [draftCourse(dmet502, 'DMET 502', 4)], finalizedAt: new Date(),
    });

    // Extra-hours requests exactly as Person 6 stores them.
    const request = (overrides) => ({
      _id: id(), student: student._id, advisor: advisor._id, term, totalCreditHours: 6, totalCostMinor: 480000,
      courses: [{ course: csen501, courseCode: 'CSEN 501', courseName: 'Data Base I', creditHours: 6, isRepeat: false, costMinor: 480000 }],
      coordinatorDecisionAt: new Date('2026-11-01T10:00:00Z'),
      createdAt: new Date('2026-10-30T10:00:00Z'), updatedAt: new Date('2026-11-02T10:00:00Z'),
      ...overrides,
    });
    const paidWallet = request({ status: 'Paid', settlementOption: 'Wallet', paymentReference: 'WALLET-1' });
    const deferredCharge = request({
      status: 'Deferred', settlementOption: 'Installment', paymentReference: 'INST-2', totalCreditHours: 4, totalCostMinor: 320000,
      courses: [
        { course: csen503, courseCode: 'CSEN 503', courseName: 'Networks', creditHours: 4, isRepeat: false, costMinor: 320000 },
        { course: csen601, courseCode: 'CSEN 601', courseName: 'Required', creditHours: 4, isRepeat: false, costMinor: 0 },
      ],
    });
    const paidGatewayFinalized = request({
      term: finalTerm, status: 'Paid', settlementOption: 'Gateway', paymentReference: 'GW-3', totalCreditHours: 4, totalCostMinor: 400000,
      courses: [{ course: dmet502, courseCode: 'DMET 502', courseName: 'Media', creditHours: 4, isRepeat: true, costMinor: 400000 }],
    });
    const pending = request({ status: 'Pending', settlementOption: null });
    const otherPaid = request({ student: otherStudent._id, status: 'Paid', settlementOption: 'Gateway', paymentReference: 'GW-4', totalCostMinor: 100000 });
    await db.collection('extra_hours_requests').insertMany([paidWallet, deferredCharge, paidGatewayFinalized, pending, otherPaid]);
    // The wallet payment the student made for the first request.
    await postWalletTransaction({ studentId: student._id, direction: 'credit', kind: 'refund', amountMinor: 500000,
      related: { type: 'request', sourceModel: 'TopUp', sourceId: id(), label: 'Opening balance' } });
    await postWalletTransaction({ studentId: student._id, direction: 'debit', kind: 'payment', amountMinor: 480000,
      related: { type: 'payment', sourceModel: 'ExtraHoursRequest', sourceId: paidWallet._id, requestType: 'extra_credit_hours', label: 'Extra hours payment' } });
    const balanceOf = async (studentId) => (await WalletTransaction.findOne({ student: studentId }).sort({ seq: -1 }).lean())?.balanceAfterMinor ?? 0;

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (req, res) => { req.session.userId = req.params.id; res.sendStatus(204); });
    app.use('/api/extra-hours-financial-records', financialRecordRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    const coordinatorCookie = await cookieFor(coordinator);
    const adminCookie = await cookieFor(admin);
    async function reverse(recordId, body, auth = coordinatorCookie) {
      const response = await fetch(`${base}/api/extra-hours-financial-records/${recordId}/reversal`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Cookie: auth } : {}) }, body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }
    async function open(recordId) {
      const response = await fetch(`${base}/api/extra-hours-financial-records/${recordId}`, { headers: { Cookie: coordinatorCookie } });
      return (await response.json()).record;
    }
    const requestStatus = async (requestId) => (await db.collection('extra_hours_requests').findOne({ _id: requestId })).status;

    await t.test('only Coordinators and Administrators may reverse a charge', async () => {
      assert.equal((await reverse(paidWallet._id, { reason: 'x' }, null)).status, 401);
      assert.equal((await reverse(paidWallet._id, { reason: 'x' }, await cookieFor(student))).status, 403);
      assert.equal((await reverse(paidWallet._id, { reason: 'x' }, await cookieFor(advisor))).status, 403);
      assert.equal(await requestStatus(paidWallet._id), 'Paid', 'nothing changed');
      assert.equal(await ExtraHoursReversal.countDocuments(), 0);
    });

    await t.test('bad input is refused before anything changes', async () => {
      assert.equal((await reverse(paidWallet._id, {})).status, 400, 'a reason is required');
      assert.equal((await reverse(paidWallet._id, { reason: '   ' })).status, 400);
      assert.equal((await reverse('not-an-id', { reason: 'x' })).status, 400);
      assert.equal((await reverse(id(), { reason: 'x' })).status, 404);
      const notEligible = await reverse(pending._id, { reason: 'x' });
      assert.equal(notEligible.status, 409);
      assert.match(notEligible.body.error, /no charge to reverse/);
      assert.equal(await requestStatus(pending._id), 'Pending');
      assert.equal(await ExtraHoursReversal.countDocuments(), 0);
    });

    await t.test('the details view offers the right action before any reversal', async () => {
      assert.deepEqual((await open(paidWallet._id)).reversal, { eligible: true, kind: 'refund', reason: null });
      assert.deepEqual((await open(deferredCharge._id)).reversal, { eligible: true, kind: 'cancellation', reason: null });
      assert.deepEqual((await open(paidWallet._id)).reversalHistory, []);
    });

    await t.test('a paid charge is refunded to the wallet, its hours and schedule additions revoked', async () => {
      const before = await balanceOf(student._id);
      assert.deepEqual(Object.keys(await courseApprovals(draft, { canReceiveIncrease: true })).sort(), [String(csen501), String(csen503), String(csen601)].sort());
      const { status, body } = await reverse(paidWallet._id, { reason: 'Student dropped the course' });
      assert.equal(status, 201);
      assert.match(body.message, /refunded to the student's wallet/);

      // Request: cancelled as Refunded.
      assert.equal(await requestStatus(paidWallet._id), 'Refunded');
      // Wallet: credited exactly the charge, once, linked to the request.
      assert.equal(await balanceOf(student._id), before + 480000);
      const refunds = await WalletTransaction.find({ 'related.sourceModel': 'ExtraHoursRequest', 'related.sourceId': paidWallet._id, kind: 'refund' }).lean();
      assert.equal(refunds.length, 1);
      assert.equal(refunds[0].amountMinor, 480000);
      assert.equal(refunds[0].direction, 'credit');
      // Extra hours: the request no longer grants CSEN 501.
      const approvals = await courseApprovals(draft, { canReceiveIncrease: true });
      assert.ok(!(String(csen501) in approvals));
      // Schedule: CSEN 501 left the open draft, its seats were released and the draft must be checked again.
      const updated = await ScheduleDraft.findById(draft._id).lean();
      assert.deepEqual(updated.courses.map((course) => course.courseCode), ['CSEN 503', 'CSEN 601']);
      assert.equal(updated.validatedAt, null);
      assert.deepEqual(await seatsOf(csen501), [4, 4]);
      // History: retained, with who, why and what changed.
      const [entry] = await ExtraHoursReversal.find({ request: paidWallet._id }).lean();
      assert.equal(entry.kind, 'refund');
      assert.equal(entry.amountMinor, 480000);
      assert.equal(entry.previousStatus, 'Paid');
      assert.equal(entry.newStatus, 'Refunded');
      assert.equal(entry.reason, 'Student dropped the course');
      assert.ok(entry.performedBy.equals(coordinator._id));
      assert.equal(entry.performedByRole, 'coordinator');
      assert.ok(entry.walletTransaction.equals(refunds[0]._id));
      assert.equal(entry.revokedCreditHours, 6);
      assert.ok(entry.draft.equals(draft._id));
      assert.deepEqual(entry.removedCourses.map((course) => course.courseCode), ['CSEN 501']);
      // The student is told.
      assert.ok(await Notification.exists({ userId: student._id, eventKey: `extra-hours-reversal:${entry._id}` }));

      // The details view shows the history and no longer offers the action.
      const record = body.record;
      assert.equal(record.status, 'Refunded');
      assert.equal(record.reversal.eligible, false);
      assert.match(record.reversal.reason, /already been refunded/);
      assert.equal(record.reversalHistory.length, 1);
      const [shown] = record.reversalHistory;
      assert.equal(shown.kind, 'refund');
      assert.equal(shown.walletCredited, true);
      assert.equal(shown.reason, 'Student dropped the course');
      assert.deepEqual(shown.performedBy, { id: String(coordinator._id), name: 'Coordinator', email: 'coordinator@guc.edu.eg', role: 'coordinator' });
      assert.deepEqual(shown.removedCourses.map((course) => course.code), ['CSEN 501']);
    });

    await t.test('a charge is never refunded twice', async () => {
      const before = await balanceOf(student._id);
      const again = await reverse(paidWallet._id, { reason: 'Again' }, adminCookie);
      assert.equal(again.status, 409);
      assert.match(again.body.error, /already been refunded/);
      assert.equal(await balanceOf(student._id), before, 'the wallet is not credited again');
      assert.equal(await ExtraHoursReversal.countDocuments({ request: paidWallet._id }), 1);
      // Even if the request were put back to Paid, the history entry still blocks a second refund.
      await db.collection('extra_hours_requests').updateOne({ _id: paidWallet._id }, { $set: { status: 'Paid' } });
      const forced = await reverse(paidWallet._id, { reason: 'Again' });
      assert.equal(forced.status, 409);
      assert.equal(await balanceOf(student._id), before);
      assert.equal(await WalletTransaction.countDocuments({ 'related.sourceId': paidWallet._id, kind: 'refund' }), 1);
      await db.collection('extra_hours_requests').updateOne({ _id: paidWallet._id }, { $set: { status: 'Refunded' } });
    });

    await t.test('an unpaid deferred charge is cancelled without crediting the wallet', async () => {
      const before = await balanceOf(student._id);
      const walletEntries = await WalletTransaction.countDocuments({ student: student._id });
      const { status, body } = await reverse(deferredCharge._id, { reason: 'Request cancelled by the student' }, adminCookie);
      assert.equal(status, 201);
      assert.match(body.message, /removed from the next installment/);
      assert.equal(await requestStatus(deferredCharge._id), 'Cancelled');
      assert.equal(await balanceOf(student._id), before, 'the wallet is NOT credited');
      assert.equal(await WalletTransaction.countDocuments({ student: student._id }), walletEntries);
      // CSEN 503 is removed; CSEN 601 stays because it is a required course of the draft.
      const updated = await ScheduleDraft.findById(draft._id).lean();
      assert.deepEqual(updated.courses.map((course) => course.courseCode), ['CSEN 601']);
      assert.deepEqual(await seatsOf(csen503), [0, 0], 'a seat count never goes below zero');
      assert.deepEqual(await seatsOf(csen601), [2, 2]);
      const [entry] = await ExtraHoursReversal.find({ request: deferredCharge._id }).lean();
      assert.equal(entry.kind, 'cancellation');
      assert.equal(entry.walletTransaction, null);
      assert.equal(entry.performedByRole, 'administrator');
      assert.deepEqual(entry.removedCourses.map((course) => course.courseCode), ['CSEN 503']);
      assert.deepEqual(entry.keptCourses.map((course) => [course.courseCode, course.note]), [['CSEN 601', 'A required course of the draft.']]);
      assert.equal(body.record.reversalHistory[0].walletCredited, false);
      assert.equal((await reverse(deferredCharge._id, { reason: 'Again' })).status, 409, 'never cancelled twice');
      // The deferred charge no longer counts towards the next installment.
      assert.equal(await db.collection('extra_hours_requests').countDocuments({ student: student._id, status: 'Deferred' }), 0);
    });

    await t.test('the open draft must be checked again even when no course can be removed', async () => {
      await ScheduleDraft.updateOne({ _id: draft._id }, { $set: { validatedAt: new Date(), validatedFingerprint: 'checked' } });
      const requiredOnly = request({
        status: 'Paid', settlementOption: 'Wallet', paymentReference: 'WALLET-5', totalCreditHours: 4, totalCostMinor: 50000,
        courses: [{ course: csen601, courseCode: 'CSEN 601', courseName: 'Required', creditHours: 4, isRepeat: false, costMinor: 50000 }],
      });
      await db.collection('extra_hours_requests').insertOne(requiredOnly);
      assert.equal((await reverse(requiredOnly._id, { reason: 'Allowance check' })).status, 201);
      const updated = await ScheduleDraft.findById(draft._id).lean();
      assert.deepEqual(updated.courses.map((course) => course.courseCode), ['CSEN 601'], 'the required course stays');
      assert.equal(updated.validatedAt, null, 'but the draft has to be validated again');
      assert.equal(updated.validatedFingerprint, null);
      const [entry] = await ExtraHoursReversal.find({ request: requiredOnly._id }).lean();
      assert.ok(entry.draft.equals(draft._id));
      assert.deepEqual(entry.removedCourses, []);
    });

    await t.test('courses already on a finalized schedule are kept as applied', async () => {
      const { status } = await reverse(paidGatewayFinalized._id, { reason: 'Late cancellation' });
      assert.equal(status, 201);
      assert.equal(await requestStatus(paidGatewayFinalized._id), 'Refunded');
      const finalized = await ScheduleDraft.findOne({ term: finalTerm }).lean();
      assert.deepEqual(finalized.courses.map((course) => course.courseCode), ['DMET 502'], 'the finalized schedule is not changed');
      assert.deepEqual(await seatsOf(dmet502, finalTerm), [1, 1]);
      const [entry] = await ExtraHoursReversal.find({ request: paidGatewayFinalized._id }).lean();
      assert.equal(entry.draft, null);
      assert.deepEqual(entry.keptCourses.map((course) => course.note), ['Already on the finalized schedule.']);
      assert.ok(entry.walletTransaction, 'a Gateway payment is refunded to the wallet too');
    });

    await t.test('two reversals at the same time: only one succeeds, one refund', async () => {
      const before = await balanceOf(otherStudent._id);
      const results = await Promise.all([
        reverse(otherPaid._id, { reason: 'First' }),
        reverse(otherPaid._id, { reason: 'Second' }, adminCookie),
        reverse(otherPaid._id, { reason: 'Third' }),
      ]);
      const statuses = results.map((result) => result.status).sort();
      assert.deepEqual(statuses, [201, 409, 409]);
      assert.equal(await balanceOf(otherStudent._id), before + 100000);
      assert.equal(await WalletTransaction.countDocuments({ 'related.sourceId': otherPaid._id, kind: 'refund' }), 1);
      assert.equal(await ExtraHoursReversal.countDocuments({ request: otherPaid._id }), 1);
    });

    await t.test('reversed charges stay in the list and can be filtered by their new status', async () => {
      const list = async (query) => {
        const response = await fetch(`${base}/api/extra-hours-financial-records${query}`, { headers: { Cookie: coordinatorCookie } });
        return (await response.json()).records.map((record) => [record.recordId, record.status]);
      };
      const refunded = await db.collection('extra_hours_requests').find({ status: 'Refunded' }).toArray();
      assert.equal(refunded.length, 4);
      assert.deepEqual((await list('?status=Refunded&limit=100')).map(([recordId]) => recordId).sort(),
        refunded.map((item) => String(item._id)).sort());
      assert.deepEqual(await list('?status=Cancelled'), [[String(deferredCharge._id), 'Cancelled']]);
      assert.deepEqual(await list('?status=Paid'), []);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropP7TestDatabase(databaseName);
  }
});
