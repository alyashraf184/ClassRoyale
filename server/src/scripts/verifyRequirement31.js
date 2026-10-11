import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import express from 'express';
import { once } from 'node:events';
import { connectDatabase } from '../config/database.js';
import User from '../models/User.js';
import CourseOffering from '../models/CourseOffering.js';
import { meetingsOf, allCourseMeetings } from '../services/scheduleMeetings.js';
import { slotsOverlap, assertScheduleHasNoClashes } from '../services/timetableDistribution.js';
import { getWorkflowStateMap } from '../services/workflowStatus.js';
import '../models/Term.js';
import router from '../routes/studentScheduleRoutes.js';

async function main() {
  await connectDatabase(process.env.MONGODB_URI);
  let server;
  try {
    const students = await User.find({ email: { $regex: '^demo[.]req31[.]' } }).lean();
    const staff = await User.find({ email: { $in: ['test.advisor@guc.edu.eg', 'test.coordinator@guc.edu.eg', 'test.administrator@guc.edu.eg'] } }).lean();
    const normal = await User.findOne({ email: 'demo.normal.02@student.guc.edu.eg' }).lean();
    if (students.length !== 7 || staff.length !== 3 || !normal) throw new Error('Expected demo fixtures are missing.');
    const offerings = await CourseOffering.find().lean();
    const jobs = offerings.flatMap((o) => o.groups.flatMap((g) => meetingsOf(g).map((meeting) => ({ o, g, meeting }))));
    for (const o of offerings) for (const g of o.groups) if (meetingsOf(g).length !== o[`${g.type.toLowerCase()}Slots`]) throw new Error('Missing required weekly meeting.');
    const assigned = new Map();
    for (const student of await User.find({ 'studentProfile.processedSchedule.courses.0': { $exists: true } }).lean()) {
      const p = student.studentProfile.processedSchedule;
      for (const c of p.courses) for (const [type, label] of [['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']]) if (c[type]) {
        const key = `${p.term}|${c.course}|${label}|${c[type].groupNumber}`;
        assigned.set(key, (assigned.get(key) ?? 0) + 1);
      }
    }
    for (const o of offerings) for (const g of o.groups) if ((assigned.get(`${o.term}|${o.course}|${g.type}|${g.groupNumber}`) ?? 0) !== g.assignedCount) throw new Error('A group seat count does not match its student assignments.');
    for (let i = 0; i < jobs.length; i += 1) for (const b of jobs.slice(i + 1)) {
      const a = jobs[i];
      if (String(a.o.term) !== String(b.o.term) || !slotsOverlap(a.meeting, b.meeting)) continue;
      const cohort = a.g.groupNumber === b.g.groupNumber && a.o.eligibleMajors.some((m) => b.o.eligibleMajors.includes(m)) && a.o.eligibleSemesters.some((s) => b.o.eligibleSemesters.includes(s));
      if (cohort || a.meeting.room === b.meeting.room || a.o.instructors.some((email) => b.o.instructors.includes(email))) throw new Error('Saved weekly timetable has a resource clash.');
    }
    const workflows = await getWorkflowStateMap(students);
    const app = express();
    // Test-only session shim on an ephemeral loopback server; never mounted in the app.
    app.use((req, _res, next) => { req.session = { userId: req.headers['x-test-user'] }; next(); });
    app.use('/schedule', router);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/schedule`;
    let checks = 0;
    async function call(url, actor, expected, method = 'GET') {
      const response = await fetch(`${base}${url}`, { method, headers: actor ? { 'x-test-user': String(actor._id) } : {} });
      if (response.status !== expected) throw new Error(`${method} ${url}: expected ${expected}, got ${response.status}: ${await response.text()}`);
      checks += 1;
      return response;
    }
    for (const student of students) {
      const hidden = /[.](incomplete|unmarked|blocked|stale[.]review)@/.test(student.email);
      const response = await call('/me/current', student, hidden ? 404 : 200);
      if (response.ok) {
        const body = await response.json();
        for (const type of ['lecture', 'tutorial', 'lab']) {
          if (!body.schedule.courses.some((course) => course[type])) throw new Error(`Fixture ${student.fullName} has no ${type}.`);
        }
        assertScheduleHasNoClashes(body.schedule.courses);
        if (allCourseMeetings(body.schedule.courses).length !== 7) throw new Error('The demo schedule must display all seven weekly sessions.');
      }
      for (const actor of staff) {
        const staffBody = await (await call(`/students/${student._id}/current`, actor, 200)).json();
        if (staffBody.review && staffBody.review.canEdit !== (actor.role !== 'administrator')) throw new Error('Incorrect review action permission.');
        const expected = /[.]processed@/.test(student.email) ? 'Processed' : hidden ? 'Draft' : 'Ready for Student Review';
        if (workflows.get(String(student._id)).status !== expected) throw new Error('Directory/viewer status mismatch.');
      }
      await call(`/students/${normal._id}/current`, student, 403);
    }
    await call('/me/current', normal, 200);
    for (const email of ['normal.student@student.guc.edu.eg', 'demo.normal.01@student.guc.edu.eg', 'demo.normal.06@student.guc.edu.eg']) {
      const repaired = await User.findOne({ email }).lean();
      const body = await (await call('/me/current', repaired, 200)).json();
      if (!body.schedule.courses.length) throw new Error('An empty repaired schedule remains.');
      assertScheduleHasNoClashes(body.schedule.courses);
    }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) await call(`/students/${students[0]._id}/current`, staff[0], 404, method);
    await call('/me/current', null, 401);
    await call(`/students/${normal._id}/current`, staff.find((actor) => actor.role === 'advisor'), 403);
    console.log(JSON.stringify({ routeChecks: checks, studentFixtures: students.length, normalStudent: normal.fullName, offerings: offerings.length,
      groups: offerings.reduce((sum, o) => sum + o.groups.length, 0), weeklyMeetings: jobs.length, resourceClashes: 0, repairedNormalSchedules: 3, viewerReadOnly: true }));
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
