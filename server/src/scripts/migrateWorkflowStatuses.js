import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import User from '../models/User.js';
import { getWorkflowStateMap } from '../services/workflowStatus.js';

async function migrateWorkflowStatuses() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required.');
  }

  await mongoose.connect(process.env.MONGODB_URI);

  try {
    const students = await User.find({
      role: { $in: ['normal_student', 'advising_student'] },
    })
      .select('role studentProfile')
      .lean();
    const workflowStates = await getWorkflowStateMap(students);
    let updatedCount = 0;

    for (const student of students) {
      const workflowStatus = workflowStates.get(String(student._id))?.status;
      const previousStatus = student.studentProfile?.scheduleStatus ?? null;
      if (workflowStatus === previousStatus) continue;

      const update = workflowStatus
        ? { $set: { 'studentProfile.scheduleStatus': workflowStatus } }
        : { $unset: { 'studentProfile.scheduleStatus': '' } };
      const result = await User.collection.updateOne({ _id: student._id }, update);
      updatedCount += result.modifiedCount;
    }

    console.log(`Normalized workflow status for ${updatedCount} student(s).`);
    console.log('Statuses were derived from assigned schedules, processed schedules, and active advising drafts. Advising students with no workflow actions use Not Started; normal students without an assigned schedule or recorded swap action have no status yet.');
  } finally {
    await mongoose.disconnect();
  }
}

migrateWorkflowStatuses().catch((error) => {
  console.error('Unable to normalize workflow statuses:', error.message);
  process.exitCode = 1;
});
