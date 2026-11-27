import mongoose from 'mongoose';

export const EXTRA_HOURS_STATUSES = [
  'Pending', 'Approved', 'Rejected', 'Awaiting Payment Choice', 
  'Paid', 'Deferred', 'Withdrawn', 'Cancelled', 'Refunded'
];

const extraHoursRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    
    courses: [{
      course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
      courseCode: { type: String, required: true },
      courseName: { type: String, required: true },
      creditHours: { type: Number, required: true },
      isRepeat: { type: Boolean, required: true }, 
      costMinor: { type: Number, required: true }, 
    }],

    totalCreditHours: { type: Number, required: true },
    totalCostMinor: { type: Number, required: true },

    status: { type: String, enum: EXTRA_HOURS_STATUSES, default: 'Pending' },
    
    coordinatorNote: { type: String, trim: true },
    coordinatorDecisionAt: { type: Date },
    
    settlementOption: { type: String, enum: ['Wallet', 'Gateway', 'Installment', null], default: null },
    paymentReference: { type: String, trim: true },
    // Requirement 91: the Stripe (test-mode) Checkout session for a card payment. Only the
    // session id is kept: card numbers, CVVs and gateway credentials never reach the platform.
    gatewaySessionId: { type: String, trim: true, default: null },
    // When the student paid or deferred (requirements 91-92, 94, 98): unlike updatedAt, it does
    // not move when the request changes later (for example on a refund).
    settledAt: { type: Date, default: null },
    // Requirement 92: the installment a deferred charge was added to.
    installment: {
      type: new mongoose.Schema({
        label: { type: String, trim: true, required: true },
        term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', default: null },
        dueDate: { type: Date, default: null },
      }, { _id: false }),
      default: null,
    },
    // Requirements 91-92: the courses added to the open draft when the request was settled.
    appliedCourseCodes: { type: [String], default: [] },
  },
  { timestamps: true, collection: 'extra_hours_requests' }
);

// Prevent duplicate pending requests for the same student in the same term
extraHoursRequestSchema.index(
  { student: 1, term: 1, status: 1 }, 
  { unique: true, partialFilterExpression: { status: 'Pending' } }
);

export default mongoose.model('ExtraHoursRequest', extraHoursRequestSchema);