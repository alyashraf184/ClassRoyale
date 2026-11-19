import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import session from 'express-session';
import test from 'node:test';
import { connectToTestDatabase, dropTestDatabase } from './mongoTestDatabase.js';
import Course from '../src/models/Course.js';
import CourseOffering from '../src/models/CourseOffering.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import StandardScheduleTemplate from '../src/models/StandardScheduleTemplate.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import courseOfferingRoutes from '../src/routes/courseOfferingRoutes.js';

test('administrators can publish offerings and unpublish only when no active schedule depends on them', async () => {
  const databaseName = `bt_${randomUUID().replaceAll('-', '')}`;
  let server;
  try {
    await connectToTestDatabase(databaseName);
    await Promise.all([
      Course.init(), CourseOffering.init(), ScheduleDraft.init(), StandardScheduleTemplate.init(), Term.init(), User.init(),
    ]);
    const administrator = await User.create({
      fullName: 'Administrator', email: 'admin@guc.edu.eg', passwordHash: 'test', role: 'administrator',
    });
    const normalStudent = await User.create({
      fullName: 'Student', email: 'student@student.guc.edu.eg', passwordHash: 'test', role: 'normal_student',
    });
    const term = await Term.create({
      name: 'Winter 2098', season: 'Winter', year: 2098,
      termStart: new Date('2098-10-01'), termEnd: new Date('2099-01-31'),
      teachingStart: new Date('2098-10-01'), teachingEnd: new Date('2099-01-01'),
      advisingDeadline: new Date('2098-10-20'), swapDeadline: new Date('2098-10-20'),
    });
    const courses = await Course.create([
      ...['SAFE', 'ASSIGNED', 'PROCESSED', 'TEMPLATE', 'DRAFT'].map((code, index) => ({
        code: `TEST ${code}`,
        name: `${code} course`,
        creditHours: 2,
        type: 'core',
        faculty: 'CSEN',
        recommendedSemester: index + 1,
        offeringSeasons: ['Winter'],
      })),
    ]);
    const offeringFor = (course, options = {}) => CourseOffering.create({
      course: course._id,
      term: term._id,
      lectureSlots: 1,
      isPublished: true,
      groups: options.assigned ? [{
        type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:00', endTime: '10:00',
        room: 'H1', maxCapacity: 30, assignedCount: 1,
      }] : [],
    });
    const [safeOffering, assignedOffering, processedOffering, templateOffering, draftOffering] = await Promise.all([
      offeringFor(courses[0]),
      offeringFor(courses[1], { assigned: true }),
      offeringFor(courses[2]),
      offeringFor(courses[3]),
      offeringFor(courses[4]),
    ]);
    normalStudent.studentProfile.processedSchedule = {
      processedAt: new Date(),
      term: term._id,
      courses: [{
        course: courses[2]._id,
        courseCode: courses[2].code,
        courseName: courses[2].name,
        creditHours: courses[2].creditHours,
      }],
    };
    await normalStudent.save();
    await StandardScheduleTemplate.create({
      term: term._id, major: 'CSEN', semester: 4, studyGroup: 'A', isPublished: true,
      courses: [{ courseOffering: templateOffering._id, lectureGroup: 'L1' }],
    });
    await ScheduleDraft.create({
      student: normalStudent._id,
      term: term._id,
      courses: [{ course: courses[4]._id, courseCode: courses[4].code, courseName: courses[4].name, creditHours: 2 }],
    });

    const app = express();
    app.use(express.json());
    app.use(session({ secret: randomUUID(), resave: false, saveUninitialized: false }));
    app.post('/test-session/:id', (req, res) => { req.session.userId = req.params.id; res.sendStatus(204); });
    app.use('/api/course-offerings', courseOfferingRoutes);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const sessionResponse = await fetch(`${base}/test-session/${administrator._id}`, { method: 'POST' });
    const cookie = sessionResponse.headers.get('set-cookie').split(';')[0];
    async function toggle(id, isPublished, headers = { Cookie: cookie }) {
      const response = await fetch(`${base}/api/course-offerings/${id}/publish`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPublished }),
      });
      return { status: response.status, body: await response.json() };
    }

    const unpublished = await toggle(safeOffering._id, false);
    assert.equal(unpublished.status, 200);
    assert.equal(unpublished.body.offering.isPublished, false);
    const published = await toggle(safeOffering._id, true);
    assert.equal(published.status, 200);
    assert.equal(published.body.offering.isPublished, true);

    for (const offering of [assignedOffering, processedOffering, templateOffering, draftOffering]) {
      const result = await toggle(offering._id, false);
      assert.equal(result.status, 409);
      assert.match(result.body.error, /active or processed schedule/);
      assert.equal((await CourseOffering.findById(offering._id)).isPublished, true);
    }

    assert.equal((await toggle(safeOffering._id, 'false')).status, 400);
    const unauthenticated = await toggle(safeOffering._id, false, {});
    assert.equal(unauthenticated.status, 401);
    const studentSession = await fetch(`${base}/test-session/${normalStudent._id}`, { method: 'POST' });
    const studentCookie = studentSession.headers.get('set-cookie').split(';')[0];
    assert.equal((await toggle(safeOffering._id, false, { Cookie: studentCookie })).status, 403);
  } finally {
    if (server) {
      server.close();
      await once(server, 'close');
    }
    await dropTestDatabase(databaseName);
  }
});
