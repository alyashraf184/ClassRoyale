import mongoose from 'mongoose';
import { WALLET_CURRENCY } from './WalletTransaction.js';

// Requirement 102 (Person 7): the retained history of every refund of a paid extra-hours
// charge and every cancellation of an unpaid deferred one. Append-only: a document is created
// once, in the same transaction that reverses the charge, and never changed or deleted.
// The unique index on `request` is what guarantees a charge is never reversed twice.

export const EXTRA_HOURS_REVERSAL_KINDS = ['refund', 'cancellation'];
export const MAX_REVERSAL_REASON_LENGTH = 500;

const courseSchema = new mongoose.Schema({
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  courseCode: { type: String, default: null },
  creditHours: { type: Number, default: null },
  // Kept courses only: why the course was not removed from the schedule.
  note: { type: String, default: null },
}, { _id: false });

const schema = new mongoose.Schema({
  request: { type: mongoose.Schema.Types.ObjectId, ref: 'ExtraHoursRequest', required: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', default: null },
  kind: { type: String, enum: EXTRA_HOURS_REVERSAL_KINDS, required: true },
  amountMinor: { type: Number, required: true },
  currency: { type: String, enum: [WALLET_CURRENCY], default: WALLET_CURRENCY },
  // How the student had settled the charge (Person 6's settlementOption) and its reference.
  settlementMethod: { type: String, required: true },
  chargeReference: { type: String, default: null },
  previousStatus: { type: String, required: true },
  newStatus: { type: String, required: true },
  reason: { type: String, required: true, trim: true, maxlength: MAX_REVERSAL_REASON_LENGTH },
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  performedByRole: { type: String, enum: ['coordinator', 'administrator'], required: true },
  // Refunds only: the wallet credit (null for cancellations, which never credit the wallet).
  walletTransaction: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletTransaction', default: null },
  refundReference: { type: String, default: null },
  // The extra credit hours this request had granted, which no longer count.
  revokedCreditHours: { type: Number, required: true },
  // The student's open (not finalized) draft for the term, if any: its courses from this
  // request were removed and it must be validated again.
  draft: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduleDraft', default: null },
  removedCourses: { type: [courseSchema], default: [] },
  keptCourses: { type: [courseSchema], default: [] },
}, { timestamps: { createdAt: true, updatedAt: false }, collection: 'extra_hours_reversals' });

schema.index({ request: 1 }, { unique: true });
schema.index({ student: 1, createdAt: -1 });

export default mongoose.model('ExtraHoursReversal', schema);
