// Requirement 98 (Person 7): the ONLY place that names Person 6's extra-hours data.
//
// Person 6 (reqs 83–97) keeps every extra-hours charge on the request itself, in the
// `extra_hours_requests` collection (model ExtraHoursRequest): a request settled by Wallet or
// Gateway has status `Paid`, one added to the next installment has status `Deferred`, and
// requirement 102 (P7) moves them to `Refunded` / `Cancelled`. So both "sources" below read the
// same collection; `baseMatch` picks out each source's requests. See docs/p7/P6_CONTRACT.md.
//
// The query builder, service, route and page read only the normalised fields produced by
// normaliseSourceStage below. P7 reads these documents with the raw driver; only
// requirement 102 (extraHoursReversalService.js) writes to them.

// The Person 6 collection P7 reads, in ONE place.
export const P6_COLLECTIONS = {
  requests: 'extra_hours_requests',
};

export const SETTLEMENT_OPTIONS = {
  pay_now: 'Paid now',
  defer_to_next_installment: 'Deferred to next installment',
};

// Person 6's settlementOption values behind each P7 settlement option.
export const P6_SETTLEMENT_METHODS = {
  pay_now: ['Wallet', 'Gateway'],
  defer_to_next_installment: ['Installment'],
};

export const REFERENCE_TYPES = ['transaction', 'deferred'];

// Requirement 100: the status values each source can hold, exactly as Person 6 stores them.
// `Refunded` and `Cancelled` are set by requirement 102.
export const FINANCIAL_RECORD_STATUSES = {
  payment: ['Paid', 'Refunded'],
  deferred_charge: ['Deferred', 'Cancelled'],
};

const REQUEST_FIELDS = {
  student: 'student',
  // The record IS the request, so the request ID is the document's own _id.
  request: '_id',
  amountMinor: 'totalCostMinor',
  reference: 'paymentReference',
  // Person 6 stores no settlement date; the last change to the request is the closest.
  relevantDate: 'updatedAt',
  status: 'status',
};

export const FINANCIAL_RECORD_SOURCES = [
  {
    key: 'payment',
    collection: P6_COLLECTIONS.requests,
    baseMatch: { settlementOption: { $in: P6_SETTLEMENT_METHODS.pay_now }, status: { $in: FINANCIAL_RECORD_STATUSES.payment } },
    settlementOption: 'pay_now',
    referenceType: 'transaction',
    fields: REQUEST_FIELDS,
  },
  {
    key: 'deferred_charge',
    collection: P6_COLLECTIONS.requests,
    baseMatch: {
      settlementOption: { $in: P6_SETTLEMENT_METHODS.defer_to_next_installment },
      status: { $in: FINANCIAL_RECORD_STATUSES.deferred_charge },
    },
    settlementOption: 'defer_to_next_installment',
    referenceType: 'deferred',
    fields: REQUEST_FIELDS,
  },
];

// Requirement 101: the extra-hours request a charge belongs to (the same document).
export const FINANCIAL_RECORD_REQUEST_SOURCE = {
  collection: P6_COLLECTIONS.requests,
  fields: {
    hoursRequested: 'totalCreditHours',
    status: 'status',
    submittedAt: 'createdAt',
    decidedAt: 'coordinatorDecisionAt',
  },
};

// Requirement 101: source-specific details shown only on the details view, read from the
// raw source document: how the student settled (Wallet, Gateway or Installment).
export const FINANCIAL_RECORD_DETAIL_FIELDS = {
  payment: { method: 'settlementOption' },
  deferred_charge: { method: 'settlementOption' },
};

// Maps one source's documents onto the shared record shape every later stage uses:
// { _id, sourceKey, studentRef, requestId, amountMinor, settlementOption,
//   reference: { type, value }, relevantDate, status }.
export function normaliseSourceStage(source) {
  const field = (name) => `$${source.fields[name]}`;
  return {
    $project: {
      _id: 1,
      sourceKey: { $literal: source.key },
      studentRef: { $ifNull: [field('student'), null] },
      requestId: { $ifNull: [field('request'), null] },
      amountMinor: { $ifNull: [field('amountMinor'), null] },
      settlementOption: { $literal: source.settlementOption },
      reference: {
        type: { $literal: source.referenceType },
        value: { $ifNull: [field('reference'), null] },
      },
      relevantDate: { $ifNull: [field('relevantDate'), '$createdAt'] },
      status: { $ifNull: [field('status'), null] },
    },
  };
}
