import mongoose from 'mongoose';

export const REMOVAL_REQUEST_REASON_TYPES = [
  'first_makeup',
  'second_makeup',
  'completed_hours',
  'restricted_course_pair',
  'other',
];
export const REMOVAL_REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'];
export const REMOVAL_REQUEST_REASON_MAX_LENGTH = 500;

const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  studentId: { type: String, trim: true, default: null },
  studentName: { type: String, required: true, trim: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  courseCode: { type: String, required: true, uppercase: true, trim: true },
  courseName: { type: String, required: true, trim: true },
  requestedBy: {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
  },
  reasonType: { type: String, enum: REMOVAL_REQUEST_REASON_TYPES, required: true },
  reason: { type: String, required: true, trim: true, minlength: 5, maxlength: REMOVAL_REQUEST_REASON_MAX_LENGTH },
  status: { type: String, enum: REMOVAL_REQUEST_STATUSES, required: true, default: 'pending' },
  responseNote: { type: String, trim: true, maxlength: 500, default: null },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  decidedByName: { type: String, trim: true, default: null },
  decidedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'mandatory_course_removal_requests' });

schema.index({ student: 1, course: 1, status: 1 });
schema.index({ status: 1, createdAt: -1 });
schema.index({ 'requestedBy.user': 1, status: 1, createdAt: -1 });
schema.index({ studentId: 1, status: 1 });
schema.index({ courseCode: 1, status: 1 });
schema.index({ student: 1, course: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });

export default mongoose.model('MandatoryCourseRemovalRequest', schema);
