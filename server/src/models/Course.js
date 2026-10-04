import mongoose from 'mongoose';

export const COURSE_TYPES = ['core', 'elective', 'huma'];
export const COURSE_FACULTIES = ['MET', 'DMET'];
export const OFFERING_SEASONS = ['Winter', 'Spring', 'Summer'];

const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    creditHours: { type: Number, required: true, min: 0.5, max: 12 },
    lectureHours: { type: Number, required: true, min: 0, default: 0 },
    tutorialHours: { type: Number, required: true, min: 0, default: 0 },
    labHours: { type: Number, required: true, min: 0, default: 0 },
    type: { type: String, required: true, enum: COURSE_TYPES },
    faculty: { type: String, required: true, enum: COURSE_FACULTIES },
    recommendedSemester: { type: Number, required: true, min: 1, max: 10 },
    // Any non-empty combination of the seasons, kept in Winter, Spring, Summer order.
    offeringSeasons: {
      type: [{ type: String, enum: OFFERING_SEASONS }],
      validate: {
        validator: (seasons) => seasons.length > 0,
        message: 'A course must be offered in at least one season.',
      },
    },
    prerequisites: { type: [String], default: [] },
  },
  {
    timestamps: true,
    collection: 'courses',
  },
);

courseSchema.index({ recommendedSemester: 1, code: 1 });

export default mongoose.model('Course', courseSchema);
