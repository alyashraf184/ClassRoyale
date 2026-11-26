import mongoose from 'mongoose';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import AdvisingRequest from '../models/AdvisingRequest.js';
import { SLOT_TYPES, meetingsOf, allCourseMeetings, snapshotGroup } from './scheduleMeetings.js';
import { slotsOverlap } from './timetableDistribution.js';

export class SlotChangeError extends Error {
  constructor(status, message) { super(message); this.name = 'SlotChangeError'; this.status = status; }
}
export const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const id = (value) => String(value?._id ?? value);
const labelOf = (type) => SLOT_TYPES.find(([key]) => key === type)?.[1];

// Mirror into the shared directory so the advising-student filters can see pending slot changes.
export async function syncDirectory(request, session = null) {
  await AdvisingRequest.updateOne({ sourceModel: 'SlotChangeRequest', sourceId: request._id },
    { $set: { student: request.student, type: 'slot_change', status: request.status } }, { upsert: true, session });
}

// Req 47: the student's current slot, every other group of that component, seats left and clashes
// with the rest of the student's completed schedule (the slot being replaced is excluded).
export function compareSlotAlternatives({ courses, courseId, componentType, offering }) {
  const label = labelOf(componentType);
  const course = (courses ?? []).find((item) => id(item.course) === id(courseId));
  if (!label || !course?.[componentType] || !offering) return null;
  const rest = (courses ?? []).map((item) => (id(item.course) === id(courseId) ? { ...item, [componentType]: null } : item));
  const others = allCourseMeetings(rest);
  const summarize = (group) => {
    const meetings = meetingsOf(group).map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room }));
    const clashes = meetings.flatMap((meeting) => others.filter((other) => slotsOverlap(meeting, other))
      .map((other) => ({ courseCode: other.courseCode, type: other.type, day: other.day, startTime: other.startTime, endTime: other.endTime })));
    const remainingSeats = Math.max(0, (group.maxCapacity ?? 0) - (group.assignedCount ?? 0));
    return { groupNumber: group.groupNumber, meetings, maxCapacity: group.maxCapacity ?? null, assignedCount: group.assignedCount ?? 0,
      remainingSeats, hasSeats: remainingSeats > 0, clashes, clashFree: clashes.length === 0 };
  };
  const currentGroup = offering.groups.find((group) => group.type === label && group.groupNumber === course[componentType].groupNumber);
  const alternatives = offering.groups.filter((group) => group.type === label && group.groupNumber !== course[componentType].groupNumber)
    .map(summarize).sort((a, b) => a.groupNumber.localeCompare(b.groupNumber, undefined, { numeric: true }));
  return {
    current: currentGroup ? summarize(currentGroup) : { groupNumber: course[componentType].groupNumber, meetings: meetingsOf(course[componentType]), remainingSeats: null },
    alternatives,
  };
}

// Searching and filtering (Req 44, 45) is built as a Mongo filter so it composes with paging.
export function buildStaffFilter({ query, studentIds = null, scopeStudentIds = null }) {
  const filter = {};
  const and = [];
  if (scopeStudentIds) and.push({ student: { $in: scopeStudentIds } });
  if (query.student) and.push({ student: new mongoose.Types.ObjectId(query.student) });
  if (query.status?.length) and.push({ status: { $in: query.status } });
  if (query.course?.length) and.push({ courseCode: { $in: query.course } });
  if (query.advisorStudentIds) and.push({ student: { $in: query.advisorStudentIds } });
  if (query.submittedFrom || query.submittedTo) {
    const range = {};
    if (query.submittedFrom) range.$gte = query.submittedFrom;
    if (query.submittedTo) range.$lt = query.submittedTo;
    and.push({ createdAt: range });
  }
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), 'i');
    and.push({ $or: [{ student: { $in: studentIds ?? [] } }, { courseCode: pattern }] });
  }
  if (and.length) filter.$and = and;
  return filter;
}

export function parseStaffQuery(raw) {
  const list = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]).map((v) => String(v).trim()).filter(Boolean);
  const problems = [];
  const search = typeof raw.search === 'string' ? raw.search.trim() : '';
  if (raw.search !== undefined && (typeof raw.search !== 'string' || raw.search.length > 200)) problems.push('Enter a search term of at most 200 characters.');
  const status = list(raw.status), course = list(raw.course).map((c) => c.toUpperCase());
  if (status.some((s) => !['pending', 'approved', 'rejected', 'withdrawn'].includes(s))) problems.push('Select a valid status.');
  if (status.length > 10 || course.length > 100) problems.push('Too many filters.');
  const day = (value, endOfDay) => {
    if (value === undefined || value === '') return null;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) { problems.push('Dates must be YYYY-MM-DD.'); return null; }
    const date = new Date(`${value}T00:00:00.000Z`);
    if (endOfDay) date.setUTCDate(date.getUTCDate() + 1);
    return date;
  };
  const submittedFrom = day(raw.submittedFrom, false), submittedTo = day(raw.submittedTo, true);
  if (submittedFrom && submittedTo && submittedFrom >= submittedTo) problems.push('The start date must not be after the end date.');
  const advisor = list(raw.advisor);
  if (advisor.some((value) => value !== 'unassigned' && value !== 'me' && !mongoose.isValidObjectId(value))) problems.push('Select a valid Advisor.');
  const student = typeof raw.student === 'string' && raw.student ? raw.student : null;
  if (raw.student !== undefined && raw.student !== '' && !mongoose.isValidObjectId(student)) problems.push('Select a valid student.');
  return { problems, query: { search, status, course, submittedFrom, submittedTo, advisor, student } };
}

export { snapshotGroup };
