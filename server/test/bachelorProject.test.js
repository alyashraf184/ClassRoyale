import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import extraHoursRoutes from '../src/routes/extraHoursRoutes.js';
import { postWalletTransaction, getWalletSummary } from '../src/services/walletService.js';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import Course from '../src/models/Course.js';
import CourseOffering from '../src/models/CourseOffering.js';
import MandatoryCourseRemoval from '../src/models/MandatoryCourseRemoval.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import studentScheduleRoutes from '../src/routes/studentScheduleRoutes.js';
import { assessDraft } from '../src/services/draftReviewService.js';
import { assessBachelorProjectCourseMix } from '../src/services/bachelorProjectRules.js';

test('requirement 60: staff select eligible bachelor-project season and enforce companion-course rules', async () => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(database);
    await Promise.all([
      AcademicRecord.init(), AdvisorMembership.init(), Course.init(), CourseOffering.init(),
      MandatoryCourseRemoval.init(), ScheduleDraft.init(), Term.init(), User.init(),
    ]);

    const makeUser = (name, role, extra = {}) => User.create({
      fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`,
      passwordHash: 'private', role, isActive: true, ...extra,
    });
    const profile = { studentId: '64-86301', major: 'CSEN', currentSemester: 'Semester 8' };
    const student = await makeUser('Project Eligible Student', 'advising_student', { studentProfile: profile });
    const ineligibleStudent = await makeUser('Project Ineligible Student', 'advising_student', {
      studentProfile: { ...profile, studentId: '64-86302' },
    });
    const noDraftStudent = await makeUser('Project No Draft Student', 'advising_student');
    const advisor = await makeUser('Project Advisor', 'advisor');
    const coordinator = await makeUser('Project Coordinator', 'coordinator');
    const administrator = await makeUser('Project Administrator', 'administrator');
    const normalStudent = await makeUser('Project Normal Student', 'normal_student');
    const inactiveAdvisor = await makeUser('Project Removed Advisor', 'advisor');
    await AdvisorMembership.create([
      { advisor: advisor._id, status: 'active' }, { advisor: inactiveAdvisor._id, status: 'removed' },
    ]);

    const winter = await Term.create({
      name: 'Winter 2098', season: 'Winter', year: 2098,
      termStart: new Date('2098-10-01'), termEnd: new Date('2099-01-31'),
      teachingStart: new Date('2098-10-01'), teachingEnd: new Date('2099-01-20'),
      advisingDeadline: new Date('2098-09-20'), swapDeadline: new Date('2098-11-01'),
    });
    const makeCourse = (code, name, type, recommendedSemester = 1) => Course.create({
      code, name, creditHours: 2, type, faculty: 'CSEN', recommendedSemester, offeringSeasons: ['Winter', 'Spring'],
    });
    const [coreOne, coreTwo, english, rpw, thirdCore, humanities, seminar, projectManagement, electiveOne, electiveTwo, electiveThree] = await Promise.all([
      makeCourse('CSEN 101', 'Computer Science I', 'core'),
      makeCourse('MATH 101', 'Mathematics I', 'core'),
      makeCourse('AS 101', 'English for Academic Purposes', 'huma'),
      makeCourse('RPW 101', 'Research Paper Writing', 'huma'),
      makeCourse('CSEN 701', 'Advanced Computing', 'core', 7),
      makeCourse('DE 101', 'German 1', 'huma', 7),
      makeCourse('SEMN 701', 'Seminar', 'huma', 7),
      makeCourse('HUMA 1001', 'Project Management', 'huma', 7),
      makeCourse('ELEC 701', 'Elective One', 'elective', 7),
      makeCourse('ELEC 702', 'Elective Two', 'elective', 7),
      makeCourse('ELEC 703', 'Elective Three', 'elective', 7),
    ]);
    await AcademicRecord.create([coreOne, coreTwo, english, rpw].map((course) => ({
      student: student._id, course: course._id, courseCode: course.code, courseName: course.name,
      creditHours: course.creditHours, status: 'completed', grade: 2.0, termName: 'Winter 2097',
    })));
    const draft = await ScheduleDraft.create({ student: student._id, term: winter._id, courses: [], requiredCourses: [] });
    const ineligibleDraft = await ScheduleDraft.create({ student: ineligibleStudent._id, term: winter._id, courses: [], requiredCourses: [] });

    const app = express();
    app.use(express.json());
    app.use((request, _response, next) => {
      request.session = { userId: request.headers['x-user'] };
      next();
    });
    app.use('/api/extra-hours', extraHoursRoutes);
    app.use('/api/student-schedule', studentScheduleRoutes);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api/student-schedule`;
    async function call(actor, path, method = 'GET', body) {
      const url = path.startsWith('/api/') ? new URL(path, base) : base + path;
      const response = await fetch(url, {
        method,
        headers: { ...(actor ? { 'x-user': String(actor._id) } : {}), 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }

    const path = `/students/${student._id}/bachelor-project`;
    const ineligiblePath = `/students/${ineligibleStudent._id}/bachelor-project`;
    const initial = await call(coordinator, path);
    assert.equal(initial.status, 200);
    assert.equal(initial.body.eligibility.eligible, true);
    assert.deepEqual(initial.body.draft.term, { name: 'Winter 2098', season: 'Winter', year: 2098 });
    assert.deepEqual(initial.body.courseLimits, {
      maximumCourses: 4, maximumCoreCourses: 2, maximumHumanitiesCourses: 2,
      courseCount: 0, coreCount: 0, humanitiesCount: 0, issues: [],
    });

    for (const actor of [advisor, coordinator]) assert.equal((await call(actor, path)).status, 200);
    for (const [actor, expected] of [
      [null, 401], [administrator, 403], [normalStudent, 403], [student, 403], [inactiveAdvisor, 403],
    ]) assert.equal((await call(actor, path)).status, expected);
    assert.equal((await call(coordinator, `/students/${noDraftStudent._id}/bachelor-project`)).status, 404);
    assert.equal((await call(coordinator, `/students/${ineligibleStudent._id}/bachelor-project`)).body.eligibility.eligible, false);

    const invalidSeason = await call(coordinator, path, 'PUT', {
      revision: initial.body.draft.revision, season: 'Summer',
    });
    assert.equal(invalidSeason.status, 400);
    const selected = await call(advisor, path, 'PUT', {
      revision: initial.body.draft.revision, season: 'Winter',
    });
    assert.equal(selected.status, 200);
    const selectedDraft = await ScheduleDraft.findById(draft._id).lean();
    assert.equal(selectedDraft.bachelorProject.season, 'Winter');
    assert.ok(selectedDraft.bachelorProject.selectedAt);

    await ScheduleDraft.updateOne({ _id: draft._id }, { $set: {
      validatedAt: new Date(), validatedFingerprint: 'stale', reviewFingerprint: 'stale',
      readyForStudentReviewAt: new Date(), readyForStudentReviewBy: advisor._id,
    } });
    const readyDraft = await call(coordinator, path);
    const changedSeason = await call(advisor, path, 'PUT', {
      revision: readyDraft.body.draft.revision, season: 'Spring',
    });
    assert.equal(changedSeason.status, 200);
    const changedDraft = await ScheduleDraft.findById(draft._id).lean();
    assert.equal(changedDraft.bachelorProject.season, 'Spring');
    assert.equal(changedDraft.validatedAt, null);
    assert.equal(changedDraft.readyForStudentReviewAt, null);

    const staffSchedule = await call(coordinator, `/students/${student._id}/current`);
    assert.equal(staffSchedule.status, 200);
    assert.equal(staffSchedule.body.schedule.bachelorProject.season, 'Spring');
    const previousFingerprint = (await assessDraft({
      ...changedDraft, bachelorProject: null,
    })).fingerprint;
    const selectedAssessment = await assessDraft(changedDraft);
    assert.notEqual(selectedAssessment.fingerprint, previousFingerprint);

    const stale = await call(coordinator, path, 'PUT', {
      revision: initial.body.draft.revision, season: 'Spring',
    });
    assert.equal(stale.status, 409);

    await ScheduleDraft.updateOne({ _id: draft._id }, { $set: { courses: [coreOne, coreTwo, thirdCore].map((course) => ({
      course: course._id, courseCode: course.code, courseName: course.name, creditHours: course.creditHours,
    })) } });
    const threeCore = await call(coordinator, path);
    assert.equal(threeCore.body.courseLimits.coreCount, 3);
    assert.match(threeCore.body.courseLimits.issues.join(' '), /at most 2 core courses/);
    const invalidCoreSelection = await call(coordinator, path, 'PUT', {
      revision: threeCore.body.draft.revision, season: 'Spring',
    });
    assert.equal(invalidCoreSelection.status, 409);

    await ScheduleDraft.updateOne({ _id: draft._id }, { $set: { courses: [coreOne, coreTwo, humanities].map((course) => ({
      course: course._id, courseCode: course.code, courseName: course.name, creditHours: course.creditHours,
    })) } });
    const withHumanities = await call(coordinator, path);
    assert.match(withHumanities.body.courseLimits.issues.join(' '), /approved and paid extra hours/);
    const unapprovedHumanities = await call(coordinator, path, 'PUT', {
      revision: withHumanities.body.draft.revision, season: 'Spring',
    });
    assert.equal(unapprovedHumanities.status, 409);
    assert.equal((await ScheduleDraft.findById(draft._id)).bachelorProject.season, 'Spring');

    const tooManyHumanities = await assessBachelorProjectCourseMix([humanities, seminar, projectManagement].map((course) => ({
      course: course._id, courseCode: course.code, courseName: course.name, creditHours: course.creditHours,
    })));
    assert.equal(tooManyHumanities.humanitiesCount, 3);
    assert.match(tooManyHumanities.issues.join(' '), /at most 2 humanities courses/);
    const tooManyCourses = await assessBachelorProjectCourseMix([coreOne, coreTwo, electiveOne, electiveTwo, electiveThree].map((course) => ({
      course: course._id, courseCode: course.code, courseName: course.name, creditHours: course.creditHours,
    })));
    assert.equal(tooManyCourses.courseCount, 5);
    assert.match(tooManyCourses.issues.join(' '), /at most 4 other courses/);

    const ineligibleSelection = await call(coordinator, ineligiblePath, 'PUT', {
      revision: ineligibleDraft.updatedAt.toISOString(), season: 'Winter',
    });
    assert.equal(ineligibleSelection.status, 409);
    assert.equal((await ScheduleDraft.findById(ineligibleDraft._id)).bachelorProject, null);

    // Exercise both supported settlements through the same routes used by the three roles.
    for (const [payment, courses] of [['Wallet', [coreOne, coreTwo]], ['Installment', [humanities]]]) {
      const created = await call(advisor, '/api/extra-hours', 'POST', {
        studentId: student._id, termId: winter._id, courses: courses.map((course) => ({ courseId: course._id })),
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const request = created.body.request;
      const requestPath = '/api/extra-hours/' + request._id;
      assert.equal((await call(coordinator, requestPath + '/decision', 'PATCH', { decision: 'Approved' })).status, 200);
      assert.equal((await call(student, path)).status, 403);
      assert.ok((await call(advisor, path)).body.courseLimits.issues.some((issue) => issue.includes('extra hours')));
      if (payment === 'Wallet') {
        assert.equal((await call(student, requestPath + '/settle', 'PATCH', { settlementOption: payment })).status, 400);
        await postWalletTransaction({ studentId: student._id, direction: 'credit', kind: 'refund', amountMinor: request.totalCostMinor,
          related: { type: 'request', sourceModel: 'TestDeposit', sourceId: student._id, label: 'Test account credit' } });
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        const settled = await call(student, requestPath + '/settle', 'PATCH', { settlementOption: payment });
        assert.equal(settled.status, 200);
        assert.equal(settled.body.request.status, payment === 'Wallet' ? 'Paid' : 'Deferred');
      }
    }
    assert.equal((await getWalletSummary(student._id)).transactionCount, 2);
    const settledDraft = await call(coordinator, path);
    assert.deepEqual(settledDraft.body.courseLimits.issues, []);
    assert.equal((await call(coordinator, path, 'PUT', { revision: settledDraft.body.draft.revision, season: 'Winter' })).status, 200);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await dropTestDatabase(database);
  }
});
