import ScheduleDraft from '../models/ScheduleDraft.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import { cairoDateOf } from './advisingDeadlineService.js';

export const ADVISING_REMINDER_DAYS = [7, 3, 1];

function dateOnly(value) {
  return new Date(`${value}T00:00:00.000Z`);
}

export function reminderDaysRemaining(deadline, now = new Date()) {
  const deadlineDate = dateOnly(new Date(deadline).toISOString().slice(0, 10));
  const today = dateOnly(cairoDateOf(now));
  return Math.round((deadlineDate - today) / 86400000);
}

// Requirement 121: one reminder per user, deadline date and day count, so every term's deadline
// gets its own 7-, 3- and 1-day reminders.
const reminderKey = (deadlineDay, daysRemaining, userId) => `advising-deadline:${deadlineDay}:${daysRemaining}:${userId}`;

async function createReminder(userId, schedules, daysRemaining, deadlineDay) {
  const eventKey = reminderKey(deadlineDay, daysRemaining, userId);
  const termNames = [...new Set(schedules.map(({ term }) => term.name))].sort();
  const scheduleCount = schedules.length;
  const termLabel = termNames.length === 1 ? termNames[0] : `${termNames.length} terms`;
  return Notification.findOneAndUpdate(
    { eventKey },
    {
      $setOnInsert: {
        userId,
        eventKey,
        title: `Advising deadline in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}`,
        message: `${scheduleCount} open advising schedule${scheduleCount === 1 ? '' : 's'} require${scheduleCount === 1 ? 's' : ''} attention before the deadline (${termLabel}).`,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
  ).lean();
}

export async function scanAdvisingDeadlineReminders({ now = new Date() } = {}) {
  const openDrafts = await ScheduleDraft.find({ finalizedAt: null })
    .populate('term', 'name advisingDeadline')
    .populate({
      path: 'student',
      select: 'fullName role isActive studentProfile.assignedAdvisor',
      populate: { path: 'studentProfile.assignedAdvisor', select: '_id role isActive' },
    })
    .lean();
  const coordinators = await User.find({ role: 'coordinator', isActive: true }).select('_id').lean();
  const reminderGroups = new Map();
  for (const draft of openDrafts) {
    const daysRemaining = draft.term?.advisingDeadline
      ? reminderDaysRemaining(draft.term.advisingDeadline, now)
      : null;
    if (
      !draft.term?.advisingDeadline
      || !ADVISING_REMINDER_DAYS.includes(daysRemaining)
      || draft.student?.role !== 'advising_student'
      || !draft.student.isActive
    ) continue;
    const recipients = new Set(coordinators.map((coordinator) => String(coordinator._id)));
    const advisor = draft.student.studentProfile?.assignedAdvisor;
    if (advisor?.isActive && advisor.role === 'advisor') recipients.add(String(advisor._id));
    const deadlineDay = new Date(draft.term.advisingDeadline).toISOString().slice(0, 10);
    for (const userId of recipients) {
      const key = `${deadlineDay}:${daysRemaining}:${userId}`;
      const group = reminderGroups.get(key) ?? { userId, daysRemaining, deadlineDay, schedules: [] };
      group.schedules.push({ term: draft.term, student: draft.student });
      reminderGroups.set(key, group);
    }
  }
  let sent = 0;
  for (const group of reminderGroups.values()) {
    const eventKey = reminderKey(group.deadlineDay, group.daysRemaining, group.userId);
    const before = await Notification.exists({ eventKey });
    await createReminder(group.userId, group.schedules, group.daysRemaining, group.deadlineDay);
    if (!before) sent += 1;
  }
  return { scanned: openDrafts.length, sent };
}
