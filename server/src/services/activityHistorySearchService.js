import mongoose from 'mongoose';
import { ACTIVITY_HISTORY_SOURCE } from './activityHistorySources.js';
import { formatCsvDateTime, toCsv } from '../utils/csvExport.js';

// Requirement 125 (Person 7): read-only search over the schedule activity history.
// One page query and one count run in parallel; only the needed fields are read.
const fields = ACTIVITY_HISTORY_SOURCE.fields;
const projection = Object.fromEntries(['_id', ...Object.values(fields)].map((name) => [name, 1]));

const idOrNull = (value) => (value == null ? null : String(value));
const valueOrNull = (value) => (value === undefined ? null : value);

export function toActivityHistoryDto(entry) {
  return {
    id: String(entry._id),
    student: { id: idOrNull(entry[fields.student]), studentId: valueOrNull(entry[fields.studentId]) },
    action: valueOrNull(entry[fields.action]),
    scheduleVersion: valueOrNull(entry[fields.scheduleVersion]),
    staff: {
      id: idOrNull(entry[fields.staff]),
      name: valueOrNull(entry[fields.staffName]),
      email: valueOrNull(entry[fields.staffEmail]),
      role: valueOrNull(entry[fields.staffRole]),
    },
    reason: valueOrNull(entry[fields.reason]),
    createdAt: valueOrNull(entry[fields.createdAt]),
  };
}

// Requirement 126: the most rows one export may contain.
export const MAX_ACTIVITY_HISTORY_EXPORT_ROWS = 10_000;

export class ActivityHistoryExportTooLargeError extends Error {
  constructor(total) {
    super(`${total.toLocaleString('en-US')} entries match this search, but an export can contain at most ${MAX_ACTIVITY_HISTORY_EXPORT_ROWS.toLocaleString('en-US')}. Narrow the search and try again.`);
    this.name = 'ActivityHistoryExportTooLargeError';
    this.total = total;
  }
}

export const ACTIVITY_HISTORY_EXPORT_COLUMNS = [
  { header: 'Student ID', value: (entry) => entry.student.studentId },
  { header: 'Action', value: (entry) => entry.action },
  { header: 'Schedule version', value: (entry) => entry.scheduleVersion },
  { header: 'Staff name', value: (entry) => entry.staff.name },
  { header: 'Staff GUC email', value: (entry) => entry.staff.email },
  { header: 'Staff role', value: (entry) => entry.staff.role },
  { header: 'Date and time', value: (entry) => formatCsvDateTime(entry.createdAt) },
  { header: 'Reopening reason', value: (entry) => entry.reason },
];

// Requirement 126: every entry matching the displayed search (not just the current page),
// in the displayed order. Reads one row past the cap instead of counting first, so a
// search that grows between a count and the read can never slip past the cap.
export async function exportActivityHistory({ filter, sort }) {
  const collection = mongoose.connection.db.collection(ACTIVITY_HISTORY_SOURCE.collection);
  const entries = await collection.find(filter, { projection }).sort(sort).limit(MAX_ACTIVITY_HISTORY_EXPORT_ROWS + 1).toArray();
  if (entries.length > MAX_ACTIVITY_HISTORY_EXPORT_ROWS) {
    throw new ActivityHistoryExportTooLargeError(await collection.countDocuments(filter));
  }
  return toCsv(entries.map(toActivityHistoryDto), ACTIVITY_HISTORY_EXPORT_COLUMNS);
}

// Driver results are already plain objects (the equivalent of .lean()).
export async function searchActivityHistory({ filter, sort, skip, limit, page }) {
  const collection = mongoose.connection.db.collection(ACTIVITY_HISTORY_SOURCE.collection);
  const [entries, total] = await Promise.all([
    collection.find(filter, { projection }).sort(sort).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
  ]);
  return {
    history: entries.map(toActivityHistoryDto),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}
