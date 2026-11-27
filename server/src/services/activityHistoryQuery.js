import { ACTIVITY_HISTORY_SOURCE } from './activityHistorySources.js';
import { escapeRegex, positiveInteger } from '../utils/p7Helpers.js';
import { startOfDay } from './financialRecordQuery.js';

// Requirement 125 (Person 7): turns request query parameters into a schedule activity
// history query. Requirement 126 (export the displayed history) reuses it unchanged, so the
// export always matches what is on screen.

export const DEFAULT_ACTIVITY_HISTORY_PAGE_SIZE = 20;
export const MAX_ACTIVITY_HISTORY_PAGE_SIZE = 100;
// `any` (the default) matches any of the three.
export const ACTIVITY_HISTORY_SEARCH_FIELDS = ['any', 'studentId', 'staffName', 'staffEmail'];
export const MAX_ACTIVITY_HISTORY_SEARCH_LENGTH = 100;
// Requirement 124: the recorded action types.
export const ACTIVITY_HISTORY_ACTIONS = ['Processed', 'Reopened'];

// `code` is INVALID_INPUT; routes answer it with 400.
export class ActivityHistoryError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ActivityHistoryError';
    this.code = code;
  }
}

const invalid = (message) => { throw new ActivityHistoryError('INVALID_INPUT', message); };

function readSearch(params) {
  const { q, field } = params;
  if (q !== undefined && typeof q !== 'string') invalid('q must be a single text value.');
  if (field !== undefined && (typeof field !== 'string' || !ACTIVITY_HISTORY_SEARCH_FIELDS.includes(field))) {
    invalid(`field must be one of: ${ACTIVITY_HISTORY_SEARCH_FIELDS.join(', ')}.`);
  }
  const text = (q ?? '').trim();
  if (text.length > MAX_ACTIVITY_HISTORY_SEARCH_LENGTH) invalid(`q can be at most ${MAX_ACTIVITY_HISTORY_SEARCH_LENGTH} characters.`);
  return { text, field: field ?? 'any' };
}

function searchCondition({ text, field }) {
  const fields = ACTIVITY_HISTORY_SOURCE.fields;
  const byField = {
    // Student IDs are matched exactly.
    studentId: { [fields.studentId]: text },
    // Staff names: case-insensitive, anywhere in the name.
    staffName: { [fields.staffName]: new RegExp(escapeRegex(text), 'i') },
    // Staff emails: the whole address or its beginning. Emails are stored lowercase (they are
    // copied from User.email, which is lowercase), so the input is lowercased and matched with
    // an anchored, case-SENSITIVE regex: unlike a case-insensitive one, a ^prefix regex can
    // use an index on staffEmail, should one exist.
    staffEmail: { [fields.staffEmail]: new RegExp(`^${escapeRegex(text.toLowerCase())}`) },
  };
  return field === 'any' ? { $or: Object.values(byField) } : byField[field];
}

// Requirement 124: action types (one or several) to include.
function readActions(value) {
  const values = value === undefined ? [] : Array.isArray(value) ? value : [value];
  if (values.some((item) => typeof item !== 'string' || !ACTIVITY_HISTORY_ACTIONS.includes(item))) {
    invalid(`action must be one of: ${ACTIVITY_HISTORY_ACTIONS.join(', ')}.`);
  }
  return [...new Set(values)];
}

// Requirement 124: an inclusive date range of calendar days (YYYY-MM-DD) in the university's
// time zone, exactly as the financial records filter reads it.
function readDay(value, name) {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string') invalid(`${name} must be a single date.`);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) invalid(`${name} must be a date written as YYYY-MM-DD.`);
  const [year, month, day] = match.slice(1).map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) invalid(`${name} is not a real date.`);
  return { text: value.trim(), year, month, day };
}

function readDateRange(params, timeZone) {
  const from = readDay(params.dateFrom, 'dateFrom');
  const to = readDay(params.dateTo, 'dateTo');
  if (from && to && from.text > to.text) invalid('dateFrom must be on or before dateTo.');
  const range = {};
  if (from) range.$gte = startOfDay(from.year, from.month, from.day, timeZone);
  if (to) range.$lt = startOfDay(to.year, to.month, to.day + 1, timeZone);
  return Object.keys(range).length ? range : null;
}

export function buildActivityHistoryQuery(params = {}, { timeZone = process.env.UNIVERSITY_TIMEZONE ?? 'Africa/Cairo' } = {}) {
  const page = params.page === undefined ? 1 : positiveInteger(params.page, 'page', invalid);
  const requestedLimit = params.limit === undefined
    ? DEFAULT_ACTIVITY_HISTORY_PAGE_SIZE
    : positiveInteger(params.limit, 'limit', invalid);
  const limit = Math.min(requestedLimit, MAX_ACTIVITY_HISTORY_PAGE_SIZE);
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) invalid('page is too large.');

  const conditions = [];
  const search = readSearch(params);
  if (search.text) conditions.push(searchCondition(search));
  const actions = readActions(params.action);
  if (actions.length) conditions.push({ [ACTIVITY_HISTORY_SOURCE.fields.action]: { $in: actions } });
  const range = readDateRange(params, timeZone);
  if (range) conditions.push({ [ACTIVITY_HISTORY_SOURCE.fields.createdAt]: range });

  return {
    filter: conditions.length ? { $and: conditions } : {},
    // Newest first; _id breaks ties so pages never overlap or skip an entry.
    sort: { [ACTIVITY_HISTORY_SOURCE.fields.createdAt]: -1, _id: -1 },
    page,
    limit,
    skip,
  };
}
