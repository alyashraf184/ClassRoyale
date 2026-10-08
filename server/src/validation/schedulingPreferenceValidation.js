import mongoose from 'mongoose';
import CourseOffering from '../models/CourseOffering.js';
import '../models/Course.js';
import {
  MAX_PREFERENCE_ITEMS, MAX_PREFERENCE_NOTE_LENGTH, PREFERENCE_DAYS, PREFERENCE_GROUP_TYPES, PREFERENCE_TYPES,
} from '../models/SchedulingPreference.js';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_TYPES = ['prefer_day', 'avoid_day', 'day_off'];
const TIME_TYPES = ['prefer_time_range', 'avoid_time_range'];

const emptyItem = (type, rank) => ({
  type, rank, day: null, startTime: null, endTime: null,
  courseOffering: null, groupType: null, groupNumber: null, courseCode: null, courseName: null,
});

// Checks one item's own fields and returns [normalised item, error message].
function readItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [null, 'This preference is not valid.'];
  if (!PREFERENCE_TYPES.includes(raw.type)) return [null, 'Choose a preference type.'];
  const item = emptyItem(raw.type, raw.rank);
  if (!Number.isInteger(raw.rank)) return [item, 'Each preference needs a whole-number rank.'];

  if (DAY_TYPES.includes(raw.type)) {
    if (!PREFERENCE_DAYS.includes(raw.day)) return [item, `Choose a day from: ${PREFERENCE_DAYS.join(', ')}.`];
    item.day = raw.day;
  } else if (TIME_TYPES.includes(raw.type)) {
    if (raw.day !== null && raw.day !== undefined && raw.day !== '') {
      if (!PREFERENCE_DAYS.includes(raw.day)) return [item, `Choose "Any day" or a day from: ${PREFERENCE_DAYS.join(', ')}.`];
      item.day = raw.day;
    }
    if (typeof raw.startTime !== 'string' || !TIME_PATTERN.test(raw.startTime)
      || typeof raw.endTime !== 'string' || !TIME_PATTERN.test(raw.endTime)) {
      return [item, 'Enter a start and end time as HH:MM (24-hour).'];
    }
    if (raw.startTime >= raw.endTime) return [item, 'The start time must be before the end time.'];
    item.startTime = raw.startTime;
    item.endTime = raw.endTime;
  } else {
    if (typeof raw.courseOffering !== 'string' || !mongoose.isValidObjectId(raw.courseOffering)) return [item, 'Choose a course offering.'];
    if (!PREFERENCE_GROUP_TYPES.includes(raw.groupType)) return [item, `Choose a group type from: ${PREFERENCE_GROUP_TYPES.join(', ')}.`];
    const groupNumber = typeof raw.groupNumber === 'string' ? raw.groupNumber.trim() : '';
    if (!groupNumber || groupNumber.length > 30) return [item, 'Choose a group.'];
    item.courseOffering = raw.courseOffering;
    item.groupType = raw.groupType;
    item.groupNumber = groupNumber;
  }
  return [item, null];
}

const itemKey = (item) => [item.type, item.day, item.startTime, item.endTime, item.courseOffering, item.groupType, item.groupNumber].join('|');
// Two time ranges can clash when they are on the same day or either applies to any day.
const sameDay = (left, right) => left.day === null || right.day === null || left.day === right.day;
const overlaps = (left, right) => left.startTime < right.endTime && right.startTime < left.endTime;

function contradiction(item, other) {
  const pair = (first, second) => (item.type === first && other.type === second) || (item.type === second && other.type === first);
  if (pair('prefer_day', 'avoid_day') && item.day === other.day) return `${item.day} cannot be both preferred and avoided`;
  if (pair('day_off', 'prefer_day') && item.day === other.day) return `${item.day} cannot be both a preferred day and a day off`;
  if (pair('day_off', 'prefer_time_range')) {
    const dayOff = item.type === 'day_off' ? item : other;
    const range = item.type === 'day_off' ? other : item;
    if (range.day === dayOff.day) return `${dayOff.day} cannot be a day off and have a preferred time range`;
  }
  if (pair('prefer_time_range', 'avoid_time_range') && sameDay(item, other) && overlaps(item, other)) {
    return 'A preferred and an avoided time range overlap';
  }
  return null;
}

