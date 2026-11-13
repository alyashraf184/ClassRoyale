import mongoose from 'mongoose';

export const TERM_SLOTS = ['winter', 'spring', 'summer'];
export const GRADUATION_PLAN_STATUSES = ['draft', 'submitted', 'accepted'];

// Requirements 103-107, 110-114. An Advisor builds a draft assigning every remaining course
// to the next Winter, Spring or Summer term (one slot each, in that order - together one
// academic year, matching requirement 113's "complete within one year"). A draft is private
// to its creating Advisor until submitted. A Coordinator then accepts or rejects it; a
// rejection returns it to 'draft' for the same Advisor to correct, keeping the history below.
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  // Snapshot so requirement 112's search (by student ID) does not need a join.
  studentId: { type: String, trim: true, default: null },
  studentName: { type: String, required: true, trim: true },
  advisor: {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
  },
  status: { type: String, enum: GRADUATION_PLAN_STATUSES, required: true, default: 'draft' },
  assignments: {
    type: [{
      course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
      courseCode: { type: String, required: true, uppercase: true, trim: true },
      courseName: { type: String, required: true, trim: true },
      creditHours: { type: Number, required: true, min: 0.5, max: 12 },
      termSlot: { type: String, enum: TERM_SLOTS, required: true },
    }],
    default: [],
  },
  submittedAt: { type: Date, default: null },
  acceptedAt: { type: Date, default: null },
  lastDecision: {
    type: {
      decision: { type: String, enum: ['accepted', 'rejected'], required: true },
      responseNote: { type: String, trim: true, maxlength: 500, required: true },
      decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      decidedByName: { type: String, trim: true, required: true },
      decidedAt: { type: Date, required: true },
    },
    default: null,
  },
}, { timestamps: true, collection: 'graduation_plans' });

schema.index({ student: 1, 'advisor.user': 1 });
schema.index({ status: 1, createdAt: -1 });
schema.index({ 'advisor.user': 1, status: 1, updatedAt: -1 });
schema.index({ studentId: 1, status: 1 });
schema.index({ 'advisor.fullName': 1, status: 1 });
// At most one open draft per Advisor per student, and at most one plan in flight (submitted
// or accepted) per student at a time. partialFilterExpression does not support $in, so each
// status gets its own unique partial index; names must differ since the key pattern repeats.
schema.index({ student: 1, 'advisor.user': 1 }, {
  unique: true, partialFilterExpression: { status: 'draft' }, name: 'student_1_advisor.user_1_draft_unique',
});
schema.index({ student: 1 }, {
  unique: true, partialFilterExpression: { status: 'submitted' }, name: 'student_1_submitted_unique',
});
schema.index({ student: 1 }, {
  unique: true, partialFilterExpression: { status: 'accepted' }, name: 'student_1_accepted_unique',
});

export default mongoose.model('GraduationPlan', schema);
