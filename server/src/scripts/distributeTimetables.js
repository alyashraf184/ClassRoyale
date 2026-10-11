import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { connectDatabase } from '../config/database.js';
import CourseOffering from '../models/CourseOffering.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import User from '../models/User.js';
import '../models/Term.js';
import { distributeOfferingGroups, groupKey, assertScheduleHasNoClashes } from '../services/timetableDistribution.js';
import { snapshotGroup } from '../services/scheduleMeetings.js';

const APPLY = process.argv.includes('--apply');
const WEEKLY = true;
const types = [['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']];

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Test timetable distribution cannot run in production.');
  await connectDatabase(process.env.MONGODB_URI);
  try {
    const [offerings, templates, students, drafts] = await Promise.all([
      CourseOffering.find().lean(), StandardScheduleTemplate.find().lean(),
      User.find({ 'studentProfile.processedSchedule.processedAt': { $ne: null } })
        .select('fullName studentProfile.processedSchedule updatedAt').lean(), ScheduleDraft.find().lean(),
    ]);
    if (!offerings.length) throw new Error('No course offerings exist.');
    const byCourseTerm = new Map();
    for (const offering of offerings) {
      const key = `${offering.course}|${offering.term}`;
      if (byCourseTerm.has(key)) throw new Error('Duplicate course/term offerings must be resolved before distribution.');
      byCourseTerm.set(key, offering);
    }
    const selections = templates.map((template) => template.courses.flatMap((course) => types
      .filter(([type]) => course[`${type}Group`])
      .map(([type, label]) => groupKey(course.courseOffering, { type: label, groupNumber: course[`${type}Group`] }))));
    function keysForSchedule(schedule) {
      return schedule.courses.flatMap((course) => {
        const offering = byCourseTerm.get(`${course.course}|${schedule.term}`);
        if (!offering) throw new Error(`Missing offering for ${course.courseCode}; refusing a partial refresh.`);
        return types.filter(([type]) => course[type]).map(([type, label]) => {
          const group = offering.groups.find((item) => item.type === label && item.groupNumber === course[type].groupNumber);
          if (!group) throw new Error(`Missing ${type} group for ${course.courseCode}.`);
          return groupKey(offering._id, group);
        });
      });
    }
    for (const student of students) selections.push(keysForSchedule(student.studentProfile.processedSchedule));
    for (const draft of drafts) selections.push(keysForSchedule(draft));
    let teachingAccounts = [];
    let working = offerings;
    if (WEEKLY) {
      const staff = await User.find({ isActive: true, role: { $in: ['advisor', 'teaching_assistant'] } }).select('email').lean();
      const extraEmails = Array.from({ length: 9 }, (_, i) => `demo.weekly.ta.${String(i + 1).padStart(2, '0')}@guc.edu.eg`);
      const emails = [...new Set([...staff.map((u) => u.email), ...extraEmails])].sort();
      teachingAccounts = extraEmails;
      const loads = new Map();
      working = [...offerings].sort((a, b) => (b.lectureSlots + b.tutorialSlots + b.labSlots) - (a.lectureSlots + a.tutorialSlots + a.labSlots)).map((o) => {
        const email = [...emails].sort((a, b) => (loads.get(`${o.term}|${a}`) ?? 0) - (loads.get(`${o.term}|${b}`) ?? 0))[0];
        loads.set(`${o.term}|${email}`, (loads.get(`${o.term}|${email}`) ?? 0) + o.groups.reduce((sum, g) => sum + o[`${g.type.toLowerCase()}Slots`], 0));
        return { ...o, instructors: [email] };
      });
    }
    const plans = distributeOfferingGroups(working, selections, { repeated: WEEKLY });
    const plannedById = new Map(plans.map((offering) => [String(offering._id), offering]));
    const plannedByCourseTerm = new Map(plans.map((offering) => [`${offering.course}|${offering.term}`, offering]));
    for (const template of templates) {
      assertScheduleHasNoClashes(template.courses.map((course) => {
        const offering = plannedById.get(String(course.courseOffering));
        if (!offering) throw new Error('A template references a missing offering.');
        const resolved = { courseCode: String(offering.course) };
        for (const [type, label] of types) {
          if (!course[`${type}Group`]) continue;
          resolved[type] = offering.groups.find((group) => group.type === label && group.groupNumber === course[`${type}Group`]);
          if (!resolved[type]) throw new Error('A template references a missing group.');
        }
        return resolved;
      }));
    }
    function refreshSchedule(schedule) {
      const courses = schedule.courses.map((course) => {
        const offering = plannedByCourseTerm.get(`${course.course}|${schedule.term}`);
        const refreshed = { ...course };
        for (const [type, label] of types) {
          if (!course[type]) continue;
          const group = offering.groups.find((item) => item.type === label && item.groupNumber === course[type].groupNumber);
          refreshed[type] = snapshotGroup(group);
        }
        return refreshed;
      });
      assertScheduleHasNoClashes(courses);
      return courses;
    }
    const studentPlans = students.filter((student) => student.studentProfile.processedSchedule.courses.length)
      .map((student) => ({ student, courses: refreshSchedule(student.studentProfile.processedSchedule) }));
    const draftPlans = drafts.map((draft) => ({ draft, courses: refreshSchedule(draft) }));
    const histogram = {};
    for (const offering of plans) for (const group of offering.groups) for (const meeting of group.meetings) {
      const key = `${meeting.day} ${meeting.startTime}`; histogram[key] = (histogram[key] ?? 0) + 1;
    }
    console.log(JSON.stringify({ mode: APPLY ? 'apply' : 'dry run', offerings: plans.length,
      groups: plans.reduce((sum, offering) => sum + offering.groups.length, 0),
      weeklyMeetings: plans.reduce((sum, offering) => sum + offering.groups.reduce((n, g) => n + g.meetings.length, 0), 0),
      refreshedStudents: studentPlans.map(({ student }) => student.fullName), refreshedDrafts: draftPlans.length, histogram }, null, 2));
    if (!APPLY) return;
    const backup = path.join(os.tmpdir(), `classroyale-timetables-${Date.now()}.json`);
    await fs.writeFile(backup, JSON.stringify({ offerings, students, drafts }, null, 2));
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        if (WEEKLY) {
          const source = await User.findOne({ email: 'advising.student@student.guc.edu.eg' }).select('+passwordHash').session(session);
          if (!source) throw new Error('The test Advising Student is required for demo instructor credentials.');
          for (const [index, email] of teachingAccounts.entries()) await User.updateOne({ email }, { $setOnInsert: {
            fullName: `Weekly Timetable TA ${index + 1}`, email, role: 'teaching_assistant', isActive: true, passwordHash: source.passwordHash,
          } }, { upsert: true, session, runValidators: true });
        }
        for (const plan of plans) {
          const result = await CourseOffering.updateOne({ _id: plan._id, updatedAt: plan.updatedAt },
            { $set: { groups: plan.groups, ...(WEEKLY ? { instructors: plan.instructors } : {}) } }, { session, runValidators: true });
          if (result.matchedCount !== 1) throw new Error('An offering changed during planning; rerun distribution.');
        }
        for (const { student, courses } of studentPlans) {
          const result = await User.updateOne({ _id: student._id, updatedAt: student.updatedAt },
            { $set: { 'studentProfile.processedSchedule.courses': courses } }, { session, runValidators: true });
          if (result.matchedCount !== 1) throw new Error('A student schedule changed during planning; rerun distribution.');
        }
        for (const { draft, courses } of draftPlans) {
          const result = await ScheduleDraft.updateOne({ _id: draft._id, updatedAt: draft.updatedAt },
            { $set: { courses } }, { session, runValidators: true });
          if (result.matchedCount !== 1) throw new Error('A draft changed during planning; rerun distribution.');
        }
      });
    } finally { await session.endSession(); }
    console.log(`Timetables updated atomically. Backup: ${backup}`);
  } finally { await mongoose.disconnect(); }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
