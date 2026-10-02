import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../models/User.js';

const demoProfiles = [
  {
    email: 'normal.student@student.guc.edu.eg',
    studentProfile: {
      studentId: 'S000001',
      studentType: 'Normal Student',
      major: 'Computer Science',
      currentSemester: 'Semester 5',
      academicStanding: 'Good standing',
      scheduleStatus: 'Pending advising',
    },
  },
  {
    email: 'advising.student@student.guc.edu.eg',
    studentProfile: {
      studentId: 'S000002',
      studentType: 'Advising Student',
      major: 'Computer Science',
      currentSemester: 'Semester 5',
      academicStanding: 'Good standing',
      scheduleStatus: 'Advisor review required',
    },
  },
];

async function seedStudentProfiles() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo student profiles cannot be seeded in production.');
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');

  await mongoose.connect(process.env.MONGODB_URI);

  try {
    const advisor = await User.findOne({ email: 'test.advisor@guc.edu.eg' }).select('_id');
    let updatedCount = 0;

    for (const demoProfile of demoProfiles) {
      const studentProfile = {
        ...demoProfile.studentProfile,
        assignedAdvisor: advisor?._id ?? null,
      };
      const result = await User.updateOne(
        { email: demoProfile.email, role: { $in: ['normal_student', 'advising_student'] } },
        { $set: { studentProfile } },
        { runValidators: true },
      );
      updatedCount += result.modifiedCount;
    }

    console.log(`Updated profile data for ${updatedCount} demo student account(s).`);
  } finally {
    await mongoose.disconnect();
  }
}

seedStudentProfiles().catch((error) => {
  console.error('Unable to seed demo student profiles:', error.message);
  process.exitCode = 1;
});