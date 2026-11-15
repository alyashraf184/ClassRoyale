import { ACTIVITY_HISTORY_SOURCE } from './activityHistorySources.js';

// Requirement 125 (Person 7): turns request query parameters into a schedule activity
// history query. Requirement 126 (export the displayed history) reuses it unchanged, so the
// export always matches what is on screen.

export const DEFAULT_ACTIVITY_HISTORY_PAGE_SIZE = 20;
export const MAX_ACTIVITY_HISTORY_PAGE_SIZE = 100;
// `any` (the default) matches any of the three.
export const ACTIVITY_HISTORY_SEARCH_FIELDS = ['any', 'studentId', 'staffName', 'staffEmail'];
export const MAX_ACTIVITY_HISTORY_SEARCH_LENGTH = 100;

// `code` is INVALID_INPUT; routes answer it with 400.
export class ActivityHistoryError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ActivityHistoryError';
    this.code = code;
  }
}

const invalid = (message) => { throw new ActivityHistoryError('INVALID_INPUT', message); };

// Query values must be one plain positive whole number; anything else is refused.
function positiveInteger(value, name) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,14}$/.test(value)) invalid(`${name} must be a positive whole number.`);
  return Number(value);
}

// Every regex built from user input goes through this: the text is matched literally.
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
    // Staff emails: case-insensitive, the whole address or its beginning.
    staffEmail: { [fields.staffEmail]: new RegExp(`^${escapeRegex(text)}`, 'i') },
  };
  return field === 'any' ? { $or: Object.values(byField) } : byField[field];
}

export function buildActivityHistoryQuery(params = {}) {
  const page = params.page === undefined ? 1 : positiveInteger(params.page, 'page');
  const requestedLimit = params.limit === undefined
    ? DEFAULT_ACTIVITY_HISTORY_PAGE_SIZE
    : positiveInteger(params.limit, 'limit');
  const limit = Math.min(requestedLimit, MAX_ACTIVITY_HISTORY_PAGE_SIZE);
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) invalid('page is too large.');

  const conditions = [];
  const search = readSearch(params);
  if (search.text) conditions.push(searchCondition(search));

  return {
    filter: conditions.length ? { $and: conditions } : {},
    // Newest first; _id breaks ties so pages never overlap or skip an entry.
    sort: { [ACTIVITY_HISTORY_SOURCE.fields.createdAt]: -1, _id: -1 },
    page,
    limit,
    skip,
  };
}
