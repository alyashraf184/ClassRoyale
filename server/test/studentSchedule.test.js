
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { connectToTestDatabase } from './mongoTestDatabase.js';
import User from '../src/models/User.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import Course from '../src/models/Course.js';
import CourseOffering from '../src/models/CourseOffering.js';
import Term from '../src/models/Term.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import ScheduleActivityHistory from '../src/models/ScheduleActivityHistory.js';
import router from '../src/routes/studentScheduleRoutes.js';
import scheduleActivityHistoryRouter from '../src/routes/scheduleActivityHistoryRoutes.js';
import { recordScheduleActivity } from '../src/services/scheduleActivityHistoryService.js';
import { isCompleteDraft, draftFingerprint, hasCurrentReview, selectVisibleSchedule } from '../src/services/scheduleVisibility.js';
import { snapshotGroup } from '../src/services/scheduleMeetings.js';
import { getWorkflowStateMap } from '../src/services/workflowStatus.js';

const meeting = (day, startTime = '08:00', endTime = '10:00') => ({ day, startTime, endTime, room: 'H1' });
const group = (type, groupNumber, meetings) => ({ type, groupNumber, ...meetings[0], meetings, maxCapacity: 30, assignedCount: 0 });
const source = { _id: 'offering', course: 'course', term: 'term', isPublished: true, lectureSlots: 2, tutorialSlots: 0, labSlots: 1,
  groups: [group('Lecture', '1', [meeting('Sunday'), meeting('Tuesday')]), group('Lab', '1', [meeting('Thursday')])] };
const complete = () => ({ term: 'term', requiredCourses: [], courses: [{ course: 'course', courseCode: 'CS1', courseName: 'Computing',
  requiredSlotTypes: ['lecture'], lecture: snapshotGroup(source.groups[0]), lab: snapshotGroup(source.groups[1]) }],
  validatedAt: new Date(), readyForStudentReviewAt: new Date(), readyForStudentReviewBy: 'reviewer', validationIssues: [], updatedAt: new Date() });

test('authoritative completeness checks every repeated session, ignoring self-declared slot types', () => {
  const draft = complete();
  assert.equal(isCompleteDraft(draft, [source]), true);
  for (const changed of [
    { ...draft, courses: [{ ...draft.courses[0], lab: null }] },
    { ...draft, courses: [{ ...draft.courses[0], lecture: { ...draft.courses[0].lecture, meetings: [meeting('Sunday')] } }] },
    { ...draft, courses: [{ ...draft.courses[0], tutorial: { groupNumber: '1', day: 'Sunday', startTime: 'bad', endTime: 'bad' } }] },
    { ...draft, requiredCourses: ['missing'] }, { ...draft, validationIssues: [{ blocking: true }] },
  ]) assert.equal(isCompleteDraft(changed, [source]), false);
  assert.equal(isCompleteDraft(draft, [{ ...source, isPublished: false }]), false);
  const signed = { ...draft, validatedFingerprint: draftFingerprint(draft, [source]), reviewFingerprint: draftFingerprint(draft, [source]) };
  assert.equal(hasCurrentReview(signed, [source]), true);
  const edited = { ...signed, courses: [{ ...signed.courses[0], lecture: { ...signed.courses[0].lecture, meetings: [meeting('Monday'), meeting('Tuesday')] } }] };
  assert.equal(hasCurrentReview(edited, [source]), false);
  assert.equal(hasCurrentReview(signed, [{ ...source, lectureSlots: 3 }]), false);
  assert.equal(selectVisibleSchedule({ role: 'advising_student', studentProfile: {} }, edited, true, [source]).status, 'draft');
  assert.equal(selectVisibleSchedule({ role: 'normal_student', studentProfile: { processedSchedule: { processedAt: new Date(), courses: [] } } }, null), null);
});

