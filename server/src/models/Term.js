import mongoose from 'mongoose';

export const TERM_SEASONS = ['Winter', 'Spring', 'Summer'];

const termSchema = new mongoose.Schema(
  {
    season: { type: String, required: true, enum: TERM_SEASONS },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    name: { type: String, required: true, unique: true, trim: true },
    termStart: { type: Date, required: true },
    termEnd: { type: Date, required: true },
    teachingStart: { type: Date, required: true },
    teachingEnd: { type: Date, required: true },
    advisingDeadline: { type: Date, required: true },
    swapDeadline: { type: Date, required: true },
  },
  {
    timestamps: true,
    collection: 'terms',
  },
);

termSchema.index({ termStart: -1 });

export default mongoose.model('Term', termSchema);
