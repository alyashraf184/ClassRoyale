import mongoose from 'mongoose';

// Requirements 98–99 (Person 7): turns request query parameters into a financial-record query.
//
// Reqs 100 (filters) and 127 (export of filtered records) extend buildFinancialRecordQuery by
// pushing more conditions into `conditions`. Conditions are written against the normalised
// record fields from financialRecordSources.js, never P6 names:
//   studentRef, requestId, amountMinor, settlementOption,
//   reference.type, reference.value, relevantDate, status
// plus studentUser.studentProfile.studentId once the student join runs before the filter
// (set `joinStudentsBeforeFilter` whenever a condition reads a studentUser field).

export const DEFAULT_FINANCIAL_RECORD_PAGE_SIZE = 20;
export const MAX_FINANCIAL_RECORD_PAGE_SIZE = 100;

// Requirement 99: what `q` is matched against. `any` (the default) matches any of the four.
export const FINANCIAL_RECORD_SEARCH_FIELDS = ['any', 'studentId', 'requestId', 'transactionReference', 'deferredReference'];
export const MAX_FINANCIAL_RECORD_SEARCH_LENGTH = 100;

// `code` is INVALID_INPUT (routes answer 400) or NOT_FOUND (routes answer 404).
export class FinancialRecordError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'FinancialRecordError';
    this.code = code;
  }
}

const invalid = (message) => { throw new FinancialRecordError('INVALID_INPUT', message); };

// Query values must be one plain positive whole number; anything else is refused.
function positiveInteger(value, name) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,14}$/.test(value)) invalid(`${name} must be a positive whole number.`);
  return Number(value);
}

// Every regex built from user input goes through this: the text is matched literally.
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Strictly 24 hex characters. (mongoose.isValidObjectId also accepts any 12-character string.)
const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

// Requirement 101: a record ID must be a well-formed ObjectId before it is ever cast.
export function readFinancialRecordId(value) {
  if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) invalid('The record ID is not valid.');
  return new mongoose.Types.ObjectId(value);
}

// A condition no record satisfies; used when the searched value can never match.
const MATCH_NOTHING = { _id: { $in: [] } };

function readSearch(params) {
  const { q, field } = params;
  if (q !== undefined && typeof q !== 'string') invalid('q must be a single text value.');
  if (field !== undefined && (typeof field !== 'string' || !FINANCIAL_RECORD_SEARCH_FIELDS.includes(field))) {
    invalid(`field must be one of: ${FINANCIAL_RECORD_SEARCH_FIELDS.join(', ')}.`);
  }
  const text = (q ?? '').trim();
  if (text.length > MAX_FINANCIAL_RECORD_SEARCH_LENGTH) invalid(`q can be at most ${MAX_FINANCIAL_RECORD_SEARCH_LENGTH} characters.`);
  return { text, field: field ?? 'any' };
}

function searchCondition({ text, field }) {
  const pattern = new RegExp(escapeRegex(text), 'i');
  // Request IDs are matched exactly, and only once the text is a well-formed ObjectId,
  // so a partial or malformed ID simply matches nothing instead of failing a cast.
  const requestId = OBJECT_ID_PATTERN.test(text) ? new mongoose.Types.ObjectId(text) : null;
  const byField = {
    studentId: { 'studentUser.studentProfile.studentId': pattern },
    requestId: requestId ? { requestId } : null,
    transactionReference: { 'reference.type': 'transaction', 'reference.value': pattern },
    deferredReference: { 'reference.type': 'deferred', 'reference.value': pattern },
  };
  if (field !== 'any') return byField[field] ?? MATCH_NOTHING;
  return { $or: Object.values(byField).filter(Boolean) };
}

export function buildFinancialRecordQuery(params = {}) {
  const page = params.page === undefined ? 1 : positiveInteger(params.page, 'page');
  const requestedLimit = params.limit === undefined
    ? DEFAULT_FINANCIAL_RECORD_PAGE_SIZE
    : positiveInteger(params.limit, 'limit');
  const limit = Math.min(requestedLimit, MAX_FINANCIAL_RECORD_PAGE_SIZE);
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) invalid('page is too large.');

  const conditions = [];
  let joinStudentsBeforeFilter = false;

  // Requirement 99: search by student ID, request ID, transaction or deferred-charge reference.
  const search = readSearch(params);
  if (search.text) {
    conditions.push(searchCondition(search));
    // The GUC student ID lives on the user, so the student join must run before filtering.
    joinStudentsBeforeFilter = search.field === 'any' || search.field === 'studentId';
  }

  return {
    filter: conditions.length ? { $and: conditions } : {},
    joinStudentsBeforeFilter,
    // Newest first; _id breaks ties so pages never overlap or skip a record.
    sort: { relevantDate: -1, _id: -1 },
    page,
    limit,
    skip,
  };
}
