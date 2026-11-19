import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Request from '../src/models/ExtraHoursRequest.js';
import Ledger from '../src/models/WalletTransaction.js';
import Notification from '../src/models/Notification.js';
import router from '../src/routes/extraHoursRoutes.js';

for (const option of ['Wallet', 'Installment']) {
  test('60 coordinator approval followed by ' + option + ' settlement is repeatable', async (t) => {
    const id = () => new mongoose.Types.ObjectId();
    const coordinator = { _id: id(), role: 'coordinator' };
    const student = { _id: id(), role: 'advising_student' };
    const other = { _id: id(), role: 'advising_student' };
    const session = {};
    const request = { _id: id(), student: student._id, status: 'Pending', totalCostMinor: 80000, totalCreditHours: 4,
      async save(options) { assert.equal(options.session, session); } };
    t.mock.method(mongoose.connection, 'transaction', (fn) => fn(session));
    t.mock.method(User.collection, 'findOne', async (filter) => [coordinator, student, other].find((u) => u._id.equals(filter._id)));
    t.mock.method(Request, 'findOneAndUpdate', async (filter, update) => {
      if (request.status !== filter.status || String(request._id) !== filter._id) return null;
      return Object.assign(request, update.$set);
    });
    t.mock.method(Request, 'findOne', (filter) => ({ session: async () =>
      String(request._id) === filter._id && request.student.equals(filter.student) ? request : null }));
    t.mock.method(User, 'exists', () => ({ session: async () => student }));
    let balance = 0;
    const debits = [];
    t.mock.method(Ledger, 'findOne', (filter) => ({
      sort() { return this; }, select() { return this; }, session(value) { assert.equal(value, session); return this; },
      async lean() { return filter.student ? { balanceAfterMinor: balance, seq: 1 } : null; },
    }));
    t.mock.method(Ledger, 'create', async ([entry], options) => {
      assert.equal(options.session, session);
      assert.equal(entry.kind, 'payment');
      assert.equal(entry.amountMinor, request.totalCostMinor);
      assert.equal(entry.balanceAfterMinor, 0);
      balance = entry.balanceAfterMinor;
      debits.push(entry);
      return [new Ledger(entry)];
    });
    t.mock.method(Notification, 'findOneAndUpdate', () => ({ lean: async () => ({}) }));
    function patch(actor, action, body) {
      return new Promise((resolve, reject) => {
        const req = { method: 'PATCH', url: '/' + request._id + '/' + action, session: { userId: actor._id }, body };
        const res = { statusCode: 200, status(code) { this.statusCode = code; return this; },
          json() { resolve(this.statusCode); } };
        router.handle(req, res, reject);
      });
    }
    const settle = (actor) => patch(actor, 'settle', { settlementOption: option });
    assert.equal(await settle(student), 409);
    assert.equal(await patch(coordinator, 'decision', { decision: 'Approved' }), 200);
    assert.equal(await settle(other), 404);
    if (option === 'Wallet') {
      assert.equal(await settle(student), 400);
      assert.equal(request.status, 'Awaiting Payment Choice');
      balance = request.totalCostMinor;
    }
    assert.equal(await settle(student), 200);
    assert.equal(await settle(student), 200);
    assert.equal(request.status, option === 'Wallet' ? 'Paid' : 'Deferred');
    assert.equal(debits.length, option === 'Wallet' ? 1 : 0);
  });
}
