
import mongoose from 'mongoose';

const scheduleActivityHistorySchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  studentId: {
    type: String,
    required: true,
  },
  action: {
    type: String,
    enum: ['Processed', 'Reopened'],
    required: true,
  },
  scheduleVersion: {
    type: Number,
    required: true,
  },
  staff: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  staffName: {
    type: String,
    required: true,
  },
  staffEmail: {
    type: String,
    required: true,
  },
  staffRole: {
    type: String,
    enum: ['advisor', 'coordinator', 'administrator'],
    required: true,
  },
  reason: {
    type: String,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

scheduleActivityHistorySchema.index({
  student: 1,
  createdAt: -1,
});

export default mongoose.model(
  'ScheduleActivityHistory',
  scheduleActivityHistorySchema
);
