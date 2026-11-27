import mongoose from 'mongoose';
import { escapeRegex, positiveInteger } from '../utils/p7Helpers.js';
import { FINANCIAL_RECORD_SOURCES, FINANCIAL_RECORD_STATUSES, SETTLEMENT_OPTIONS } from './financialRecordSources.js';

// Requirements 98–100 (Person 7): turns request query parameters into a financial-record
// query. The list, the export (req 127) and the counts all use this one builder, so the
// export always matches the screen.
//
// Filters are translated into each source's OWN field names and applied to that source
// before the sources are merged, so P6's indexes can be used:
//   sources: [{ source, rawMatch, studentSearch? }]
//     rawMatch       - conditions on the source's raw fields (date, status, student,
//                      request ID, reference), applied before the merge;
//     studentSearch  - present until the student-ID search is resolved: the GUC student ID
//                      lives on the user, so applyStudentIds turns the matching user _ids
//                      (looked up once, before the aggregation) into a `student: { $in }`
//                      condition in rawMatch. No per-record lookup is used for matching.
// A source the filters rule out (settlement option, status, reference type) is left out.

export const DEFAULT_FINANCIAL_RECORD_PAGE_SIZE = 20;
export const MAX_FINANCIAL_RECORD_PAGE_SIZE = 100;

// Requirement 99: what `q` is matched against. `any` (the default) matches any of the four.
export const FINANCIAL_RECORD_SEARCH_FIELDS = ['any', 'studentId', 'requestId', 'transactionReference', 'deferredReference'];
export const MAX_FINANCIAL_RECORD_SEARCH_LENGTH = 100;

// Requirement 100: every status any source can hold.
export const FINANCIAL_RECORD_STATUS_VALUES = [...new Set(Object.values(FINANCIAL_RECORD_STATUSES).flat())];

// `code` is INVALID_INPUT (routes answer 400) or NOT_FOUND (routes answer 404).
export class FinancialRecordError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'FinancialRecordError';
    this.code = code;
  }
}

const invalid = (message) => { throw new FinancialRecordError('INVALID_INPUT', message); };

// Optional text parameters: absent or empty means "not set"; anything but one string is refused.
function optionalText(value, name) {
  if (value === undefined) return '';
  if (typeof value !== 'string') invalid(`${name} must be a single text value.`);
  return value.trim();
}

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

// --- Requirement 100: dates -------------------------------------------------------------
// dateFrom / dateTo are calendar days (YYYY-MM-DD) in the university's time zone, and both
// are inclusive: dateTo covers that whole day.

function timeZoneOffsetMs(ms, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
  const wall = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return wall - Math.floor(ms / 1000) * 1000;
}

// The instant a calendar day starts in `timeZone`.
export function startOfDay(year, month, day, timeZone) {
  const midnightUtc = Date.UTC(year, month - 1, day);
  const first = midnightUtc - timeZoneOffsetMs(midnightUtc, timeZone);
  const second = midnightUtc - timeZoneOffsetMs(first, timeZone);
  return new Date(second);
}

function readDay(value, name) {
  const text = optionalText(value, name);
  if (!text) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) invalid(`${name} must be a date written as YYYY-MM-DD.`);
  const [year, month, day] = match.slice(1).map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    invalid(`${name} is not a real date.`);
  }
  return { text, year, month, day };
}

function readDateRange(params, timeZone) {
  const from = readDay(params.dateFrom, 'dateFrom');
  const to = readDay(params.dateTo, 'dateTo');
  if (from && to && from.text > to.text) invalid('dateFrom must be on or before dateTo.');
  const range = {};
  if (from) range.$gte = startOfDay(from.year, from.month, from.day, timeZone);
  if (to) range.$lt = startOfDay(to.year, to.month, to.day + 1, timeZone);
  return { from: from?.text ?? '', to: to?.text ?? '', range: Object.keys(range).length ? range : null };
}

// --- Requirement 100: settlement option and status ---------------------------------------

function readSettlementOption(value) {
  const text = optionalText(value, 'settlementOption');
  if (text && !Object.hasOwn(SETTLEMENT_OPTIONS, text)) {
    invalid(`settlementOption must be one of: ${Object.keys(SETTLEMENT_OPTIONS).join(', ')}.`);
  }
  return text;
}

function readStatus(value) {
  const text = optionalText(value, 'status');
  if (text && !FINANCIAL_RECORD_STATUS_VALUES.includes(text)) {
    invalid(`status must be one of: ${FINANCIAL_RECORD_STATUS_VALUES.join(', ')}.`);
  }
  return text;
}

// --- Per-source translation ------------------------------------------------------------

