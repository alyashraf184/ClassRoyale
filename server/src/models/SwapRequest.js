import mongoose from 'mongoose';

const swapRequestSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    term: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Term',
      required: true,
    },
    sourceTemplate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StandardScheduleTemplate',
      required: true,
    },
    destinationTemplate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StandardScheduleTemplate',
      required: true,
    },
    status: {
      type: String,
      enum: ['open', 'completed', 'withdrawn', 'expired'],
      default: 'open',
      required: true,
    },
    requestedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'swap_requests',
  },
);

swapRequestSchema.index(
  { student: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'open' },
  },
);

export default mongoose.model('SwapRequest', swapRequestSchema);
