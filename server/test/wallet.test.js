import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import WalletTransaction from '../src/models/WalletTransaction.js';
import walletRouter from '../src/routes/walletRoutes.js';
import { getWalletSummary, listWalletTransactions, postWalletTransaction } from '../src/services/walletService.js';

const id = () => new mongoose.Types.ObjectId();
const refundOf = (studentId, amountMinor, extra = {}) => ({
  studentId, direction: 'credit', kind: 'refund', amountMinor,
  related: { type: 'request', sourceModel: 'ExtraHoursRequest', sourceId: id(), requestType: 'extra_credit_hours', label: 'Refund — Extra credit hours request', reference: 'REQ-1001', ...extra.related },
  ...Object.fromEntries(Object.entries(extra).filter(([key]) => key !== 'related')),
});
const paymentOf = (studentId, amountMinor, extra = {}) => ({
  studentId, direction: 'debit', kind: 'payment', amountMinor,
  related: { type: 'payment', sourceModel: 'ExitExamPayment', sourceId: id(), requestType: 'exit_exam', label: 'Payment — Exit exam fee', ...extra.related },
  ...Object.fromEntries(Object.entries(extra).filter(([key]) => key !== 'related')),
});
const rejectsWith = (promise, code) => assert.rejects(promise, (error) => error.name === 'WalletError' && error.code === code);

// Input is validated before the database is touched, so these need no database.
test('requirement 89: wallet posts are validated', async (t) => {
  const student = id();

  await t.test('credits are refunds and debits are payments', async () => {
    await rejectsWith(postWalletTransaction({ ...refundOf(student, 100), direction: 'debit' }), 'INVALID_INPUT');
    await rejectsWith(postWalletTransaction({ ...paymentOf(student, 100), direction: 'credit' }), 'INVALID_INPUT');
    await rejectsWith(postWalletTransaction({ ...refundOf(student, 100), kind: 'bonus' }), 'INVALID_INPUT');
    await rejectsWith(postWalletTransaction({ ...refundOf(student, 100), kind: undefined }), 'INVALID_INPUT');
    const entry = { student, seq: 1, amountMinor: 100, balanceAfterMinor: 100, occurredAt: new Date(), related: refundOf(student, 100).related };
    await assert.rejects(new WalletTransaction({ ...entry, kind: 'refund', direction: 'debit' }).validate());
    await assert.rejects(new WalletTransaction({ ...entry, kind: 'payment', direction: 'credit' }).validate());
    await new WalletTransaction({ ...entry, kind: 'refund', direction: 'credit' }).validate();
    await assert.rejects(new WalletTransaction({ ...entry, kind: 'refund', direction: 'credit', balanceAfterMinor: -1 }).validate());
    await assert.rejects(new WalletTransaction({ ...entry, kind: 'refund', direction: 'credit', currency: 'USD' }).validate());
  });

  await t.test('amounts must be positive whole piastres', async () => {
    for (const amountMinor of [0, -100, 10.5, 0.1, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN, '100', null, undefined]) {
      await rejectsWith(postWalletTransaction(refundOf(student, amountMinor)), 'INVALID_INPUT');
      await rejectsWith(postWalletTransaction(paymentOf(student, amountMinor)), 'INVALID_INPUT');
    }
  });

  await t.test('the related request or payment must be described', async () => {
    for (const related of [
      { type: 'gift' }, { sourceModel: '' }, { sourceModel: '   ' }, { sourceId: 'invalid' }, { requestType: 'unknown_type' },
      { label: '' }, { label: 'x'.repeat(121) }, { reference: 'x'.repeat(41) },
    ]) {
      await rejectsWith(postWalletTransaction(refundOf(student, 100, { related })), 'INVALID_INPUT');
    }
    await rejectsWith(postWalletTransaction({ ...refundOf(student, 100), related: null }), 'INVALID_INPUT');
    await rejectsWith(postWalletTransaction({ ...refundOf(student, 100), studentId: 'invalid' }), 'INVALID_INPUT');
    await rejectsWith(postWalletTransaction(refundOf(student, 100, { occurredAt: 'not a date' })), 'INVALID_INPUT');
    await rejectsWith(postWalletTransaction(), 'INVALID_INPUT');
  });
});

