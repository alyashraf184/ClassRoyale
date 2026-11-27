import { TERM_SEASONS } from '../models/Term.js';
import { validateStudyGroups } from '../utils/studyGroups.js';

export const TERM_DATE_FIELDS = [
  ['termStart', 'Term start'],
  ['termEnd', 'Term end'],
  ['teachingStart', 'Teaching start'],
  ['teachingEnd', 'Teaching end'],
  ['advisingDeadline', 'Advising deadline'],
  ['swapDeadline', 'Whole-schedule swap deadline'],
];

// When each season's term may start, as [month, yearOffset] bounds (inclusive, 1-based months)
// relative to the term's named year. Winter 2026 starts in autumn 2026 (or as late as January
// 2027); Spring and Summer start in their own year. Keeps names and dates consistent.
const SEASON_START_WINDOWS = {
  Winter: [[8, 0], [1, 1]],
  Spring: [[2, 0], [6, 0]],
  Summer: [[6, 0], [9, 0]],
};

export function seasonStartWindow(season, year) {
  const [[fromMonth, fromOffset], [toMonth, toOffset]] = SEASON_START_WINDOWS[season];
  return {
    from: new Date(Date.UTC(year + fromOffset, fromMonth - 1, 1)),
    to: new Date(Date.UTC(year + toOffset, toMonth, 0)), // day 0 = last day of toMonth
  };
}

const dayLabel = (date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function parseDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

export function validateTermInput(body = {}) {
  const fieldErrors = {};
  const value = {};

  if (!TERM_SEASONS.includes(body.season)) {
    fieldErrors.season = `Season must be one of: ${TERM_SEASONS.join(', ')}.`;
  } else {
    value.season = body.season;
  }

  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    fieldErrors.year = 'Year must be a whole number between 2000 and 2100.';
  } else {
    value.year = year;
  }

  for (const [field, label] of TERM_DATE_FIELDS) {
    const date = parseDay(body[field]);
    if (date) value[field] = date;
    else fieldErrors[field] = `${label} is required and must be a valid date.`;
  }

  const allDatesValid = TERM_DATE_FIELDS.every(([field]) => value[field]);
  if (allDatesValid) {
    const v = value;
    if (v.termStart >= v.termEnd) fieldErrors.termEnd = 'Term end must be after term start.';
    if (v.teachingStart < v.termStart) fieldErrors.teachingStart = 'Teaching start cannot be before term start.';
    if (v.teachingStart >= v.teachingEnd) fieldErrors.teachingEnd = 'Teaching end must be after teaching start.';
    else if (v.teachingEnd > v.termEnd) fieldErrors.teachingEnd = 'Teaching end cannot be after term end.';
    for (const field of ['advisingDeadline', 'swapDeadline']) {
      if (v[field] < v.termStart || v[field] > v.termEnd) {
        const label = TERM_DATE_FIELDS.find(([name]) => name === field)[1];
        fieldErrors[field] = `${label} must fall within the term dates.`;
      }
    }
  }

  if (value.season && value.year && value.termStart) {
    const { from, to } = seasonStartWindow(value.season, value.year);
    if (value.termStart < from || value.termStart > to) {
      fieldErrors.termStart = `A ${value.season} ${value.year} term must start between ${dayLabel(from)} and ${dayLabel(to)}.`;
    }
  }

  // Optional: leaving study groups out of an update keeps the term's current ones.
  const studyGroupCheck = validateStudyGroups(body.studyGroups);
  if (studyGroupCheck.error) fieldErrors.studyGroups = studyGroupCheck.error;
  else if (studyGroupCheck.studyGroups) value.studyGroups = studyGroupCheck.studyGroups;

  if (value.season && value.year) value.name = `${value.season} ${value.year}`;

  return { fieldErrors, value, isValid: Object.keys(fieldErrors).length === 0 };
}
