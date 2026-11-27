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
import Notification from '../src/models/Notification.js';
import User from '../src/models/User.js';
import graduationPlanRouter from '../src/routes/graduationPlanRoutes.js';
import { getExitExamRequestOptions } from '../src/services/exitExamRequestService.js';
import { evaluatePlanAssignments } from '../src/validation/graduationPlanValidation.js';
import { connectP7TestDatabase, dropP7TestDatabase, newP7TestDatabaseName } from './p7TestDatabase.js';

test('requirement 103: a course being taken now counts as a completed prerequisite', () => {
  const remaining = [{ code: 'CSEN 902', name: 'Dependent', creditHours: 4, prerequisites: [{ code: 'CSEN 901', passed: false }], offeringSeasons: ['Winter'] }];
  const without = evaluatePlanAssignments({ remaining, assignments: [{ courseCode: 'CSEN 902', termSlot: 'winter' }], limit: 20 });
  assert.equal(without.canSubmit, false);
  const withCurrent = evaluatePlanAssignments({ remaining, assignments: [{ courseCode: 'CSEN 902', termSlot: 'winter' }], limit: 20, inProgressCodes: ['csen 901'] });
  assert.equal(withCurrent.canSubmit, true);
  assert.deepEqual(withCurrent.courseEligibility[0].eligibleSlots, ['winter']);
});

test('requirements 105-113: stale plans, re-checked acceptance, returned plans and retaken failed courses', async () => {
  const databaseName = newP7TestDatabaseName();
  let server;
  try {
    await connectP7TestDatabase(databaseName);
    await Promise.all([User.init(), AdvisorMembership.init(), Course.init(), AcademicRecord.init(), ExitExamRequest.init(),
      GraduationPlan.init(), AdvisingRequest.init(), Notification.init()]);
    const createUser = (name, role, studentProfile) => User.create({ fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`,
      passwordHash: 'test-only', role, ...(studentProfile ? { studentProfile } : {}) });
    const advisor = await createUser('Fix Advisor', 'advisor');
    const coordinator = await createUser('Fix Coordinator', 'coordinator');
    const student = await createUser('Fix Student', 'advising_student', { studentId: '64-55501', major: 'CSEN', currentSemester: 'Semester 3' });
    const retaker = await createUser('Retake Student', 'advising_student', { studentId: '64-55502', major: 'DMET', currentSemester: 'Semester 3' });
    await AdvisorMembership.create({ advisor: advisor._id, status: 'active' });
    const createCourse = (code, faculty, extra = {}) => Course.create({ code, name: `${code} Course`, creditHours: 4, type: 'core', faculty,
      recommendedSemester: 3, offeringSeasons: ['Winter', 'Spring', 'Summer'], ...extra });
    const first = await createCourse('CSEN 901', 'CSEN');
    const second = await createCourse('CSEN 902', 'CSEN', { prerequisites: ['CSEN 901'] });
    const failed = await createCourse('DMET 901', 'DMET');
    const record = (user, course, status, grade) => AcademicRecord.create({ student: user._id, course: course._id, courseCode: course.code,
      courseName: course.name, creditHours: 4, status, termName: status === 'current' ? 'Winter 2026' : 'Winter 2025', ...(grade === undefined ? {} : { grade }) });

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (request, response) => { request.session.userId = request.params.id; response.sendStatus(204); });
    app.use('/api/graduation-plans', graduationPlanRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const cookies = new Map();
    for (const user of [advisor, coordinator]) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      cookies.set(String(user._id), response.headers.get('set-cookie').split(';')[0]);
    }
    const api = async (user, method, path, body) => {
      const response = await fetch(`${base}/api/graduation-plans${path}`, { method,
        headers: { Cookie: cookies.get(String(user._id)), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() };
    };

    // The Advisor plans both courses; then the student starts taking CSEN 901 now.
    const created = await api(advisor, 'POST', `/students/${student._id}`, { assignments: [
      { courseCode: 'CSEN 901', termSlot: 'winter' }, { courseCode: 'CSEN 902', termSlot: 'spring' }] });
    const planId = created.body.plan.id;
    await record(student, first, 'current');

    // The plan still loads (no crash): the stale assignment is reported, the rest is evaluated.
    const stale = await api(advisor, 'GET', `/students/${student._id}`);
    assert.equal(stale.status, 200);
    assert.deepEqual(stale.body.staleAssignments.map((item) => item.courseCode), ['CSEN 901']);
    assert.ok(stale.body.perSlot && stale.body.courseEligibility);
    // CSEN 901 is in progress, so CSEN 902 may now be placed in the first term.
    assert.deepEqual(stale.body.courseEligibility.find((course) => course.code === 'CSEN 902').eligibleSlots, ['winter', 'spring', 'summer']);
    assert.equal(stale.body.canSubmit, false);
    const blocked = await api(advisor, 'POST', `/${planId}/submit`);
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.error, /CSEN 901 is no longer a remaining course/);

    // Saving without the stale course makes it submittable.
    assert.equal((await api(advisor, 'PUT', `/${planId}`, { assignments: [{ courseCode: 'CSEN 902', termSlot: 'winter' }] })).status, 200);
    assert.equal((await api(advisor, 'POST', `/${planId}/submit`)).status, 200);

    // The student's record changes after submission: CSEN 902 is passed. Acceptance re-checks.
    await record(student, second, 'completed', 2.0);
    const refused = await api(coordinator, 'POST', `/${planId}/decision`, { decision: 'accept', responseNote: 'Looks fine to me.' });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error, /no longer matches the student's record.*CSEN 902/);
    assert.equal((await GraduationPlan.findById(planId)).status, 'submitted');

    // Rejecting returns it to the Advisor: listed as returned, with the note, but still private.
    assert.equal((await api(coordinator, 'POST', `/${planId}/decision`, { decision: 'reject', responseNote: 'CSEN 902 was passed; update the plan.' })).status, 200);
    const mine = (await api(advisor, 'GET', '/mine')).body.plans;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].returnedForChanges, true);
    assert.equal(mine[0].lastDecision.responseNote, 'CSEN 902 was passed; update the plan.');
    assert.deepEqual((await api(coordinator, 'GET', '/')).body.plans, []);
    assert.equal((await api(advisor, 'GET', `/students/${student._id}`)).body.plan.returnedForChanges, true);
    const advisorNote = await Notification.findOne({ userId: advisor._id, title: 'Graduation plan rejected' }).lean();
    assert.match(advisorNote.message, /Coordinator's note: CSEN 902 was passed/);
    assert.ok(await Notification.exists({ userId: student._id, title: 'Graduation plan returned to your Advisor' }));

    // Requirement 108: a failed course being retaken now is not a remaining failed course.
    await record(retaker, failed, 'completed', 5.0);
    assert.equal((await getExitExamRequestOptions(retaker._id)).eligible, true);
    await record(retaker, failed, 'current');
    const retaking = await getExitExamRequestOptions(retaker._id);
    assert.equal(retaking.eligible, false);
    assert.match(retaking.ineligibleReason, /no remaining failed courses/);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await dropP7TestDatabase(databaseName);
  }
});
