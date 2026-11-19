import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import AdvisingRequest from '../src/models/AdvisingRequest.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import CourseOffering from '../src/models/CourseOffering.js';
import MandatoryCourseRemoval from '../src/models/MandatoryCourseRemoval.js';
import MandatoryCourseRemovalRequest from '../src/models/MandatoryCourseRemovalRequest.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import mandatoryCourseRemovalRequestRouter from '../src/routes/mandatoryCourseRemovalRequestRoutes.js';
import { buildMandatoryCandidates } from '../src/services/mandatoryCandidatesService.js';

test('requirement 69: Coordinator decisions update requests, mandatory status and open drafts atomically', async (t) => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([
      AdvisingRequest.init(), AcademicRecord.init(), Course.init(), CourseOffering.init(),
      MandatoryCourseRemoval.init(), MandatoryCourseRemovalRequest.init(), ScheduleDraft.init(), Term.init(), User.init(),
    ]);
    const createUser = (name, role, extra = {}) => User.create({
      fullName: name,
      email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`,
      passwordHash: 'private',
      role,
      ...extra,
    });
    const coordinator = await createUser('Decision Coordinator', 'coordinator');
    const advisor = await createUser('Decision Advisor', 'advisor');
    const administrator = await createUser('Decision Admin', 'administrator');
    const approvingStudent = await createUser('Approve Student', 'advising_student', { studentProfile: { studentId: '64-77101', major: 'CSEN' } });
    const rejectingStudent = await createUser('Reject Student', 'advising_student', { studentProfile: { studentId: '64-77102', major: 'CSEN' } });
    const courseToApprove = await Course.create({
      code: 'CSEN 102', name: 'Introduction to Computer Science', creditHours: 2,
      type: 'core', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'],
    });
    const courseToReject = await Course.create({
      code: 'MATH 101', name: 'Introduction to Mathematics', creditHours: 2,
      type: 'core', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'],
    });
    const term = await Term.create({
      name: 'Winter 2026', season: 'Winter', year: 2026,
      termStart: new Date('2025-10-01'), termEnd: new Date('2026-01-31'),
      teachingStart: new Date('2025-10-01'), teachingEnd: new Date('2026-01-20'),
      advisingDeadline: new Date('2025-10-15'), swapDeadline: new Date('2025-11-01'),
    });
    const offering = await CourseOffering.create({
      course: courseToApprove._id, term: term._id, isPublished: true,
      lectureSlots: 1, tutorialSlots: 0, labSlots: 0,
      groups: [{
        type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00',
        room: 'H1', maxCapacity: 10, assignedCount: 3,
      }],
    });
    const academicRecord = (student, course) => ({
      student: student._id, course: course._id, courseCode: course.code, courseName: course.name,
      creditHours: course.creditHours, status: 'completed', grade: 4.7, termName: 'Winter 2025',
    });
    await AcademicRecord.create([
      academicRecord(approvingStudent, courseToApprove),
      academicRecord(rejectingStudent, courseToReject),
    ]);
    const now = new Date();
    const draftCourse = (course) => ({
      course: course._id,
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      lecture: { groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'H1' },
    });
    const createDraft = (student, course, finalizedAt = null) => ScheduleDraft.create({
      student: student._id,
      term: term._id,
      courses: [draftCourse(course)],
      requiredCourses: [course._id],
      mandatoryCourseSelectionCompleted: true,
      validatedAt: now,
      validatedFingerprint: 'validated',
      reviewFingerprint: 'reviewed',
      readyForStudentReviewAt: now,
      readyForStudentReviewBy: advisor._id,
      finalizedAt,
    });
    const openDraftOne = await createDraft(approvingStudent, courseToApprove);
    const openDraftTwo = await createDraft(approvingStudent, courseToApprove);
    const finalizedDraft = await createDraft(approvingStudent, courseToApprove, now);
    const requiredOnlyDraft = await ScheduleDraft.create({
      student: approvingStudent._id,
      term: term._id,
      courses: [],
      requiredCourses: [courseToApprove._id],
      validatedAt: now,
      validatedFingerprint: 'required-only-validated',
      reviewFingerprint: 'required-only-reviewed',
      readyForStudentReviewAt: now,
      readyForStudentReviewBy: advisor._id,
    });
    const rejectedDraft = await createDraft(rejectingStudent, courseToReject);

    async function createPendingRequest(student, course) {
      const request = await MandatoryCourseRemovalRequest.create({
        student: student._id,
        studentId: student.studentProfile.studentId,
        studentName: student.fullName,
        course: course._id,
        courseCode: course.code,
        courseName: course.name,
        requestedBy: { user: advisor._id, fullName: advisor.fullName, email: advisor.email },
        reasonType: 'first_makeup',
        reason: 'Student is eligible for a makeup exam.',
        status: 'pending',
      });
      await AdvisingRequest.create({
        student: student._id,
        type: 'mandatory_course_removal',
        status: 'pending',
        sourceModel: 'MandatoryCourseRemovalRequest',
        sourceId: request._id,
      });
      return request;
    }
    const approvalRequest = await createPendingRequest(approvingStudent, courseToApprove);
    const rejectionRequest = await createPendingRequest(rejectingStudent, courseToReject);

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (request, response) => { request.session.userId = request.params.id; response.sendStatus(204); });
    app.use('/api/mandatory-course-removal-requests', mandatoryCourseRemovalRequestRouter);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    async function cookieFor(user) {
      const response = await fetch(`${base}/test-session/${user._id}`, { method: 'POST' });
      return response.headers.get('set-cookie').split(';')[0];
    }
    async function decide(id, auth, body) {
      const response = await fetch(`${base}/api/mandatory-course-removal-requests/${id}/decision`, {
        method: 'POST',
        headers: { ...(auth ? { Cookie: auth } : {}), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }
    const coordinatorCookie = await cookieFor(coordinator);

    await t.test('decision authorization and response-note validation run before any state change', async () => {
      assert.equal((await decide(approvalRequest._id, null, { decision: 'approve', responseNote: 'Approved.' })).status, 401);
      assert.equal((await decide(approvalRequest._id, await cookieFor(advisor), { decision: 'approve', responseNote: 'Approved.' })).status, 403);
      assert.equal((await decide(approvalRequest._id, await cookieFor(administrator), { decision: 'approve', responseNote: 'Approved.' })).status, 403);
      assert.equal((await decide('invalid', coordinatorCookie, { decision: 'approve', responseNote: 'Approved.' })).status, 404);
      assert.equal((await decide(approvalRequest._id, coordinatorCookie, { decision: 'maybe', responseNote: 'Valid note.' })).status, 400);
      assert.equal((await decide(approvalRequest._id, coordinatorCookie, { decision: 'approve', responseNote: 'No.' })).status, 400);
      assert.equal((await decide(approvalRequest._id, coordinatorCookie, { decision: 'approve', responseNote: 'x'.repeat(501) })).status, 400);
      assert.equal((await MandatoryCourseRemovalRequest.findById(approvalRequest._id)).status, 'pending');
      assert.equal(await MandatoryCourseRemoval.countDocuments({ student: approvingStudent._id }), 0);
    });

    await t.test('approval creates the removal, updates all open drafts and releases their seats atomically', async () => {
      await CourseOffering.updateOne({ _id: offering._id }, { $set: { 'groups.0.assignedCount': 1 } });
      const inconsistentSeats = await decide(approvalRequest._id, coordinatorCookie, {
        decision: 'approve', responseNote: 'Approved after reviewing eligibility.',
      });
      assert.equal(inconsistentSeats.status, 409);
      assert.equal((await MandatoryCourseRemovalRequest.findById(approvalRequest._id)).status, 'pending');
      assert.equal(await MandatoryCourseRemoval.countDocuments({ student: approvingStudent._id }), 0);
      assert.equal((await ScheduleDraft.findById(openDraftOne._id)).courses.length, 1);
      assert.equal((await CourseOffering.findById(offering._id)).groups[0].assignedCount, 1);

      await CourseOffering.updateOne({ _id: offering._id }, { $set: { 'groups.0.assignedCount': 3 } });
      const result = await decide(approvalRequest._id, coordinatorCookie, {
        decision: 'approve', responseNote: '  Approved after reviewing eligibility.  ',
      });
      assert.equal(result.status, 200);
      assert.equal(result.body.request.status, 'approved');
      assert.equal(result.body.request.updatedDraftCount, 3);
      assert.equal(result.body.request.decidedByName, coordinator.fullName);
      const savedRequest = await MandatoryCourseRemovalRequest.findById(approvalRequest._id).lean();
      assert.equal(savedRequest.responseNote, 'Approved after reviewing eligibility.');
      assert.equal(savedRequest.decidedByName, coordinator.fullName);
      assert.equal(String(savedRequest.decidedBy), String(coordinator._id));
      const removal = await MandatoryCourseRemoval.findOne({ student: approvingStudent._id, course: courseToApprove._id }).lean();
      assert.equal(removal.status, 'approved');
      assert.equal(removal.reason, savedRequest.reason);
      assert.equal(removal.sourceModel, 'MandatoryCourseRemovalRequest');
      assert.equal(String(removal.sourceId), String(approvalRequest._id));
      assert.equal(String(removal.approvedBy.user), String(coordinator._id));
      assert.equal(removal.approvedBy.role, 'coordinator');
      const projection = await AdvisingRequest.findOne({ sourceModel: 'MandatoryCourseRemovalRequest', sourceId: approvalRequest._id }).lean();
      assert.equal(projection.status, 'approved');

      for (const draftId of [openDraftOne._id, openDraftTwo._id, requiredOnlyDraft._id]) {
        const draft = await ScheduleDraft.findById(draftId).lean();
        assert.equal(draft.courses.length, 0);
        assert.equal(draft.requiredCourses.length, 0);
        assert.equal(draft.validatedAt, null);
        assert.equal(draft.validatedFingerprint, null);
        assert.equal(draft.reviewFingerprint, null);
        assert.equal(draft.readyForStudentReviewAt, null);
        assert.equal(draft.readyForStudentReviewBy, null);
      }
      const completedDraft = await ScheduleDraft.findById(finalizedDraft._id).lean();
      assert.equal(completedDraft.courses.length, 1);
      assert.equal(completedDraft.requiredCourses.length, 1);
      assert.equal((await CourseOffering.findById(offering._id)).groups[0].assignedCount, 1);
      const candidates = await buildMandatoryCandidates(approvingStudent._id);
      assert.equal(candidates.mandatory.some((course) => course.courseCode === courseToApprove.code), false);
      assert.equal(candidates.removalApproved.some((course) => course.courseCode === courseToApprove.code), true);
    });

    await t.test('rejection leaves the course mandatory and its open draft unchanged', async () => {
      const result = await decide(rejectionRequest._id, coordinatorCookie, {
        decision: 'reject', responseNote: 'The submitted reason does not qualify.',
      });
      assert.equal(result.status, 200);
      assert.equal(result.body.request.status, 'rejected');
      assert.equal(result.body.request.updatedDraftCount, 0);
      assert.equal(await MandatoryCourseRemoval.countDocuments({ student: rejectingStudent._id }), 0);
      assert.equal((await AdvisingRequest.findOne({ sourceModel: 'MandatoryCourseRemovalRequest', sourceId: rejectionRequest._id })).status, 'rejected');
      const rejectedDraftAfter = await ScheduleDraft.findById(rejectedDraft._id).lean();
      assert.equal(rejectedDraftAfter.courses.length, 1);
      assert.equal(rejectedDraftAfter.courses[0].courseCode, courseToReject.code);
      assert.equal(rejectedDraftAfter.requiredCourses.length, 1);
      const candidates = await buildMandatoryCandidates(rejectingStudent._id);
      assert.equal(candidates.mandatory.some((course) => course.courseCode === courseToReject.code), true);
      assert.equal((await decide(rejectionRequest._id, coordinatorCookie, {
        decision: 'approve', responseNote: 'Too late to decide again.',
      })).status, 409);
    });
  } finally {
    if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await dropTestDatabase(databaseName);
  }
});
