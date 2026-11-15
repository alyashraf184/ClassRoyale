import mongoose from 'mongoose';

export const EXTRA_HOURS_STATUSES = [
  'Pending', // Waiting for Coordinator
  'Approved', // Coordinator approved, waiting for student payment choice
  'Rejected', // Coordinator rejected
  'Awaiting Payment Choice', // Student needs to choose wallet/installment
  'Paid', // Student paid via wallet/gateway
  'Deferred', // Student chose installment
  'Withdrawn', // Advisor withdrew it before approval
  'Cancelled', // Cancelled by admin/coordinator
  'Refunded', // Refunded by admin
];

const extraHoursRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    
    // The courses the student wants to add
    courses: [{
      course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
      courseCode: { type: String, required: true },
      courseName: { type: String, required: true },
      creditHours: { type: Number, required: true },
      isRepeat: { type: Boolean, required: true }, // Determines EGP 1000 vs 800
      costMinor: { type: Number, required: true }, // Cost in piastres (e.g., 1000 EGP = 100000)
    }],

    totalCreditHours: { type: Number, required: true },
    totalCostMinor: { type: Number, required: true },

    status: { 
      type: String, 
      enum: EXTRA_HOURS_STATUSES, 
      default: 'Pending' 
    },
    
    coordinatorNote: { type: String, trim: true },
    coordinatorDecisionAt: { type: Date },
    
    settlementOption: { 
      type: String, 
      enum: ['Wallet', 'Gateway', 'Installment', null], 
      default: null 
    },
    
    // Reference to the wallet transaction or gateway payment
    paymentReference: { type: String, trim: true }, 
  },
  { timestamps: true, collection: 'extra_hours_requests' }
);

// Prevent duplicate pending requests for the same student in the same term
extraHoursRequestSchema.index(
  { student: 1, term: 1, status: 1 }, 
  { unique: true, partialFilterExpression: { status: 'Pending' } }
);

export default mongoose.model('ExtraHoursRequest', extraHoursRequestSchema);