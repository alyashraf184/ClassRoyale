import mongoose from 'mongoose';
import { STUDENT_MAJORS } from '../utils/majors.js';
import { MAX_STUDY_GROUPS } from '../utils/studyGroups.js';

export const TERM_SEASONS = ['Winter', 'Spring', 'Summer'];

// How many study groups each major's semester has this term; offering groups must use these.
const studyGroupSchema = new mongoose.Schema({
  major: { type: String, required: true, enum: STUDENT_MAJORS },
  semester: { type: Number, required: true, min: 1, max: 10 },
  count: { type: Number, required: true, min: 1, max: MAX_STUDY_GROUPS },
}, { _id: false });

const termSchema = new mongoose.Schema(
  {
    season: { type: String, required: true, enum: TERM_SEASONS },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    name: { type: String, required: true, unique: true, trim: true },
    termStart: { type: Date, required: true },
    termEnd: { type: Date, required: true },
    teachingStart: { type: Date, required: true },
    teachingEnd: { type: Date, required: true },
    advisingDeadline: { type: Date, required: true },
    swapDeadline: { type: Date, required: true },
    studyGroups: { type: [studyGroupSchema], default: [] },
  },
  {
    timestamps: true,
    collection: 'terms',
  },
);

termSchema.index({ termStart: -1 });

export default mongoose.model('Term', termSchema);
