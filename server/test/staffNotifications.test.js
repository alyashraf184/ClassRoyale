import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import { connectToTestDatabase } from './mongoTestDatabase.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import Notification from '../src/models/Notification.js';
import ScheduleDraft from '../src/models/ScheduleDraft.js';
import Term from '../src/models/Term.js';
import User from '../src/models/User.js';
import { notifyCoordinators, notifyReversalNeeded } from '../src/services/coordinatorNotificationService.js';
import { scanAdvisingDeadlineReminders } from '../src/services/advisingDeadlineReminderService.js';

// Requirements 120 and 121: Coordinator notifications and deadline reminders.
test('requirements 120-121: coordinator notifications, reversal alerts and per-term reminders', async (t) => {
  const database = `bt_${randomUUID().replaceAll('-', '')}`;
  try {
    await connectToTestDatabase(database);
    await Promise.all([ExtraHoursRequest.init(), Notification.init(), ScheduleDraft.init(), Term.init(), User.init()]);
    const user = (name, role, extra = {}) => User.create({ fullName: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@guc.edu.eg`,
      passwordHash: 'x', role, isActive: true, ...extra });
    const [coordinatorA, coordinatorB] = await Promise.all([user('Coord A', 'coordinator'), user('Coord B', 'coordinator')]);
    await user('Coord Inactive', 'coordinator', { isActive: false });
    const advisor = await user('Notify Advisor', 'advisor');
    const student = await User.create({ fullName: 'Notify Student', email: 'notify.student@student.guc.edu.eg', passwordHash: 'x',
      role: 'advising_student', isActive: true, studentProfile: { studentId: '64-83001', major: 'CSEN', currentSemester: 'Semester 9', assignedAdvisor: advisor._id } });

    await t.test('every active Coordinator is notified once, however often the event repeats', async () => {
      assert.equal(await notifyCoordinators({ eventKey: 'test-event:1', title: 'Something to decide', message: 'A request awaits.' }), 2);
      await notifyCoordinators({ eventKey: 'test-event:1', title: 'Something to decide', message: 'A request awaits.' });
      const rows = await Notification.find({ eventKey: /^test-event:1:/ }).lean();
      assert.deepEqual(rows.map((row) => String(row.userId)).sort(), [String(coordinatorA._id), String(coordinatorB._id)].sort());
    });

    await t.test('removing a course covered by paid or deferred extra hours asks Coordinators for a reversal', async () => {
      const paidCourse = new mongoose.Types.ObjectId();
      const pendingCourse = new mongoose.Types.ObjectId();
      const base = { student: student._id, advisor: advisor._id, term: new mongoose.Types.ObjectId(), totalCreditHours: 4, totalCostMinor: 320000 };
      await ExtraHoursRequest.create([
        { ...base, status: 'Paid', settlementOption: 'Wallet', courses: [{ course: paidCourse, courseCode: 'EXT 404', courseName: 'Paid', creditHours: 4, isRepeat: false, costMinor: 320000 }] },
        { ...base, status: 'Pending', courses: [{ course: pendingCourse, courseCode: 'EXT 405', courseName: 'Pending', creditHours: 4, isRepeat: false, costMinor: 320000 }] },
      ]);
      assert.equal(await notifyReversalNeeded(student._id, [pendingCourse]), 0);
      assert.equal(await notifyReversalNeeded(student._id, [paidCourse]), 2);
      const alert = await Notification.findOne({ userId: coordinatorA._id, title: 'Extra-hours charge may need reversal' }).lean();
      assert.match(alert.message, /EXT 404 for Notify Student \(64-83001\).*refund to the wallet/);
    });

    await t.test('each term deadline gets its own 7-day reminder', async () => {
      const term = (name, deadline) => Term.create({ name, season: 'Winter', year: Number(name.slice(-4)),
        termStart: new Date(deadline), termEnd: new Date(Date.parse(deadline) + 90 * 86400000), teachingStart: new Date(deadline),
        teachingEnd: new Date(Date.parse(deadline) + 80 * 86400000), advisingDeadline: new Date(deadline), swapDeadline: new Date(deadline) });
      const first = await term('Winter 2096', '2096-10-10');
      const second = await term('Winter 2097', '2097-10-10');
      const draft = await ScheduleDraft.create({ student: student._id, term: first._id, courses: [], requiredCourses: [] });
      await scanAdvisingDeadlineReminders({ now: new Date('2096-10-03T09:00:00Z') });
      await ScheduleDraft.updateOne({ _id: draft._id }, { term: second._id });
      await scanAdvisingDeadlineReminders({ now: new Date('2097-10-03T09:00:00Z') });
      const reminders = await Notification.find({ userId: advisor._id, eventKey: /^advising-deadline:/ }).lean();
      assert.equal(reminders.length, 2);
      assert.deepEqual(reminders.map((row) => row.eventKey.split(':')[1]).sort(), ['2096-10-10', '2097-10-10']);
    });
  } finally {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
  }
});
