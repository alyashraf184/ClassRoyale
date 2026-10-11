import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import User from '../models/User.js';
import Term from '../models/Term.js';
import CourseOffering from '../models/CourseOffering.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import { SLOT_TYPES, snapshotGroup } from '../services/scheduleMeetings.js';
import { assertScheduleHasNoClashes } from '../services/timetableDistribution.js';
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo schedule repair cannot run in production.');
  await connectDatabase(process.env.MONGODB_URI);
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const students = await User.find({ email: { $in: ['normal.student@student.guc.edu.eg', 'demo.normal.01@student.guc.edu.eg', 'demo.normal.06@student.guc.edu.eg'] } }).session(session);
      for (const student of students) {
        if (student.studentProfile.processedSchedule?.courses?.length) continue;
        const semester = Number(student.studentProfile.currentSemester.match(/\d+/)[0]);
        const major = student.studentProfile.major;
        const term = await Term.findOne({ season: semester % 2 ? 'Winter' : 'Spring', year: 2026 }).session(session);
        const offerings = await CourseOffering.find({ term: term._id, isPublished: true, eligibleMajors: major, eligibleSemesters: semester })
          .populate('course').session(session);
        if (!offerings.length) throw new Error(`No published offerings for ${student.fullName}.`);
        const templateCourses = [];
        const courses = [];
        for (const o of offerings) {
          const item = { courseOffering: o._id };
          const course = { course: o.course._id, courseCode: o.course.code, courseName: o.course.name, creditHours: o.course.creditHours };
          for (const [type, label, count] of SLOT_TYPES) {
            const group = o[count] > 0 ? o.groups.find((g) => g.type === label && g.groupNumber === '1') : null;
            if (o[count] > 0 && (!group || group.meetings?.length !== o[count])) throw new Error('Complete weekly groups are required before repair.');
            item[`${type}Group`] = group?.groupNumber ?? null; course[type] = snapshotGroup(group);
            if (group) {
              const result = await CourseOffering.updateOne({ _id: o._id, groups: { $elemMatch: { _id: group._id, assignedCount: { $lt: group.maxCapacity } } } }, { $inc: { 'groups.$.assignedCount': 1 } }, { session });
              if (!result.matchedCount) throw new Error('A standard group has no remaining seat.');
            }
          }
          courses.push(course); templateCourses.push(item);
        }
        assertScheduleHasNoClashes(courses);
        let template = await StandardScheduleTemplate.findOne({ term: term._id, major, semester, studyGroup: '1' }).session(session);
        if (!template) [template] = await StandardScheduleTemplate.create([{ term: term._id, major, semester, studyGroup: '1', courses: templateCourses, isPublished: true }], { session });
        student.studentProfile.standardScheduleGroup = template._id;
        student.studentProfile.processedSchedule = { processedAt: new Date(), templateId: template._id, term: term._id, groupNumber: '1', courses };
        student.studentProfile.scheduleStatus = 'Schedule Assigned';
        await student.save({ session });
        console.log(`Repaired ${student.fullName}: ${courses.length} courses in ${term.name}.`);
      }
    });
  } finally { await session.endSession(); await mongoose.disconnect(); }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