test('requirement 89: Advising Students view their wallet balance and transaction history', async (t) => {
  const databaseName = `batates_req89_test_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await mongoose.connect(`mongodb://127.0.0.1:27017/${databaseName}`, { serverSelectionTimeoutMS: 5000 });
    await Promise.all([User.init(), AdvisorMembership.init(), WalletTransaction.init()]);
    const create = (name, role, extra = {}) => User.create({
      fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`, passwordHash: 'private', role, ...extra,
    });
    const advisor = await create('Advisor One', 'advisor');
    const coordinator = await create('Coordinator', 'coordinator');
    const admin = await create('Admin', 'administrator');
    const normal = await create('Normal Student', 'normal_student');
    await AdvisorMembership.create({ advisor: advisor._id, status: 'active' });
    const own = await create('Alpha Student', 'advising_student', { studentProfile: { studentId: '64-12345', scheduleStatus: 'PRIVATE-STATUS' } });
    const other = await create('Beta Student', 'advising_student');
    const busy = await create('Gamma Student', 'advising_student');
    const inactiveStudent = await create('Inactive Student', 'advising_student', { isActive: false });

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (req, res) => { req.session.userId = req.params.id; res.sendStatus(204); });
    app.use('/api/wallet', walletRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    async function call(method, path, auth, body) {
      const response = await fetch(`${base}/api/wallet${path}`, {
        method, headers: { ...(auth ? { Cookie: auth } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
      });
      const text = await response.text();
      return { status: response.status, body: text.startsWith('{') ? JSON.parse(text) : text };
    }
    const ownCookie = await cookieFor(own);
    const summary = (auth = ownCookie) => call('GET', '/me', auth);
    const history = (query = '', auth = ownCookie) => call('GET', `/me/transactions${query}`, auth);
    const ledger = (student) => WalletTransaction.find({ student: student._id }).sort({ seq: 1 }).lean();
    function assertChain(entries) {
      let balance = 0;
      entries.forEach((entry, index) => {
        assert.equal(entry.seq, index + 1);
        balance += entry.direction === 'credit' ? entry.amountMinor : -entry.amountMinor;
        assert.equal(entry.balanceAfterMinor, balance);
        assert.equal(entry.direction, entry.kind === 'refund' ? 'credit' : 'debit');
      });
      return balance;
    }

    await t.test('only Advising Students may view a wallet', async () => {
      for (const [user, expected] of [[null, 401], [normal, 403], [advisor, 403], [coordinator, 403], [admin, 403], [inactiveStudent, 401]]) {
        const auth = user ? await cookieFor(user) : null;
        assert.equal((await summary(auth)).status, expected);
        assert.equal((await history('', auth)).status, expected);
      }
    });

    await t.test('an empty wallet has a zero balance and no transactions', async () => {
      assert.deepEqual((await summary()).body, { wallet: { balanceMinor: 0, currency: 'EGP', transactionCount: 0, lastTransactionAt: null } });
      assert.deepEqual((await history()).body, { transactions: [], nextCursor: null });
    });

    const refundSource = id();
    await t.test('posting appends entries whose balance follows from the previous one', async () => {
      const first = await postWalletTransaction(refundOf(own._id, 150000, { occurredAt: new Date('2026-09-01T09:00:00Z'), related: { sourceId: refundSource } }));
      assert.equal(first.created, true);
      assert.deepEqual([first.transaction.seq, first.transaction.balanceAfterMinor, first.transaction.currency], [1, 150000, 'EGP']);
      await postWalletTransaction(paymentOf(own._id, 50000, { occurredAt: new Date('2026-09-10T09:00:00Z') }));
      await postWalletTransaction(refundOf(own._id, 25050, { occurredAt: new Date('2026-09-20T09:00:00Z'), related: { sourceModel: 'SlotChangeRequest', requestType: 'slot_change', label: 'Refund — Slot change request', reference: null } }));
      await postWalletTransaction(refundOf(other._id, 99900));
      assert.equal(assertChain(await ledger(own)), 125050);
      assert.deepEqual(await getWalletSummary(own._id), { balanceMinor: 125050, currency: 'EGP', transactionCount: 3, lastTransactionAt: new Date('2026-09-20T09:00:00Z') });
    });

    await t.test('the student sees their balance and history, newest first, and nothing of another student', async () => {
      assert.deepEqual((await summary()).body, { wallet: { balanceMinor: 125050, currency: 'EGP', transactionCount: 3, lastTransactionAt: '2026-09-20T09:00:00.000Z' } });
      // A supplied id is ignored: the session decides whose wallet is shown.
      assert.deepEqual((await call('GET', `/me?id=${other._id}&studentId=${other._id}`, ownCookie)).body, (await summary()).body);
      const { body } = await history(`?student=${other._id}`);
      assert.equal(body.nextCursor, null);
      const stored = await ledger(own);
      assert.deepEqual(body.transactions, [
        { id: String(stored[2]._id), date: '2026-09-20T09:00:00.000Z', direction: 'credit', kind: 'refund', amountMinor: 25050, balanceAfterMinor: 125050, currency: 'EGP',
          related: { type: 'request', label: 'Refund — Slot change request', reference: null, requestType: 'slot_change', requestTypeLabel: 'Slot change' } },
        { id: String(stored[1]._id), date: '2026-09-10T09:00:00.000Z', direction: 'debit', kind: 'payment', amountMinor: 50000, balanceAfterMinor: 100000, currency: 'EGP',
          related: { type: 'payment', label: 'Payment — Exit exam fee', reference: null, requestType: 'exit_exam', requestTypeLabel: 'Exit exam' } },
        { id: String(stored[0]._id), date: '2026-09-01T09:00:00.000Z', direction: 'credit', kind: 'refund', amountMinor: 150000, balanceAfterMinor: 150000, currency: 'EGP',
          related: { type: 'request', label: 'Refund — Extra credit hours request', reference: 'REQ-1001', requestType: 'extra_credit_hours', requestTypeLabel: 'Extra credit hours' } },
      ]);
      // The balance is the newest entry's resulting balance.
      assert.equal((await summary()).body.wallet.balanceMinor, body.transactions[0].balanceAfterMinor);
      const otherCookie = await cookieFor(other);
      assert.equal((await summary(otherCookie)).body.wallet.balanceMinor, 99900);
      assert.deepEqual((await history('', otherCookie)).body.transactions.map((row) => row.amountMinor), [99900]);
    });

    await t.test('a debit larger than the balance is refused; the balance never goes negative', async () => {
      await rejectsWith(postWalletTransaction(paymentOf(own._id, 125051)), 'INSUFFICIENT_BALANCE');
      await rejectsWith(postWalletTransaction(paymentOf(inactiveStudent._id, 1)), 'INSUFFICIENT_BALANCE');
      assert.equal((await ledger(own)).length, 3);
      // Spending the exact balance is allowed and leaves zero.
      const spent = await postWalletTransaction(paymentOf(other._id, 99900));
      assert.equal(spent.transaction.balanceAfterMinor, 0);
      await rejectsWith(postWalletTransaction(paymentOf(other._id, 1)), 'INSUFFICIENT_BALANCE');
      assert.equal(await WalletTransaction.countDocuments({ balanceAfterMinor: { $lt: 0 } }), 0);
    });

    await t.test('posting the same refund or payment again creates nothing', async () => {
      const again = await postWalletTransaction(refundOf(own._id, 150000, { related: { sourceId: refundSource } }));
      assert.equal(again.created, false);
      assert.equal(again.transaction.seq, 1);
      // A different amount for an already-posted source does not rewrite the entry.
      assert.equal((await postWalletTransaction(refundOf(own._id, 999, { related: { sourceId: refundSource } }))).transaction.amountMinor, 150000);
      const source = id();
      const results = await Promise.all(Array.from({ length: 6 }, () => postWalletTransaction(refundOf(own._id, 700, { related: { sourceId: source } }))));
      assert.equal(results.filter((result) => result.created).length, 1);
      assert.equal(new Set(results.map((result) => String(result.transaction._id))).size, 1);
      assert.equal(await WalletTransaction.countDocuments({ 'related.sourceId': source }), 1);
      assert.equal(assertChain(await ledger(own)), 125750);
      // The same source cannot be posted to another wallet, but a payment and its refund are two entries.
      await rejectsWith(postWalletTransaction(refundOf(other._id, 700, { related: { sourceId: source } })), 'SOURCE_CONFLICT');
      const paid = id();
      await postWalletTransaction(paymentOf(own._id, 750, { related: { sourceId: paid } }));
      const refunded = await postWalletTransaction(refundOf(own._id, 750, { related: { sourceModel: 'ExitExamPayment', sourceId: paid, type: 'payment', label: 'Refund — Exit exam fee' } }));
      assert.equal(refunded.created, true);
      assert.equal(assertChain(await ledger(own)), 125750);
    });

    await t.test('entries can only be posted for advising students', async () => {
      for (const target of [normal, advisor, { _id: id() }]) await rejectsWith(postWalletTransaction(refundOf(target._id, 100)), 'UNKNOWN_STUDENT');
      assert.equal(await WalletTransaction.countDocuments({ student: normal._id }), 0);
    });

    await t.test('ten parallel posts take seq 1..10 without gaps and end on the right balance', async () => {
      const results = await Promise.all(Array.from({ length: 10 }, (_, index) => postWalletTransaction(refundOf(busy._id, (index + 1) * 100))));
      assert.ok(results.every((result) => result.created));
      const entries = await ledger(busy);
      assert.deepEqual(entries.map((entry) => entry.seq), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      assert.equal(assertChain(entries), 5500);
      assert.equal((await getWalletSummary(busy._id)).balanceMinor, 5500);
      // Mixed parallel debits can never overdraw: each is either applied or refused.
      const debits = await Promise.allSettled(Array.from({ length: 8 }, () => postWalletTransaction(paymentOf(busy._id, 1000))));
      assert.equal(debits.filter((result) => result.status === 'fulfilled').length, 5);
      assert.ok(debits.filter((result) => result.status === 'rejected').every((result) => result.reason.code === 'INSUFFICIENT_BALANCE'));
      assert.equal(assertChain(await ledger(busy)), 500);
      await assert.rejects(WalletTransaction.create({ ...(await ledger(busy))[0], _id: id(), related: { ...(await ledger(busy))[0].related, sourceId: id() } }), { code: 11000 });
    });

    await t.test('history is paginated with before and limit', async () => {
      const cookie = await cookieFor(busy);
      const seqs = async (query) => {
        const { status, body } = await history(query, cookie);
        assert.equal(status, 200);
        return [body.transactions.map((row) => row.balanceAfterMinor), body.nextCursor];
      };
      const all = (await ledger(busy)).reverse().map((entry) => entry.balanceAfterMinor);
      assert.equal(all.length, 15);
      assert.deepEqual(await seqs('?limit=4'), [all.slice(0, 4), 12]);
      assert.deepEqual(await seqs('?before=12&limit=4'), [all.slice(4, 8), 8]);
      assert.deepEqual(await seqs('?before=8&limit=7'), [all.slice(8, 15), null]);
      assert.deepEqual(await seqs('?before=1'), [[], null]);
      assert.deepEqual(await seqs('?limit=15'), [all, null]);
      // The default page is 20 and a larger limit is capped at 50.
      assert.deepEqual(await seqs(''), [all, null]);
      assert.deepEqual(await seqs('?limit=999'), [all, null]);
      assert.equal((await listWalletTransactions(busy._id, { limit: 999 })).transactions.length, 15);
      for (const query of ['?before=0', '?before=-1', '?before=abc', '?before=1.5', '?before=', '?limit=0', '?limit=-5', '?limit=abc', '?limit=2.5', '?limit=1e2', '?limit=5&limit=6', '?before=3&before=4']) {
        assert.equal((await history(query, cookie)).status, 400, query);
      }
    });

    await t.test('the ledger is append-only and no write routes exist', async () => {
      const stored = await WalletTransaction.collection.find().sort({ _id: 1 }).toArray();
      const filter = { student: own._id, seq: 1 };
      await assert.rejects(async () => WalletTransaction.updateOne(filter, { $set: { amountMinor: 1 } }));
      await assert.rejects(async () => WalletTransaction.updateMany(filter, { $set: { balanceAfterMinor: 1 } }));
      await assert.rejects(async () => WalletTransaction.findOneAndUpdate(filter, { $set: { amountMinor: 1 } }));
      await assert.rejects(async () => WalletTransaction.deleteOne(filter));
      await assert.rejects(async () => WalletTransaction.deleteMany({ student: own._id }));
      await assert.rejects(async () => WalletTransaction.findOneAndDelete(filter));
      const document = await WalletTransaction.findOne(filter);
      document.amountMinor = 1;
      await assert.rejects(async () => document.save());
      await assert.rejects(async () => document.deleteOne());
      const entryId = stored[0]._id;
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        for (const path of ['/me', '/me/transactions', `/me/transactions/${entryId}`, '/transactions']) {
          const result = await call(method, path, ownCookie, method === 'DELETE' ? undefined : { amountMinor: 100000, direction: 'credit', kind: 'refund' });
          assert.equal(result.status, 404, `${method} ${path}`);
        }
      }
      assert.deepEqual(await WalletTransaction.collection.find().sort({ _id: 1 }).toArray(), stored);
    });

    await t.test('reading changes nothing and exposes no private fields', async () => {
      const stored = await WalletTransaction.collection.find().sort({ _id: 1 }).toArray();
      const user = await User.collection.findOne({ _id: own._id });
      for (const result of [await summary(), await history(), await history('?limit=2')]) {
        const text = JSON.stringify(result.body);
        for (const secret of ['sourceModel', 'sourceId', 'ExtraHoursRequest', 'ExitExamPayment', 'passwordHash', 'private', 'PRIVATE', '"student"', '"seq"', '_id', String(own._id), String(refundSource), own.email]) {
          assert.ok(!text.includes(secret), `response must not contain ${secret}`);
        }
      }
      assert.deepEqual(Object.keys((await history()).body.transactions[0]).sort(), ['amountMinor', 'balanceAfterMinor', 'currency', 'date', 'direction', 'id', 'kind', 'related']);
      assert.deepEqual(Object.keys((await history()).body.transactions[0].related).sort(), ['label', 'reference', 'requestType', 'requestTypeLabel', 'type']);
      assert.deepEqual(await WalletTransaction.collection.find().sort({ _id: 1 }).toArray(), stored);
      assert.deepEqual(await User.collection.findOne({ _id: own._id }), user);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (mongoose.connection.readyState === 1) {
      assert.equal(mongoose.connection.name, databaseName);
      assert.match(databaseName, /^batates_req89_test_[a-f0-9]{32}$/);
      await mongoose.connection.dropDatabase();
    }
    await mongoose.disconnect();
  }
});
