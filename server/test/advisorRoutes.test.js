import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import User from '../src/models/User.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import { createAdvisorRouter } from '../src/routes/advisorRoutes.js';
import studentDirectoryRouter from '../src/routes/studentDirectoryRoutes.js';
import profileRouter from '../src/routes/profileRoutes.js';
import { sendAdvisorMembershipEmail } from '../src/services/advisorMembershipEmailService.js';
import { requireAuth, requireRole } from '../src/middleware/auth.js';
import authRouter from '../src/routes/authRoutes.js';

// Uses a fresh isolated database on the configured MongoDB deployment.
test('requirements 11–13: advisor membership, history and email delivery', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  const mail = [];
  let failMail = false;
  const sendEmail = (entry) => sendAdvisorMembershipEmail(entry, {
    async sendMail(message) {
      mail.push(message);
      if (failMail) throw new Error('Simulated SMTP failure');
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { accepted: [message.to], rejected: [] };
    },
  });
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), AdvisorMembership.init()]);
    const users = await User.create([
      { fullName: 'Coordinator', email: 'coordinator@guc.edu.eg', role: 'coordinator', passwordHash: 'untouched' },
      { fullName: 'Administrator', email: 'admin@guc.edu.eg', role: 'administrator', passwordHash: 'untouched' },
      { fullName: 'Advisor One', email: 'one@guc.edu.eg', role: 'advisor', passwordHash: 'untouched' },
      { fullName: 'Advisor Two', email: 'two@guc.edu.eg', role: 'advisor', passwordHash: 'untouched' },
      { fullName: 'Inactive Advisor', email: 'inactive@guc.edu.eg', role: 'advisor', isActive: false, passwordHash: 'untouched' },
      { fullName: 'Student', email: 'student@student.guc.edu.eg', role: 'advising_student', passwordHash: 'untouched', studentProfile: { studentId: '64-12345', assignedAdvisor: null, scheduleStatus: 'Draft' } },
      { fullName: 'Inactive Coordinator', email: 'inactive.coordinator@guc.edu.eg', role: 'coordinator', isActive: false, passwordHash: 'untouched' },
    ]);
    const [coordinator, administrator, advisorOne, advisorTwo, inactiveAdvisor, student, inactiveCoordinator] = users;
    const teachingAssistantPassword = 'TA-Onboarding-Test-123!';
    const teachingAssistant = await User.create({
      fullName: 'Teaching Assistant',
      email: 'ta.one@guc.edu.eg',
      role: 'teaching_assistant',
      passwordHash: await bcrypt.hash(teachingAssistantPassword, 4),
    });
    const reassignedStudent = await User.create({
      fullName: 'Student Reassigned During Advisor Removal',
      email: 'reassigned.student@student.guc.edu.eg',
      role: 'advising_student',
      passwordHash: 'untouched',
      studentProfile: { studentId: '64-12346', assignedAdvisor: advisorOne._id, scheduleStatus: 'Draft' },
    });
    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    // Test-only session entry point. The production router uses the real auth guards.
    app.post('/test-session/:id', (request, response) => {
      request.session.userId = request.params.id;
      response.sendStatus(204);
    });
    app.use('/api/advisors', createAdvisorRouter({ sendEmail }));
    app.use('/api/auth', authRouter);
    app.use('/api/students', studentDirectoryRouter);
    app.use('/api/profile', profileRouter);
    app.get('/test-advising', requireAuth, requireRole('advisor'), (_request, response) => response.json({ allowed: true }));
    app.use((error, _request, response, _next) => response.status(500).json({ error: error.message }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    const cookie = await cookieFor(coordinator);
    async function request(path = '', { method = 'GET', body, auth = cookie } = {}) {
      const response = await fetch(`${base}/api/advisors${path}`, {
        method,
        headers: { ...(auth ? { Cookie: auth } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, body: await response.json() };
    }
    await t.test('requires an active Coordinator for every endpoint', async () => {
      for (const [auth, expected] of [[null, 401], [await cookieFor(administrator), 403], [await cookieFor(advisorOne), 403], [await cookieFor(student), 403], [await cookieFor(inactiveCoordinator), 401]]) {
        // Inactive users fail authentication; active non-Coordinators fail authorization.
        for (const [path, options] of [['', {}], ['/lookup?email=one@guc.edu.eg', {}], ['', { method: 'POST', body: { email: 'one@guc.edu.eg' } }], ['/remove', { method: 'PATCH', body: { email: 'one@guc.edu.eg' } }], ['/email-notifications', {}], ['/email-notifications/012345678901234567890123/retry', { method: 'POST' }]]) {
          const result = await request(path, { ...options, auth });
          assert.equal(result.status, expected);
        }
      }
      assert.equal(await AdvisorMembership.countDocuments(), 0);
      assert.equal(mail.length, 0);
    });
    await t.test('validates email, existing identity, role and account activation', async () => {
      for (const email of ['', 'bad', 'student@student.guc.edu.eg', 'one@guc.edu.eg.attacker.test', ['one@guc.edu.eg']]) {
        assert.equal((await request('', { method: 'POST', body: { email } })).status, 400);
      }
      assert.equal((await request('/lookup?email=unknown@guc.edu.eg')).status, 404);
      assert.equal((await request('/lookup?email=admin@guc.edu.eg')).status, 404);
      assert.equal((await request('', { method: 'POST', body: { email: administrator.email } })).status, 404);
      const inactiveLookup = await request(`/lookup?email=${inactiveAdvisor.email}`);
      assert.equal(inactiveLookup.body.advisor.fullName, 'Inactive Advisor');
      assert.equal(inactiveLookup.body.advisor.isActive, false);
      assert.equal((await request('', { method: 'POST', body: { email: inactiveAdvisor.email } })).status, 409);
      assert.equal(await AdvisorMembership.countDocuments(), 0);
    });
    await t.test('displays the DB full name before addition and persists membership without changing User', async () => {
      const before = await User.findById(advisorOne._id).select('+passwordHash').lean();
      const lookup = await request(`/lookup?${new URLSearchParams({ email: ' ONE@GUC.EDU.EG ' })}`);
      assert.equal(lookup.status, 200);
      assert.equal(lookup.body.advisor.fullName, 'Advisor One');
      assert.equal(lookup.body.advisor.inAdvisingSystem, false);
      assert.equal(lookup.body.advisor.passwordHash, undefined);
      const added = await request('', { method: 'POST', body: { email: ' ONE@GUC.EDU.EG ', fullName: 'Forged name', role: 'administrator' } });
      assert.equal(added.status, 201);
      assert.equal(added.body.advisor.fullName, 'Advisor One');
      assert.equal(added.body.emailNotification.status, 'sent');
      assert.equal(mail.length, 1);
      assert.equal(
        mail[0].to,
        process.env.NODE_ENV !== 'production' && process.env.OTP_TEST_RECIPIENT
          ? process.env.OTP_TEST_RECIPIENT
          : advisorOne.email,
      );
      assert.match(mail[0].subject, /added/);
      assert.match(mail[0].text, /Hello Advisor One/);
      const membership = await AdvisorMembership.findOne({ advisor: advisorOne._id }).lean();
      assert.equal(membership.status, 'active');
      assert.equal(String(membership.history[0].performedBy), String(coordinator._id));
      assert.equal(membership.history[0].action, 'added');
      assert.ok(membership.history[0].performedAt instanceof Date);
      assert.deepEqual(await User.findById(advisorOne._id).select('+passwordHash').lean(), before);
      assert.equal((await request(`/lookup?email=${advisorOne.email}`)).body.advisor.inAdvisingSystem, true);
      assert.equal((await request()).body.advisors[0].fullName, 'Advisor One');
      assert.equal((await request('', { method: 'POST', body: { email: advisorOne.email } })).status, 409);
      assert.equal(mail.length, 1);
      assert.equal((await AdvisorMembership.findOne({ advisor: advisorOne._id })).history.length, 1);
    });
    await t.test('rechecks account activation when adding after a successful lookup', async () => {
      assert.equal((await request(`/lookup?email=${advisorTwo.email}`)).body.advisor.isActive, true);
      await User.updateOne({ _id: advisorTwo._id }, { $set: { isActive: false } });
      assert.equal((await request('', { method: 'POST', body: { email: advisorTwo.email } })).status, 409);
      assert.equal(await AdvisorMembership.countDocuments({ advisor: advisorTwo._id }), 0);
      await User.updateOne({ _id: advisorTwo._id }, { $set: { isActive: true } });
    });
    await t.test('concurrent additions create exactly one membership and history entry', async () => {
      const mailCount = mail.length;
      const responses = await Promise.all(Array.from({ length: 4 }, () => request('', { method: 'POST', body: { email: advisorTwo.email } })));
      assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409, 409, 409]);
      assert.equal(await AdvisorMembership.countDocuments({ advisor: advisorTwo._id }), 1);
      assert.equal((await AdvisorMembership.findOne({ advisor: advisorTwo._id })).history.length, 1);
      assert.equal(mail.length, mailCount + 1);
    });
    await t.test('removal validates email, role and current membership', async () => {
      for (const email of ['', 'bad', 'student@student.guc.edu.eg', ['one@guc.edu.eg']]) {
        assert.equal((await request('/remove', { method: 'PATCH', body: { email } })).status, 400);
      }
      for (const email of ['unknown@guc.edu.eg', administrator.email]) {
        assert.equal((await request('/remove', { method: 'PATCH', body: { email } })).status, 404);
      }
      assert.equal((await request('/remove', { method: 'PATCH', body: { email: inactiveAdvisor.email } })).status, 409);
      assert.equal(await AdvisorMembership.countDocuments({ status: 'active' }), 2);
    });
    await t.test('removing by normalized email changes the role to TA, unassigns students and preserves schedule and past actions', async () => {
      await User.updateOne({ _id: student._id }, { $set: {
        'studentProfile.assignedAdvisor': advisorOne._id,
        'studentProfile.processedSchedule': { processedAt: new Date(), courses: [{ courseCode: 'CSEN 102', courseName: 'Computer Science', creditHours: 6 }] },
      } });
      // Existing activity records retain their actor references; removal must not delete them.
      const historyCollection = mongoose.connection.collection('schedule_activity_history');
      await historyCollection.insertOne({ student: student._id, staff: advisorOne._id, action: 'processed', scheduleVersion: 1 });
      const previousActions = await historyCollection.find().toArray();
      const before = await User.findById(student._id).lean();
      const reassignedStudentBefore = await User.findById(reassignedStudent._id).lean();
      const advisorBefore = await User.findById(advisorOne._id).select('+passwordHash').lean();
      const advisorCookie = await cookieFor(advisorOne);
      assert.equal((await fetch(`${base}/test-advising`, { headers: { Cookie: advisorCookie } })).status, 200);
      assert.equal((await request(`/lookup?email=${advisorOne.email}`)).body.advisor.assignedStudentCount, 2);
      const removed = await request('/remove', { method: 'PATCH', body: { email: ' ONE@GUC.EDU.EG ' } });
      assert.equal(removed.status, 200);
      assert.equal(removed.body.advisor.inAdvisingSystem, false);
      assert.equal(removed.body.emailNotification.status, 'sent');
      assert.equal(
        mail.at(-1).to,
        process.env.NODE_ENV !== 'production' && process.env.OTP_TEST_RECIPIENT
          ? process.env.OTP_TEST_RECIPIENT
          : advisorOne.email,
      );
      assert.match(mail.at(-1).subject, /removed/);
      assert.match(mail.at(-1).text, /currently assigned students have been unassigned/);
      assert.equal((await request()).body.advisors.length, 1);
      assert.equal((await request(`/lookup?email=${advisorOne.email}`)).body.advisor.inAdvisingSystem, false);
      assert.equal((await fetch(`${base}/test-advising`, { headers: { Cookie: advisorCookie } })).status, 403);
      const currentRoleResponse = await fetch(`${base}/api/auth/me`, { headers: { Cookie: advisorCookie } });
      assert.equal((await currentRoleResponse.json()).user.role, 'teaching_assistant');
      let membership = await AdvisorMembership.findOne({ advisor: advisorOne._id });
      assert.equal(membership.status, 'removed');
      assert.deepEqual(membership.history.map((entry) => entry.action), ['added', 'removed']);
      assert.equal(String(membership.history.at(-1).performedBy), String(coordinator._id));
      const formerAdvisorRecord = await User.findById(advisorOne._id).select('+passwordHash').lean();
      assert.equal(formerAdvisorRecord.isActive, true);
      assert.equal(formerAdvisorRecord.role, 'teaching_assistant');
      assert.equal(formerAdvisorRecord.passwordHash, advisorBefore.passwordHash);
      const unassignedStudent = await User.findById(student._id).lean();
      assert.equal(unassignedStudent.studentProfile.assignedAdvisor, undefined);
      assert.deepEqual(unassignedStudent.studentProfile.processedSchedule, before.studentProfile.processedSchedule);
      assert.equal(unassignedStudent.studentProfile.scheduleStatus, before.studentProfile.scheduleStatus);
      assert.equal((await User.findById(reassignedStudent._id)).studentProfile.assignedAdvisor, undefined);
      assert.equal(membership.removedStudentAssignments.length, 2);
      const coordinatorCookie = await cookieFor(coordinator);
      const directoryResponse = await fetch(`${base}/api/students/${student._id}`, { headers: { Cookie: coordinatorCookie } });
      assert.equal((await directoryResponse.json()).student.assignedAdvisor, null);
      const studentCookie = await cookieFor(student);
      const profileResponse = await fetch(`${base}/api/profile/me`, { headers: { Cookie: studentCookie } });
      assert.equal((await profileResponse.json()).profile.assignedAdvisor, null);
      assert.deepEqual(await historyCollection.find().toArray(), previousActions);
      assert.equal((await request('/remove', { method: 'PATCH', body: { email: advisorOne.email } })).status, 404);
      const assignedToAnotherAdvisor = await fetch(`${base}/api/students/${reassignedStudent._id}/advisor`, {
        method: 'PATCH',
        headers: { Cookie: coordinatorCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          advisorId: String(advisorTwo._id),
          expectedAdvisorId: null,
          expectedAssignmentVersion: reassignedStudentBefore.advisorAssignmentVersion ?? 0,
        }),
      });
      assert.equal(assignedToAnotherAdvisor.status, 200);
      const restored = await request('', { method: 'POST', body: { email: advisorOne.email } });
      assert.equal(restored.status, 201);
      assert.equal(restored.body.advisor.isActive, true);
      assert.equal(restored.body.advisor.role, 'advisor');
      assert.match(restored.body.message, /1 unchanged student assignment\(s\) were restored/);
      membership = await AdvisorMembership.findOne({ advisor: advisorOne._id });
      assert.deepEqual(membership.history.map((entry) => entry.action), ['added', 'removed', 'added']);
      assert.equal(String((await User.findById(student._id).lean()).studentProfile.assignedAdvisor), String(advisorOne._id));
      assert.equal(String((await User.findById(reassignedStudent._id)).studentProfile.assignedAdvisor), String(advisorTwo._id));
      const restoredCookie = await cookieFor(advisorOne);
      assert.equal((await fetch(`${base}/test-advising`, { headers: { Cookie: restoredCookie } })).status, 200);
      const restoredDirectoryResponse = await fetch(`${base}/api/students/${student._id}`, { headers: { Cookie: coordinatorCookie } });
      assert.equal((await restoredDirectoryResponse.json()).student.assignedAdvisor.fullName, advisorOne.fullName);
      const restoredProfileResponse = await fetch(`${base}/api/profile/me`, { headers: { Cookie: studentCookie } });
      assert.equal((await restoredProfileResponse.json()).profile.assignedAdvisor.fullName, advisorOne.fullName);
    });
    await t.test('concurrent removals record exactly one transition', async () => {
      const mailCount = mail.length;
      const responses = await Promise.all(Array.from({ length: 4 }, () => request('/remove', { method: 'PATCH', body: { email: advisorTwo.email } })));
      assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409, 409, 409]);
      const membership = await AdvisorMembership.findOne({ advisor: advisorTwo._id });
      assert.deepEqual(membership.history.map((entry) => entry.action), ['added', 'removed']);
      assert.equal(mail.length, mailCount + 1);
    });
    await t.test('inactive accounts can still be removed from the advising roster', async () => {
      await AdvisorMembership.create({ advisor: inactiveAdvisor._id, status: 'active', history: [{ action: 'added', performedBy: coordinator._id, performedAt: new Date() }] });
      assert.equal((await request('/remove', { method: 'PATCH', body: { email: inactiveAdvisor.email } })).status, 200);
      const removedAccount = await User.findById(inactiveAdvisor._id).lean();
      assert.equal(removedAccount.isActive, true);
      assert.equal(removedAccount.role, 'teaching_assistant');
    });
    await t.test('failed mail preserves addition; retry sends once without repeating membership', async () => {
      failMail = true;
      const added = await request('', { method: 'POST', body: { email: advisorTwo.email } });
      assert.equal(added.status, 201);
      assert.equal(added.body.emailNotification.status, 'failed');
      let membership = await AdvisorMembership.findOne({ advisor: advisorTwo._id });
      assert.equal(membership.status, 'active');
      const historyLength = membership.history.length;
      const eventId = added.body.emailNotification.id;
      const messageId = mail.at(-1).messageId;
      assert.equal((await request('/email-notifications')).body.notifications[0].id, eventId);
      failMail = false;
      const mailCount = mail.length;
      const responses = await Promise.all(Array.from({ length: 3 }, () => request(`/email-notifications/${eventId}/retry`, { method: 'POST' })));
      assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409, 409]);
      assert.equal(mail.length, mailCount + 1);
      assert.equal(mail.at(-1).messageId, messageId);
      membership = await AdvisorMembership.findOne({ advisor: advisorTwo._id });
      assert.equal(membership.history.length, historyLength);
      assert.equal(membership.history.id(eventId).email.status, 'sent');
      assert.equal(membership.history.id(eventId).email.attempts, 2);
      assert.equal((await request(`/email-notifications/${eventId}/retry`, { method: 'POST' })).status, 409);
      assert.equal((await request('/email-notifications')).body.notifications.length, 0);
    });
    await t.test('failed removal email remains retryable after the Advisor leaves the roster', async () => {
      failMail = true;
      const removed = await request('/remove', { method: 'PATCH', body: { email: advisorTwo.email } });
      assert.equal(removed.status, 200);
      assert.equal(removed.body.emailNotification.status, 'failed');
      assert.equal((await AdvisorMembership.findOne({ advisor: advisorTwo._id })).status, 'removed');
      const eventId = removed.body.emailNotification.id;
      assert.equal((await request('/email-notifications')).body.notifications[0].action, 'removed');
      failMail = false;
      const retried = await request(`/email-notifications/${eventId}/retry`, { method: 'POST' });
      assert.equal(retried.body.notification.status, 'sent');
      assert.equal((await AdvisorMembership.findOne({ advisor: advisorTwo._id })).status, 'removed');
      assert.equal((await request('/email-notifications/bad/retry', { method: 'POST' })).status, 404);
    });
    await t.test('membership emails share the OTP test recipient in development and address the Advisor by name', async () => {
      const previous = { mode: process.env.NODE_ENV, recipient: process.env.OTP_TEST_RECIPIENT };
      try {
        const membership = await AdvisorMembership.findOne({ advisor: advisorTwo._id });
        const entry = membership.history.at(-1);
        process.env.OTP_TEST_RECIPIENT = 'test-inbox@example.test';
        process.env.NODE_ENV = 'development';
        await sendEmail(entry);
        assert.equal(mail.at(-1).to, 'test-inbox@example.test');
        assert.match(mail.at(-1).text, /Hello Advisor Two,/);
        process.env.NODE_ENV = 'production';
        await sendEmail(entry);
        assert.equal(mail.at(-1).to, advisorTwo.email);
        assert.match(mail.at(-1).text, /Hello Advisor Two,/);
      } finally {
        for (const [key, value] of [['NODE_ENV', previous.mode], ['OTP_TEST_RECIPIENT', previous.recipient]]) {
          if (value === undefined) delete process.env[key]; else process.env[key] = value;
        }
      }
    });
    await t.test('Coordinator promotes a TA account in place and it logs in with the Advisor role', async () => {
      const before = await User.findById(teachingAssistant._id).select('+passwordHash').lean();
      const lookup = await request(`/lookup?email=${teachingAssistant.email}`);
      assert.equal(lookup.status, 200);
      assert.equal(lookup.body.advisor.role, 'teaching_assistant');
      assert.equal(lookup.body.advisor.isTeachingAssistant, true);
      assert.equal(lookup.body.advisor.inAdvisingSystem, false);

      const promoted = await request('', { method: 'POST', body: { email: teachingAssistant.email } });
      assert.equal(promoted.status, 201);
      assert.match(promoted.body.message, /promoted from Teaching Assistant to Advisor/);
      const after = await User.findById(teachingAssistant._id).select('+passwordHash').lean();
      assert.equal(after.role, 'advisor');
      assert.equal(after.fullName, before.fullName);
      assert.equal(after.email, before.email);
      assert.equal(after.passwordHash, before.passwordHash);
      assert.equal(after.isActive, before.isActive);
      assert.ok(await AdvisorMembership.exists({ advisor: teachingAssistant._id, status: 'active' }));

      const loginResponse = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: teachingAssistant.email, password: teachingAssistantPassword }),
      });
      const loginResult = await loginResponse.json();
      assert.equal(loginResponse.status, 200);
      assert.equal(loginResult.user.role, 'advisor');
      const promotedCookie = loginResponse.headers.get('set-cookie').split(';')[0];
      assert.equal((await fetch(`${base}/test-advising`, { headers: { Cookie: promotedCookie } })).status, 200);
      assert.ok((await request()).body.advisors.some((advisor) => String(advisor.id) === String(teachingAssistant._id)));
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await dropTestDatabase(databaseName);
  }
});
