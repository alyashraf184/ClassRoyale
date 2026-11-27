import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import { connectToTestDatabase } from './mongoTestDatabase.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import CourseOffering from '../src/models/CourseOffering.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { createExtraHoursRequest, getExtraHoursOptions } from '../src/services/extraHoursService.js';

// Requirement 83, as agreed: nobody exceeds 34 hours in total; outside semesters 9-10 a student
// adds at most 3 extra hours per term (full course hours); semesters 9-10 may add up to 34.
test('requirement 83: extra-hours limits and the reason shown when nothing can be requested', async (t) => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`;
  try {
    await connectToTestDatabase(database);
    await Promise.all([AcademicRecord.init(), Course.init(), CourseOffering.init(), ExtraHoursRequest.init(),
      ScheduleDraft.init(), Term.init(), User.init()]);

    const term = await Term.create({ name: 'Winter 2098', season: 'Winter', year: 2098,
      termStart: new Date('2098-10-01'), termEnd: new Date('2099-01-31'), teachingStart: new Date('2098-10-01'),
      teachingEnd: new Date('2099-01-20'), advisingDeadline: new Date('2098-10-10'), swapDeadline: new Date('2098-10-20') });
    const advisor = await User.create({ fullName: 'Limit Advisor', email: 'limit.advisor@guc.edu.eg', passwordHash: 'x', role: 'advisor', isActive: true });

    // Courses open to CSEN semesters 3, 5 and 9; a 2-, 4-, 6- and 8-hour option plus a filler.
    const makeCourse = (code, creditHours) => Course.create({ code, name: `${code} Course`, creditHours, type: 'core',
      faculty: 'CSEN', recommendedSemester: 5, offeringSeasons: ['Winter'] });
    const [two, four, six, eight] = await Promise.all([makeCourse('EXT 102', 2), makeCourse('EXT 104', 4), makeCourse('EXT 106', 6), makeCourse('EXT 108', 8)]);
    const filler = await makeCourse('FILL 100', 2);
    for (const course of [two, four, six, eight]) {
      await CourseOffering.create({ course: course._id, term: term._id, isPublished: true, eligibleMajors: ['CSEN'],
        eligibleSemesters: [3, 5, 9], lectureSlots: course.creditHours / 2,
        groups: [{ type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'H1', maxCapacity: 30, assignedCount: 0 }] });
    }

    let count = 0;
    // A student in the given semester with a GPA (one graded record) and a draft of `hours` hours.
    async function student(semester, { grade = 2.0, hours = null } = {}) {
      count += 1;
      const user = await User.create({ fullName: `Limit Student ${count}`, email: `limit.${count}@student.guc.edu.eg`, passwordHash: 'x',
        role: 'advising_student', isActive: true, studentProfile: { studentId: `64-${81000 + count}`, major: 'CSEN', currentSemester: `Semester ${semester}` } });
      await AcademicRecord.create({ student: user._id, course: filler._id, courseCode: filler.code, courseName: filler.name,
        creditHours: 2, status: 'completed', grade, termName: 'Winter 2097' });
      if (hours !== null) {
        await ScheduleDraft.create({ student: user._id, term: term._id, requiredCourses: [],
          courses: [{ course: new mongoose.Types.ObjectId(), courseCode: `HELD ${count}`, courseName: 'Held hours', creditHours: hours }] });
      }
      return user;
    }
    const fits = (options) => options.courses.filter((course) => course.fits).map((course) => course.code);
    const ask = (user, courses) => createExtraHoursRequest(advisor._id, user._id, term._id, courses.map((course) => ({ courseId: course._id })));

    await t.test('outside the final year: at most 3 extra hours, counting full course hours', async () => {
      const user = await student(5, { hours: 29 }); // allowance 30, 1 hour left in it
      const options = await getExtraHoursOptions(user._id);
      assert.equal(options.blocked, null);
      assert.equal(options.availableHours, 3);
      assert.deepEqual(fits(options), ['EXT 102']);
      await assert.rejects(ask(user, [four]), /add 4 hours, but only 3 are available/);
      const request = await ask(user, [two]);
      assert.equal(request.totalCreditHours, 2);
      assert.equal(request.totalCostMinor, 2 * 80000);
      // Once approved, those 2 hours count: only 1 extra hour is left and no course is that short.
      await ExtraHoursRequest.updateOne({ _id: request._id }, { status: 'Approved' });
      const after = await getExtraHoursOptions(user._id);
      assert.equal(after.availableHours, 1);
      assert.equal(after.blocked.code, 'no_course_fits');
    });

    await t.test('outside the final year the 34-hour total still applies: 32 scheduled leaves 2', async () => {
      const user = await student(5, { hours: 32 }); // 2 short of 34
      const options = await getExtraHoursOptions(user._id);
      assert.equal(options.availableHours, 2);
      assert.deepEqual(fits(options), ['EXT 102']);
    });

    await t.test('semesters 9 and 10 may add up to the 34-hour maximum', async () => {
      const user = await student(9, { hours: 23 }); // allowance 24
      const options = await getExtraHoursOptions(user._id);
      assert.equal(options.availableHours, 11);
      assert.deepEqual(fits(options), ['EXT 102', 'EXT 104', 'EXT 106', 'EXT 108']);
      await assert.rejects(ask(user, [eight, four]), /add 12 hours, but only 11 are available/);
      const request = await ask(user, [six, four]);
      assert.equal(request.totalCreditHours, 10);
    });

    // Cases carried over from the former extraHours.test.js (which ran against the shared database).
    await t.test('pricing per hour: new courses EGP 800, repeated courses EGP 1,000', async () => {
      const user = await student(9, { hours: 22 }); // 2 hours left in the 24-hour allowance
      await AcademicRecord.create({ student: user._id, course: four._id, courseCode: four.code, courseName: four.name,
        creditHours: 4, status: 'completed', grade: 4.3, termName: 'Winter 2097' }); // failed, GPA stays off probation
      const request = await ask(user, [six, four]);
      const byCode = new Map(request.courses.map((course) => [course.courseCode, course]));
      assert.equal(byCode.get('EXT 106').isRepeat, false);
      assert.equal(byCode.get('EXT 106').costMinor, 6 * 80000);
      assert.equal(byCode.get('EXT 104').isRepeat, true);
      assert.equal(byCode.get('EXT 104').costMinor, 4 * 100000);
      assert.equal(request.totalCostMinor, 6 * 80000 + 4 * 100000);
    });

    await t.test('malformed and invalid requests are refused without creating anything', async () => {
      const user = await student(9, { hours: 20 });
      await assert.rejects(ask(user, [two, two]), /Select each course once/);
      await assert.rejects(createExtraHoursRequest(advisor._id, user._id, term._id, [{ courseId: new mongoose.Types.ObjectId() }]),
        /Only courses this student can add/);
      await assert.rejects(createExtraHoursRequest(advisor._id, user._id, term._id, []), /Select at least one course/);
      await assert.rejects(createExtraHoursRequest(advisor._id, user._id, 'not-an-id', [{ courseId: two._id }]), (error) => error.status === 400);
      await assert.rejects(createExtraHoursRequest(advisor._id, user._id, new mongoose.Types.ObjectId(), [{ courseId: two._id }]),
        /term of the open draft schedule/);
      await assert.rejects(getExtraHoursOptions('not-an-id'), (error) => error.status === 400);
      const inactive = await student(9, { hours: 20 });
      await User.updateOne({ _id: inactive._id }, { isActive: false });
      await assert.rejects(getExtraHoursOptions(inactive._id), (error) => error.status === 404);
      assert.equal(await ExtraHoursRequest.countDocuments({ student: { $in: [user._id, inactive._id] } }), 0);
    });

    await t.test('each blocking rule explains itself', async () => {
      const probation = await student(5, { grade: 3.8, hours: 20 });
      assert.equal((await getExtraHoursOptions(probation._id)).blocked.code, 'probation');
      const maxed = await student(3, { hours: 20 });
      assert.match((await getExtraHoursOptions(maxed._id)).blocked.message, /allowance is already 34 hours/);
      const noDraft = await student(5);
      assert.equal((await getExtraHoursOptions(noDraft._id)).blocked.code, 'no_draft');
      const processed = await student(5);
      await User.updateOne({ _id: processed._id }, { 'studentProfile.processedSchedule': { processedAt: new Date(), term: term._id, courses: [] } });
      assert.match((await getExtraHoursOptions(processed._id)).blocked.message, /Winter 2098 schedule is already processed/);
      const roomInAllowance = await student(5, { hours: 10 }); // every course fits the 20 hours left
      assert.equal((await getExtraHoursOptions(roomInAllowance._id)).blocked.code, 'within_allowance');
      const full = await student(9, { hours: 34 });
      assert.equal((await getExtraHoursOptions(full._id)).blocked.code, 'at_limit');
      const pending = await student(5, { hours: 29 });
      await ask(pending, [two]);
      assert.equal((await getExtraHoursOptions(pending._id)).blocked.code, 'pending_request');
      await assert.rejects(ask(pending, [two]), (error) => error.status === 409);
    });
  } finally {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
  }
});
