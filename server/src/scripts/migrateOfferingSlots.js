import '../config/loadEnvironment.js';
import mongoose from 'mongoose';

const SLOT_FIELDS = ['lectureSlots', 'tutorialSlots', 'labSlots'];
const LEGACY_COURSE_FIELDS = ['lectureSlots', 'tutorialSlots', 'labSlots'];

async function migrateOfferingSlots() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');
  await mongoose.connect(process.env.MONGODB_URI);

  try {
    const courses = mongoose.connection.collection('courses');
    const offerings = mongoose.connection.collection('courseofferings');
    const courseDocuments = await courses.find({}).toArray();
    const offeringDocuments = await offerings.find({}).toArray();
    const courseById = new Map(courseDocuments.map((course) => [String(course._id), course]));
    const updates = [];

    for (const course of courseDocuments) {
      if (!Number.isInteger(course.creditHours) || course.creditHours < 2
        || course.creditHours > 12 || course.creditHours % 2 !== 0) {
        throw new Error(`${course.code} has unsupported credit hours (${course.creditHours}).`);
      }
    }

    for (const offering of offeringDocuments) {
      const course = courseById.get(String(offering.course));
      if (!course) throw new Error(`Offering ${offering._id} references a missing course.`);
      const expectedSlots = course.creditHours / 2;
      if (!Number.isInteger(expectedSlots) || expectedSlots < 1 || expectedSlots > 6) {
        throw new Error(`${course.code} has unsupported credit hours (${course.creditHours}).`);
      }

      const allocationCount = SLOT_FIELDS.filter((field) => Object.hasOwn(offering, field)).length;
      let allocation;
      if (allocationCount === SLOT_FIELDS.length) {
        allocation = Object.fromEntries(SLOT_FIELDS.map((field) => [field, offering[field]]));
      } else if (allocationCount > 0) {
        throw new Error(`Offering ${offering._id} has a partial weekly slot allocation.`);
      } else {
        const oldAllocationIsValid = SLOT_FIELDS.every((field) => Number.isInteger(course[field]) && course[field] >= 0)
          && SLOT_FIELDS.reduce((total, field) => total + course[field], 0) === expectedSlots;
        allocation = oldAllocationIsValid
          ? Object.fromEntries(SLOT_FIELDS.map((field) => [field, course[field]]))
          : { lectureSlots: expectedSlots, tutorialSlots: 0, labSlots: 0 };
      }

      if (SLOT_FIELDS.some((field) => !Number.isInteger(allocation[field]) || allocation[field] < 0)
        || SLOT_FIELDS.reduce((total, field) => total + allocation[field], 0) !== expectedSlots) {
        throw new Error(`Offering ${offering._id} must have exactly ${expectedSlots} weekly slots.`);
      }
      updates.push({
        updateOne: {
          filter: { _id: offering._id },
          update: { $set: allocation },
        },
      });
    }

    if (updates.length) await offerings.bulkWrite(updates);
    for (const offering of await offerings.find({}).toArray()) {
      const course = courseById.get(String(offering.course));
      if (!course || SLOT_FIELDS.some((field) => !Number.isInteger(offering[field]) || offering[field] < 0)
        || SLOT_FIELDS.reduce((total, field) => total + offering[field], 0) !== course.creditHours / 2) {
        throw new Error(`Offering ${offering._id} failed the post-migration slot check.`);
      }
    }

    const unsetFields = Object.fromEntries(LEGACY_COURSE_FIELDS.map((field) => [field, '']));
    const result = await courses.updateMany({}, { $unset: unsetFields });
    const remainingCatalogueSlots = await courses.countDocuments({
      $or: LEGACY_COURSE_FIELDS.map((field) => ({ [field]: { $exists: true } })),
    });
    if (remainingCatalogueSlots) throw new Error(`${remainingCatalogueSlots} course records still contain weekly slot fields.`);

    console.log(`Migrated ${offeringDocuments.length} course offerings and removed catalogue slot fields from ${result.modifiedCount} courses.`);
  } finally {
    await mongoose.disconnect();
  }
}

migrateOfferingSlots().catch((error) => {
  console.error('Unable to migrate weekly course offering slots:', error.message);
  process.exitCode = 1;
});