// One source's share of the query, or null when the filters rule the source out.
function sourceQuery(source, { range, settlementOption, status, search }) {
  if (settlementOption && source.settlementOption !== settlementOption) return null;
  if (status && !FINANCIAL_RECORD_STATUSES[source.key]?.includes(status)) return null;

  const fields = source.fields;
  const raw = [];
  let studentSearch = null;

  // The relevant date falls back to createdAt (see normaliseSourceStage); match it the same way.
  if (range) raw.push({ $or: [{ [fields.relevantDate]: range }, { [fields.relevantDate]: null, createdAt: range }] });
  if (status) raw.push({ [fields.status]: status });

  if (search.text) {
    const pattern = new RegExp(escapeRegex(search.text), 'i');
    // Request IDs are matched exactly, and only once the text is a well-formed ObjectId,
    // so a partial or malformed ID simply matches nothing instead of failing a cast.
    const requestId = OBJECT_ID_PATTERN.test(search.text) ? new mongoose.Types.ObjectId(search.text) : null;
    switch (search.field) {
      case 'requestId':
        raw.push(requestId ? { [fields.request]: requestId } : MATCH_NOTHING);
        break;
      case 'transactionReference':
      case 'deferredReference': {
        const wanted = search.field === 'transactionReference' ? 'transaction' : 'deferred';
        if (source.referenceType !== wanted) return null;
        raw.push({ [fields.reference]: pattern });
        break;
      }
      case 'studentId':
        // Only records of the matching students (resolved by applyStudentIds).
        studentSearch = { mode: 'only' };
        break;
      default: // any: the matching students, the request ID, or the reference.
        studentSearch = {
          mode: 'or',
          alternatives: [
            ...(requestId ? [{ [fields.request]: requestId }] : []),
            { [fields.reference]: pattern },
          ],
        };
    }
  }

  return {
    source,
    rawMatch: raw.length ? { $and: raw } : {},
    ...(studentSearch ? { studentSearch } : {}),
  };
}

// Turns the student-ID part of a search into conditions on each source's own student
// field, given the _ids of the users whose GUC student ID matches. With no matching users,
// a student-ID-only search leaves no sources (an empty result without reading them), and an
// "any field" search keeps only its request-ID and reference alternatives.
export function applyStudentIds(query, studentIds) {
  if (!query.studentSearchPattern) return query;
  const sources = query.sources.map((part) => {
    const { studentSearch, ...rest } = part;
    if (!studentSearch) return rest;
    const studentCondition = studentIds.length ? { [part.source.fields.student]: { $in: studentIds } } : null;
    let condition;
    if (studentSearch.mode === 'only') {
      if (!studentCondition) return null;
      condition = studentCondition;
    } else {
      condition = { $or: [...(studentCondition ? [studentCondition] : []), ...studentSearch.alternatives] };
    }
    return { ...rest, rawMatch: { $and: [...(part.rawMatch.$and ?? []), condition] } };
  }).filter(Boolean);
  return { ...query, sources, studentSearchPattern: null };
}

export function buildFinancialRecordQuery(params = {}, { timeZone = process.env.UNIVERSITY_TIMEZONE ?? 'Africa/Cairo' } = {}) {
  const page = params.page === undefined ? 1 : positiveInteger(params.page, 'page', invalid);
  const requestedLimit = params.limit === undefined
    ? DEFAULT_FINANCIAL_RECORD_PAGE_SIZE
    : positiveInteger(params.limit, 'limit', invalid);
  const limit = Math.min(requestedLimit, MAX_FINANCIAL_RECORD_PAGE_SIZE);
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) invalid('page is too large.');

  // Requirement 99: search. Requirement 100: filters. All are combined with AND.
  const search = readSearch(params);
  const dates = readDateRange(params, timeZone);
  const settlementOption = readSettlementOption(params.settlementOption);
  const status = readStatus(params.status);

  const sources = FINANCIAL_RECORD_SOURCES
    .map((source) => sourceQuery(source, { range: dates.range, settlementOption, status, search }))
    .filter(Boolean);

  // The GUC student-ID pattern to resolve against users (same partial, case-insensitive
  // match as before), or null when the search does not involve the student ID.
  const searchesStudents = search.text && (search.field === 'studentId' || search.field === 'any') && sources.length > 0;

  return {
    sources,
    studentSearchPattern: searchesStudents ? new RegExp(escapeRegex(search.text), 'i') : null,
    filters: { q: search.text, field: search.field, dateFrom: dates.from, dateTo: dates.to, settlementOption, status },
    // Newest first; _id breaks ties so pages never overlap or skip a record.
    sort: { relevantDate: -1, _id: -1 },
    page,
    limit,
    skip,
  };
}
