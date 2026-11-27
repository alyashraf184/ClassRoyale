import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import mongoose from 'mongoose';
import { connectToTestDatabase } from './mongoTestDatabase.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import WalletTransaction from '../src/models/WalletTransaction.js';
import extraHoursRoutes from '../src/routes/extraHoursRoutes.js';
import { setPaymentGatewayForTests } from '../src/services/paymentGateway.js';
import { postWalletTransaction } from '../src/services/walletService.js';

// Requirement 91: wallet or third-party (Stripe test-mode) gateway; nothing is applied until the
// payment succeeds, and card details never reach the platform. Stripe is stubbed here.
test('requirement 91: paying an approved extra-hours request by wallet, gateway or installment', async (t) => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(database);
    await Promise.all([ExtraHoursRequest.init(), Term.init(), User.init(), WalletTransaction.init()]);
    const term = await Term.create({ name: 'Winter 2098', season: 'Winter', year: 2098,
      termStart: new Date('2098-10-01'), termEnd: new Date('2099-01-31'), teachingStart: new Date('2098-10-01'),
      teachingEnd: new Date('2099-01-20'), advisingDeadline: new Date('2098-10-10'), swapDeadline: new Date('2098-10-20') });
    const advisor = await User.create({ fullName: 'Pay Advisor', email: 'pay.advisor@guc.edu.eg', passwordHash: 'x', role: 'advisor', isActive: true });
    let count = 0;
    const student = async () => {
      count += 1;
      return User.create({ fullName: `Pay Student ${count}`, email: `pay.${count}@student.guc.edu.eg`, passwordHash: 'x', role: 'advising_student',
        isActive: true, studentProfile: { studentId: `64-${82000 + count}`, major: 'CSEN', currentSemester: 'Semester 9' } });
    };
    const approved = (user) => ExtraHoursRequest.create({
      student: user._id, advisor: advisor._id, term: term._id, status: 'Awaiting Payment Choice',
      courses: [
        { course: new mongoose.Types.ObjectId(), courseCode: 'EXT 104', courseName: 'Four', creditHours: 4, isRepeat: false, costMinor: 4 * 80000 },
        { course: new mongoose.Types.ObjectId(), courseCode: 'EXT 102', courseName: 'Two', creditHours: 2, isRepeat: true, costMinor: 2 * 100000 },
      ],
      totalCreditHours: 6, totalCostMinor: 4 * 80000 + 2 * 100000,
    });

    const app = express();
    app.use(express.json());
    app.use((request, _response, next) => { request.session = { userId: request.headers['x-user'] }; next(); });
    app.use('/api/extra-hours', extraHoursRoutes);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api/extra-hours`;
    const call = async (actor, path, method, body) => {
      const response = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-user': String(actor._id) }, body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    };
    // Requirement 98's financial records read the request itself (financialRecordSources.js).
    const reference = async (request) => (await ExtraHoursRequest.findById(request._id).lean()).paymentReference ?? null;

    // A stub with Stripe's two Checkout calls; each test sets what the session reports.
    const sessions = new Map();
    const created = [];
    setPaymentGatewayForTests({ checkout: { sessions: {
      create: async (params) => {
        const id = `cs_test_${created.length + 1}`;
        created.push(params);
        sessions.set(id, { id, metadata: params.metadata, currency: 'egp', payment_status: 'unpaid', payment_intent: null,
          amount_total: params.line_items.reduce((sum, item) => sum + item.price_data.unit_amount * item.quantity, 0) });
        return { id, url: `https://checkout.stripe.test/${id}` };
      },
      retrieve: async (id) => sessions.get(id),
    } } });

    await t.test('without a Stripe test key the gateway is unavailable and nothing changes', async () => {
      setPaymentGatewayForTests(null);
      const saved = { key: process.env.STRIPE_SECRET_KEY };
      try {
        const user = await student();
        const request = await approved(user);
        delete process.env.STRIPE_SECRET_KEY;
        const missing = await call(user, `/${request._id}/settle`, 'PATCH', { settlementOption: 'Gateway' });
        assert.equal(missing.status, 503);
        assert.match(missing.body.error, /not configured/);
        process.env.STRIPE_SECRET_KEY = 'sk_live_not_allowed';
        const live = await call(user, `/${request._id}/settle`, 'PATCH', { settlementOption: 'Gateway' });
        assert.equal(live.status, 503);
        assert.match(live.body.error, /test-mode key/);
        assert.equal((await ExtraHoursRequest.findById(request._id)).status, 'Awaiting Payment Choice');
      } finally {
        if (saved.key === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = saved.key;
        setPaymentGatewayForTests({ checkout: { sessions: {
          create: async (params) => {
            const id = `cs_test_${created.length + 1}`;
            created.push(params);
            sessions.set(id, { id, metadata: params.metadata, currency: 'egp', payment_status: 'unpaid', payment_intent: null,
              amount_total: params.line_items.reduce((sum, item) => sum + item.price_data.unit_amount * item.quantity, 0) });
            return { id, url: `https://checkout.stripe.test/${id}` };
          },
          retrieve: async (id) => sessions.get(id),
        } } });
      }
    });

    await t.test('the gateway opens a checkout itemised per course and does not mark anything paid', async () => {
      const user = await student();
      const request = await approved(user);
      const opened = await call(user, `/${request._id}/settle`, 'PATCH', { settlementOption: 'Gateway' });
      assert.equal(opened.status, 200);
      assert.match(opened.body.checkoutUrl, /^https:\/\/checkout\.stripe\.test\//);
      const params = created.at(-1);
      assert.deepEqual(params.line_items.map((item) => [item.price_data.currency, item.price_data.unit_amount]), [['egp', 320000], ['egp', 200000]]);
      assert.equal(params.metadata.requestId, String(request._id));
      assert.match(params.success_url, /\{CHECKOUT_SESSION_ID\}/);
      const stored = await ExtraHoursRequest.findById(request._id).lean();
      assert.equal(stored.status, 'Awaiting Payment Choice');
      assert.equal(stored.gatewaySessionId, 'cs_test_' + created.length);
      assert.equal(await reference(request), null);
      // Nothing about the card is stored on the request.
      assert.equal(Object.keys(stored).some((key) => /card|cvv|cvc|pan/i.test(key)), false);
    });

    await t.test('confirmation is checked with the gateway: unpaid, wrong session or wrong amount apply nothing', async () => {
      const user = await student();
      const other = await student();
      const request = await approved(user);
      await call(user, `/${request._id}/settle`, 'PATCH', { settlementOption: 'Gateway' });
      const sessionId = `cs_test_${created.length}`;
      assert.equal((await call(user, `/${request._id}/gateway/confirm`, 'POST', { sessionId: 'cs_test_other' })).status, 400);
      assert.equal((await call(other, `/${request._id}/gateway/confirm`, 'POST', { sessionId })).status, 404);
      const unpaid = await call(user, `/${request._id}/gateway/confirm`, 'POST', { sessionId });
      assert.equal(unpaid.status, 402);
      sessions.get(sessionId).payment_status = 'paid';
      sessions.get(sessionId).amount_total = 1;
      assert.equal((await call(user, `/${request._id}/gateway/confirm`, 'POST', { sessionId })).status, 400);
      assert.equal((await ExtraHoursRequest.findById(request._id)).status, 'Awaiting Payment Choice');
      assert.equal(await reference(request), null);
    });

    await t.test('a successful gateway payment marks the request Paid once and records the payment', async () => {
      const user = await student();
      const request = await approved(user);
      await call(user, `/${request._id}/settle`, 'PATCH', { settlementOption: 'Gateway' });
      const sessionId = `cs_test_${created.length}`;
      Object.assign(sessions.get(sessionId), { payment_status: 'paid', payment_intent: 'pi_test_123' });
      const confirmed = await call(user, `/${request._id}/gateway/confirm`, 'POST', { sessionId });
      assert.equal(confirmed.status, 200);
      assert.equal(confirmed.body.request.status, 'Paid');
      assert.equal(confirmed.body.request.settlementOption, 'Gateway');
      assert.equal(confirmed.body.request.paymentReference, 'pi_test_123');
      assert.ok(confirmed.body.request.settledAt);
      const again = await call(user, `/${request._id}/gateway/confirm`, 'POST', { sessionId });
      assert.equal(again.status, 200);
      assert.equal(again.body.request.paymentReference, 'pi_test_123');
      assert.equal(await ExtraHoursRequest.countDocuments({ student: user._id, status: 'Paid', settlementOption: 'Gateway', totalCostMinor: 520000 }), 1);
      // A paid request cannot be paid again by another method.
      assert.equal((await call(user, `/${request._id}/settle`, 'PATCH', { settlementOption: 'Wallet' })).status, 409);
    });

    await t.test('the wallet must cover the whole amount; a successful wallet payment is recorded', async () => {
      const user = await student();
      const request = await approved(user);
      const short = await call(user, `/${request._id}/settle`, 'PATCH', { settlementOption: 'Wallet' });
      assert.equal(short.status >= 400, true);
      assert.equal((await ExtraHoursRequest.findById(request._id)).status, 'Awaiting Payment Choice');
      await postWalletTransaction({ studentId: user._id, direction: 'credit', kind: 'refund', amountMinor: 600000,
        related: { type: 'request', sourceModel: 'TestRefund', sourceId: new mongoose.Types.ObjectId(), label: 'Test credit' } });
      const paid = await call(user, `/${request._id}/settle`, 'PATCH', { settlementOption: 'Wallet' });
      assert.equal(paid.status, 200);
      assert.equal(paid.body.request.status, 'Paid');
      assert.equal(paid.body.request.settlementOption, 'Wallet');
      assert.match(await reference(request), /^WALLET-/);
    });

    await t.test('deferring to the next installment leaves an outstanding Deferred charge', async () => {
      const user = await student();
      const request = await approved(user);
      const deferred = await call(user, `/${request._id}/settle`, 'PATCH', { settlementOption: 'Installment' });
      assert.equal(deferred.status, 200);
      assert.equal(deferred.body.request.status, 'Deferred');
      assert.equal(deferred.body.request.settlementOption, 'Installment');
      // Requirement 92: linked to the next installment (this test has no later term) and dated.
      assert.equal(deferred.body.request.installment.label, 'Next university installment');
      assert.ok(deferred.body.request.settledAt);
      assert.match(await reference(request), /^INST-/);
    });
  } finally {
    setPaymentGatewayForTests(null);
    if (server) await new Promise((resolve) => server.close(resolve));
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
  }
});
