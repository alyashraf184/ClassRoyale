import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisingRequest from '../src/models/AdvisingRequest.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import Course from '../src/models/Course.js';
import ExitExamRequest from '../src/models/ExitExamRequest.js';
import GraduationPlan from '../src/models/GraduationPlan.js';
import User from '../src/models/User.js';
import graduationPlanRouter from '../src/routes/graduationPlanRoutes.js';
import { evaluatePlanAssignments } from '../src/validation/graduationPlanValidation.js';
import { connectP7TestDatabase, dropP7TestDatabase, newP7TestDatabaseName } from './p7TestDatabase.js';

test('requirement 107: plan assignments enforce offering, prerequisite, limit and exit-exam rules', () => {
  const remaining = [
    { code: 'CSEN 901', name: 'Prerequisite', creditHours: 4, prerequisites: [], offeringSeasons: ['Winter', 'Spring'] },
    { code: 'CSEN 902', name: 'Dependent', creditHours: 4, prerequisites: [{ code: 'CSEN 901', passed: false }], offeringSeasons: ['Winter', 'Spring'] },
    { code: 'CSEN 903', name: 'Failed course', creditHours: 4, prerequisites: [], offeringSeasons: ['Winter'] },
  ];
  const evaluate = (assignments, options = {}) => evaluatePlanAssignments({
    remaining, assignments, limit: 8, ...options,
  });

  const valid = evaluate([
    { courseCode: 'CSEN 901', termSlot: 'winter' },
    { courseCode: 'CSEN 902', termSlot: 'spring' },
  ], { exitExamCourseCode: 'CSEN 903' });
  assert.equal(valid.canSubmit, true);

  const wrongSeason = evaluate([
    { courseCode: 'CSEN 901', termSlot: 'winter' },
    { courseCode: 'CSEN 902', termSlot: 'spring' },
    { courseCode: 'CSEN 903', termSlot: 'spring' },
  ]);
  assert.equal(wrongSeason.canSubmit, false);
  assert.match(wrongSeason.issues.join(' '), /CSEN 903 is not offered in Spring/);

  const wrongPrerequisiteOrder = evaluate([
    { courseCode: 'CSEN 901', termSlot: 'spring' },
    { courseCode: 'CSEN 902', termSlot: 'winter' },
  ], { exitExamCourseCode: 'CSEN 903' });
  assert.equal(wrongPrerequisiteOrder.canSubmit, false);
  assert.match(wrongPrerequisiteOrder.issues.join(' '), /CSEN 902 needs CSEN 901/);

  const overLimit = evaluate([
    { courseCode: 'CSEN 901', termSlot: 'winter' },
    { courseCode: 'CSEN 903', termSlot: 'winter' },
  ], { limit: 6 });
  assert.equal(overLimit.canSubmit, false);
  assert.match(overLimit.issues.join(' '), /exceeds the 6-hour limit/);

  const extraUnassigned = evaluate([
    { courseCode: 'CSEN 901', termSlot: 'winter' },
  ], { exitExamCourseCode: 'CSEN 903' });
  assert.equal(extraUnassigned.canSubmit, false);
  assert.deepEqual(extraUnassigned.unassigned.map(({ code }) => code), ['CSEN 902']);

  const assignedExamCourse = evaluate([
    { courseCode: 'CSEN 901', termSlot: 'winter' },
    { courseCode: 'CSEN 902', termSlot: 'spring' },
    { courseCode: 'CSEN 903', termSlot: 'winter' },
  ], { exitExamCourseCode: 'CSEN 903' });
  assert.equal(assignedExamCourse.isValid, false);
});

