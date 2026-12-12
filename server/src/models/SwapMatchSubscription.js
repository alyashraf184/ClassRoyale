import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  enabled: { type: Boolean, default: false },
  lastCheckedAt: { type: Date, default: null },
  lastSentAt: { type: Date, default: null },
  deliveryFailed: { type: Boolean, default: false },
}, { timestamps: true });

export default mongoose.model('SwapMatchSubscription', schema);
