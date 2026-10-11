import mongoose from 'mongoose';
import { STUDENT_MAJORS } from '../utils/majors.js';

const templateCourseSchema = new mongoose.Schema(
  {
    courseOffering: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CourseOffering',
      required: true,
    },
    lectureGroup: { type: String, default: null },
    tutorialGroup: { type: String, default: null },
    labGroup: { type: String, default: null },
  },
  { _id: false },
);

const standardScheduleTemplateSchema = new mongoose.Schema(
  {
    term: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Term',
      required: true,
    },
    major: {
      type: String,
      required: true,
      trim: true,
      enum: STUDENT_MAJORS,
    },
    semester: {
      type: Number,
      required: true,
      min: 1,
      max: 10,
    },
    studyGroup: {
      type: String,
      required: true,
      trim: true,
    },
    isPublished: {
      type: Boolean,
      default: false,
    },
    courses: {
      type: [templateCourseSchema],
      default: [],
    },
  },
  { timestamps: true, collection: 'standard_schedule_templates' },
);

standardScheduleTemplateSchema.index(
  { term: 1, major: 1, semester: 1, studyGroup: 1 },
  { unique: true },
);

export default mongoose.model(
  'StandardScheduleTemplate',
  standardScheduleTemplateSchema,
);
