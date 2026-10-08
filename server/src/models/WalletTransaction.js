import mongoose from 'mongoose';
import { ADVISING_REQUEST_TYPES } from './AdvisingRequest.js';

export const WALLET_CURRENCY = 'EGP';
export const WALLET_DIRECTIONS = ['credit', 'debit'];
// A refund is always a credit and a payment is always a debit.
export const WALLET_KIND_DIRECTION = { refund: 'credit', payment: 'debit' };
export const WALLET_RELATED_TYPES = ['request', 'payment'];
export const MAX_WALLET_LABEL_LENGTH = 120;

// Requirement 89: an append-only ledger, one document per refund credit or payment debit.
// Amounts are whole piastres (1 EGP = 100), never fractions. There is no separate balance
// field to drift: a student's balance is `balanceAfterMinor` of their highest-`seq` entry,
// or 0 without entries. Entries are written ONLY by postWalletTransaction in
// services/walletService.js and are never updated or deleted.
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  // 1, 2, 3… per student, in posting order.
  seq: { type: Number, required: true, min: 1, validate: { validator: Number.isSafeInteger, message: 'seq must be a whole number.' } },
  direction: { type: String, enum: WALLET_DIRECTIONS, required: true },
  kind: { type: String, enum: Object.keys(WALLET_KIND_DIRECTION), required: true },
  amountMinor: {
    type: Number, required: true,
    validate: { validator: (value) => Number.isSafeInteger(value) && value > 0, message: 'The amount must be a positive whole number of piastres.' },
  },
  balanceAfterMinor: {
    type: Number, required: true,
    validate: { validator: (value) => Number.isSafeInteger(value) && value >= 0, message: 'The balance must be a whole number of piastres and cannot be negative.' },
  },
  currency: { type: String, enum: [WALLET_CURRENCY], required: true, default: WALLET_CURRENCY },
  // What the money relates to. sourceModel and sourceId identify the refunding request or
  // the payment in the module that posted it; they are never shown to the student.
  related: {
    type: { type: String, enum: WALLET_RELATED_TYPES, required: true },
    sourceModel: { type: String, required: true, trim: true, maxlength: 60 },
    sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
    requestType: { type: String, enum: Object.keys(ADVISING_REQUEST_TYPES), default: null },
    label: { type: String, required: true, trim: true, maxlength: MAX_WALLET_LABEL_LENGTH },
    reference: { type: String, trim: true, maxlength: 40, default: null },
  },
  occurredAt: { type: Date, required: true },
}, { timestamps: true, collection: 'wallet_transactions' });

// Serialises concurrent posts: two posts can never take the same position in one wallet.
schema.index({ student: 1, seq: 1 }, { unique: true });
// Idempotency: the same refund or payment can never be posted twice.
schema.index({ 'related.sourceModel': 1, 'related.sourceId': 1, kind: 1 }, { unique: true });
schema.index({ student: 1, seq: -1 });

schema.pre('validate', function requireMatchingDirection() {
  if (this.kind && this.direction && WALLET_KIND_DIRECTION[this.kind] !== this.direction) {
    this.invalidate('direction', 'A refund must be a credit and a payment must be a debit.');
  }
});

// Append-only: a posted entry is history. Corrections are new entries, never edits.
function refuseChange() {
  throw new Error('Wallet transactions are append-only and cannot be changed or deleted.');
}
schema.pre('save', function refuseResave() { if (!this.isNew) refuseChange(); });
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'], refuseChange);
schema.pre('deleteOne', { document: true, query: false }, refuseChange);

export default mongoose.model('WalletTransaction', schema);
