import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import SlotChangeRequest from '../src/models/SlotChangeRequest.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import MandatoryCourseRemovalRequest from '../src/models/MandatoryCourseRemovalRequest.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import router from '../src/routes/advisorPriorityRoutes.js';
import { buildAdvisorPriority, priorityTiming } from '../src/services/advisorPriorityService.js';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';

const now = new Date('2026-12-10T10:00:00Z');
const actor = { id: 'advisor', role: 'advisor' };
const student = (key, advisor = 'advisor') => ({ _id: key, fullName: key, role: 'advising_student', isActive: true,
  createdAt: new Date('2026-12-01'), studentProfile: { assignedAdvisor: advisor, studentId: key } });
const term = (key, deadline) => ({ _id: key, name: key, advisingDeadline: deadline });

test('Cairo deadline bands are inclusive and missing/future waiting timestamps are honest', () => {
  assert.equal(priorityTiming('2026-12-10', null, new Date('2026-12-10T21:59:59Z')).priority, 'today');
  assert.equal(priorityTiming('2026-12-10', null, new Date('2026-12-10T22:00:00Z')).priority, 'overdue');
  assert.equal(priorityTiming('2026-07-10', null, new Date('2026-07-10T21:00:00Z')).priority, 'overdue');
  assert.equal(priorityTiming(null, 'invalid', now).waitingDays, null);
  assert.equal(priorityTiming(null, '2026-12-11', now).waitingDays, 0);
  assert.equal(priorityTiming('2026-12-13', null, now).priority, 'urgent');
  assert.equal(priorityTiming('2026-12-17', null, now).priority, 'soon');
});

test('actionable cases precede waiting cases; deadlines precede age; equal dates use longest wait', () => {
  const students = ['old', 'new', 'later', 'waiting'].map((key) => student(key));
  const drafts = students.map((row) => ({ _id: `draft-${row._id}`, student: row._id, term: row._id === 'later' ? 'later-term' : row._id === 'waiting' ? 'past-term' : 'today-term', updatedAt: now, createdAt: row._id === 'old' ? '2026-11-01' : '2026-12-09' }));
  const result = buildAdvisorPriority({ actor, students, drafts, terms: [term('today-term', '2026-12-10'), term('past-term', '2026-12-01'), term('later-term', '2026-12-20')],
    states: new Map([['waiting', { status: 'Ready for Student Review' }]]), now });
  assert.deepEqual(result.cases.map((row) => row.student.id), ['old', 'new', 'later', 'waiting']);
  assert.equal(result.cases.at(-1).action, null);
  assert.equal(result.summary.actionable, 3); assert.equal(result.summary.waiting, 1);
});

test('advisors see only assigned active students and cannot act on Coordinator decisions', () => {
  const students = [student('own'), student('other', 'someone-else'), { ...student('inactive'), isActive: false }];
  const result = buildAdvisorPriority({ actor, students, requests: [{ _id: 'request', student: 'own', kind: 'extra-hours', createdAt: now }], now });
  assert.equal(result.cases.length, 1); assert.equal(result.cases[0].student.id, 'own');
  assert.equal(result.cases[0].owner, 'coordinator'); assert.equal(result.cases[0].actionable, false); assert.equal(result.cases[0].action, null);
  assert.equal(result.cases[0].deadline, null);
});

test('coordinators see unassigned cases, skip completed workflows, and use related deadlines explicitly', () => {
  const students = [student('unassigned', null), student('done'), student('request')];
  const result = buildAdvisorPriority({ actor: { role: 'coordinator', id: 'coordinator' }, students,
    states: new Map([['done', { status: 'Processed' }]]), schedulingTerm: term('current', '2026-12-12'),
    requests: [{ _id: 'removal', student: 'request', kind: 'removal', createdAt: now }], now });
  assert.equal(result.cases.length, 2); assert.equal(result.cases.find((row) => row.student.id === 'unassigned').title, 'Assign an advisor');
  assert.match(result.cases.find((row) => row.student.id === 'request').deadlineBasis, /no separate due date/);
  assert.equal(result.cases.some((row) => row.student.id === 'done'), false);
});

test('draft age does not reset on ordinary saves and output excludes private profile fields', () => {
  const source = student('own'); source.studentProfile.gpa = 1.2; source.studentProfile.academicStanding = 'SECRET';
  const result = buildAdvisorPriority({ actor, students: [source], drafts: [{ student: 'own', term: 'term', createdAt: '2026-11-01', updatedAt: now }], terms: [term('term', '2026-12-12')], now });
  assert.equal(result.cases[0].waitingDays, 39); assert.equal(JSON.stringify(result).includes('SECRET'), false);
  assert.equal(result.cases[0].student.gpa, undefined);
});

