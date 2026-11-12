import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import { validateSlotChangeDecision, mayReviewSlotChange } from '../src/services/slotChangeReviewService.js';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import SlotChangeRequest from '../src/models/SlotChangeRequest.js';
import AdvisingRequest from '../src/models/AdvisingRequest.js';
import Notification from '../src/models/Notification.js';
import router from '../src/routes/slotChangeRequestRoutes.js';

test('slot-change decisions accept optional notes and reject invalid input', () => {
  const revision = new Date().toISOString();
  assert.equal(validateSlotChangeDecision({ status: 'approved', revision }).responseNote, '');
  assert.equal(validateSlotChangeDecision({ status: 'rejected', revision, responseNote: '  Choose another group.  ' }).responseNote, 'Choose another group.');
  for (const body of [null, [], { status: 'pending', revision }, { status: 'approved' },
    { status: 'approved', revision: 'stale' }, { status: 'rejected', revision, responseNote: {} },
    { status: 'approved', revision, responseNote: 'a'.repeat(1001) }]) {
    assert.throws(() => validateSlotChangeDecision(body), { status: 400 });
  }
});

test('review permission belongs to the assigned Advisor or a Coordinator for active advising students', () => {
  const student = { role: 'advising_student', isActive: true, studentProfile: { assignedAdvisor: 'own' } };
  assert.equal(mayReviewSlotChange({ id: 'own', role: 'advisor' }, student), true);
  assert.equal(mayReviewSlotChange({ id: 'other', role: 'advisor' }, student), false);
  assert.equal(mayReviewSlotChange({ role: 'coordinator' }, student), true);
  assert.equal(mayReviewSlotChange({ role: 'administrator' }, student), false);
  assert.equal(mayReviewSlotChange({ role: 'coordinator' }, { ...student, isActive: false }), false);
  assert.equal(mayReviewSlotChange({ role: 'coordinator' }, { ...student, role: 'normal_student' }), false);
});

test('requirement 48 routes enforce permissions, optional notes, atomic decisions and student history', async () => {
  const database = 'bt_' + randomUUID().replaceAll('-', '');
  let server;
  try {
    await connectToTestDatabase(database);
    await Promise.all([AdvisingRequest.init(), Notification.init()]);
    const create = (name, role, extra = {}) => User.create({ fullName: name, email: `${name}@guc.edu.eg`, role, passwordHash: 'unused', isActive: true, ...extra });
    const advisor = await create('reviewadvisor', 'advisor');
    const other = await create('reviewother', 'advisor');
    const removed = await create('reviewremoved', 'advisor');
    const coordinator = await create('reviewcoordinator', 'coordinator');
    const admin = await create('reviewadmin', 'administrator');
    await AdvisorMembership.create([{ advisor: advisor._id, status: 'active' }, { advisor: other._id, status: 'active' }]);
    const term = new mongoose.Types.ObjectId();
    await Term.collection.insertOne({ _id: term, name: 'Req48 test term' });
    const student = await create('reviewstudent', 'advising_student', { studentProfile: { assignedAdvisor: advisor._id,
      processedSchedule: { term, processedAt: new Date(), courses: [] } } });
    const normal = await create('reviewnormal', 'normal_student');
    const baselineProfile = (await User.findById(student._id).lean()).studentProfile;
    const makeRequest = (status = 'pending') => SlotChangeRequest.create({ student: student._id, term, status, reason: 'Please change my lab.' });
    const app = express(); app.use(express.json());
    app.use((req, _res, next) => { req.session = { userId: req.headers['x-user'] }; next(); });
    app.use('/requests', router);
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    const call = async (actor, path, method = 'GET', body) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/requests${path}`, { method,
        headers: { ...(actor ? { 'x-user': String(actor._id) } : {}), 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined });
      return { status: response.status, body: await response.json() };
    };
    const request = await makeRequest();
    const path = `/${request._id}/decision`;
    const decision = { status: 'approved', revision: request.updatedAt.toISOString() };
    assert.equal((await call(null, path, 'POST', decision)).status, 401);
    for (const actor of [student, normal, admin, removed, other]) assert.equal((await call(actor, path, 'POST', decision)).status, 403);
    assert.equal((await call(other, `/students/${student._id}`)).body.canReview, false);
    assert.equal((await call(advisor, `/students/${student._id}`)).body.canReview, true);
    assert.equal((await call(coordinator, '/bad/decision', 'POST', decision)).status, 404);
    assert.equal((await call(advisor, path, 'POST', { ...decision, responseNote: 'a'.repeat(1001) })).status, 400);
    const approved = await call(advisor, path, 'POST', decision);
    assert.equal(approved.status, 200);
    assert.equal(approved.body.request.responseNote, '');
    assert.equal(String(approved.body.request.reviewedBy), String(advisor._id));
    assert.equal((await call(coordinator, path, 'POST', { ...decision, status: 'rejected' })).status, 409);
    assert.equal((await AdvisingRequest.findOne({ sourceId: request._id })).status, 'approved');
    assert.equal(await Notification.countDocuments({ eventKey: `slot-change:${request._id}:decision` }), 1);
    const rejected = await makeRequest();
    assert.equal((await call(coordinator, `/${rejected._id}/decision`, 'POST', {
      status: 'rejected', revision: rejected.updatedAt.toISOString(), responseNote: '  This group is unavailable.  ',
    })).status, 200);
    const history = (await call(student, '/')).body.requests;
    assert.equal(history.find((r) => r._id === String(rejected._id)).responseNote, 'This group is unavailable.');
    for (const status of ['withdrawn', 'expired']) {
      const closed = await makeRequest(status);
      assert.equal((await call(coordinator, `/${closed._id}/decision`, 'POST', { ...decision, revision: closed.updatedAt.toISOString() })).status, 409);
    }
    const racing = await makeRequest();
    const outcomes = await Promise.all(['approved', 'rejected'].map((status) => call(coordinator, `/${racing._id}/decision`, 'POST', { status, revision: racing.updatedAt.toISOString() })));
    assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409]);
    const final = await SlotChangeRequest.findById(racing._id);
    assert.equal((await AdvisingRequest.findOne({ sourceId: final._id })).status, final.status);
    assert.equal(await Notification.countDocuments({ eventKey: `slot-change:${final._id}:decision` }), 1);
    const withdrawn = await makeRequest();
    assert.equal((await call(student, `/${withdrawn._id}`, 'DELETE')).status, 200);
    assert.equal((await call(advisor, `/${withdrawn._id}/decision`, 'POST', { ...decision, revision: withdrawn.updatedAt.toISOString() })).status, 409);
    assert.deepEqual((await User.findById(student._id).lean()).studentProfile, baselineProfile);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await dropTestDatabase(database);
  }
});
