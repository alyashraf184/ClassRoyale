import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import User from '../models/User.js';

const teachingAssistants = [
  { fullName: 'Dina Hassan', email: 'demo.ta.01@guc.edu.eg' },
  { fullName: 'Kareem Nabil', email: 'demo.ta.02@guc.edu.eg' },
  { fullName: 'Mariam Fawzy', email: 'demo.ta.03@guc.edu.eg' },
  { fullName: 'Tarek Samir', email: 'demo.ta.04@guc.edu.eg' },
];

async function seedTeachingAssistants() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo Teaching Assistant accounts cannot be seeded in production.');
  }
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required.');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const standardAccount = await User.findOne({
      email: 'normal.student@student.guc.edu.eg',
      role: 'normal_student',
      isActive: true,
    }).select('+passwordHash').lean();
    if (!standardAccount) {
      throw new Error('Seed the standard test accounts first so demo TAs can share their password.');
    }

    for (const assistant of teachingAssistants) {
      const existing = await User.findOne({ email: assistant.email }).select('role').lean();
      if (existing?.role === 'advisor') continue;
      if (existing && existing.role !== 'teaching_assistant') {
        throw new Error(`A demo TA email is already used by a different role: ${assistant.email}`);
      }

      await User.updateOne(
        { email: assistant.email },
        {
          $setOnInsert: {
            ...assistant,
            role: 'teaching_assistant',
            isActive: true,
            passwordHash: standardAccount.passwordHash,
          },
        },
        { upsert: true, runValidators: true },
      );
    }

    console.log(`Seeded ${teachingAssistants.length} demo Teaching Assistant accounts.`);
  } finally {
    await mongoose.disconnect();
  }
}

seedTeachingAssistants().catch((error) => {
  console.error('Teaching Assistant seeding failed:', error.message);
  process.exitCode = 1;
});
