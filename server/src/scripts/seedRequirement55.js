import '../config/loadEnvironment.js';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import User from '../models/User.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import Course from '../models/Course.js';
import AcademicRecord from '../models/AcademicRecord.js';
import { buildTranscript } from '../services/academicHistoryService.js';

// Dedicated accounts only. Re-running preserves existing passwords and records.
async function seed() {
  if (process.env.NODE_ENV === 'production') throw new Error('Test data cannot be seeded in production.');
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  await connectDatabase(process.env.MONGODB_URI);
  try {
    const courses = await Course.find().sort({ code: 1 }).limit(3).lean();
    if (courses.length < 3) throw new Error('Import at least three catalogue courses first.');
    const password = process.env.SEED_PASSWORD || `R55!${randomBytes(12).toString('hex')}`;
    if (password.length < 12) throw new Error('SEED_PASSWORD must contain at least 12 characters.');
    const passwordHash = await bcrypt.hash(password, 12);
    let createdUsers = 0;
    const users = {};
    for (const [key, role, studentId] of [
      ['advisor', 'advisor'], ['coordinator', 'coordinator'],
      ['student', 'advising_student', '55-95501'],
      ['empty', 'advising_student', '55-95502'],
    ]) {
      const email = `req55.${key}@${role === 'advising_student' ? 'student.' : ''}guc.edu.eg`;
      let user = await User.findOne({ email });
      if (user && user.role !== role) throw new Error(`Existing fixture account has a different role: ${email}`);
      if (!user) {
        user = await User.create({ fullName: `Requirement 55 ${key}`, email, role, passwordHash,
          ...(studentId ? { studentProfile: { studentId, major: 'CSEN', currentSemester: 'Semester 5', assignedAdvisor: users.advisor._id } } : {}),
        });
        createdUsers += 1;
      }
      users[key] = user;
      console.log(`${email} (${role})`);
    }
    await AdvisorMembership.updateOne({ advisor: users.advisor._id },
      { $setOnInsert: { status: 'active' } }, { upsert: true, runValidators: true });
    const examples = [
      [0, 'Winter 2023', 'regular', 2],
      [1, 'Spring 2024', 'regular', 5],
      [1, 'Spring 2024', 'first_makeup', 4.3],
      [1, 'Spring 2024', 'second_makeup', 3.7],
      [2, 'Summer 2024', 'regular', 2.7],
      [0, 'Winter 2024', 'regular', 5],
      [0, 'Winter 2024', 'first_makeup', 4.3],
      [0, 'Winter 2024', 'second_makeup', 3],
      [1, 'Spring 2025', 'regular', 1.7],
      [2, 'Summer 2025', 'regular', 2.3],
    ];
    let createdRecords = 0;
    for (const [index, termName, examPeriod, grade] of examples) {
      const course = courses[index];
      const result = await AcademicRecord.updateOne({ student: users.student._id, course: course._id, termName, examPeriod, status: 'completed' },
        { $setOnInsert: { courseCode: course.code, courseName: course.name, creditHours: course.creditHours, grade } },
        { upsert: true, runValidators: true });
      createdRecords += result.upsertedCount;
    }
    console.log(`Created ${createdUsers} accounts and ${createdRecords} results. Existing data was preserved.`);
    if (createdUsers) console.log(`Password for newly created accounts: ${password}`);
    for (const year of ['2023-2024', '2024-2025']) {
      const transcript = await buildTranscript(users.student._id, year);
      if (transcript.seasons.map((season) => season.season).join(',') !== 'Winter,Spring,Summer'
        || !transcript.seasons.some((season) => season.firstMakeup?.length)
        || !transcript.seasons.some((season) => season.secondMakeup?.length)) {
        throw new Error(`Transcript verification failed for ${year}. Check existing fixture records.`);
      }
      console.log(`Verified ${year}: Winter, Spring, Summer, first makeup and second makeup.`);
    }
    console.log('Empty student: no transcripts. Makeup results appear under the season of the original exam.');
  } finally {
    await mongoose.disconnect();
  }
}

seed().catch((error) => { console.error('Requirement 55 seed failed:', error.message); process.exitCode = 1; });