test('requirements 104-107: private drafts can be edited/deleted and only valid plans can be submitted', async () => {
  const databaseName = newP7TestDatabaseName();
  let server;
  try {
    await connectP7TestDatabase(databaseName);
    await Promise.all([
      User.init(), AdvisorMembership.init(), Course.init(), AcademicRecord.init(),
      ExitExamRequest.init(), GraduationPlan.init(), AdvisingRequest.init(),
    ]);

    const createUser = (name, role, studentProfile) => User.create({
      fullName: name,
      email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`,
      passwordHash: 'test-only',
      role,
      ...(studentProfile ? { studentProfile } : {}),
    });
    const advisor = await createUser('Plan Advisor', 'advisor');
    const anotherAdvisor = await createUser('Other Advisor', 'advisor');
    const coordinator = await createUser('Plan Coordinator', 'coordinator');
    const student = await createUser('Draft Student', 'advising_student', {
      studentId: '64-12345', major: 'CSEN', currentSemester: 'Semester 3', assignedAdvisor: advisor._id,
    });
    const deleteStudent = await createUser('Delete Student', 'advising_student', {
      studentId: '64-23456', major: 'CSEN', currentSemester: 'Semester 3', assignedAdvisor: advisor._id,
    });
    const examStudent = await createUser('Exam Student', 'advising_student', {
      studentId: '64-34567', major: 'DMET', currentSemester: 'Semester 3', assignedAdvisor: advisor._id,
    });
    await AdvisorMembership.create([
      { advisor: advisor._id, status: 'active' },
      { advisor: anotherAdvisor._id, status: 'active' },
    ]);

    const createCourse = (code, faculty, extra = {}) => Course.create({
      code,
      name: `${code} Test Course`,
      creditHours: 4,
      type: 'core',
      faculty,
      recommendedSemester: 3,
      offeringSeasons: ['Winter', 'Spring', 'Summer'],
      ...extra,
    });
    const prerequisite = await createCourse('CSEN 901', 'CSEN');
    await createCourse('CSEN 902', 'CSEN', { prerequisites: [prerequisite.code] });
    const failedExamCourse = await createCourse('DMET 901', 'DMET');
    await createCourse('DMET 902', 'DMET');
    await createCourse('DMET 903', 'DMET');
    await AcademicRecord.create({
      student: examStudent._id,
      course: failedExamCourse._id,
      courseCode: failedExamCourse.code,
      courseName: failedExamCourse.name,
      creditHours: failedExamCourse.creditHours,
      status: 'completed',
      termName: 'Winter 2025',
      grade: 5.0,
    });

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (request, response) => {
      request.session.userId = request.params.id;
      response.sendStatus(204);
    });
    app.use('/api/graduation-plans', graduationPlanRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      assert.equal(response.status, 204);
      return response.headers.get('set-cookie').split(';')[0];
    }
    const cookies = new Map();
    for (const user of [advisor, anotherAdvisor, coordinator, student, deleteStudent, examStudent]) {
      cookies.set(String(user._id), await cookieFor(user));
    }
    async function api(user, method, path, body) {
      const response = await fetch(`${base}/api/graduation-plans${path}`, {
        method,
        headers: {
          Cookie: cookies.get(String(user._id)),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() };
    }

    const created = await api(advisor, 'POST', `/students/${student._id}`, { assignments: [] });
    assert.equal(created.status, 201);
    assert.equal(created.body.plan.status, 'draft');
    assert.deepEqual(created.body.plan.assignments, []);
    const draftId = created.body.plan.id;
    const incompleteSubmit = await api(advisor, 'POST', `/${draftId}/submit`);
    assert.equal(incompleteSubmit.status, 400);
    assert.deepEqual(incompleteSubmit.body.unassigned.map(({ code }) => code), ['CSEN 901', 'CSEN 902']);
    assert.equal((await api(advisor, 'GET', `/students/${student._id}`)).body.plan.status, 'draft');
    assert.equal((await AdvisingRequest.countDocuments({ sourceModel: 'GraduationPlan' })), 0);

    const ownDraft = await api(advisor, 'GET', `/students/${student._id}`);
    assert.equal(ownDraft.status, 200);
    assert.equal(ownDraft.body.plan.id, draftId);
    assert.equal((await api(anotherAdvisor, 'GET', `/students/${student._id}`)).body.plan, null);
    assert.equal((await api(anotherAdvisor, 'GET', `/${draftId}`)).status, 404);
    assert.equal((await api(coordinator, 'GET', `/${draftId}`)).status, 404);
    assert.deepEqual((await api(coordinator, 'GET', '/')).body.plans, []);
    assert.deepEqual((await api(advisor, 'GET', '/mine')).body.plans, []);
    assert.equal((await api(student, 'GET', '/me')).body.plan, null);
    assert.equal((await api(anotherAdvisor, 'PUT', `/${draftId}`, { assignments: [] })).status, 404);
    assert.equal((await api(anotherAdvisor, 'DELETE', `/${draftId}`)).status, 404);

    const assignments = [
      { courseCode: 'CSEN 901', termSlot: 'winter' },
      { courseCode: 'CSEN 902', termSlot: 'spring' },
    ];
    const wrongOrder = await api(advisor, 'PUT', `/${draftId}`, {
      assignments: [
        { courseCode: 'CSEN 901', termSlot: 'spring' },
        { courseCode: 'CSEN 902', termSlot: 'winter' },
      ],
    });
    assert.equal(wrongOrder.status, 200);
    const blockedByPrerequisite = await api(advisor, 'POST', `/${draftId}/submit`);
    assert.equal(blockedByPrerequisite.status, 400);
    assert.match(blockedByPrerequisite.body.issues.join(' '), /CSEN 902 needs CSEN 901/);

    const updated = await api(advisor, 'PUT', `/${draftId}`, { assignments });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.plan.status, 'draft');
    assert.deepEqual(updated.body.plan.assignments.map(({ courseCode, termSlot }) => ({ courseCode, termSlot })), assignments);

    const invalidUpdate = await api(advisor, 'PUT', `/${draftId}`, {
      assignments: [{ courseCode: 'CSEN 901', termSlot: 'fall' }],
    });
    assert.equal(invalidUpdate.status, 400);
    assert.deepEqual(
      (await api(advisor, 'GET', `/students/${student._id}`)).body.plan.assignments.map(({ courseCode, termSlot }) => ({ courseCode, termSlot })),
      assignments,
    );

    const incomplete = await api(advisor, 'POST', `/students/${deleteStudent._id}`, { assignments: [] });
    assert.equal(incomplete.status, 201);
    const deleted = await api(advisor, 'DELETE', `/${incomplete.body.plan.id}`);
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.deleted, true);
    assert.equal((await api(advisor, 'GET', `/students/${deleteStudent._id}`)).body.plan, null);

    const submitted = await api(advisor, 'POST', `/${draftId}/submit`);
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.plan.status, 'submitted');
    assert.ok(submitted.body.plan.submittedAt);
    assert.equal((await api(advisor, 'PUT', `/${draftId}`, { assignments })).status, 409);
    assert.equal((await api(advisor, 'DELETE', `/${draftId}`)).status, 409);
    assert.equal((await api(advisor, 'GET', '/mine')).body.plans.length, 1);
    assert.equal((await api(coordinator, 'GET', '/')).body.plans.length, 1);
    assert.equal((await api(coordinator, 'GET', `/${draftId}`)).body.plan.status, 'submitted');
    assert.equal((await api(anotherAdvisor, 'GET', `/${draftId}`)).status, 404);
    assert.equal((await api(student, 'GET', '/me')).body.plan, null);
    const projection = await AdvisingRequest.findOne({ sourceModel: 'GraduationPlan', sourceId: draftId });
    assert.equal(projection.status, 'pending');

    const examRequest = await ExitExamRequest.create({
      student: examStudent._id,
      studentId: examStudent.studentProfile.studentId,
      studentName: examStudent.fullName,
      course: failedExamCourse._id,
      courseCode: failedExamCourse.code,
      courseName: failedExamCourse.name,
      requestedBy: { user: advisor._id, fullName: advisor.fullName, email: advisor.email },
      reasonType: 'no_valid_placement',
      explanation: 'No eligible placement is available.',
      status: 'pending',
    });
    const examPlan = await api(advisor, 'POST', `/students/${examStudent._id}`, {
      assignments: [
        { courseCode: 'DMET 902', termSlot: 'winter' },
        { courseCode: 'DMET 903', termSlot: 'spring' },
      ],
    });
    assert.equal(examPlan.status, 201);
    const pendingExamSubmit = await api(advisor, 'POST', `/${examPlan.body.plan.id}/submit`);
    assert.equal(pendingExamSubmit.status, 400);
    assert.deepEqual(pendingExamSubmit.body.unassigned.map(({ code }) => code), ['DMET 901']);

    await ExitExamRequest.updateOne({ _id: examRequest._id }, { $set: { status: 'approved' } });
    const approvedExamSubmit = await api(advisor, 'POST', `/${examPlan.body.plan.id}/submit`);
    assert.equal(approvedExamSubmit.status, 200);
    assert.equal(approvedExamSubmit.body.plan.status, 'submitted');
    assert.equal((await api(coordinator, 'GET', '/')).body.plans.length, 2);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await dropP7TestDatabase(databaseName);
  }
});
