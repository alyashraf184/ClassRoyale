import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import User from '../models/User.js';
import Term from '../models/Term.js';
import CourseOffering from '../models/CourseOffering.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import { SLOT_TYPES, meetingsOf } from '../services/scheduleMeetings.js';
import { validMeeting } from '../services/scheduleVisibility.js';

const [email, termName, ...courseCodes] = process.argv.slice(2);

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Requirement 76 test drafts cannot be created in production.');
  if (!email || !termName || !courseCodes.length) {
    throw new Error('Usage: npm run seed:requirement76 --workspace=server -- student@email "Term name" "COURSE 101" ["COURSE 102"]');
  }
  await connectDatabase(process.env.MONGODB_URI);
  try {
    await mongoose.connection.transaction(async (session) => {
      const student = await User.findOne({ email: email.trim().toLowerCase(), role: 'advising_student', isActive: true }).session(session);
      if (!student) throw new Error('Active advising student not found. Check the email address.');
      const term = await Term.findOne({ name: termName }).session(session);
      if (!term) throw new Error('Term not found. Create it first in Administration > Terms, then use its exact name.');
      if (await ScheduleDraft.exists({ student: student._id, finalizedAt: null }).session(session)) {
        throw new Error('This student already has an open draft. No changes were made.');
      }
      if (student.studentProfile?.processedSchedule?.processedAt) {
        throw new Error('This student already has a processed schedule. Use a test student with no processed schedule.');
      }
      const offerings = await CourseOffering.find({ term: term._id, isPublished: true }).populate('course').session(session);
      const codes = [...new Set(courseCodes.map((code) => code.trim().toUpperCase()))];
      const courses = codes.map((code) => {
        const matches = offerings.filter((o) => o.course?.code === code);
        if (matches.length !== 1) throw new Error(`Expected one published offering for ${code} in ${term.name}. Create/publish the offering first.`);
        const offering = matches[0];
        const requiredSlotTypes = SLOT_TYPES.filter(([, , field]) => offering[field] > 0).map(([type]) => type);
        if (!requiredSlotTypes.length) throw new Error(`${code} has no required slot types.`);
        for (const [type, label, field] of SLOT_TYPES) {
          if (!offering[field]) continue;
          if (!offering.groups.some((g) => g.type === label && meetingsOf(g).length === offering[field] && meetingsOf(g).every(validMeeting))) {
            throw new Error(`${code} needs a valid ${type} group with all its weekly meetings.`);
          }
        }
        return { course: offering.course._id, courseCode: code, courseName: offering.course.name,
          creditHours: offering.course.creditHours, requiredSlotTypes, lecture: null, tutorial: null, lab: null };
      });
      // Serialize simultaneous fixture creation for this student without changing profile fields.
      await User.updateOne({ _id: student._id }, { $inc: { __v: 1 } }, { session, timestamps: false });
      await ScheduleDraft.create([{ student: student._id, term: term._id, courses,
        requiredCourses: courses.map((course) => course.course) }], { session });
    });
    console.log(`Created an unassigned test draft for ${email} in ${termName}. No seats were reserved.`);
    console.log('Sign in as an Advisor or Coordinator, open the student weekly schedule, and click Edit draft assignments.');
  } finally { await mongoose.disconnect(); }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
