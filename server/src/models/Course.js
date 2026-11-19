import mongoose from 'mongoose';
import { STUDENT_MAJORS } from '../utils/majors.js';

export const COURSE_TYPES = ['core', 'elective', 'huma'];
export const COURSE_FACULTIES = STUDENT_MAJORS;
export const OFFERING_SEASONS = ['Winter', 'Spring', 'Summer'];

const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    creditHours: {
      type: Number,
      required: true,
      min: 2,
      max: 12,
      validate: [
        { validator: Number.isInteger, message: 'Credit hours must be a whole number.' },
      ],
    },
    type: { type: String, required: true, enum: COURSE_TYPES },
    // The department that owns the course.
    faculty: { type: String, required: true, enum: COURSE_FACULTIES },
    // The programmes whose study plan includes the course. Shared courses (for example the
    // semester 1-4 courses) list both majors. Defaults to the owning faculty when left empty.
    majors: {
      type: [{ type: String, enum: STUDENT_MAJORS }],
      default: undefined,
    },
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

courseSchema.pre('validate', function defaultMajorsToFaculty() {
  const majors = [...new Set(this.majors ?? [])];
  this.majors = majors.length ? STUDENT_MAJORS.filter((major) => majors.includes(major)) : [this.faculty].filter(Boolean);
});

courseSchema.index({ recommendedSemester: 1, code: 1 });
courseSchema.index({ majors: 1, recommendedSemester: 1 });

export default mongoose.model('Course', courseSchema);
