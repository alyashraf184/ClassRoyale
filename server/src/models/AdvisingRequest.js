import mongoose from 'mongoose';

export const ADVISING_REQUEST_TYPES = {
  slot_change: 'Slot change',
  mandatory_course_removal: 'Mandatory-course removal',
  extra_credit_hours: 'Extra credit hours',
  graduation_plan: 'Graduation-plan approval',
  exit_exam: 'Exit exam',
};

// Shared directory projection of actual workflow requests. Workflow modules must
// upsert their source identity and update status when the source request changes.
// Private graduation-plan drafts must never be published to this collection.
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: Object.keys(ADVISING_REQUEST_TYPES), required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'withdrawn', 'expired'], required: true },
  sourceModel: { type: String, required: true, trim: true },
  sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
}, { timestamps: true, collection: 'advising_requests' });
schema.index({ sourceModel: 1, sourceId: 1 }, { unique: true });
schema.index({ status: 1, type: 1, student: 1 });
export default mongoose.model('AdvisingRequest', schema);
