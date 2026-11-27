import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import mongoose from 'mongoose';
import { connectToTestDatabase } from './mongoTestDatabase.js';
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

test('requirement 63: staff select mandatory courses within the allowance before other courses', async () => {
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
    const student = await makeUser('Selection Student', 'advising_student', { studentProfile: {
      studentId: '64-86301', major: 'CSEN', currentSemester: 'Semester 3',
    } });
    const noDraftStudent = await makeUser('No Draft Student', 'advising_student');
    const advisor = await makeUser('Selection Advisor', 'advisor');
    const otherAdvisor = await makeUser('Other Selection Advisor', 'advisor');
    const coordinator = await makeUser('Selection Coordinator', 'coordinator');
    const administrator = await makeUser('Selection Administrator', 'administrator');
    const normalStudent = await makeUser('Selection Normal', 'normal_student');
    const inactiveAdvisor = await makeUser('Selection Removed Advisor', 'advisor');
    student.studentProfile.assignedAdvisor = advisor._id;
    await student.save();
    await AdvisorMembership.create([
      { advisor: advisor._id, status: 'active' },
      { advisor: otherAdvisor._id, status: 'active' },
      { advisor: inactiveAdvisor._id, status: 'removed' },
    ]);

    const term = await Term.create({
      name: 'Winter 2098', season: 'Winter', year: 2098,
      termStart: new Date('2098-10-01'), termEnd: new Date('2099-01-31'),
      teachingStart: new Date('2098-10-01'), teachingEnd: new Date('2099-01-20'),
      advisingDeadline: new Date('2098-09-20'), swapDeadline: new Date('2098-11-01'),
    });
    const course = (code, creditHours = 12) => Course.create({
      code, name: `${code} Course`, creditHours, type: 'core', faculty: 'CSEN',
      recommendedSemester: 2, offeringSeasons: ['Winter'],
    });
    const [gpaCourse, first, second, third, unavailableCourse, unmetPrerequisite, retired] = await Promise.all([
      course('GPA 100', 2), course('MAND 101'), course('MAND 102'), course('MAND 103'), course('MAND 104'),
      course('MAND 105', 12).then((item) => Course.findByIdAndUpdate(item._id, { prerequisites: ['PRE 100'] }, { new: true })),
      course('MAND 106', 6),
    ]);
    const offering = (source) => CourseOffering.create({
      course: source._id, term: term._id, isPublished: true,
      eligibleMajors: ['CSEN'], eligibleSemesters: [3], lectureSlots: source.creditHours / 2,
      groups: [{
        type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00',
        room: 'H1', maxCapacity: 30, assignedCount: 0,
      }],
    });
    await Promise.all([offering(first), offering(second), offering(third)]);
    await AcademicRecord.create([
      { student: student._id, course: gpaCourse._id, courseCode: gpaCourse.code, courseName: gpaCourse.name,
        creditHours: gpaCourse.creditHours, status: 'completed', grade: 3.0, termName: 'Winter 2097' },
      ...[first, second, third, unavailableCourse, unmetPrerequisite, retired].map((source) => ({
        student: student._id, course: source._id, courseCode: source.code, courseName: source.name,
        creditHours: source.creditHours, status: 'completed', grade: 4.3, termName: 'Winter 2097',
      })),
    ]);
    await Course.deleteOne({ _id: retired._id });
    const draft = await ScheduleDraft.create({ student: student._id, term: term._id, courses: [{
      course: retired._id, courseCode: retired.code, courseName: retired.name, creditHours: retired.creditHours,
    }], requiredCourses: [] });

    const app = express();
    app.use(express.json());
    app.use((request, _response, next) => {
      request.session = { userId: request.headers['x-user'] };
      next();
    });
    app.use('/api/student-schedule', studentScheduleRoutes);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api/student-schedule`;
    async function call(actor, path, method = 'GET', body) {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { ...(actor ? { 'x-user': String(actor._id) } : {}), 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, body: await response.json() };
    }
    const path = `/students/${student._id}/mandatory-courses`;

    const initial = await call(coordinator, path);
    assert.equal(initial.status, 200);
    assert.equal(initial.body.creditHourAllowance.allowedHours, 26);
    assert.deepEqual(initial.body.candidates.map((candidate) => [candidate.courseCode, candidate.available]), [
      ['MAND 101', true], ['MAND 102', true], ['MAND 103', true], ['MAND 104', false],
      ['MAND 105', false], ['MAND 106', false],
    ]);
    assert.equal(initial.body.candidates[3].availabilityReason, 'No published offering matches this term, major and semester.');
    assert.equal(initial.body.candidates[4].prerequisites.some((item) => item.code === 'PRE 100' && !item.passed), true);
    assert.equal(initial.body.candidates[5].availabilityReason, 'The course is no longer in the catalogue.');
    assert.equal(initial.body.selectedCreditHours, 6);
    assert.equal(initial.body.otherDraftCreditHours, 0);
    assert.deepEqual(initial.body.selectedCourseIds, [String(retired._id)]);
    // Offered mandatory courses missing from the draft block it; ones that cannot be taken this
    // term (no offering, unmet prerequisite) are carried over as non-blocking notes.
    const initialAssessment = await assessDraft(draft.toObject());
    for (const code of ['MAND 101', 'MAND 102', 'MAND 103']) {
      assert.equal(initialAssessment.issues.includes(`Mandatory course ${code} is offered this term but is not in the draft.`), true);
    }
    assert.equal(initialAssessment.issues.some((issue) => issue.includes('MAND 104') || issue.includes('MAND 105')), false);
    const carried = new Map(initialAssessment.deferredMandatory.map((course) => [course.courseCode, course.reason]));
    assert.match(carried.get('MAND 104'), /no published Winter 2098 offering/);
    assert.match(carried.get('MAND 105'), /prerequisite is not passed yet \(PRE 100\)/);

    for (const actor of [advisor, coordinator, otherAdvisor]) assert.equal((await call(actor, path)).status, 200);
    const unassignedSelection = (await call(otherAdvisor, path)).body;
    for (const field of ['creditHourAllowance', 'selectedCreditHours', 'otherDraftCreditHours', 'otherExtraHours', 'totalCreditHours', 'remainingCreditHours']) {
      assert.equal(field in unassignedSelection, true);
    }
    assert.equal('approvedExtraHours' in unassignedSelection.candidates[0], true);
    for (const [actor, expected] of [
      [null, 401], [administrator, 403], [normalStudent, 403], [student, 403], [inactiveAdvisor, 403],
    ]) assert.equal((await call(actor, path)).status, expected);
    assert.equal((await call(coordinator, `/students/${noDraftStudent._id}/mandatory-courses`)).status, 404);
    assert.equal((await call(coordinator, `/students/${new mongoose.Types.ObjectId()}/mandatory-courses`)).status, 404);

    const selectedIds = initial.body.candidates.slice(0, 2).map((candidate) => candidate.courseId);
    const tooMany = await call(coordinator, path, 'PUT', {
      revision: initial.body.draft.revision,
      courseIds: initial.body.candidates.slice(0, 3).map((candidate) => candidate.courseId),
    });
    assert.equal(tooMany.status, 400);
    assert.match(tooMany.body.error, /exceed the available credit-hour allowance/);

    const unavailableSelection = await call(coordinator, path, 'PUT', {
      revision: initial.body.draft.revision,
      courseIds: [initial.body.candidates[3].courseId],
    });
    assert.equal(unavailableSelection.status, 400);
    assert.match(unavailableSelection.body.error, /not available in this draft term/);

    const saved = await call(advisor, path, 'PUT', { revision: initial.body.draft.revision, courseIds: selectedIds });
    assert.equal(saved.status, 200);
    const updatedDraft = await ScheduleDraft.findById(draft._id).lean();
    assert.equal(updatedDraft.mandatoryCourseSelectionCompleted, true);
    assert.deepEqual(updatedDraft.requiredCourses.map(String), selectedIds);
    assert.deepEqual(updatedDraft.courses.map((course) => course.courseCode), ['MAND 101', 'MAND 102']);
    assert.equal(updatedDraft.courses[0].requiredSlotTypes.includes('lecture'), true);

    await CourseOffering.updateOne({ course: second._id, term: term._id }, { $set: { 'groups.0.assignedCount': 1 } });
    await ScheduleDraft.updateOne({ _id: draft._id }, { $set: {
      'courses.1.lecture': { groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'H1' },
    } });
    const selection = await call(coordinator, path);
    assert.deepEqual(selection.body.selectedCourseIds, selectedIds);
    assert.equal(selection.body.selectedCreditHours, 24);
    assert.equal(selection.body.remainingCreditHours, 2);
    const assessment = await assessDraft(updatedDraft);
    assert.equal(assessment.issues.some((issue) => issue.includes('Required mandatory course')), false);

    const stale = await call(coordinator, path, 'PUT', { revision: initial.body.draft.revision, courseIds: selectedIds });
    assert.equal(stale.status, 409);

    const deselected = await call(coordinator, path, 'PUT', {
      revision: selection.body.draft.revision,
      courseIds: [selectedIds[0]],
    });
    assert.equal(deselected.status, 200);
    const finalDraft = await ScheduleDraft.findById(draft._id).lean();
    assert.deepEqual(finalDraft.requiredCourses.map(String), [selectedIds[0]]);
    assert.deepEqual(finalDraft.courses.map((course) => course.courseCode), ['MAND 101']);
    assert.equal((await CourseOffering.findOne({ course: second._id, term: term._id })).groups[0].assignedCount, 0);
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
