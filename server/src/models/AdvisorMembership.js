import mongoose from 'mongoose';

// Advising membership is separate from User.isActive, which controls account login.
// Removal retains this record and the User so identity/history survive.
const advisorMembershipSchema = new mongoose.Schema(
  {
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    status: { type: String, enum: ['active', 'removed'], default: 'active', required: true },
    removedStudentAssignments: {
      type: [{
        student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        advisorAssignmentVersion: { type: Number, required: true, default: 0 },
      }],
      default: [],
    },
    history: {
      type: [{
        action: { type: String, enum: ['added', 'removed'], required: true },
        performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        performedAt: { type: Date, required: true },
        email: {
          recipient: String,
          fullName: String,
          status: { type: String, enum: ['not_requested', 'pending', 'sending', 'sent', 'failed'], default: 'not_requested' },
          attempts: { type: Number, default: 0 },
          lockedUntil: Date,
          sentAt: Date,
        },
      }],
      default: [],
    },
  },
  { timestamps: true, collection: 'advisor_memberships' },
);

export default mongoose.model('AdvisorMembership', advisorMembershipSchema);
