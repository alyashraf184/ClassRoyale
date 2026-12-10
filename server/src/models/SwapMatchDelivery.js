import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  request: { type: mongoose.Schema.Types.ObjectId, ref: 'SwapRequest', required: true },
  template: { type: mongoose.Schema.Types.ObjectId, ref: 'StandardScheduleTemplate', required: true },
  sentAt: { type: Date, default: null },
  lockedUntil: { type: Date, default: null },
  claim: String,
  attempts: { type: Number, default: 0 },
  nextAttemptAt: { type: Date, default: () => new Date(0) },
}, { timestamps: true });
schema.index({ student: 1, request: 1, template: 1 }, { unique: true });

export default mongoose.model('SwapMatchDelivery', schema);
