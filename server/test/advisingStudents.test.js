import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import User from '../src/models/User.js';
import Course from '../src/models/Course.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import AdvisingRequest from '../src/models/AdvisingRequest.js';
import advisingStudentRouter from '../src/routes/advisingStudentRoutes.js';
import studentDirectoryRouter from '../src/routes/studentDirectoryRoutes.js';

test('requirements 50–53 and their comments: browse, search, filter and open advising students', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([User.init(), Course.init(), AcademicRecord.init(), AdvisorMembership.init(), AdvisingRequest.init()]);
    const create = (name, role, extra = {}) => User.create({
      fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`, passwordHash: 'private', role, ...extra,
    });
    const first = await create('Advisor One', 'advisor');
    const second = await create('Advisor Two', 'advisor');
    const removed = await create('Removed Advisor', 'advisor');
    const outside = await create('Outside Advisor', 'advisor');
    const inactive = await create('Inactive Advisor', 'advisor', { isActive: false });
    const coordinator = await create('Coordinator', 'coordinator');
    const admin = await create('Admin', 'administrator');
    const normal = await create('Normal Student', 'normal_student', { studentProfile: { assignedAdvisor: first._id, studentId: '64-99999' } });
    await AdvisorMembership.create([
      { advisor: first._id, status: 'active' }, { advisor: second._id, status: 'active' },
      { advisor: removed._id, status: 'removed' }, { advisor: inactive._id, status: 'active' },
    ]);
    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (req, res) => { req.session.userId = req.params.id; res.sendStatus(204); });
    app.use('/api/advising-students', advisingStudentRouter);
    app.use('/api/students', studentDirectoryRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    const cookie = await cookieFor(first);
    async function list(auth = cookie, query = '') {
      const response = await fetch(`${base}/api/advising-students${query}`, { headers: auth ? { Cookie: auth } : {} });
      return { status: response.status, body: await response.json() };
    }
    async function details(id, auth = cookie) {
      const response = await fetch(`${base}/api/advising-students/${id}`, { headers: auth ? { Cookie: auth } : {} });
      return { status: response.status, body: await response.json() };
    }
    async function directoryDetails(id, auth) {
      const response = await fetch(`${base}/api/students/${id}`, { headers: auth ? { Cookie: auth } : {} });
      return { status: response.status, body: await response.json() };
    }
    await t.test('requires an active Advisor account and active advising membership', async () => {
      for (const [user, expected] of [[null, 401], [admin, 403], [coordinator, 403], [normal, 403], [removed, 403], [outside, 403], [inactive, 401]]) {
        assert.equal((await list(user ? await cookieFor(user) : null)).status, expected);
      }
    });
    await t.test('returns an empty list when only non-advising accounts exist', async () => {
      const result = await list();
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, { count: 0, students: [] });
    });
    const own = await create('Alpha Student', 'advising_student', { studentProfile: {
      studentId: '64-12345', major: 'CSEN', currentSemester: 'Semester 5', assignedAdvisor: first._id,
      scheduleStatus: 'Change Request Pending', blockingStep: 'Advisor review',
      processedSchedule: { courses: [{ courseCode: 'PRIVATE' }] },
    } });
    const other = await create('Beta Student', 'advising_student', { studentProfile: {
      studentId: '64-23456', assignedAdvisor: second._id, scheduleStatus: 'Processed', blockingStep: '',
    } });
    const unassigned = await create('Gamma Student', 'advising_student', { studentProfile: { studentId: '64-34567', assignedAdvisor: null } });
    const incomplete = await create('Missing Profile Student', 'advising_student');
    const inactiveStudent = await create('Inactive Student', 'advising_student', { isActive: false, studentProfile: { assignedAdvisor: removed._id } });
    await t.test('requirement 53: active Advisors may open other Advisors, unassigned and inactive advising students', async () => {
      for (const target of [own, other, unassigned, incomplete, inactiveStudent]) {
        const result = await details(target._id);
        assert.equal(result.status, 200);
        assert.equal(result.body.student.id, String(target._id));
      }
      assert.equal((await details(own._id, await cookieFor(second))).status, 200);
      assert.equal((await details(normal._id)).status, 404);
      assert.equal((await details(first._id)).status, 404);
      assert.equal((await details(new mongoose.Types.ObjectId())).status, 404);
      assert.equal((await details('invalid')).status, 404);
      for (const [user, expected] of [[null, 401], [admin, 403], [coordinator, 403], [normal, 403], [removed, 403], [outside, 403], [inactive, 401]]) {
        assert.equal((await details(other._id, user ? await cookieFor(user) : null)).status, expected);
      }
    });
    await t.test('details handle missing information and do not expose unprocessed schedule data', async () => {
      const missing = (await details(incomplete._id)).body.student;
      for (const key of ['studentId', 'major', 'academicStanding', 'advisingReasons', 'assignedAdvisor', 'processedSchedule']) assert.equal(missing[key], null);
      assert.equal(missing.workflowStatus, 'Not Started');
      const ownDetails = (await details(own._id)).body.student;
      assert.equal(ownDetails.assignedAdvisor.email, first.email);
      assert.equal(ownDetails.processedSchedule, null);
      assert.ok(!JSON.stringify(ownDetails).includes('PRIVATE'));
    });
    const searchList = (value, auth = cookie) => list(auth, `?${new URLSearchParams({ search: value })}`);
    const filtered = (values, auth = cookie) => list(auth, `?${new URLSearchParams(values)}`);
    await User.updateOne({ _id: own._id }, { $set: { 'studentProfile.advisingReasons': ['probation', 'unattended_courses'] } });
    await User.updateOne({ _id: other._id }, { $set: { 'studentProfile.major': 'DMET', 'studentProfile.advisingReasons': ['transfer'] } });
    await t.test('details show academic/advising fields and the processed snapshot while preserving private data and result queries', async () => {
      const term = await mongoose.model('Term').create({ name: 'Winter 2026', season: 'Winter', year: 2026,
        termStart: new Date('2026-10-01'), termEnd: new Date('2027-01-31'), teachingStart: new Date('2026-10-01'), teachingEnd: new Date('2027-01-01'),
        advisingDeadline: new Date('2026-10-15'), swapDeadline: new Date('2026-10-15'),
      });
      const courses = await Course.create([
        { code: 'DMET 101', name: 'Digital Media Foundations', creditHours: 4, type: 'core', faculty: 'DMET', recommendedSemester: 1, offeringSeasons: ['Winter'] },
        { code: 'DMET 201', name: 'Digital Design', creditHours: 4, type: 'core', faculty: 'DMET', recommendedSemester: 2, offeringSeasons: ['Spring'] },
        { code: 'DMET 301', name: 'Digital Production', creditHours: 4, type: 'core', faculty: 'DMET', recommendedSemester: 3, offeringSeasons: ['Winter'] },
        { code: 'AS 102', name: 'English for Academic Purposes', creditHours: 2, type: 'huma', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'] },
        { code: 'RPW 401', name: 'Research Paper Writing', creditHours: 2, type: 'huma', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'] },
      ]);
      await AcademicRecord.create(courses.map((course, index) => ({
        student: other._id,
        course: course._id,
        courseCode: course.code,
        courseName: course.name,
        creditHours: course.creditHours,
        termName: 'Winter 2025',
        status: 'completed',
        grade: index === 2 ? 5 : 3.8,
      })));
      const processedAt = new Date('2026-10-01');
      await User.updateOne({ _id: other._id }, { $set: {
        'studentProfile.academicStanding': 'Good standing',
        'studentProfile.currentSemester': 'Semester 5',
        'studentProfile.scheduleStatus': 'Processed',
        'studentProfile.processedSchedule': { processedAt, term: term._id, groupNumber: 'G2', courses: [
          { courseCode: 'CSEN401', courseName: 'Computer Programming', creditHours: 6, lecture: { day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'C1' } },
        ] },
      } });
      await User.collection.updateOne({ _id: other._id }, { $set: {
        privateGraduationPlan: { secret: 'draft-only-to-creator' },
        'studentProfile.privatePlan': { author: second._id },
        'studentProfile.processedSchedule.courses.0.internalNotes': 'not-for-directory',
      } });
      const before = await User.collection.findOne({ _id: other._id });
      const resultsBefore = await list(cookie, '?search=Beta&major=DMET');
      const result = await details(other._id);
      assert.equal(result.status, 200);
      const studentDetails = result.body.student;
      assert.equal(studentDetails.academicStanding, 'Good standing');
      assert.deepEqual(studentDetails.advisingReasons, [{ value: 'transfer', label: 'Transfer from another major or university' }]);
      assert.equal(studentDetails.assignedAdvisor.email, second.email);
      assert.equal(studentDetails.processedSchedule.processedAt, processedAt.toISOString());
      assert.equal(studentDetails.processedSchedule.term.name, 'Winter 2026');
      assert.equal(studentDetails.processedSchedule.courses[0].lecture.day, 'Sunday');
      assert.deepEqual(studentDetails.creditHourAllowance, {
        standardHours: 30, allowedHours: 23, gpa: 4.1, isProbation: true, canReceiveIncrease: false,
      });
      assert.deepEqual(studentDetails.bachelorProjectEligibility, {
        eligible: true,
        reason: 'Eligible with 1 failed semester 1–6 course(s).',
        failedCourseCodes: ['DMET 301'],
        incompleteCourseCodes: [],
        missingEnglishCourseCodes: [],
      });
      for (const user of [coordinator, admin]) {
        const directory = await directoryDetails(other._id, await cookieFor(user));
        assert.equal(directory.status, 200);
        assert.deepEqual(directory.body.student.advisingReasons, studentDetails.advisingReasons);
        assert.deepEqual(directory.body.student.creditHourAllowance, studentDetails.creditHourAllowance);
        assert.deepEqual(directory.body.student.bachelorProjectEligibility, studentDetails.bachelorProjectEligibility);
      }
      assert.equal(studentDetails.workflowStatus, 'Processed');
      for (const key of ['passwordHash', 'privateGraduationPlan', 'studentProfile', 'advisorAssignmentHistory', 'advisorAssignmentVersion']) assert.equal(studentDetails[key], undefined);
      assert.equal(studentDetails.processedSchedule.courses[0].internalNotes, undefined);
      assert.deepEqual(await User.collection.findOne({ _id: other._id }), before);
      assert.deepEqual(await list(cookie, '?search=Beta&major=DMET'), resultsBefore);
    });
    // Real request summaries, not guessed from the workflow status; terminal
    // requests do not match and private drafts cannot enter this shared projection.
    await AdvisingRequest.create([
      { student: own._id, type: 'slot_change', status: 'pending', sourceModel: 'SlotChangeRequest', sourceId: new mongoose.Types.ObjectId() },
      { student: own._id, type: 'slot_change', status: 'pending', sourceModel: 'SlotChangeRequest', sourceId: new mongoose.Types.ObjectId() },
      { student: other._id, type: 'extra_credit_hours', status: 'pending', sourceModel: 'ExtraHoursRequest', sourceId: new mongoose.Types.ObjectId() },
      { student: unassigned._id, type: 'slot_change', status: 'approved', sourceModel: 'SlotChangeRequest', sourceId: new mongoose.Types.ObjectId() },
      { student: normal._id, type: 'slot_change', status: 'pending', sourceModel: 'SlotChangeRequest', sourceId: new mongoose.Types.ObjectId() },
    ]);
    await t.test('requirement 52: supports every filter and combines all filters with search', async () => {
      for (const values of [
        { advisor: 'me' }, { advisor: String(first._id) }, { major: 'CSEN' }, { advisingReason: 'probation' },
        { advisingReason: 'unattended_courses' }, { workflowStatus: 'Change Request Pending' }, { pendingRequestType: 'slot_change' },
        { search: '64-12345', advisor: 'me', major: 'CSEN', advisingReason: 'probation', workflowStatus: 'Change Request Pending', pendingRequestType: 'slot_change' },
      ]) {
        const result = await filtered(values);
        assert.equal(result.status, 200);
        assert.deepEqual(result.body.students.map((row) => row.id), [String(own._id)]);
      }
      assert.equal((await filtered({ advisor: 'me', major: 'DMET' })).body.count, 0);
      assert.equal((await filtered({ advisor: 'me' }, await cookieFor(second))).body.students[0].id, String(other._id));
      assert.equal((await filtered({ advisor: String(second._id), major: 'DMET', advisingReason: 'transfer', pendingRequestType: 'extra_credit_hours' })).body.students[0].id, String(other._id));
      assert.equal((await filtered({ advisor: String(removed._id) })).body.students[0].id, String(inactiveStudent._id));
      assert.equal((await filtered({ advisor: 'unassigned' })).body.count, 2);
      assert.equal((await filtered({ major: 'M.*' })).body.count, 0);
      assert.equal((await filtered({ advisor: '', major: '', advisingReason: '', workflowStatus: '', pendingRequestType: '', search: '' })).body.count, 5);
    });
    await t.test('pending filters use unresolved records; resolved, withdrawn and unrecorded requests do not match', async () => {
      assert.equal((await filtered({ pendingRequestType: 'graduation_plan' })).body.count, 0);
      assert.equal((await filtered({ advisor: 'unassigned', pendingRequestType: 'slot_change' })).body.count, 0);
      await AdvisingRequest.updateMany({ student: own._id }, { $set: { status: 'withdrawn' } });
      assert.equal((await filtered({ pendingRequestType: 'slot_change' })).body.count, 0);
      await AdvisingRequest.updateMany({ student: own._id }, { $set: { status: 'pending' } });
      await assert.rejects(AdvisingRequest.create({ student: own._id, type: 'graduation_plan', status: 'draft', sourceModel: 'GraduationPlan', sourceId: new mongoose.Types.ObjectId() }));
    });
    await t.test('checkbox filters match any selected value and combine with search and other fields', async () => {
      const ids = (result) => result.body.students.map((row) => row.id);
      const pair = [String(own._id), String(other._id)];
      for (const query of [
        '?major=CSEN&major=DMET',
        '?advisingReason=probation&advisingReason=transfer',
        '?pendingRequestType=slot_change&pendingRequestType=extra_credit_hours',
        '?workflowStatus=Change%20Request%20Pending&workflowStatus=Processed',
        `?advisor=me&advisor=${second._id}`,
      ]) {
        const result = await list(cookie, query);
        assert.equal(result.status, 200);
        assert.deepEqual(ids(result), pair);
      }
      assert.deepEqual(ids(await list(cookie, '?blockingStep=Awaiting%20confirmation&blockingStep=Schedule%20processing')), [String(own._id)]);
      assert.deepEqual(ids(await list(cookie, '?advisor=me&advisor=unassigned')), [String(own._id), String(unassigned._id), String(incomplete._id)]);
      assert.equal((await list(cookie, '?accountStatus=active&accountStatus=inactive')).body.count, 5);
      assert.deepEqual(ids(await list(cookie, '?major=CSEN&major=DMET&search=Beta&advisingReason=probation&advisingReason=transfer')), [String(other._id)]);
      await User.updateOne({ _id: own._id }, { $set: { 'studentProfile.currentSemester': 'Semester 2' } });
      await User.updateOne({ _id: other._id }, { $set: { 'studentProfile.currentSemester': 'Semester 3' } });
      try {
        assert.deepEqual(ids(await list(cookie, '?semester=Semester%202&semester=Semester%203')), pair);
        assert.deepEqual(ids(await list(cookie, '?semester=Semester%202&semester=Semester%203&major=DMET')), [String(other._id)]);
        assert.deepEqual(ids(await list(cookie, '?semester=&semester=Semester%202&semester=Semester%202')), [String(own._id)]);
      } finally {
        await User.updateOne({ _id: own._id }, { $set: { 'studentProfile.currentSemester': 'Semester 5' } });
        await User.updateOne({ _id: other._id }, { $unset: { 'studentProfile.currentSemester': '' } });
      }
    });
    await t.test('coordinator and administrator directories apply checklist values together with single selects', async () => {
      const pair = [String(own._id), String(other._id)];
      const advisors = `advisor=${first._id}&advisor=${second._id}`;
      const statuses = 'workflowStatus=Change+Request+Pending&workflowStatus=Processed';
      for (const staff of [coordinator, admin]) {
        const headers = { Cookie: await cookieFor(staff) };
        for (const [query, expected] of [
          [advisors, pair],
          [statuses, pair],
          ['blockingStep=Awaiting+confirmation&blockingStep=Standard+group+assignment', [String(own._id), String(normal._id)]],
          [`${advisors}&semester=Semester+5&semester=Semester+8`, [String(own._id)]],
          [`${statuses}&major=DMET&accountStatus=active`, [String(other._id)]],
        ]) {
          const response = await fetch(`${base}/api/students?${query}`, { headers });
          assert.equal(response.status, 200);
          assert.deepEqual((await response.json()).students.map((student) => student.id), expected);
        }
      }
    });
    await t.test('filter options cover all students and other/removed Advisors; malformed filters are rejected', async () => {
      const optionsResponse = await fetch(`${base}/api/advising-students/filter-options`, { headers: { Cookie: cookie } });
      assert.equal(optionsResponse.status, 200);
      const options = await optionsResponse.json();
      assert.equal(options.currentAdvisorId, String(first._id));
      assert.ok(options.advisors.some((advisor) => advisor.id === String(second._id)));
      assert.ok(options.advisors.some((advisor) => advisor.id === String(removed._id)));
      assert.deepEqual(options.majors, ['CSEN', 'DMET']);
      assert.ok(options.workflowStatuses.includes('Processed'));
      assert.equal(options.advisingReasons.length, 5);
      assert.equal(options.pendingRequestTypes.length, 5);
      for (const query of ['?advisor=bad', '?advisor=me&advisor=bad', '?advisingReason=probation&advisingReason=unknown', '?accountStatus=unknown', '?advisingReason=unknown', '?pendingRequestType=unknown', `?workflowStatus=${'x'.repeat(201)}`, `?${Array.from({ length: 101 }, () => 'major=CSEN').join('&')}`]) {
        assert.equal((await list(cookie, query)).status, 400);
      }
      const denied = await fetch(`${base}/api/advising-students/filter-options`, { headers: { Cookie: await cookieFor(normal) } });
      assert.equal(denied.status, 403);
    });
    await t.test('requirement 51: searches academic ID, full name and email with partial, case-insensitive matching', async () => {
      for (const term of ['64-12345', '12345', '  aLpHa StUdEnT  ', 'ALPHA.STUDENT@GUC.EDU.EG', 'alpha.student']) {
        const result = await searchList(term);
        assert.equal(result.status, 200);
        assert.equal(result.body.count, 1);
        assert.equal(result.body.students[0].id, String(own._id));
      }
      assert.equal((await searchList(String(own._id))).body.count, 0);
      assert.equal((await searchList('not-a-real-student')).body.count, 0);
    });
    await t.test('search spans other Advisors and unassigned students but excludes Normal Students', async () => {
      assert.equal((await searchList('beta')).body.students[0].id, String(other._id));
      assert.equal((await searchList('64-34567')).body.students[0].id, String(unassigned._id));
      for (const term of [normal.fullName, normal.email, '64-99999']) {
        assert.equal((await searchList(term)).body.count, 0);
      }
      assert.equal((await searchList('beta', await cookieFor(second))).body.students[0].id, String(other._id));
    });
    await t.test('empty or whitespace searches restore all students; punctuation is literal and invalid query shapes fail', async () => {
      for (const term of ['', '  ']) assert.equal((await searchList(term)).body.count, 5);
      for (const term of ['.*', '^Alpha', '[', '(Alpha|Beta)']) {
        const result = await searchList(term);
        assert.equal(result.status, 200);
        assert.equal(result.body.count, 0);
      }
      assert.equal((await searchList('a'.repeat(201))).status, 400);
      assert.equal((await list(cookie, '?search=Alpha&search=Beta')).status, 400);
      assert.equal((await searchList('Alpha', null)).status, 401);
      assert.equal((await searchList('Alpha', await cookieFor(normal))).status, 403);
    });
    await t.test('includes own, other Advisors, unassigned and inactive advising students; excludes normal students', async () => {
      const result = await list();
      assert.equal(result.status, 200);
      assert.equal(result.body.count, 5);
      assert.deepEqual(result.body.students.map((student) => student.fullName), ['Alpha Student', 'Beta Student', 'Gamma Student', 'Inactive Student', 'Missing Profile Student']);
      assert.deepEqual(new Set(result.body.students.map((student) => student.id)), new Set([own, other, unassigned, incomplete, inactiveStudent].map((student) => String(student._id))));
      assert.ok(!result.body.students.some((student) => student.id === String(normal._id)));
      const secondView = await list(await cookieFor(second));
      assert.deepEqual(secondView.body, result.body);
      assert.equal(result.body.students.find((student) => student.id === String(unassigned._id)).assignedAdvisor, null);
      assert.equal(result.body.students.find((student) => student.id === String(incomplete._id)).workflowStatus, 'Not Started');
      assert.equal(result.body.students.find((student) => student.id === String(inactiveStudent._id)).assignedAdvisor.fullName, removed.fullName);
      // Account status is reported per student, so the directory can tell active from inactive.
      assert.equal(result.body.students.find((student) => student.id === String(inactiveStudent._id)).isActive, false);
      assert.equal(result.body.students.find((student) => student.id === String(own._id)).isActive, true);
    });
    await t.test('shows required stored workflow fields and current advisor identity without private data', async () => {
      const row = (await list()).body.students.find((student) => student.id === String(own._id));
      assert.equal(row.studentId, '64-12345');
      assert.equal(row.workflowStatus, 'Change Request Pending');
      assert.equal(row.blockingStep, 'Awaiting confirmation');
      assert.equal(row.lastUpdated, (await User.findById(own._id)).updatedAt.toISOString());
      assert.deepEqual(row.assignedAdvisor, { id: String(first._id), fullName: first.fullName, email: first.email });
      assert.deepEqual(Object.keys(row).sort(), ['id', 'fullName', 'email', 'studentId', 'studentType', 'major', 'currentSemester', 'academicStanding', 'assignedAdvisor', 'isActive', 'workflowStatus', 'blockingStep', 'lastUpdated'].sort());
      assert.equal(row.passwordHash, undefined);
      assert.equal(row.studentProfile, undefined);
      assert.equal(row.advisorAssignmentHistory, undefined);
      const before = await User.findById(own._id).lean();
      // Supplied workflow data cannot overwrite system state through this read endpoint.
      assert.equal((await list(cookie, '?workflowStatus=Processed')).body.count, 1);
      assert.deepEqual(await User.findById(own._id).lean(), before);
    });
    await t.test('refresh exposes reassignment and source workflow updates', async () => {
      await User.updateOne({ _id: own._id }, { $set: {
        'studentProfile.assignedAdvisor': second._id, 'studentProfile.scheduleStatus': 'Ready to Process', 'studentProfile.blockingStep': '',
      } });
      const saved = await User.findById(own._id);
      const row = (await list()).body.students.find((student) => student.id === String(own._id));
      assert.equal(row.assignedAdvisor.email, second.email);
      assert.equal(row.workflowStatus, 'Change Request Pending');
      assert.equal(row.blockingStep, 'Awaiting confirmation');
      assert.equal(row.lastUpdated, saved.updatedAt.toISOString());
    });
    await t.test('revokes directory access when membership is removed, including existing sessions', async () => {
      await AdvisorMembership.updateOne({ advisor: first._id }, { $set: { status: 'removed' } });
      assert.equal((await list(cookie)).status, 403);
      assert.equal((await details(other._id, cookie)).status, 403);
      await AdvisorMembership.updateOne({ advisor: first._id }, { $set: { status: 'active' } });
      assert.equal((await list(cookie)).status, 200);
      await User.updateOne({ _id: first._id }, { $set: { isActive: false } });
      assert.equal((await list(cookie)).status, 401);
      assert.equal((await details(other._id, cookie)).status, 401);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
