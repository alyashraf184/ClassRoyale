import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import mongoose from 'mongoose';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import Course from '../src/models/Course.js';
import CourseOffering from '../src/models/CourseOffering.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import SchedulingPreference from '../src/models/SchedulingPreference.js';
import StandardScheduleTemplate from '../src/models/StandardScheduleTemplate.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import courseRoutes from '../src/routes/courseRoutes.js';
import courseOfferingRoutes from '../src/routes/courseOfferingRoutes.js';

test('deleting a course removes it from offerings and student schedules but preserves history', async () => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([
      AcademicRecord.init(), Course.init(), CourseOffering.init(), ScheduleDraft.init(),
      SchedulingPreference.init(), StandardScheduleTemplate.init(), Term.init(), User.init(),
    ]);

    const [administrator, student] = await User.create([
      { fullName: 'Administrator', email: 'admin@guc.edu.eg', passwordHash: 'test', role: 'administrator' },
      {
        fullName: 'Student',
        email: 'student@student.guc.edu.eg',
        passwordHash: 'test',
        role: 'normal_student',
        studentProfile: { major: 'CSEN', scheduleStatus: 'Schedule Assigned' },
      },
    ]);
    const [deletedCourse, retainedCourse, removedOfferingCourse, dependentCourse] = await Course.create([
      { code: 'TEST 101', name: 'Deleted Course', creditHours: 2, type: 'core', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'] },
      { code: 'TEST 102', name: 'Retained Course', creditHours: 2, type: 'core', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'] },
      { code: 'TEST 103', name: 'Removed Offering Course', creditHours: 2, type: 'core', faculty: 'CSEN', recommendedSemester: 1, offeringSeasons: ['Winter'] },
      { code: 'TEST 201', name: 'Dependent Course', creditHours: 4, type: 'core', faculty: 'CSEN', recommendedSemester: 2, offeringSeasons: ['Winter'], prerequisites: ['TEST 101'] },
    ]);
    const term = await Term.create({
      name: 'Winter 2098', season: 'Winter', year: 2098,
      termStart: new Date('2098-10-01'), termEnd: new Date('2099-01-31'),
      teachingStart: new Date('2098-10-01'), teachingEnd: new Date('2099-01-01'),
      advisingDeadline: new Date('2098-10-20'), swapDeadline: new Date('2098-10-20'),
    });
    const [deletedOffering, retainedOffering, removedOffering] = await CourseOffering.create([
      {
        course: deletedCourse._id, term: term._id, lectureSlots: 1,
        instructors: ['ta@guc.edu.eg'], eligibleMajors: ['CSEN'], eligibleSemesters: [1],
        groups: [{
          type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00',
          room: 'H1', maxCapacity: 30, assignedCount: 1,
        }],
      },
      { course: retainedCourse._id, term: term._id, lectureSlots: 1, instructors: ['ta@guc.edu.eg'], eligibleMajors: ['CSEN'], eligibleSemesters: [1] },
      {
        course: removedOfferingCourse._id, term: term._id, lectureSlots: 1,
        instructors: ['ta@guc.edu.eg'], eligibleMajors: ['CSEN'], eligibleSemesters: [1],
        groups: [{
          type: 'Lecture', groupNumber: 'L2', day: 'Monday', startTime: '08:00', endTime: '10:00',
          room: 'H2', maxCapacity: 30, assignedCount: 1,
        }],
      },
    ]);
    const template = await StandardScheduleTemplate.create({
      term: term._id, major: 'CSEN', semester: 1, studyGroup: 'A', isPublished: true,
      courses: [
        { courseOffering: deletedOffering._id, lectureGroup: 'L1' },
        { courseOffering: retainedOffering._id },
        { courseOffering: removedOffering._id, lectureGroup: 'L2' },
      ],
    });
    const courseSnapshot = (course, lecture = null) => ({
      course: course._id, courseCode: course.code, courseName: course.name, creditHours: course.creditHours,
      lecture, tutorial: null, lab: null,
    });
    student.studentProfile.standardScheduleGroup = template._id;
    student.studentProfile.processedSchedule = {
      processedAt: new Date(), templateId: template._id, term: term._id, groupNumber: 'A',
      courses: [
        courseSnapshot(deletedCourse, { groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'H1' }),
        courseSnapshot(retainedCourse),
        courseSnapshot(removedOfferingCourse, { groupNumber: 'L2', day: 'Monday', startTime: '08:00', endTime: '10:00', room: 'H2' }),
      ],
    };
    await student.save();
    const draft = await ScheduleDraft.create({
      student: student._id, term: term._id,
      courses: [courseSnapshot(deletedCourse), courseSnapshot(retainedCourse), courseSnapshot(removedOfferingCourse)],
      requiredCourses: [deletedCourse._id, retainedCourse._id, removedOfferingCourse._id],
    });
    const preference = await SchedulingPreference.create({
      student: student._id, term: term._id,
      items: [{ type: 'preferred_group', rank: 1, courseOffering: removedOffering._id, groupType: 'Lecture', groupNumber: 'L2' }],
    });
    const history = await AcademicRecord.create({
      student: student._id, course: deletedCourse._id, courseCode: deletedCourse.code,
      courseName: deletedCourse.name, creditHours: deletedCourse.creditHours,
      status: 'completed', grade: 2, termName: 'Winter 2098',
    });

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (req, res) => { req.session.userId = req.params.id; res.sendStatus(204); });
    app.use('/api/courses', courseRoutes);
    app.use('/api/course-offerings', courseOfferingRoutes);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');

    const base = `http://127.0.0.1:${server.address().port}`;
    const sessionResponse = await fetch(`${base}/test-session/${administrator._id}`, { method: 'POST' });
    const cookie = sessionResponse.headers.get('set-cookie').split(';')[0];
    // Requirement 26: an offering with assigned students can't be deleted.
    const blockedResponse = await fetch(`${base}/api/course-offerings/${removedOffering._id}`, {
      method: 'DELETE', headers: { Cookie: cookie },
    });
    assert.equal(blockedResponse.status, 409);
    assert.match((await blockedResponse.json()).error, /can't be deleted while students are assigned/);
    assert.ok(await CourseOffering.exists({ _id: removedOffering._id }));

    // Once the students are moved off it, deleting it also clears templates, required courses and preferences.
    await CourseOffering.updateOne({ _id: removedOffering._id }, { $set: { 'groups.$[].assignedCount': 0 } });
    await User.updateOne({ _id: student._id }, { $pull: { 'studentProfile.processedSchedule.courses': { courseCode: removedOfferingCourse.code } } });
    await ScheduleDraft.updateOne({ _id: draft._id }, { $pull: { courses: { courseCode: removedOfferingCourse.code } } });
    const offeringResponse = await fetch(`${base}/api/course-offerings/${removedOffering._id}`, {
      method: 'DELETE', headers: { Cookie: cookie },
    });
    assert.equal(offeringResponse.status, 200);
    assert.equal(await CourseOffering.exists({ _id: removedOffering._id }), null);
    assert.deepEqual(
      (await StandardScheduleTemplate.findById(template._id)).courses.map((entry) => String(entry.courseOffering)),
      [String(deletedOffering._id), String(retainedOffering._id)],
    );
    const studentAfterOfferingDelete = await User.findById(student._id);
    assert.deepEqual(
      studentAfterOfferingDelete.studentProfile.processedSchedule.courses.map((entry) => entry.courseCode),
      [deletedCourse.code, retainedCourse.code],
    );
    const draftAfterOfferingDelete = await ScheduleDraft.findById(draft._id);
    assert.deepEqual(draftAfterOfferingDelete.courses.map((entry) => entry.courseCode), [deletedCourse.code, retainedCourse.code]);
    assert.deepEqual(draftAfterOfferingDelete.requiredCourses.map(String), [String(deletedCourse._id), String(retainedCourse._id)]);
    assert.deepEqual((await SchedulingPreference.findById(preference._id)).items, []);

    const response = await fetch(`${base}/api/courses/${deletedCourse._id}`, {
      method: 'DELETE', headers: { Cookie: cookie },
    });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).deleted.code, deletedCourse.code);

    assert.equal(await Course.exists({ _id: deletedCourse._id }), null);
    assert.equal(await CourseOffering.exists({ _id: deletedOffering._id }), null);
    assert.ok(await CourseOffering.exists({ _id: retainedOffering._id }));
    assert.ok(await Course.exists({ _id: removedOfferingCourse._id }));
    assert.deepEqual((await Course.findById(dependentCourse._id)).prerequisites, []);
    assert.deepEqual((await StandardScheduleTemplate.findById(template._id)).courses.map((entry) => String(entry.courseOffering)), [String(retainedOffering._id)]);
    const updatedStudent = await User.findById(student._id);
    assert.deepEqual(updatedStudent.studentProfile.processedSchedule.courses.map((entry) => entry.courseCode), [retainedCourse.code]);
    assert.equal(String(updatedStudent.studentProfile.standardScheduleGroup), String(template._id));
    const updatedDraft = await ScheduleDraft.findById(draft._id);
    assert.deepEqual(updatedDraft.courses.map((entry) => entry.courseCode), [retainedCourse.code]);
    assert.deepEqual(updatedDraft.requiredCourses.map(String), [String(retainedCourse._id)]);
    assert.ok(await AcademicRecord.exists({ _id: history._id, courseCode: deletedCourse.code }));
  } finally {
    if (server) {
      server.close();
      await once(server, 'close');
    }
    await dropTestDatabase(databaseName);
  }
});
