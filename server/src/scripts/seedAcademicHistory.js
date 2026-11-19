import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import AcademicRecord from '../models/AcademicRecord.js';
import Course from '../models/Course.js';
import MandatoryCourseRemoval from '../models/MandatoryCourseRemoval.js';
import Term from '../models/Term.js';
import User from '../models/User.js';

const DEMO_STUDENT_EMAIL = 'advising.student@student.guc.edu.eg';

// Inserted only when the code is missing from the catalogue; existing courses are never changed.
// Every prerequisite is recommended in an earlier semester than the course that needs it.
const demoCourses = [
  { code: 'CSEN 102', name: 'Introduction to Computer Science', creditHours: 6, recommendedSemester: 1, offeringSeasons: ['Winter'], prerequisites: [] },
  { code: 'MATH 103', name: 'Maths', creditHours: 8, recommendedSemester: 1, offeringSeasons: ['Winter', 'Summer'], prerequisites: [] },
  { code: 'PHYS 101', name: 'Physics', creditHours: 6, recommendedSemester: 1, offeringSeasons: ['Winter'], prerequisites: [] },
  { code: 'CSEN 202', name: 'Introduction to Computer Programming', creditHours: 6, recommendedSemester: 2, offeringSeasons: ['Spring'], prerequisites: ['CSEN 102'] },
  { code: 'MATH 203', name: 'Mathematics I', creditHours: 8, recommendedSemester: 2, offeringSeasons: ['Spring', 'Summer'], prerequisites: ['MATH 103'] },
  { code: 'CSEN 301', name: 'Data Structures and Algorithms', creditHours: 6, recommendedSemester: 3, offeringSeasons: ['Winter'], prerequisites: ['CSEN 202'] },
  { code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4, recommendedSemester: 4, offeringSeasons: ['Spring'], prerequisites: ['CSEN 301'] },
  { code: 'CSEN 403', name: 'Concepts of Programming Languages', creditHours: 4, recommendedSemester: 4, offeringSeasons: ['Spring'], prerequisites: ['CSEN 301'] },
  { code: 'CSEN 501', name: 'Data Base I', creditHours: 6, recommendedSemester: 5, offeringSeasons: ['Winter'], prerequisites: ['CSEN 301'] },
  { code: 'CSEN 503', name: 'Introduction to Communication Networks', creditHours: 4, recommendedSemester: 5, offeringSeasons: ['Winter'], prerequisites: [] },
  { code: 'CSEN 601', name: 'Computer System Architecture', creditHours: 6, recommendedSemester: 6, offeringSeasons: ['Spring'], prerequisites: [] },
  { code: 'CSEN 603', name: 'Software Engineering', creditHours: 4, recommendedSemester: 6, offeringSeasons: ['Spring'], prerequisites: ['CSEN 501'] },
  { code: 'CSEN 701', name: 'Embedded System Architecture', creditHours: 6, recommendedSemester: 7, offeringSeasons: ['Winter'], prerequisites: ['CSEN 601'] },
  // Requirement 61: courses for the mandatory-course candidate examples below.
  { code: 'CHEMP 102', name: 'Chemistry', creditHours: 2, recommendedSemester: 1, offeringSeasons: ['Winter'], prerequisites: [] },
  { code: 'PHYS 202', name: 'Physics II', creditHours: 6, recommendedSemester: 2, offeringSeasons: ['Spring'], prerequisites: ['PHYS 101'] },
  { code: 'ELCT 201', name: 'Digital Logic Design', creditHours: 4, recommendedSemester: 2, offeringSeasons: ['Winter'], prerequisites: [] },
];