test('a missing draft term is undated rather than borrowed from an unrelated current term', () => {
  const result = buildAdvisorPriority({ actor, students: [student('own')], drafts: [{ student: 'own', term: 'deleted-term', createdAt: now, updatedAt: now }],
    schedulingTerm: term('unrelated', '2026-12-10'), now });
  assert.equal(result.cases[0].deadline, null); assert.equal(result.cases[0].priority, 'undated');
});

test('priority API enforces membership, assignment scope and read-only privacy', async () => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`; await connectToTestDatabase(database);
  let server;
  try {
    const oid = () => new mongoose.Types.ObjectId();
    const advisorId = oid(), otherAdvisor = oid(), coordinator = oid(), own = oid(), other = oid(), unassigned = oid(), normal = oid(), admin = oid(), termId = oid();
    await User.collection.insertMany([
      { _id: advisorId, email: 'priority.advisor@guc.edu.eg', role: 'advisor', isActive: true },
      { _id: otherAdvisor, email: 'priority.other@guc.edu.eg', role: 'advisor', isActive: true },
      { _id: coordinator, email: 'priority.coordinator@guc.edu.eg', role: 'coordinator', isActive: true },
      { _id: normal, email: 'priority.normal@student.guc.edu.eg', role: 'normal_student', isActive: true },
      { _id: admin, email: 'priority.admin@guc.edu.eg', role: 'administrator', isActive: true },
      { _id: own, email: 'priority.own@student.guc.edu.eg', fullName: 'Own student', role: 'advising_student', isActive: true, createdAt: now, studentProfile: { assignedAdvisor: advisorId, studentId: '64-11111' } },
      { _id: other, email: 'priority.their@student.guc.edu.eg', fullName: 'Other student', role: 'advising_student', isActive: true, createdAt: now, studentProfile: { assignedAdvisor: otherAdvisor } },
      { _id: unassigned, email: 'priority.unassigned@student.guc.edu.eg', fullName: 'Unassigned student', role: 'advising_student', isActive: true, createdAt: now },
    ]);
    await AdvisorMembership.collection.insertOne({ advisor: advisorId, status: 'active' });
    await Term.collection.insertOne({ _id: termId, name: 'Priority test', termStart: new Date(Date.now() - 86400000), termEnd: new Date(Date.now() + 90 * 86400000), advisingDeadline: new Date(Date.now() + 2 * 86400000) });
    await SlotChangeRequest.collection.insertOne({ student: own, term: termId, status: 'pending', createdAt: now });
    await ExtraHoursRequest.collection.insertOne({ student: other, term: termId, status: 'Pending', createdAt: now });
    await MandatoryCourseRemovalRequest.collection.insertOne({ student: own, status: 'pending', reason: 'SECRET-REASON', createdAt: now });
    await GraduationPlan.collection.insertOne({ student: own, status: 'draft', studentName: 'PRIVATE-PLAN', assignments: [] });
    const app = express();
    app.use((req, _res, next) => { req.session = { userId: req.headers['x-test-user'], destroy() {} }; next(); }); app.use('/priority', router);
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    const call = (user, path = '/', method = 'GET') => fetch(`http://127.0.0.1:${server.address().port}/priority${path}`, { method, headers: user ? { 'x-test-user': String(user) } : {} });
    assert.equal((await call(null)).status, 401); assert.equal((await call(normal)).status, 403); assert.equal((await call(admin)).status, 403);
    assert.equal((await call(otherAdvisor)).status, 403);
    const response = await call(advisorId, `/?advisor=${otherAdvisor}&student=${other}`); assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
    const ownBody = await response.json(); assert.equal(ownBody.cases.length, 2);
    assert.ok(ownBody.cases.every((row) => row.student.id === String(own)));
    assert.equal(ownBody.cases.find((row) => row.title.includes('removal')).action, null);
    assert.equal(JSON.stringify(ownBody).includes('SECRET-REASON'), false); assert.equal(JSON.stringify(ownBody).includes('PRIVATE-PLAN'), false);
    const allBody = await (await call(coordinator)).json(); assert.equal(allBody.cases.length, 4);
    assert.ok(allBody.cases.some((row) => row.student.id === String(unassigned)));
    assert.equal((await call(advisorId, '/', 'POST')).status, 404);
    await AdvisorMembership.updateOne({ advisor: advisorId }, { $set: { status: 'removed' } });
    assert.equal((await call(advisorId)).status, 403);
    assert.equal(await GraduationPlan.countDocuments({ status: 'draft' }), 1);
    assert.equal(await SlotChangeRequest.countDocuments({ status: 'pending' }), 1);
  } finally { if (server) await new Promise((resolve) => server.close(resolve)); await dropTestDatabase(database); }
});
