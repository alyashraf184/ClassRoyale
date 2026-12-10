import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Term from '../src/models/Term.js';
import Course from '../src/models/Course.js';
import CourseOffering from '../src/models/CourseOffering.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import AdvisorMembership from '../src/models/AdvisorMembership.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import StandardScheduleTemplate from '../src/models/StandardScheduleTemplate.js';
import router from '../src/routes/semesterSandboxRoutes.js';
import { sandboxOfferings, getSandboxContext } from '../src/services/semesterSandboxService.js';
import { draftFingerprint } from '../src/services/scheduleVisibility.js';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';

test('offering selection applies publication, term, major, semester, season, passes and prerequisites', () => {
  const course = { _id: 'c1', code: 'CSEN 501', name: 'Test', creditHours: 6, offeringSeasons: ['Winter'], prerequisites: ['CSEN 401'] };
  const offering = { _id: 'o1', course, term: 't1', isPublished: true, eligibleMajors: ['CSEN'], eligibleSemesters: [5], lectureSlots: 2,
    groups: [{ type: 'Lecture', groupNumber: '1', maxCapacity: 5, assignedCount: 6, meetings: [{ day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H1' }, { day: 'Tuesday', startTime: '08:15', endTime: '09:45', room: 'H1' }], instructors: ['SECRET'] }] };
  const profile = { major: 'csen', currentSemester: 'Semester 5' }, term = { _id: 't1', season: 'Winter' };
  const records = [{ course: 'c0', courseCode: 'csen 401', status: 'completed', grade: 4 }];
  const result = sandboxOfferings([offering], profile, records, term);
  assert.equal(result.length, 1); assert.equal(result[0].groups[0].meetings.length, 2); assert.equal(result[0].groups[0].remainingCapacity, 0);
  assert.deepEqual(result[0].requiredTypes, ['lecture']); assert.equal(JSON.stringify(result).includes('SECRET'), false);
  for (const change of [{ isPublished: false }, { term: 'other' }, { eligibleMajors: ['DMET'] }, { eligibleSemesters: [6] }, { course: { ...course, offeringSeasons: ['Spring'] } }]) {
    assert.equal(sandboxOfferings([{ ...offering, ...change }], profile, records, term).length, 0);
  }
  assert.equal(sandboxOfferings([offering], profile, [], term).length, 0);
  assert.equal(sandboxOfferings([offering], profile, [...records, { course: 'c1', status: 'completed', grade: 2 }], term).length, 0);
  assert.equal(sandboxOfferings([offering], { major: 'unknown', currentSemester: '5' }, records, term).length, 0);
  assert.equal(sandboxOfferings([offering], profile, [{ ...records[0], grade: 5 }], term).length, 0);
});

test('Sandbox API is own-only, staff-scoped, hides private drafts, and never writes scheduling data', async () => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`; await connectToTestDatabase(database);
  let server;
  try {
    const oid = () => new mongoose.Types.ObjectId();
    const advisor = oid(), otherAdvisor = oid(), coordinator = oid(), admin = oid(), normal = oid(), own = oid(), other = oid(), inactive = oid();
    const term = oid(), future = oid(), past = oid(), course = oid(), offeringId = oid(), draftId = oid();
    const now = new Date();
    await User.collection.insertMany([
      ...[[advisor, 'advisor'], [otherAdvisor, 'advisor'], [coordinator, 'coordinator'], [admin, 'administrator'], [normal, 'normal_student']].map(([key, role]) => ({ _id: key, email: `${key}@guc.edu.eg`, fullName: role, role, isActive: true, studentProfile: { major: 'CSEN', currentSemester: '5' } })),
      ...[[own, advisor, true], [other, otherAdvisor, true], [inactive, advisor, false]].map(([key, owner, active]) => ({ _id: key, email: `${key}@student.guc.edu.eg`, fullName: `Student ${key}`, role: 'advising_student', isActive: active,
        studentProfile: { studentId: String(key), major: 'CSEN', currentSemester: '5', assignedAdvisor: owner, privateNote: 'SECRET-PROFILE' } })),
    ]);
    await AdvisorMembership.collection.insertOne({ advisor, status: 'active' });
    await Term.collection.insertMany([
      { _id: term, name: 'Sandbox term', season: 'Winter', year: 2026, termStart: new Date(now - 86400000), termEnd: new Date(+now + 86400000 * 60) },
      { _id: future, name: 'No offerings term', season: 'Spring', year: 2027, termStart: new Date(+now + 86400000 * 70), termEnd: new Date(+now + 86400000 * 100) },
      { _id: past, name: 'Past term', season: 'Summer', year: 2025, termStart: new Date('2025-01-01'), termEnd: new Date('2025-02-01') },
    ]);
    await Course.collection.insertOne({ _id: course, code: 'CSEN 501', name: 'Sandbox course', creditHours: 6, type: 'core', faculty: 'CSEN', majors: ['CSEN'], recommendedSemester: 5, offeringSeasons: ['Winter'], prerequisites: [] });
    const slot = { groupNumber: '1', meetings: [{ day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H1' }] };
    const offering = { _id: offeringId, term, course, isPublished: true, eligibleMajors: ['CSEN'], eligibleSemesters: [5], lectureSlots: 1, tutorialSlots: 0, labSlots: 0,
      instructors: ['SECRET-INSTRUCTOR@guc.edu.eg'], groups: [{ ...slot, ...slot.meetings[0], type: 'Lecture', maxCapacity: 30, assignedCount: 1 }] };
    await CourseOffering.collection.insertOne(offering);
    const draft = { _id: draftId, student: own, term, finalizedAt: null, createdAt: now, updatedAt: now, requiredCourses: [], mandatoryCourseSelectionCompleted: true,
      courses: [{ course, courseCode: 'CSEN 501', courseName: 'Sandbox course', creditHours: 6, lecture: slot }], validationIssues: [] };
    await ScheduleDraft.collection.insertOne(draft);
    await AcademicRecord.collection.insertOne({ student: own, course: oid(), courseCode: 'OLD 101', courseName: 'Old', creditHours: 6, status: 'completed', grade: 2, termName: 'Winter 2025' });
    await ExtraHoursRequest.collection.insertMany([{ student: own, term, status: 'Paid', courses: [{ course, creditHours: 2 }] }, { student: own, term, status: 'Approved', courses: [{ course, creditHours: 5 }] }]);
    const snapshot = async () => JSON.stringify(await Promise.all([User.find().sort('_id').lean(), CourseOffering.find().lean(), ScheduleDraft.find().lean(), ExtraHoursRequest.find().lean(), AcademicRecord.find().lean()]));
    const app = express(); app.use((req, _res, next) => { req.session = { userId: req.headers['x-test-user'], destroy() {} }; next(); }); app.use('/sandbox', router);
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    const call = (user, path = '/context', method = 'GET') => fetch(`http://127.0.0.1:${server.address().port}/sandbox${path}`, { method, headers: user ? { 'x-test-user': String(user) } : {} });
    const before = await snapshot();
    assert.equal((await call(null)).status, 401); assert.equal((await call(admin)).status, 403); assert.equal((await call(otherAdvisor, '/students')).status, 403);
    assert.equal((await call(own, '/students')).status, 403); assert.equal((await call(own, `/context?studentId=${other}`)).status, 403);
    assert.equal((await call(advisor, '/context?studentId=bad')).status, 400);
    assert.equal((await call(advisor, `/context?studentId=${other}`)).status, 404);
    assert.equal((await call(advisor, `/context?studentId=${inactive}`)).status, 404);
    const listed = await (await call(advisor, '/students')).json(); assert.deepEqual(listed.students.map((item) => item.id), [String(own)]);
    const all = await (await call(coordinator, '/students')).json(); assert.equal(all.students.length, 2);
    const response = await call(own); assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json(); assert.equal(body.baseline.courses.length, 0); assert.equal(body.offerings.length, 1); assert.equal(body.terms.length, 2);
    assert.equal(body.allowance.allowed, 30); assert.equal(body.allowance.approvedByCourse[String(course)], 2);
    for (const secret of ['SECRET-PROFILE', 'SECRET-INSTRUCTOR', 'grade', 'gpa', 'reviewFingerprint']) assert.equal(JSON.stringify(body).includes(secret), false);
    const staff = await (await call(advisor, `/context?studentId=${own}`)).json(); assert.equal(staff.baseline.courses.length, 1);
    assert.equal((await (await call(normal)).json()).baseline.courses.length, 0);
    const empty = await (await call(own, `/context?termId=${future}`)).json(); assert.equal(empty.offerings.length, 0); assert.equal(empty.baseline.courses.length, 0);
    assert.equal((await call(own, `/context?termId=${past}`)).status, 404);
    assert.equal((await call(own, '/context?termId=bad')).status, 400);
    assert.equal((await call(advisor, '/context?studentId[$ne]=x')).status, 400);
    assert.equal((await call(own, '/context?termId[$ne]=x')).status, 200); // ignored unknown query key; cannot alter the filter
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal((await call(own, '/context', method)).status, 404);
    assert.equal(await snapshot(), before);
    // Only a currently reviewed, complete draft becomes visible to its student.
    await CourseOffering.collection.insertOne({ ...offering, _id: oid(), course: oid(), groups: [] });
    const fingerprint = draftFingerprint(draft, [offering]);
    await ScheduleDraft.collection.updateOne({ _id: draftId }, { $set: { validatedAt: now, validatedFingerprint: fingerprint, reviewFingerprint: fingerprint, readyForStudentReviewAt: now, readyForStudentReviewBy: advisor } });
    const ready = await (await call(own)).json(); assert.equal(ready.baseline.courses.length, 1);
    // Catalogue eligibility can change without changing the review fingerprint.
    await Course.collection.updateOne({ _id: course }, { $set: { prerequisites: ['MISSING 101'] } });
    assert.equal((await (await call(own)).json()).baseline.courses.length, 0);
    await Course.collection.updateOne({ _id: course }, { $set: { prerequisites: [] } });
    const beforeRoleChange = await snapshot();
    await User.collection.updateOne({ _id: advisor }, { $set: { role: 'teaching_assistant' } });
    assert.equal((await (await call(own)).json()).baseline.courses.length, 0);
    await User.collection.updateOne({ _id: advisor }, { $set: { role: 'advisor' } });
    assert.equal(await snapshot(), beforeRoleChange);
    await ScheduleDraft.collection.updateOne({ _id: draftId }, { $set: { 'courses.0.lecture.meetings.0.room': 'Changed' } });
    assert.equal((await (await call(own)).json()).baseline.courses.length, 0);
    // Normal-student baselines require a published source template and valid meetings.
    const template = oid();
    await StandardScheduleTemplate.collection.insertOne({ _id: template, isPublished: true });
    await User.collection.updateOne({ _id: normal }, { $set: { 'studentProfile.processedSchedule': {
      ...draft, templateId: template, processedAt: now,
    } } });
    assert.equal((await (await call(normal)).json()).baseline.courses.length, 1);
    await StandardScheduleTemplate.collection.updateOne({ _id: template }, { $set: { isPublished: false } });
    assert.equal((await (await call(normal)).json()).baseline.courses.length, 0);
    // No future terms is a valid empty response, not an assumed timetable.
    await Term.collection.updateMany({ _id: { $in: [term, future] } }, { $set: { termEnd: new Date('2025-02-01') } });
    const noTerms = await (await call(own)).json(); assert.equal(noTerms.term, null); assert.deepEqual(noTerms.terms, []);
    assert.deepEqual(noTerms.offerings, []); assert.equal(noTerms.baseline.courses.length, 0);
    await AdvisorMembership.collection.updateOne({ advisor }, { $set: { status: 'removed' } });
    assert.equal((await call(advisor, '/students')).status, 403);
  } finally { if (server) await new Promise((resolve) => server.close(resolve)); await dropTestDatabase(database); }
});

test('available terms respect Cairo midnight, including daylight saving', async () => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`; await connectToTestDatabase(database);
  try {
    const student = new mongoose.Types.ObjectId(), term = new mongoose.Types.ObjectId();
    await User.collection.insertOne({ _id: student, email: 'sandbox.midnight@student.guc.edu.eg', role: 'normal_student', isActive: true, studentProfile: { major: 'CSEN', currentSemester: '5' } });
    await Term.collection.insertOne({ _id: term, name: 'Cairo term', season: 'Summer', year: 2026, termStart: new Date('2026-07-01'), termEnd: new Date('2026-07-10') });
    const actor = { id: student, role: 'normal_student' };
    assert.equal((await getSandboxContext(actor, student, undefined, new Date('2026-07-10T20:59:59Z'))).terms.length, 1);
    assert.equal((await getSandboxContext(actor, student, undefined, new Date('2026-07-10T21:00:00Z'))).terms.length, 0);
  } finally { await dropTestDatabase(database); }
});
