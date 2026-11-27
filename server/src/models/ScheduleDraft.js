import mongoose from 'mongoose';
import User from './User.js';

const courseSchema = User.schema.path('studentProfile.processedSchedule.courses').schema.clone();
courseSchema.add({ requiredSlotTypes: { type: [String], enum: ['lecture', 'tutorial', 'lab'], default: ['lecture', 'tutorial', 'lab'] } });
const bachelorProjectSchema = new mongoose.Schema({
  season: { type: String, enum: ['Winter', 'Spring'], required: true },
  selectedAt: { type: Date, required: true },
}, { _id: false });
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  groupNumber: String,
  courses: { type: [courseSchema], default: [] },
  requiredCourses: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }], default: [] },
  mandatoryCourseSelectionCompleted: { type: Boolean, default: false },
  bachelorProject: { type: bachelorProjectSchema, default: null },
  validationIssues: { type: [{ message: String, blocking: { type: Boolean, default: true } }], default: [] },
  validatedAt: { type: Date, default: null },
  validatedFingerprint: { type: String, default: null },
  reviewFingerprint: { type: String, default: null },
  readyForStudentReviewAt: { type: Date, default: null },
  readyForStudentReviewBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  finalizedAt: { type: Date, default: null },
  workflowHistory: { type: [{
    action: { type: String, enum: ['processed', 'reopened'], required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, required: true },
    reason: { type: String, trim: true },
  }], default: [] },
}, { timestamps: true, collection: 'schedule_drafts' });
schema.index({ student: 1, updatedAt: -1 });
// At most one open (unfinalized) draft per student. Route checks give friendly messages, but
// only this index stops two simultaneous creates or reopens. `$type: 'null'` is used because
// partial indexes do not accept `finalizedAt: null`. Check existing data with
// `npm run check:open-drafts` before the index is first built.
schema.index({ student: 1 }, {
  name: 'one_open_draft_per_student',
  unique: true,
  partialFilterExpression: { finalizedAt: { $type: 'null' } },
});
schema.pre('save', function invalidateChangedReview() {
  if (!this.isNew && ['courses', 'requiredCourses', 'mandatoryCourseSelectionCompleted', 'bachelorProject', 'validationIssues', 'term'].some((field) => this.isModified(field))) {
    this.validatedAt = null; this.validatedFingerprint = null;
    this.readyForStudentReviewAt = null; this.readyForStudentReviewBy = null; this.reviewFingerprint = null;
  }
});
// A caller that re-fingerprints the changed schedule itself (an approved slot change, Req 48) passes
// { keepReview: true } so the review it has just carried over is not wiped.
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function invalidateQueryReview() {
  if (this.getOptions().keepReview) return;
  const update = this.getUpdate() ?? {};
  const paths = Object.keys(update).filter((key) => !key.startsWith('$'))
    .concat(...Object.values(update).filter((value) => value && typeof value === 'object').map((value) => Object.keys(value)));
  if (paths.some((key) => ['courses', 'requiredCourses', 'mandatoryCourseSelectionCompleted', 'bachelorProject', 'validationIssues', 'term'].some((field) => key === field || key.startsWith(`${field}.`)))) {
    update.$set = { ...update.$set, validatedAt: null, validatedFingerprint: null,
      readyForStudentReviewAt: null, readyForStudentReviewBy: null, reviewFingerprint: null };
    this.setUpdate(update);
  }
});
export default mongoose.model('ScheduleDraft', schema);
