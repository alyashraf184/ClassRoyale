import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import User from '../models/User.js';
import Term from '../models/Term.js';
import CourseOffering from '../models/CourseOffering.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import { assertScheduleHasNoClashes } from '../services/timetableDistribution.js';
import { selectVisibleSchedule } from '../services/scheduleVisibility.js';
import { getWorkflowStateMap } from '../services/workflowStatus.js';
import { snapshotGroup } from '../services/scheduleMeetings.js';
import { assessDraft } from '../services/draftReviewService.js';
const RESET = process.argv.includes('--reset');

const scenarios = [
  ['ready.coordinator', 'Req31 Ready Coordinator', 'ready'],
  ['ready.advisor', 'Req31 Ready Advisor', 'ready'],
  ['incomplete', 'Req31 Missing Lab', 'incomplete'],
  ['unmarked', 'Req31 Awaiting Review Mark', 'unmarked'],
  ['blocked', 'Req31 Blocking Issue', 'blocked'],
  ['processed', 'Req31 Final Processed', 'processed'],
  ['stale.review', 'Req31 Stale Review Reproduction', 'stale'],
];
const types = [['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']];

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Requirement 31 demo data cannot be seeded in production.');
  await connectDatabase(process.env.MONGODB_URI);
  try {
    const [source, coordinator, advisor, term] = await Promise.all([
      User.findOne({ email: 'advising.student@student.guc.edu.eg' }).select('+passwordHash'),
      User.findOne({ email: 'test.coordinator@guc.edu.eg', role: 'coordinator', isActive: true }),
      User.findOne({ email: 'test.advisor@guc.edu.eg', role: 'advisor', isActive: true }),
      Term.findOne({ season: 'Winter', year: 2026 }),
    ]);
    if (!source || !coordinator || !advisor || !term) throw new Error('The standard test accounts and Winter 2026 term are required.');
    const offerings = await CourseOffering.find({ term: term._id, isPublished: true })
      .populate('course', 'code name creditHours').lean();
    const required = [['CSEN 701', 'lecture', 'Lecture'], ['DE 101', 'tutorial', 'Tutorial'], ['CSEN 704', 'lab', 'Lab']];
    const selected = [];
    function choose(index) {
      if (index === required.length) return true;
      const [code, key, type] = required[index];
      const offering = offerings.find((item) => item.course?.code === code);
      if (!offering) throw new Error(`A published ${code} offering is required.`);
      for (const group of offering.groups.filter((item) => item.type === type && item.assignedCount < item.maxCapacity)) {
        // Keep the test calendar spread across days, with an explicit day off.
        selected.push({ offering, group, key });
        try { assertScheduleHasNoClashes(selected.map((item) => ({ courseCode: item.offering.course.code, [item.key]: snapshotGroup(item.group) }))); }
        catch { selected.pop(); continue; }
        if (choose(index + 1)) return true;
        selected.pop();
      }
      return false;
    }
    if (!choose(0)) throw new Error('Unable to select a clash-free lecture/tutorial/lab fixture.');
    const courses = selected.map(({ offering, group, key }) => ({
      course: String(offering.course._id), courseCode: offering.course.code, courseName: offering.course.name,
      creditHours: offering.course.creditHours, requiredSlotTypes: [key],
      ...Object.fromEntries(types.map(([slotType]) => [slotType, slotType === key
        ? snapshotGroup(group)
        : null])),
    }));
    assertScheduleHasNoClashes(courses);
    const session = await mongoose.startSession();
    let created = 0;
    try {
      await session.withTransaction(async () => {
        created = 0;
        for (const [index, [suffix, fullName, scenario]] of scenarios.entries()) {
          const email = `demo.req31.${suffix}@student.guc.edu.eg`;
          const existing = await User.findOne({ email }).session(session);
          if (existing && !RESET) continue;
          const now = new Date();
          const student = existing ?? (await User.create([{
            fullName, email, passwordHash: source.passwordHash, role: 'advising_student', isActive: true,
            studentProfile: { studentId: `61-${31001 + index}`, studentType: 'Advising Student', major: 'CSEN',
              currentSemester: 'Semester 7', assignedAdvisor: advisor._id },
          }], { session }))[0];
          if (existing) await ScheduleDraft.deleteMany({ student: student._id, term: term._id }, { session });
          if (scenario === 'processed') {
            const oldProcessed = existing?.studentProfile.processedSchedule?.toObject?.();
            student.studentProfile.processedSchedule = { processedAt: now, term: term._id, groupNumber: '1', courses };
            await student.save({ session });
            for (const { offering, group, key } of selected) {
              const oldCourse = oldProcessed?.courses.find((c) => String(c.course) === String(offering.course._id));
              if (oldCourse?.[key]?.groupNumber === group.groupNumber) continue;
              if (oldCourse?.[key]) await CourseOffering.updateOne({ _id: offering._id, groups: { $elemMatch: { type: group.type, groupNumber: oldCourse[key].groupNumber } } }, { $inc: { 'groups.$.assignedCount': -1 } }, { session });
              const result = await CourseOffering.updateOne({ _id: offering._id, groups: { $elemMatch: {
                _id: group._id, assignedCount: { $lt: group.maxCapacity },
              } } }, { $inc: { 'groups.$.assignedCount': 1 } }, { session });
              if (result.matchedCount !== 1) throw new Error('A fixture group filled up during seeding.');
            }
            await ScheduleDraft.create([{ student: student._id, term: term._id, courses,
              requiredCourses: courses.map((course) => course.course), validatedAt: now,
              readyForStudentReviewAt: now, readyForStudentReviewBy: coordinator._id, finalizedAt: now,
            }], { session });
          } else {
            const draftCourses = structuredClone(courses);
            if (scenario === 'incomplete') draftCourses.find((course) => course.lab).lab = null;
            const marked = scenario !== 'unmarked';
            const reviewTime = scenario === 'stale' ? new Date(now.getTime() - 86400000) : now;
            await ScheduleDraft.create([{ student: student._id, term: term._id, groupNumber: '1', courses: draftCourses,
              requiredCourses: suffix === 'ready.advisor' ? [] : courses.map((course) => course.course), validatedAt: reviewTime,
              readyForStudentReviewAt: marked ? reviewTime : null,
              readyForStudentReviewBy: marked ? (suffix === 'ready.advisor' ? advisor._id : coordinator._id) : null,
              validationIssues: scenario === 'blocked' ? [{ message: 'Demo blocking academic validation issue.', blocking: true }] : [],
            }], { session });
          }
          created += 1;
        }
      });
    } finally { await session.endSession(); }
    console.log(`Prepared ${created} requirement 31 demo scenarios${RESET ? ' (reset requested)' : '; existing accounts and scenarios were preserved'}.`);
    const students = await User.find({ email: { $in: scenarios.map(([suffix]) => `demo.req31.${suffix}@student.guc.edu.eg`) } }).lean();
    // Certify the actual persisted contents after the transaction, using authoritative offerings.
    for (const student of students) {
      const suffix = student.email.split('@')[0].replace('demo.req31.', '');
      if (!RESET && !created) continue;
      if (!['ready.coordinator', 'ready.advisor', 'stale.review'].includes(suffix)) continue;
      const draft = await ScheduleDraft.findOne({ student: student._id, finalizedAt: null });
      const assessment = await assessDraft(draft.toObject());
      if (!assessment.complete) throw new Error(`Fixture ${suffix} is not complete: ${assessment.issues.join(' ')}`);
      await ScheduleDraft.updateOne({ _id: draft._id }, { $set: { validatedAt: new Date(), validatedFingerprint: assessment.fingerprint,
        reviewFingerprint: suffix === 'stale.review' ? 'stale-revision' : assessment.fingerprint } });
    }
    const workflows = await getWorkflowStateMap(students);
    for (const student of students) {
      const draft = await ScheduleDraft.findOne({ student: student._id, finalizedAt: null }).sort({ updatedAt: -1 }).lean();
      console.log(JSON.stringify({ name: student.fullName, studentId: student.studentProfile.studentId, email: student.email,
        studentView: selectVisibleSchedule(student, draft, false, (await assessDraft(draft)).offerings)?.status ?? 'hidden',
        staffView: selectVisibleSchedule(student, draft, true, (await assessDraft(draft)).offerings)?.status ?? 'hidden',
        directoryStatus: workflows.get(String(student._id))?.status,
      }));
    }
  } finally { await mongoose.disconnect(); }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
