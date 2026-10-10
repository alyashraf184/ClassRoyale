import mongoose from 'mongoose';
import User from './User.js';

// Read model for requirement 31. Draft preparation and finalization belong to
// their own workflows; no draft mutation API is exposed by the schedule viewer.
const courseSchema = User.schema.path('studentProfile.processedSchedule.courses').schema.clone();
courseSchema.add({ requiredSlotTypes: { type: [String], enum: ['lecture', 'tutorial', 'lab'], default: ['lecture', 'tutorial', 'lab'] } });
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  groupNumber: String,
  courses: { type: [courseSchema], default: [] },
  requiredCourses: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }], default: [] },
  validationIssues: { type: [{ message: String, blocking: { type: Boolean, default: true } }], default: [] },
  validatedAt: { type: Date, default: null },
  readyForStudentReviewAt: { type: Date, default: null },
  readyForStudentReviewBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  finalizedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'schedule_drafts' });
schema.index({ student: 1, updatedAt: -1 });
export default mongoose.model('ScheduleDraft', schema);
