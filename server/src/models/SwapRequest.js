import mongoose from 'mongoose';

export const SWAP_STATUSES = ['Open', 'Completed', 'Withdrawn', 'Expired'];

// Requirements 35-39: whole-schedule swap request between two Normal Students.
// The requester's identity is stored but must never be returned to other students.
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  currentGroup: { type: String, required: true },
  currentTemplate: { type: mongoose.Schema.Types.ObjectId, ref: 'StandardScheduleTemplate', required: true },
  courseCodes: { type: [String], required: true },
  currentSchedule: { type: [mongoose.Schema.Types.Mixed], default: [] },
  desiredGroups: {
    type: [{ template: { type: mongoose.Schema.Types.ObjectId, ref: 'StandardScheduleTemplate', required: true }, groupNumber: { type: String, required: true }, _id: false }],
    validate: (value) => value.length > 0,
  },
  status: { type: String, enum: SWAP_STATUSES, default: 'Open', required: true },
  completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  completedAt: { type: Date, default: null },
  completedGroup: { type: String, default: null },
  withdrawnAt: { type: Date, default: null },
  expiredAt: { type: Date, default: null },
}, { timestamps: true, collection: 'schedule_swap_requests' });
// A student may have only one active (Open) swap request.
schema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: 'Open' } });
schema.index({ status: 1, term: 1, 'desiredGroups.template': 1 });
export default mongoose.model('SwapRequest', schema);
