import '../config/loadEnvironment.js';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import User from '../models/User.js';

const testAccounts = [
  {
    fullName: 'Test Normal Student',
    email: 'normal.student@student.guc.edu.eg',
    role: 'normal_student',
    isActive: true,
    studentProfile: {
      studentId: '55-0001',
      studentType: 'Normal Student',
      major: 'CSEN',
      currentSemester: 'Semester 5',
      academicStanding: 'Good standing',
    },
  },
  {
    fullName: 'Test Advising Student',
    email: 'advising.student@student.guc.edu.eg',
    role: 'advising_student',
    isActive: true,
    studentProfile: {
      studentId: '55-0002',
      studentType: 'Advising Student',
      major: 'CSEN',
      currentSemester: 'Semester 5',
      academicStanding: 'Good standing',
      scheduleStatus: 'Not Started',
    },
  },
  {
    fullName: 'Test Advisor',
    email: 'test.advisor@guc.edu.eg',
    role: 'advisor',
    isActive: true,
  },
  {
    fullName: 'Test Coordinator',
    email: 'test.coordinator@guc.edu.eg',
    role: 'coordinator',
    isActive: true,
  },
  {
    fullName: 'Test Administrator',
    email: 'test.administrator@guc.edu.eg',
    role: 'administrator',
    isActive: true,
  },
  {
    fullName: 'Inactive Test Student',
    email: 'inactive.student@student.guc.edu.eg',
    role: 'normal_student',
    isActive: false,
  },
];

async function seedUsers() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Test accounts cannot be seeded in production.');
  }

  const { MONGODB_URI, SEED_PASSWORD } = process.env;
  if (!MONGODB_URI) throw new Error('MONGODB_URI is required.');
  if (!SEED_PASSWORD || SEED_PASSWORD.length < 12) {
    throw new Error('Set SEED_PASSWORD to a test password of at least 12 characters.');
  }

  await mongoose.connect(MONGODB_URI);

  try {
    const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);

    for (const account of testAccounts) {
      await User.updateOne(
        { email: account.email },
        { $set: { ...account, passwordHash } },
        { upsert: true, runValidators: true },
      );
    }

    const testAdvisor = await User.findOne({ email: 'test.advisor@guc.edu.eg' }).select('_id');
    if (testAdvisor) {
      await User.updateMany(
        { email: 'advising.student@student.guc.edu.eg', role: 'advising_student' },
        { $set: { 'studentProfile.assignedAdvisor': testAdvisor._id } },
      );
    }
    await User.updateMany(
      { role: 'normal_student', 'studentProfile.assignedAdvisor': { $exists: true } },
      { $unset: { 'studentProfile.assignedAdvisor': '' } },
    );

    console.log(`Seeded ${testAccounts.length} test accounts into the users collection.`);
    for (const { email, role, isActive } of testAccounts) {
      console.log(`${email} (${role}, ${isActive ? 'active' : 'inactive'})`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

seedUsers().catch((error) => {
  console.error('Unable to seed test accounts:', error.message);
  process.exitCode = 1;
});