test('review actions enforce role, completeness, concurrency and approval invalidation', async (t) => {
  const database = 'bt_' + randomUUID().replaceAll('-', '');
  let server;
  try {
    await connectToTestDatabase(database);
    const make = (name, role) => User.create({ fullName: name, email: name + '@guc.edu.eg', passwordHash: 'private', role, isActive: true });

    // Requirement 123: Give the test student a student ID.
    const student = await make('student', 'advising_student');
    student.set('studentProfile.studentId', '01-12345');
    await student.save();

    const normal = await make('normal', 'normal_student');
    const advisor = await make('advisor', 'advisor');
    const otherAdvisor = await make('other-advisor', 'advisor');
    const coordinator = await make('coordinator', 'coordinator');
    const admin = await make('admin', 'administrator');
    student.set('studentProfile.assignedAdvisor', advisor._id);
    await student.save();
    await AdvisorMembership.create([
      { advisor: advisor._id, status: 'active' },
      { advisor: otherAdvisor._id, status: 'active' },
    ]);
    const term = await Term.create({ season: 'Winter', year: 2026, name: 'Winter 2026',
      termStart: new Date('2026-10-01'), termEnd: new Date('2027-01-31'), teachingStart: new Date('2026-10-01'), teachingEnd: new Date('2027-01-20'),
      advisingDeadline: new Date('2026-09-30'), swapDeadline: new Date('2026-11-01') });
    const course = await Course.create({ code: 'CSEN 111', name: 'Computing', creditHours: 6, type: 'core', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'] });
    const offering = await CourseOffering.create({ ...source, _id: undefined, course: course._id, term: term._id });
    const courseSnapshot = { ...complete().courses[0], course: course._id, courseCode: course.code, creditHours: 6 };
    const draft = await ScheduleDraft.create({ student: student._id, term: term._id, courses: [courseSnapshot], requiredCourses: [] });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.session = { userId: req.headers['x-user'] }; next(); });
    app.use('/schedule', router);
    app.use('/schedule/history', scheduleActivityHistoryRouter);
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/schedule';
    const call = async (actor, url, method = 'GET', body) => {
      const response = await fetch(base + url, { method, headers: { ...(actor ? { 'x-user': String(actor._id) } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      return { status: response.status, body: (response.headers.get('content-type') || '').includes('json') ? await response.json() : null };
    };
    const staffPath = '/students/' + student._id;

    await t.test('complete but unmarked stays hidden; Advisors and Coordinators see draft credit hours', async () => {
      assert.equal((await call(student, '/me/current')).status, 404);
      for (const actor of [advisor, coordinator, admin]) assert.equal((await call(actor, staffPath + '/current')).status, 200);
      assert.equal('creditHours' in (await call(advisor, staffPath + '/current')).body.review, true);
      assert.equal('creditHours' in (await call(coordinator, staffPath + '/current')).body.review, true);
      const otherAdvisorSchedule = (await call(otherAdvisor, staffPath + '/current')).body;
      assert.equal('creditHours' in otherAdvisorSchedule.review, true);
      const coordinatorSchedule = (await call(coordinator, staffPath + '/current')).body;
      assert.equal('creditHours' in coordinatorSchedule.review, true);
      assert.equal('creditHours' in (await call(admin, staffPath + '/current')).body.review, false);
      assert.equal((await call(null, '/me/current')).status, 401);
      assert.equal((await call(student, staffPath + '/current')).status, 403);
      assert.equal((await call(normal, '/me/current')).status, 404);
      assert.equal((await call(advisor, '/students/' + normal._id + '/current')).status, 403);
      const slotPath = staffPath + '/courses/' + course._id + '/slots/lecture';
      for (const method of ['PUT', 'DELETE']) {
        assert.equal((await call(null, slotPath, method, {})).status, 401);
        for (const actor of [student, normal, admin]) {
          assert.equal((await call(actor, slotPath, method, {})).status, 403);
        }
      }
    });

    let current = (await call(advisor, staffPath + '/current')).body;

    await t.test('only Advisors and Coordinators may mark ready, with current revision', async () => {
      for (const actor of [student, normal, admin]) assert.equal((await call(actor, staffPath + '/review-ready', 'POST', { revision: current.review.revision })).status, 403);
      assert.equal((await call(advisor, staffPath + '/review-ready', 'POST', { revision: 'stale' })).status, 409);
      assert.equal((await call(coordinator, staffPath + '/review-ready', 'POST', { revision: current.review.revision })).status, 200);
      assert.equal((await call(student, '/me/current')).body.schedule.status, 'ready_for_student_review');
      const workflows = await getWorkflowStateMap([await User.findById(student._id).lean()]);
      assert.equal(workflows.get(String(student._id)).status, 'Ready for Student Review');
    });

    await t.test('editing clears review; missing sessions block readiness; restoring allows re-review', async () => {
      current = (await call(advisor, staffPath + '/current')).body;
      assert.equal((await call(admin, staffPath + '/draft-groups', 'PUT', { revision: current.review.revision, courses: [] })).status, 403);
      const selections = [{ course: String(course._id), lectureGroup: '1', labGroup: '' }];
      assert.equal((await call(advisor, staffPath + '/draft-groups', 'PUT', { revision: current.review.revision, courses: selections })).status, 200);
      assert.equal((await call(student, '/me/current')).status, 404);
      current = (await call(advisor, staffPath + '/current')).body;
      assert.equal(current.schedule.status, 'draft');
      assert.equal(current.schedule.courses[0].lecture.groupNumber, '1');
      assert.equal(current.schedule.courses[0].lab, null);
      assert.equal(current.review.complete, false);
      assert.equal((await call(advisor, staffPath + '/process', 'POST', { revision: current.review.revision })).status, 400);
      assert.equal((await call(advisor, staffPath + '/review-ready', 'POST', { revision: current.review.revision })).status, 400);
      selections[0].labGroup = '1';
      assert.equal((await call(advisor, staffPath + '/draft-groups', 'PUT', { revision: current.review.revision, courses: selections })).status, 200);
      current = (await call(advisor, staffPath + '/current')).body;
      assert.equal((await call(advisor, staffPath + '/review-ready', 'POST', { revision: current.review.revision })).status, 200);
      assert.equal((await call(student, '/me/current')).status, 200);
    });

    await t.test('processing and reopening enforce authorization, revisions and a recorded reason', async () => {
      current = (await call(advisor, staffPath + '/current')).body;
      for (const actor of [student, normal, admin]) {
        assert.equal((await call(actor, staffPath + '/process', 'POST', { revision: current.review.revision })).status, 403);
        assert.equal((await call(actor, staffPath + '/reopen', 'POST', { reason: 'Correction' })).status, 403);
      }

      assert.equal((await call(advisor, staffPath + '/process', 'POST', { revision: 'stale' })).status, 409);

      // Requirement 123: Process and verify history.
      const processResponse = await call(coordinator, staffPath + '/process', 'POST', { revision: current.review.revision });
      assert.equal(processResponse.status, 200, JSON.stringify(processResponse.body));

      const processedHistory = await ScheduleActivityHistory.findOne({
        student: student._id,
        action: 'Processed',
      });

      assert.ok(processedHistory);
      assert.equal(processedHistory.studentId, '01-12345');
      assert.equal(processedHistory.action, 'Processed');
      assert.equal(processedHistory.scheduleVersion, 1);
      assert.equal(processedHistory.staffName, coordinator.fullName);
      assert.equal(processedHistory.staffEmail, coordinator.email);
      assert.equal(processedHistory.staffRole, 'coordinator');
      assert.ok(processedHistory.createdAt instanceof Date);
      assert.equal(processedHistory.reason, null);

      assert.equal((await call(student, '/me/current')).body.schedule.status, 'processed');
      const savedStudent = await User.findById(student._id);
      assert.equal(savedStudent.studentProfile.processedSchedule.courses[0].lecture.meetings.length, 2);
      current = (await call(advisor, staffPath + '/current')).body;
      assert.equal(current.review, undefined);
      const revision = current.processing.revision;

      assert.equal((await call(advisor, staffPath + '/reopen', 'POST', { revision, reason: '  ' })).status, 400);
      assert.equal((await call(advisor, staffPath + '/reopen', 'POST', { revision: 'stale', reason: 'Correction' })).status, 409);

      // Requirement 123: Reopen and verify history.
      const reopenResponse = await call(advisor, staffPath + '/reopen', 'POST', { revision, reason: '  Correct selected slots  ' });
      assert.equal(reopenResponse.status, 200, JSON.stringify(reopenResponse.body));

      const reopenedHistory = await ScheduleActivityHistory.findOne({
        student: student._id,
        action: 'Reopened',
      });

      assert.ok(reopenedHistory);
      assert.equal(reopenedHistory.studentId, '01-12345');
      assert.equal(reopenedHistory.action, 'Reopened');
      assert.equal(reopenedHistory.scheduleVersion, 1);
      assert.equal(reopenedHistory.staffName, advisor.fullName);
      assert.equal(reopenedHistory.staffEmail, advisor.email);
      assert.equal(reopenedHistory.staffRole, 'advisor');
      assert.equal(reopenedHistory.reason, 'Correct selected slots');
      assert.ok(reopenedHistory.createdAt instanceof Date);

      assert.equal(
        await ScheduleActivityHistory.countDocuments({ student: student._id }),
        2
      );

      const reopened = await ScheduleDraft.findById(draft._id);
      assert.equal(reopened.finalizedAt, null);
      assert.equal(reopened.readyForStudentReviewAt, null);
      assert.equal(reopened.workflowHistory.length, 2);
      assert.equal(reopened.workflowHistory[1].reason, 'Correct selected slots');
      assert.equal(String(reopened.workflowHistory[1].actor), String(advisor._id));
      assert.equal((await call(student, '/me/current')).status, 404);
      current = (await call(advisor, staffPath + '/current')).body;
      assert.equal(current.schedule.status, 'draft');
      assert.equal((await call(advisor, staffPath + '/review-ready', 'POST', { revision: current.review.revision })).status, 200);
    });

    await t.test('legacy schedules retain version numbering when reopened and processed again', async () => {
      const legacyStudent = await make('legacy-student', 'advising_student');
      legacyStudent.set('studentProfile.studentId', '01-54321');
      const processedAt = new Date('2026-10-10T10:00:00.000Z');
      legacyStudent.studentProfile.processedSchedule = {
        processedAt,
        term: term._id,
        courses: [courseSnapshot],
      };
      legacyStudent.studentProfile.scheduleStatus = 'Processed';
      await legacyStudent.save();

      await ScheduleDraft.create({
        student: legacyStudent._id,
        term: term._id,
        courses: [courseSnapshot],
        finalizedAt: processedAt,
        workflowHistory: [],
      });

      const reopen = await call(coordinator, `/students/${legacyStudent._id}/reopen`, 'POST', {
        revision: processedAt.toISOString(),
        reason: 'Record a legacy schedule reopening',
      });
      assert.equal(reopen.status, 200, JSON.stringify(reopen.body));

      const reopenedEntry = await ScheduleActivityHistory.findOne({
        student: legacyStudent._id,
        action: 'Reopened',
      });
      assert.equal(reopenedEntry.scheduleVersion, 1);

      const legacySchedule = await call(advisor, `/students/${legacyStudent._id}/current`);
      assert.equal(legacySchedule.status, 200);
      const process = await call(advisor, `/students/${legacyStudent._id}/process`, 'POST', {
        revision: legacySchedule.body.review.revision,
      });
      assert.equal(process.status, 200, JSON.stringify(process.body));

      const processedEntry = await ScheduleActivityHistory.findOne({
        student: legacyStudent._id,
        action: 'Processed',
      });
      assert.equal(processedEntry.scheduleVersion, 2);
    });

    await t.test('Coordinator and Administrator can view student and global history', async () => {
      const anotherStudent = await make('another-student', 'advising_student');
      anotherStudent.set('studentProfile.studentId', '01-65432');
      await anotherStudent.save();
      await recordScheduleActivity({
        student: anotherStudent,
        staff: coordinator,
        action: 'Processed',
        scheduleVersion: 1,
      });

      for (const actor of [coordinator, admin]) {
        const studentHistory = await call(actor, `/history/students/${student._id}`);
        assert.equal(studentHistory.status, 200);
        assert.equal(studentHistory.body.history.length, 2);
        assert.ok(studentHistory.body.history.every((entry) => entry.studentId === '01-12345'));

        const allHistory = await call(actor, '/history');
        assert.equal(allHistory.status, 200);
        const studentIds = new Set(allHistory.body.history.map((entry) => entry.studentId));
        assert.ok(studentIds.has('01-12345'));
        assert.ok(studentIds.has('01-54321'));
        assert.ok(studentIds.has('01-65432'));
      }

      assert.equal((await call(advisor, '/history')).status, 403);
      assert.equal((await call(student, '/history')).status, 403);
      assert.equal((await call(null, '/history')).status, 401);
      assert.equal((await call(coordinator, '/history/students/not-an-object-id')).status, 400);
      assert.equal((await call(coordinator, `/history/students/${normal._id}`)).status, 404);
    });

    await t.test('raw edits and offering changes cannot reuse an old approval', async () => {
      await ScheduleDraft.collection.updateOne({ _id: draft._id }, { $set: { 'courses.0.lab.meetings.0.room': 'CHANGED' } });
      assert.equal((await call(student, '/me/current')).status, 404);
      await ScheduleDraft.updateOne({ _id: draft._id }, { $set: { courses: [courseSnapshot] } });
      current = (await call(advisor, staffPath + '/current')).body;
      await call(advisor, staffPath + '/review-ready', 'POST', { revision: current.review.revision });
      await CourseOffering.updateOne({ _id: offering._id }, { $set: { 'groups.0.meetings.1.room': 'NEW' } });
      assert.equal((await call(student, '/me/current')).status, 404);
    });

    await t.test('model saves also clear stale approvals and finalized drafts stay hidden', async () => {
      const doc = await ScheduleDraft.findById(draft._id);
      doc.courses[0].courseName = 'Updated';
      await doc.save();
      assert.equal(doc.readyForStudentReviewAt, null);
      assert.equal(doc.reviewFingerprint, null);
      doc.finalizedAt = new Date(); await doc.save();
      assert.equal((await call(student, '/me/current')).status, 404);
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
