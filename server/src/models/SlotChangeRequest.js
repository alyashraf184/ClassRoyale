import mongoose from 'mongoose';

const slotChangeRequestSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  reason: { type: String, trim: true, maxlength: 1000, default: '' },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'withdrawn', 'expired'], default: 'pending' },
  responseNote: { type: String, trim: true, maxlength: 1000, default: '' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'slot_change_requests' });

slotChangeRequestSchema.index({ student: 1, term: 1, status: 1 });

export default mongoose.model('SlotChangeRequest', slotChangeRequestSchema);
