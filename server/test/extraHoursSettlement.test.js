import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import { connectToTestDatabase } from './mongoTestDatabase.js';
import Course from '../src/models/Course.js';
import CourseOffering from '../src/models/CourseOffering.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { courseApprovals } from '../src/services/draftCreditHours.js';
import { applySettledCourses, nextInstallmentFor } from '../src/services/extraHoursSettlement.js';

// Requirements 91-92: approved extra hours apply only once settled (paid or deferred); settling
// adds the courses to the open draft; a deferral is linked to the next installment.
test('requirements 91-92: settled extra hours apply their hours and courses', async (t) => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`;
  try {
    await connectToTestDatabase(database);
    await Promise.all([Course.init(), CourseOffering.init(), ExtraHoursRequest.init(), ScheduleDraft.init(), Term.init(), User.init()]);
    const term = (name, season, year, start) => Term.create({ name, season, year, termStart: new Date(start),
      termEnd: new Date(Date.parse(start) + 100 * 86400000), teachingStart: new Date(start), teachingEnd: new Date(Date.parse(start) + 90 * 86400000),
      advisingDeadline: new Date(start), swapDeadline: new Date(start) });
    const winter = await term('Winter 2098', 'Winter', 2098, '2098-10-01');
    const spring = await term('Spring 2099', 'Spring', 2099, '2099-02-10');
    const student = await User.create({ fullName: 'Settle Student', email: 'settle.student@student.guc.edu.eg', passwordHash: 'x',
      role: 'advising_student', isActive: true, studentProfile: { studentId: '64-84001', major: 'CSEN', currentSemester: 'Semester 9' } });
    const advisor = await User.create({ fullName: 'Settle Advisor', email: 'settle.advisor@guc.edu.eg', passwordHash: 'x', role: 'advisor', isActive: true });
    const course = (code) => Course.create({ code, name: `${code} Course`, creditHours: 4, type: 'core', faculty: 'CSEN', recommendedSemester: 9, offeringSeasons: ['Winter'] });
    const [offered, inDraft, unoffered] = await Promise.all([course('SET 901'), course('SET 902'), course('SET 903')]);
    for (const source of [offered, inDraft]) {
      await CourseOffering.create({ course: source._id, term: winter._id, isPublished: true, eligibleMajors: ['CSEN'], eligibleSemesters: [9],
        lectureSlots: 1, tutorialSlots: 1,
        groups: [{ type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'H1', maxCapacity: 30, assignedCount: 0 },
          { type: 'Tutorial', groupNumber: 'T1', day: 'Monday', startTime: '08:00', endTime: '10:00', room: 'C1', maxCapacity: 30, assignedCount: 0 }] });
    }
    const draft = await ScheduleDraft.create({ student: student._id, term: winter._id, requiredCourses: [],
      courses: [{ course: inDraft._id, courseCode: inDraft.code, courseName: inDraft.name, creditHours: 4 }] });
    const row = (source) => ({ course: source._id, courseCode: source.code, courseName: source.name, creditHours: 4, isRepeat: false, costMinor: 320000 });
    const request = (status, courses) => ExtraHoursRequest.create({ student: student._id, advisor: advisor._id, term: winter._id, status,
      courses: courses.map(row), totalCreditHours: courses.length * 4, totalCostMinor: courses.length * 320000 });
    const allowance = { canReceiveIncrease: true };

    await t.test('an approval awaiting the payment choice does not raise the allowance; a settled one does', async () => {
      const awaiting = await request('Awaiting Payment Choice', [offered]);
      assert.deepEqual(await courseApprovals(draft, allowance), {});
      await ExtraHoursRequest.updateOne({ _id: awaiting._id }, { status: 'Paid' });
      assert.deepEqual(await courseApprovals(draft, allowance), { [String(offered._id)]: 4 });
      await ExtraHoursRequest.deleteOne({ _id: awaiting._id });
    });

    await t.test('settling adds offered courses to the open draft, once, with their required slot types', async () => {
      const paid = await request('Paid', [offered, inDraft, unoffered]);
      const result = await applySettledCourses(paid);
      assert.deepEqual(result.applied, ['SET 901']);
      assert.deepEqual(result.skipped, ['SET 903']);
      const stored = await ScheduleDraft.findById(draft._id).lean();
      assert.deepEqual(stored.courses.map((item) => item.courseCode), ['SET 902', 'SET 901']);
      assert.deepEqual(stored.courses[1].requiredSlotTypes, ['lecture', 'tutorial']);
      assert.deepEqual((await applySettledCourses(paid)).applied, []);
      assert.equal((await ScheduleDraft.findById(draft._id).lean()).courses.length, 2);
    });

    await t.test('without an open draft nothing is added', async () => {
      await ScheduleDraft.updateOne({ _id: draft._id }, { finalizedAt: new Date() });
      const result = await applySettledCourses(await request('Deferred', [offered]));
      assert.equal(result.reason, 'no-open-draft');
      assert.deepEqual(result.applied, []);
    });

    await t.test('a deferral is linked to the installment of the next term', async () => {
      assert.deepEqual(await nextInstallmentFor(winter._id), { label: 'Spring 2099 first installment', term: spring._id, dueDate: spring.termStart });
      assert.deepEqual(await nextInstallmentFor(spring._id), { label: 'Next university installment', term: null, dueDate: null });
    });
  } finally {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
  }
});
