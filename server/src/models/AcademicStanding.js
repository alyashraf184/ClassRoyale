import mongoose from 'mongoose';

const warningSchema = new mongoose.Schema({
  status: { type: String, enum: ['pending', 'sending', 'sent', 'failed'], default: 'pending' },
  attempts: { type: Number, default: 0 },
  sentAt: { type: Date, default: null },
  lockedUntil: { type: Date, default: null },
  lastError: { type: String, default: null },
}, { _id: false });

const academicStandingSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  standing: { type: String, required: true, trim: true },
  probationWarning: { type: warningSchema, default: null },
}, {
  timestamps: true,
  collection: 'academic_standings',
});

academicStandingSchema.index({ student: 1, term: 1 }, { unique: true });
academicStandingSchema.index({ student: 1, createdAt: -1 });

export default mongoose.model('AcademicStanding', academicStandingSchema);
