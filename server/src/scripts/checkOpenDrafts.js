import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import ScheduleDraft from '../models/ScheduleDraft.js';

// Read-only. Lists students with more than one open (unfinalized) draft, which the unique
// index on schedule_drafts rejects, and drafts missing finalizedAt, which the index ignores.
async function check() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  // Stay read-only: don't let Mongoose build the model's indexes on connect.
  mongoose.set('autoIndex', false);
  await connectDatabase(process.env.MONGODB_URI);
  try {
    const duplicates = await ScheduleDraft.aggregate([
      { $match: { finalizedAt: null } },
      { $group: { _id: '$student', count: { $sum: 1 }, drafts: { $push: { id: '$_id', term: '$term', updatedAt: '$updatedAt' } } } },
      { $match: { count: { $gt: 1 } } },
    ]);
    const missingField = await ScheduleDraft.countDocuments({ finalizedAt: { $exists: false } });
    const open = await ScheduleDraft.countDocuments({ finalizedAt: null });
    console.log(`Open drafts: ${open}. Drafts with no finalizedAt field: ${missingField}.`);
    if (!duplicates.length) {
      console.log('No student has more than one open draft.');
    } else {
      console.log(`${duplicates.length} student(s) have more than one open draft:`);
      for (const entry of duplicates) {
        console.log(`  student ${entry._id}: ${entry.drafts.map((draft) => `${draft.id} (term ${draft.term}, updated ${draft.updatedAt?.toISOString()})`).join('; ')}`);
      }
    }
    const indexes = await ScheduleDraft.collection.indexes();
    console.log(`Indexes now: ${indexes.map((index) => index.name).join(', ')}`);
    process.exitCode = duplicates.length ? 1 : 0;
  } finally {
    await mongoose.disconnect();
  }
}

check().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
