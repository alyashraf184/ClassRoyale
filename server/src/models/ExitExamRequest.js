import mongoose from 'mongoose';

export const EXIT_EXAM_REASON_TYPES = ['not_offered', 'no_valid_placement', 'other'];
export const EXIT_EXAM_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'];
export const EXIT_EXAM_EXPLANATION_MAX_LENGTH = 500;

// Requirements 108-109, 115. An Advisor requests that a student's single remaining failed
// course be represented by an exit exam in the graduation plan, because it cannot be placed
// in the next Winter, Spring or Summer term. A Coordinator then approves or rejects it.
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
  reasonType: { type: String, enum: EXIT_EXAM_REASON_TYPES, required: true },
  explanation: {
    type: String, required: true, trim: true, minlength: 5, maxlength: EXIT_EXAM_EXPLANATION_MAX_LENGTH,
  },
  status: { type: String, enum: EXIT_EXAM_STATUSES, required: true, default: 'pending' },
  responseNote: { type: String, trim: true, maxlength: 500, default: null },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  decidedByName: { type: String, trim: true, default: null },
  decidedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'exit_exam_requests' });

schema.index({ student: 1, status: 1 });
schema.index({ status: 1, createdAt: -1 });
schema.index({ 'requestedBy.user': 1, status: 1, createdAt: -1 });
schema.index({ studentId: 1, status: 1 });
schema.index({ courseCode: 1, status: 1 });
// A student may have only one active exit-exam request at a time. partialFilterExpression
// does not support $in, so pending and approved each get their own unique partial index. Both
// share the same key pattern, so each needs an explicit name or Mongoose warns about a
// (harmless, intentional) duplicate.
schema.index({ student: 1 }, {
  unique: true, partialFilterExpression: { status: 'pending' }, name: 'student_1',
});
schema.index({ student: 1 }, {
  unique: true, partialFilterExpression: { status: 'approved' }, name: 'student_1_approved_unique',
});

export default mongoose.model('ExitExamRequest', schema);