// Rules that need no database. `fieldErrors` uses `items` for list-level problems,
// `items.<index>` (the index in the received list) for one item, and `note`.
export function validatePreferenceShape(body = {}) {
  const fieldErrors = {};
  const value = { items: [], note: '' };

  if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') {
    fieldErrors.note = 'The note must be text.';
  } else {
    value.note = (body.note ?? '').trim();
    if (value.note.length > MAX_PREFERENCE_NOTE_LENGTH) fieldErrors.note = `The note can be at most ${MAX_PREFERENCE_NOTE_LENGTH} characters.`;
  }

  if (!Array.isArray(body.items)) {
    fieldErrors.items = 'Preferences must be sent as a list.';
    return { fieldErrors, value, isValid: false };
  }
  if (body.items.length > MAX_PREFERENCE_ITEMS) {
    fieldErrors.items = `You can save at most ${MAX_PREFERENCE_ITEMS} preferences.`;
    return { fieldErrors, value, isValid: false };
  }

  const entries = body.items.map((raw, index) => {
    const [item, error] = readItem(raw);
    if (error) fieldErrors[`items.${index}`] = error;
    return { item, index, valid: !error };
  });

  // Ranks must be exactly 1..N: no gaps and no duplicates.
  const ranks = entries.map((entry) => entry.item?.rank).filter(Number.isInteger).sort((left, right) => left - right);
  if (ranks.length === entries.length && ranks.some((rank, position) => rank !== position + 1)) {
    fieldErrors.items = `Ranks must run from 1 to ${entries.length} with no gaps or duplicates.`;
  }

  const valid = entries.filter((entry) => entry.valid).sort((left, right) => left.item.rank - right.item.rank);
  const seen = new Map();
  for (const entry of valid) {
    const key = itemKey(entry.item);
    if (seen.has(key)) fieldErrors[`items.${entry.index}`] = 'This preference is already in your list.';
    else seen.set(key, entry);
  }
  // A contradiction is reported on the lower-priority item of the pair.
  valid.forEach((entry, position) => {
    if (fieldErrors[`items.${entry.index}`]) return;
    for (const earlier of valid.slice(0, position)) {
      const problem = contradiction(entry.item, earlier.item);
      if (problem) {
        fieldErrors[`items.${entry.index}`] = `${problem} (conflicts with your priority ${earlier.item.rank}).`;
        break;
      }
    }
  });

  // The stored order is the received ranking, renumbered 1..N.
  value.items = valid.map((entry, position) => ({ ...entry.item, rank: position + 1, index: entry.index }));
  return { fieldErrors, value, isValid: Object.keys(fieldErrors).length === 0 };
}

// Full validation for one term. A preferred group must name a group that exists on a
// PUBLISHED offering of the SAME term; course code and name are resolved here and any
// names sent by the client are ignored.
export async function validateSchedulingPreferences(body, termId) {
  const { fieldErrors, value } = validatePreferenceShape(body);
  const groupItems = value.items.filter((item) => item.type === 'preferred_group');
  if (groupItems.length) {
    const offerings = await CourseOffering.find({
      _id: { $in: groupItems.map((item) => item.courseOffering) }, term: termId, isPublished: true,
    }).select('course groups.type groups.groupNumber').populate({ path: 'course', select: 'code name' }).lean();
    const byId = new Map(offerings.map((offering) => [String(offering._id), offering]));
    for (const item of groupItems) {
      if (fieldErrors[`items.${item.index}`]) continue;
      const offering = byId.get(String(item.courseOffering));
      if (!offering?.course) {
        fieldErrors[`items.${item.index}`] = 'Choose a published course offering from this term.';
      } else if (!offering.groups.some((group) => group.type === item.groupType && group.groupNumber === item.groupNumber)) {
        fieldErrors[`items.${item.index}`] = 'This group does not exist on the selected course offering.';
      } else {
        item.courseCode = offering.course.code;
        item.courseName = offering.course.name;
      }
    }
  }
  value.items = value.items.map(({ index: _index, ...item }) => item);
  return { fieldErrors, value, isValid: Object.keys(fieldErrors).length === 0 };
}
