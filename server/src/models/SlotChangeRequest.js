import mongoose from 'mongoose';

export const SLOT_CHANGE_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'];
export const SLOT_CHANGE_COMPONENTS = ['lecture', 'tutorial', 'lab'];

const meetingSnapshot = new mongoose.Schema({ day: String, startTime: String, endTime: String, room: String }, { _id: false });
const slotSnapshot = new mongoose.Schema({ groupNumber: String, meetings: { type: [meetingSnapshot], default: [] } }, { _id: false });

// Requirements 40-47. The response block is written by the approve/reject action
// (Req 48, owned by another team member) and read here by Req 41.
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  draft: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduleDraft', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  courseCode: { type: String, required: true, trim: true, index: true },
  courseName: { type: String, trim: true },
  componentType: { type: String, enum: SLOT_CHANGE_COMPONENTS, required: true },
  currentSlot: { type: slotSnapshot, required: true },
  // The groups the student would accept, picked from the real alternatives (empty: any group that fits).
  preferredGroups: { type: [slotSnapshot], default: [] },
  // The student's reason for the change.
  preferenceNote: { type: String, trim: true, maxlength: 500, default: '' },
  status: { type: String, enum: SLOT_CHANGE_STATUSES, default: 'pending', required: true },
  withdrawnAt: { type: Date, default: null },
  response: {
    note: { type: String, trim: true, maxlength: 500, default: '' },
    respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    respondedByName: { type: String, default: null },
    respondedByRole: { type: String, default: null },
    respondedAt: { type: Date, default: null },
    replacementSlot: { type: slotSnapshot, default: null },
  },
}, { timestamps: true, collection: 'slot_change_requests' });
// One pending request per course component of a draft.
schema.index({ student: 1, draft: 1, course: 1, componentType: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
schema.index({ status: 1, createdAt: -1 });
export default mongoose.model('SlotChangeRequest', schema);
