import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import User from '../src/models/User.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import studentRouter from '../src/routes/studentDirectoryRoutes.js';
import profileRouter from '../src/routes/profileRoutes.js';
import Notification from '../src/models/Notification.js';

test('requirements 14–15: assignment, preserved student work and own advisor details', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), AdvisorMembership.init(), Notification.init()]);
    const makeUser = (fullName, role, extra = {}) => ({ fullName, role, email: `${fullName.replaceAll(' ', '.')}@guc.edu.eg`, passwordHash: 'preserved', ...extra });
    const [coordinator, admin, first, second, removed, inactive, outsider, student, normal, inactiveCoordinator] = await User.create([
      makeUser('Coordinator', 'coordinator'), makeUser('Admin', 'administrator'),
      makeUser('Advisor One', 'advisor'), makeUser('Advisor Two', 'advisor'),
      makeUser('Removed Advisor', 'advisor'), makeUser('Inactive Advisor', 'advisor', { isActive: false }),
      makeUser('Outside Advisor', 'advisor'),
      makeUser('Advising Student', 'advising_student', { studentProfile: {
        studentId: '64-12345', studentType: 'Advising', major: 'CSEN', currentSemester: '7', academicStanding: 'Good',
        assignedAdvisor: null, scheduleStatus: 'Draft', blockingStep: 'Review',
        standardScheduleGroup: new mongoose.Types.ObjectId(),
        processedSchedule: { groupNumber: 'G1', processedAt: new Date(), courses: [{ courseCode: 'CSEN401', creditHours: 6, lecture: { day: 'Sunday', startTime: '08:00' } }] },
      } }), makeUser('Normal Student', 'normal_student'),
      makeUser('Inactive Coordinator', 'coordinator', { isActive: false }),
    ]);
    await AdvisorMembership.create([
      { advisor: first._id, status: 'active' }, { advisor: second._id, status: 'active' },
      { advisor: removed._id, status: 'removed' }, { advisor: inactive._id, status: 'active' },
    ]);
    // Preservation sentinels for future request/plan modules, including private draft ownership.
    const preservedCollections = ['slot_change_requests', 'graduation_plans', 'schedule_history'];
    const preservedRecords = [];
    for (const name of preservedCollections) {
      const record = { _id: new mongoose.Types.ObjectId(), student: student._id, createdBy: first._id, status: 'Draft', content: ['original'] };
      await mongoose.connection.db.collection(name).insertOne(record);
      preservedRecords.push(record);
    }
    const before = await User.findById(student._id).select('+passwordHash').lean();
    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (req, res) => { req.session.userId = req.params.id; res.sendStatus(204); });
    app.use('/api/students', studentRouter);
    app.use('/api/profile', profileRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    const cookie = await cookieFor(coordinator);
    async function request(path, { body, auth = cookie, method = body ? 'PATCH' : 'GET' } = {}) {
      const response = await fetch(`${base}${path}`, {
        method, headers: { ...(auth ? { Cookie: auth } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, body: await response.json() };
    }
    const path = `/api/students/${student._id}/advisor`;
    const historyPath = `/api/students/${student._id}/advisor-history`;
    const assignment = (advisor, previous = null, version = 0) => ({ advisorId: String(advisor._id), expectedAdvisorId: previous ? String(previous._id) : null, expectedAssignmentVersion: version });
    await t.test('requirement 15: own profile requires authentication, handles no advisor and ignores another user ID', async () => {
      assert.equal((await request('/api/profile/me', { auth: null })).status, 401);
      const studentCookie = await cookieFor(student);
      const result = await request(`/api/profile/me?userId=${first._id}&studentId=${normal._id}`, { auth: studentCookie });
      assert.equal(result.status, 200);
      assert.equal(result.body.profile.fullName, student.fullName);
      assert.equal(result.body.profile.assignedAdvisor, null);
      assert.equal(result.body.profile.passwordHash, undefined);
      assert.equal(result.body.profile.advisorAssignmentHistory, undefined);
      assert.equal((await request('/api/profile/me', { auth: await cookieFor(inactiveCoordinator) })).status, 401);
      const staff = await request('/api/profile/me', { auth: cookie });
      assert.equal(staff.body.profile.assignedAdvisor, undefined);
    });
    await t.test('only active Coordinators can assign or inspect history', async () => {
      for (const [auth, expected] of [[null, 401], [await cookieFor(admin), 403], [await cookieFor(first), 403], [await cookieFor(student), 403], [await cookieFor(inactiveCoordinator), 401]]) {
        assert.equal((await request(path, { body: assignment(first), auth })).status, expected);
        assert.equal((await request(historyPath, { auth })).status, expected);
      }
      assert.equal((await User.findById(student._id)).advisorAssignmentHistory.length, 0);
    });
    await t.test('validates target, eligible advisor and expected assignment', async () => {
      assert.equal((await request(`/api/students/${normal._id}/advisor`, { body: assignment(first) })).status, 404);
      assert.equal((await request('/api/students/bad/advisor', { body: assignment(first) })).status, 404);
      assert.equal((await request('/api/students/bad/advisor-history')).status, 404);
      for (const body of [{ advisorId: 'bad' }, { advisorId: String(first._id) }, { ...assignment(first), expectedAssignmentVersion: -1 }, { ...assignment(first), expectedAdvisorId: {} }]) {
        assert.equal((await request(path, { body })).status, 400);
      }
      for (const advisor of [removed, inactive, outsider, admin, { _id: new mongoose.Types.ObjectId() }]) {
        assert.equal((await request(path, { body: assignment(advisor) })).status, 409);
      }
      assert.equal((await User.findById(student._id)).advisorAssignmentHistory.length, 0);
    });
    await t.test('initial assignment records actor snapshots and appears on the student profile', async () => {
      const result = await request(path, { body: assignment(first) });
      assert.equal(result.status, 200);
      assert.equal(result.body.changed, true);
      assert.equal(result.body.advisorAssignmentVersion, 1);
      const history = (await request(historyPath)).body.history;
      assert.equal(history.length, 1);
      assert.equal(history[0].previousAdvisor.id, null);
      assert.equal(history[0].assignedAdvisor.id, String(first._id));
      assert.equal(history[0].performedBy.id, String(coordinator._id));
      assert.equal(history[0].performedBy.role, 'coordinator');
      assert.ok(Number.isFinite(Date.parse(history[0].performedAt)));
      const profile = await request('/api/profile/me', { auth: await cookieFor(student) });
      assert.equal(profile.body.profile.assignedAdvisor.fullName, first.fullName);
      assert.equal(profile.body.profile.assignedAdvisor.email, first.email);
      const details = await request(`/api/students/${student._id}`);
      assert.equal(details.body.student.role, 'advising_student');
      assert.equal(details.body.student.advisorAssignmentVersion, 1);
    });
    await t.test('same advisor is a no-op; stale forms fail; reassignment records both advisors', async () => {
      assert.equal((await request(path, { body: assignment(first, first, 1) })).body.changed, false);
      assert.equal((await request(path, { body: assignment(second) })).status, 409);
      assert.equal((await request(historyPath)).body.history.length, 1);
      assert.equal((await request(path, { body: assignment(second, first, 1) })).status, 200);
      const history = (await request(historyPath)).body.history;
      assert.equal(history.length, 2);
      assert.equal(history[0].previousAdvisor.id, String(first._id));
      assert.equal(history[0].previousAdvisor.fullName, first.fullName);
      assert.equal(history[0].assignedAdvisor.id, String(second._id));
      const profile = await request('/api/profile/me', { auth: await cookieFor(student) });
      assert.equal(profile.body.profile.assignedAdvisor.fullName, second.fullName);
      assert.equal(profile.body.profile.assignedAdvisor.email, second.email);
    });
    await t.test('preserves student work, credentials, authors and historical names', async () => {
      const after = await User.findById(student._id).select('+passwordHash').lean();
      assert.equal(String(after.studentProfile.assignedAdvisor), String(second._id));
      const comparable = (value) => {
        const copy = structuredClone(value);
        delete copy.updatedAt; delete copy.advisorAssignmentHistory; delete copy.advisorAssignmentVersion;
        delete copy.studentProfile.assignedAdvisor;
        return copy;
      };
      assert.deepEqual(comparable(after), comparable(before));
      for (const [index, name] of preservedCollections.entries()) {
        assert.deepEqual(await mongoose.connection.db.collection(name).findOne({ _id: preservedRecords[index]._id }), preservedRecords[index]);
      }
      await User.updateOne({ _id: first._id }, { $set: { fullName: 'Renamed Advisor' } });
      await AdvisorMembership.updateOne({ advisor: first._id }, { $set: { status: 'removed' } });
      const history = (await request(historyPath)).body.history;
      assert.equal(history[0].previousAdvisor.fullName, 'Advisor One');
      assert.equal(history[1].assignedAdvisor.fullName, 'Advisor One');
    });
    await t.test('concurrent changes have one winner and returning to an old advisor cannot bypass version checks', async () => {
      await AdvisorMembership.updateOne({ advisor: first._id }, { $set: { status: 'active' } });
      await AdvisorMembership.updateOne({ advisor: outsider._id }, { $set: { status: 'active' } }, { upsert: true });
      const outcomes = await Promise.all([first, outsider].map((advisor) => request(path, { body: assignment(advisor, second, 2) })));
      assert.deepEqual(outcomes.map((result) => result.status).sort(), [200, 409]);
      const history = (await request(historyPath)).body.history;
      assert.equal(history.length, 3);
      assert.equal(history[0].previousAdvisor.id, String(second._id));
      const current = await User.findById(student._id);
      const winner = String(current.studentProfile.assignedAdvisor) === String(first._id) ? first : outsider;
      assert.equal((await request(path, { body: assignment(second, winner, 3) })).status, 200);
      assert.equal((await request(path, { body: assignment(first, second, 2) })).status, 409);
      assert.equal((await request(historyPath)).body.history.length, 4);
    });
    await t.test('legacy assignments without metadata retain the previous advisor on their first change', async () => {
      const legacy = await User.create(makeUser('Legacy Student', 'advising_student', { studentProfile: { assignedAdvisor: removed._id, scheduleStatus: 'Processed' } }));
      await User.collection.updateOne({ _id: legacy._id }, { $unset: { advisorAssignmentVersion: '', advisorAssignmentHistory: '' } });
      const result = await request(`/api/students/${legacy._id}/advisor`, { body: assignment(first, removed) });
      assert.equal(result.status, 200);
      assert.equal(result.body.advisorAssignmentVersion, 1);
      const saved = await User.findById(legacy._id);
      assert.equal(saved.advisorAssignmentHistory[0].previousAdvisor.email, removed.email);
      assert.equal(saved.studentProfile.scheduleStatus, 'Processed');
    });
    await t.test('requirement 16: Administrators can deactivate and reactivate accounts without deleting student history', async () => {
      const statusPath = `/api/students/${student._id}/status`;
      const adminCookie = await cookieFor(admin);
      assert.equal((await request(statusPath, { body: { isActive: false } })).status, 403);
      assert.equal((await request('/api/students/bad/status', { body: { isActive: false }, auth: adminCookie })).status, 400);
      assert.equal((await request(statusPath, { body: { isActive: 'false' }, auth: adminCookie })).status, 400);
      assert.equal((await request(`/api/students/${first._id}/status`, { body: { isActive: false }, auth: adminCookie })).status, 404);

      const deactivated = await request(statusPath, { body: { isActive: false }, auth: adminCookie });
      assert.equal(deactivated.status, 200);
      assert.equal(deactivated.body.student.isActive, false);
      const inactiveStudent = await User.findById(student._id).lean();
      assert.equal(inactiveStudent.studentProfile.scheduleStatus, 'Draft');
      assert.equal(inactiveStudent.studentProfile.processedSchedule.groupNumber, 'G1');
      assert.equal(inactiveStudent.advisorAssignmentHistory.length, 4);
      for (const [index, record] of preservedRecords.entries()) {
        assert.deepEqual(await mongoose.connection.db.collection(preservedCollections[index]).findOne({ _id: record._id }), record);
      }
      assert.equal((await request('/api/profile/me', { auth: await cookieFor(student) })).status, 401);

      const reactivated = await request(statusPath, { body: { isActive: true }, auth: adminCookie });
      assert.equal(reactivated.status, 200);
      assert.equal(reactivated.body.student.isActive, true);
      assert.equal((await request('/api/profile/me', { auth: await cookieFor(student) })).status, 200);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
