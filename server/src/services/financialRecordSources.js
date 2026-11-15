// Requirement 98 (Person 7): the ONLY place that names Person 6's extra-hours data.
//
// Person 6's models (reqs 83–97) do not exist yet, so these collection and field names are
// an ASSUMED contract — see docs/p7/P6_CONTRACT.md. When P6 ships, change this file to
// match them; the query builder, service, route and page read only the normalised fields
// produced by normaliseSourceStage below.
//
// P7 only reads these collections (raw driver, no models registered here) and never writes.

// The Person 6 collection names P7 expects, in ONE place: if P6 names them differently,
// change them here. Missing collections are reported as meta.sourcesMissing (see
// financialRecordSourceCheck.js) instead of silently looking like "no records".
export const P6_COLLECTIONS = {
  payments: 'extra_hours_payments',
  deferredCharges: 'extra_hours_deferred_charges',
  requests: 'extra_hours_requests',
};

export const SETTLEMENT_OPTIONS = {
  pay_now: 'Paid now',
  defer_to_next_installment: 'Deferred to next installment',
};

export const REFERENCE_TYPES = ['transaction', 'deferred'];

// Requirement 100: the status values each source can hold (ASSUMED, see P6_CONTRACT.md).
// A status filter must be one of these; it also rules out sources that never hold it.
export const FINANCIAL_RECORD_STATUSES = {
  payment: ['paid'],
  deferred_charge: ['pending'],
};

export const FINANCIAL_RECORD_SOURCES = [
  {
    key: 'payment',
    collection: P6_COLLECTIONS.payments,
    settlementOption: 'pay_now',
    referenceType: 'transaction',
    fields: {
      student: 'student',
      request: 'request',
      amountMinor: 'amountMinor',
      reference: 'transactionReference',
      relevantDate: 'paidAt',
      status: 'status',
    },
  },
  {
    key: 'deferred_charge',
    collection: P6_COLLECTIONS.deferredCharges,
    settlementOption: 'defer_to_next_installment',
    referenceType: 'deferred',
    fields: {
      student: 'student',
      request: 'request',
      amountMinor: 'amountMinor',
      reference: 'chargeReference',
      relevantDate: 'deferredAt',
      status: 'status',
    },
  },
];

// Requirement 101: the extra-hours request a charge belongs to (ASSUMED — see the contract).
export const FINANCIAL_RECORD_REQUEST_SOURCE = {
  collection: P6_COLLECTIONS.requests,
  fields: {
    hoursRequested: 'requestedHours',
    status: 'status',
    submittedAt: 'submittedAt',
    decidedAt: 'decidedAt',
  },
};

// Requirement 101: source-specific details shown only on the details view, read from the
// raw source document. Deferred charges also name the installment they were added to.
export const FINANCIAL_RECORD_DETAIL_FIELDS = {
  payment: {},
  deferred_charge: { installment: 'installment' },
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