// MATH 103 is failed once (grade above 4.0) and passed on the retake.
const demoRecords = [
  { code: 'CSEN 102', termName: 'Winter 2023', status: 'completed', grade: 2.0 },
  { code: 'MATH 103', termName: 'Winter 2023', status: 'completed', grade: 4.3 },
  { code: 'PHYS 101', termName: 'Winter 2023', status: 'completed', grade: 1.7 },
  { code: 'CSEN 202', termName: 'Spring 2024', status: 'completed', grade: 2.3 },
  { code: 'MATH 103', termName: 'Summer 2024', status: 'completed', grade: 3.0 },
  { code: 'CSEN 301', termName: 'Winter 2024', status: 'completed', grade: 1.3 },
  { code: 'CSEN 401', termName: 'Spring 2025', status: 'completed', grade: 2.0 },
  { code: 'MATH 203', termName: 'Spring 2025', status: 'completed', grade: 2.7 },
  // Requirement 55: CSEN 403 is failed in the Spring 2025 exam and its first makeup, then
  // passed in the second makeup. Makeup records keep the term whose makeup they are.
  { code: 'CSEN 403', termName: 'Spring 2025', status: 'completed', grade: 5.0 },
  { code: 'CSEN 403', termName: 'Spring 2025', status: 'completed', grade: 4.3, examPeriod: 'first_makeup' },
  { code: 'CSEN 403', termName: 'Spring 2025', status: 'completed', grade: 3.7, examPeriod: 'second_makeup' },
  { code: 'CSEN 501', termName: 'Winter 2025', status: 'current' },
  { code: 'CSEN 503', termName: 'Winter 2025', status: 'current' },
  // Requirement 61: PHYS 202 is failed and never passed, and ELCT 201 was not attended, so
  // both are mandatory. CHEMP 102 is failed too, but its removal is approved below.
  // MATH 103 (failed, then passed) and CSEN 403 (passed in a makeup) are not candidates.
  { code: 'PHYS 202', termName: 'Spring 2024', status: 'completed', grade: 5.0 },
  { code: 'ELCT 201', termName: 'Winter 2024', status: 'unattended' },
  { code: 'CHEMP 102', termName: 'Winter 2023', status: 'completed', grade: 4.7 },
];

const DEMO_REMOVAL = { code: 'CHEMP 102', approverEmail: 'test.coordinator@guc.edu.eg', reason: 'Replaced by another course in the updated study plan.' };

async function seedAcademicHistory() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo academic history cannot be seeded in production.');
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');

  await mongoose.connect(process.env.MONGODB_URI);

  try {
    let courseCount = 0;
    for (const course of demoCourses) {
      const result = await Course.updateOne(
        { code: course.code },
        { $setOnInsert: { ...course, type: 'core', faculty: course.code.startsWith('DMET') ? 'DMET' : 'CSEN' } },
        { upsert: true, runValidators: true },
      );
      courseCount += result.upsertedCount;
    }

    const student = await User.findOne({ email: DEMO_STUDENT_EMAIL, role: 'advising_student' }).select('_id');
    if (!student) {
      console.log(`Created ${courseCount} demo course(s). ${DEMO_STUDENT_EMAIL} was not found; run the seed command first.`);
      return;
    }

    let recordCount = 0;
    for (const item of demoRecords) {
      const course = await Course.findOne({ code: item.code }).select('code name creditHours');
      const examPeriod = item.examPeriod ?? 'regular';
      const identity = { student: student._id, course: course._id, termName: item.termName, status: item.status, examPeriod };
      // Records seeded before requirement 55 have no examPeriod and count as regular.
      const existing = examPeriod === 'regular' ? { ...identity, examPeriod: { $in: ['regular', null] } } : identity;
      if (await AcademicRecord.exists(existing)) continue;
      // Link the real term only when an Administrator already created one with this name.
      const term = await Term.findOne({ name: item.termName }).select('_id');
      await AcademicRecord.create({
        ...identity,
        courseCode: course.code,
        courseName: course.name,
        creditHours: course.creditHours,
        term: term?._id ?? null,
        ...(item.status === 'completed' ? { grade: item.grade } : {}),
      });
      recordCount += 1;
    }

    console.log(`Created ${courseCount} demo course(s) and ${recordCount} academic record(s); existing courses and records were preserved.`);

    // One approved mandatory-course removal. A decision that already exists for this student
    // and course, approved or revoked, is left as it is.
    const removalCourse = await Course.findOne({ code: DEMO_REMOVAL.code }).select('code');
    const approver = await User.findOne({ email: DEMO_REMOVAL.approverEmail, role: 'coordinator' }).select('fullName role');
    if (!approver) {
      console.log(`${DEMO_REMOVAL.approverEmail} was not found; the demo removal approval was skipped.`);
    } else if (!await MandatoryCourseRemoval.exists({ student: student._id, course: removalCourse._id })) {
      await MandatoryCourseRemoval.create({
        student: student._id, course: removalCourse._id, courseCode: removalCourse.code, status: 'approved',
        approvedBy: { user: approver._id, fullName: approver.fullName, role: approver.role },
        approvedAt: new Date(), reason: DEMO_REMOVAL.reason,
      });
      console.log(`Recorded an approved mandatory-course removal for ${removalCourse.code}.`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

seedAcademicHistory().catch((error) => {
  console.error('Unable to seed demo academic history:', error.message);
  process.exitCode = 1;
});
