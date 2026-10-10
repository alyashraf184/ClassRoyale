import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import User from '../src/models/User.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import router from '../src/routes/studentScheduleRoutes.js';
import { isCompleteDraft, selectVisibleSchedule } from '../src/services/scheduleVisibility.js';

const id = '507f1f77bcf86cd799439011';
const slot = (day) => ({ groupNumber: '1', day, startTime: '09:00', endTime: '10:00', room: 'C1' });
const complete = () => ({ requiredCourses: [id], courses: [{ course: id, courseCode: 'CS1', courseName: 'Computing', requiredSlotTypes: ['lecture', 'tutorial', 'lab'], lecture: slot('Sunday'), tutorial: slot('Monday'), lab: slot('Tuesday') }], validatedAt: new Date(), validationIssues: [], updatedAt: new Date(), readyForStudentReviewAt: new Date(), readyForStudentReviewBy: id });

test('requirement 31: completeness and visibility boundaries', () => {
  const student = { role: 'advising_student', studentProfile: {} };
  assert.equal(isCompleteDraft(complete()), true);
  for (const change of [
    { validatedAt: null }, { requiredCourses: [] }, { requiredCourses: [id, 'other'] },
    { validationIssues: [{ blocking: true }] }, { finalizedAt: new Date() },
    { courses: [{ ...complete().courses[0], lab: undefined }] },
    { courses: [{ ...complete().courses[0], lab: slot('Sunday') }] },
  ]) {
    const draft = { ...complete(), ...change };
    assert.equal(isCompleteDraft(draft), false);
    assert.equal(selectVisibleSchedule(student, draft), null);
  }
  assert.equal(selectVisibleSchedule(student, complete()).status, 'ready_for_student_review');
  assert.equal(selectVisibleSchedule(student, { ...complete(), readyForStudentReviewAt: null }), null);
  assert.equal(selectVisibleSchedule(student, { ...complete(), readyForStudentReviewBy: null }), null);
  assert.equal(selectVisibleSchedule(student, { ...complete(), validatedAt: null }, true).status, 'ready_for_student_review');
  assert.equal(selectVisibleSchedule({ role: 'normal_student', studentProfile: {} }, complete()), null);
  const processed = { processedAt: new Date('2030-01-01'), courses: [] };
  assert.equal(selectVisibleSchedule({ ...student, studentProfile: { processedSchedule: processed } }, complete()).status, 'processed');
  assert.equal(selectVisibleSchedule({ ...student, studentProfile: { processedSchedule: processed } }, { ...complete(), readyForStudentReviewAt: null, updatedAt: new Date('2031-01-01') }).status, 'processed');
});

test('requirement 31: authenticated read-only routes and role restrictions', async () => {
  const originals = { findOne: User.findOne, exists: User.exists, draft: ScheduleDraft.findOne, membership: AdvisorMembership.exists };
  let role = 'advising_student';
  let targetRole = 'advising_student';
  let activeMember = true;
  let draft = complete();
  let reviewerAllowed = true;
  const query = (value) => ({ select() { return this; }, populate() { return this; }, sort() { return this; }, lean: async () => value, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
  User.findOne = (filter) => query(filter.isActive ? { _id: id, role } : { _id: id, role: targetRole, fullName: 'Student', studentProfile: {} });
  User.exists = async () => reviewerAllowed;
  ScheduleDraft.findOne = () => query(draft);
  AdvisorMembership.exists = async () => activeMember;
  const app = express();
  app.use((req, _res, next) => { req.session = { userId: req.headers.authorization ? id : null }; next(); });
  app.use('/schedule', router);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const call = (path, auth = true, method = 'GET') => fetch(`http://127.0.0.1:${server.address().port}/schedule${path}`, { method, headers: auth ? { Authorization: 'test' } : {} });
  try {
    assert.equal((await call('/me/current', false)).status, 401);
    assert.equal((await call('/me/current')).status, 200);
    reviewerAllowed = false;
    assert.equal((await call('/me/current')).status, 404);
    reviewerAllowed = true;
    assert.equal((await call(`/students/${id}/current`)).status, 403);
    draft = { ...complete(), validatedAt: null };
    assert.equal((await call('/me/current')).status, 404);
    for (const staff of ['advisor', 'coordinator', 'administrator']) {
      role = staff;
      assert.equal((await call(`/students/${id}/current`)).status, 200);
      assert.equal((await call('/students/invalid/current')).status, 404);
      assert.equal((await call(`/students/${id}/current`, true, 'PUT')).status, 404);
      assert.equal((await call('/me/current')).status, 403);
    }
    role = 'advisor'; activeMember = false;
    assert.equal((await call(`/students/${id}/current`)).status, 403);
    activeMember = true; targetRole = 'normal_student';
    assert.equal((await call(`/students/${id}/current`)).status, 403);
    role = 'normal_student';
    assert.equal((await call('/me/current')).status, 404);
  } finally {
    User.findOne = originals.findOne; User.exists = originals.exists;
    ScheduleDraft.findOne = originals.draft; AdvisorMembership.exists = originals.membership;
    await new Promise((resolve) => server.close(resolve));
  }
});
