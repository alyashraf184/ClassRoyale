import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { connectToTestDatabase } from './mongoTestDatabase.js';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import SchedulingPreference from '../src/models/SchedulingPreference.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import router from '../src/routes/studentScheduleRoutes.js';

test('requirement 62: draft creation shows submitted preferences and does not require them', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([
      User.init(),
      Term.init(),
      AdvisorMembership.init(),
      SchedulingPreference.init(),
      ScheduleDraft.init(),
    ]);

    const makeUser = (fullName, role, extra = {}) => User.create({
      fullName,
      email: `${fullName.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`,
      passwordHash: 'private',
      role,
      isActive: true,
      ...extra,
    });

    const advisor = await makeUser('Draft Advisor', 'advisor');
    const otherAdvisor = await makeUser('Other Draft Advisor', 'advisor');
    const removedAdvisor = await makeUser('Removed Draft Advisor', 'advisor');
    const coordinator = await makeUser('Draft Coordinator', 'coordinator');
    const administrator = await makeUser('Draft Administrator', 'administrator');
    const student = await makeUser('Preference Student', 'advising_student', {
      studentProfile: { assignedAdvisor: advisor._id },
    });
    const studentWithoutPreferences = await makeUser('No Preference Student', 'advising_student', {
      studentProfile: { assignedAdvisor: otherAdvisor._id },
    });
    const unassignedStudent = await makeUser('Unassigned Draft Student', 'advising_student');
    const inactiveStudent = await makeUser('Inactive Draft Student', 'advising_student', { isActive: false });
    const normalStudent = await makeUser('Normal Draft Student', 'normal_student');

    await AdvisorMembership.create([
      { advisor: advisor._id, status: 'active' },
      { advisor: otherAdvisor._id, status: 'active' },
      { advisor: removedAdvisor._id, status: 'removed' },
    ]);

    const term = await Term.create({
      season: 'Winter',
      year: 2026,
      name: 'Winter 2026',
      termStart: new Date('2026-10-01'),
      termEnd: new Date('2027-01-31'),
      teachingStart: new Date('2026-10-01'),
      teachingEnd: new Date('2027-01-20'),
      advisingDeadline: new Date('2026-10-20'),
      swapDeadline: new Date('2026-11-01'),
    });

    await SchedulingPreference.create({
      student: student._id,
      term: term._id,
      items: [{ type: 'prefer_day', rank: 1, day: 'Sunday' }],
      note: 'I prefer morning lectures.',
      version: 1,
      submittedAt: new Date(),
    });

    const app = express();
    app.use(express.json());
    app.use((request, _response, next) => {
      request.session = { userId: request.headers['x-user'] };
      next();
    });
    app.use('/schedule', router);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/schedule`;

    const call = async (actor, studentId, termId = term._id) => {
      const response = await fetch(`${base}/students/${studentId}/draft`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(actor ? { 'x-user': String(actor._id) } : {}),
        },
        body: JSON.stringify({ termId: String(termId) }),
      });
      return {
        status: response.status,
        body: (response.headers.get('content-type') || '').includes('json')
          ? await response.json()
          : null,
      };
    };

    await t.test('the assigned Advisor creates an empty open draft without changing submitted preferences', async () => {
      const result = await call(advisor, student._id);
      assert.equal(result.status, 201);
      assert.equal(result.body.message, 'Open draft schedule created successfully.');
      assert.equal(result.body.draft.status, 'open');
      assert.equal(String(result.body.draft.student), String(student._id));
      assert.equal(String(result.body.draft.term), String(term._id));
      assert.deepEqual(result.body.draft.courses, []);

      const draft = await ScheduleDraft.findById(result.body.draft.id);
      assert.equal(draft.finalizedAt, null);
      assert.equal(draft.courses.length, 0);
      assert.equal(draft.requiredCourses.length, 0);
      assert.equal(draft.mandatoryCourseSelectionCompleted, false);
      const savedPreference = await SchedulingPreference.findOne({ student: student._id, term: term._id }).lean();
      assert.equal(savedPreference.note, 'I prefer morning lectures.');
      assert.deepEqual(savedPreference.items.map((item) => item.day), ['Sunday']);
    });

    await t.test('a Coordinator can create a draft when the student has no preferences', async () => {
      const result = await call(coordinator, studentWithoutPreferences._id);
      assert.equal(result.status, 201);
      assert.equal(await SchedulingPreference.exists({ student: studentWithoutPreferences._id, term: term._id }), null);
      const draft = await ScheduleDraft.findById(result.body.draft.id);
      assert.equal(draft.finalizedAt, null);
      assert.equal(draft.courses.length, 0);
    });

    await t.test('an Advisor cannot create a draft for another Advisor or an unassigned student', async () => {
      assert.equal((await call(advisor, studentWithoutPreferences._id)).status, 403);
      assert.equal((await call(advisor, unassignedStudent._id)).status, 403);
    });

    await t.test('authorization and target validation are enforced', async () => {
      assert.equal((await call(null, student._id)).status, 401);
      assert.equal((await call(administrator, student._id)).status, 403);
      assert.equal((await call(removedAdvisor, student._id)).status, 403);
      assert.equal((await call(coordinator, normalStudent._id)).status, 404);
      assert.equal((await call(coordinator, inactiveStudent._id)).status, 404);
      assert.equal((await call(coordinator, 'invalid')).status, 400);
    });

    await t.test('unknown terms and duplicate open drafts are rejected', async () => {
      assert.equal((await call(coordinator, student._id, new mongoose.Types.ObjectId())).status, 404);
      const duplicate = await call(coordinator, student._id);
      assert.equal(duplicate.status, 409);
      const openDraft = await ScheduleDraft.findOne({ student: student._id, finalizedAt: null });
      assert.equal(duplicate.body.draftId, String(openDraft._id));
    });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (mongoose.connection.readyState === 1) {
      for (const collection of await mongoose.connection.db.collections()) {
        await collection.deleteMany({});
      }
      await mongoose.disconnect();
    }
  }
});
