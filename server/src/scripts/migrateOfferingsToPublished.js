import '../config/loadEnvironment.js';
import mongoose from 'mongoose';

async function migrateOfferingsToPublished() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  await mongoose.connect(process.env.MONGODB_URI);

  try {
    const offerings = mongoose.connection.collection('courseofferings');
    const result = await offerings.updateMany(
      { isPublished: { $ne: true } },
      { $set: { isPublished: true } },
    );
    const unpublished = await offerings.countDocuments({ isPublished: { $ne: true } });
    if (unpublished) throw new Error(`${unpublished} offerings are still unpublished.`);
    console.log(`Published ${result.modifiedCount} existing course offerings; all offerings are now published.`);
  } finally {
    await mongoose.disconnect();
  }
}

migrateOfferingsToPublished().catch((error) => {
  console.error('Unable to publish existing course offerings:', error.message);
  process.exitCode = 1;
});
