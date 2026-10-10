import mongoose from 'mongoose';

export const MANDATORY_REMOVAL_STATUSES = ['approved', 'revoked'];

// Requirement 61: the decision that a failed or unattended course is NOT mandatory for one
// student. The mandatory-course candidates page only reads this collection.
//
// Integration contract for the future mandatory-course-removal request workflow: when a
// removal request is approved, insert a document here with status 'approved', the approver's
// snapshot and, optionally, the source request in sourceModel/sourceId. When an approval is
// withdrawn, set its status to 'revoked' (do not delete it); the course is mandatory again.
// A later approval for the same student and course is a new document.
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  courseCode: { type: String, required: true, uppercase: true, trim: true },
  status: { type: String, enum: MANDATORY_REMOVAL_STATUSES, required: true },
  // Name and role are snapshots, so the decision stays readable if the account changes.
  approvedBy: {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fullName: { type: String, trim: true, default: null },
    role: { type: String, trim: true, default: null },
  },
  approvedAt: { type: Date, required: true },
  reason: { type: String, trim: true, maxlength: 500, default: null },
  sourceModel: { type: String, trim: true, default: null },
  sourceId: { type: mongoose.Schema.Types.ObjectId, default: null },
}, { timestamps: true, collection: 'mandatory_course_removals' });
// At most one approval in force per student and course; revoked ones are kept as history.
schema.index({ student: 1, course: 1 }, { unique: true, partialFilterExpression: { status: 'approved' } });
export default mongoose.model('MandatoryCourseRemoval', schema);
