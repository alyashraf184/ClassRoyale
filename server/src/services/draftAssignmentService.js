import mongoose from 'mongoose';
import User from '../models/User.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import CourseOffering from '../models/CourseOffering.js';
import { SLOT_TYPES, snapshotGroup, meetingsOf, allCourseMeetings } from './scheduleMeetings.js';
import { validMeeting } from './scheduleVisibility.js';

function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }

export function assertNoAssignmentOverlaps(courses, existingCourses = []) {
  const existingConflicts = new Set(
    findAssignmentOverlaps(existingCourses).map((conflict) => conflict.key)
  );
  assertNoNewAssignmentOverlaps(courses, existingConflicts);
}

function overlapKey(first, second) {
  const identity = ({ courseCode, courseName, type, groupNumber, day, startTime, endTime, room }) => [
    courseCode || courseName || 'Course',
    type,
    groupNumber,
    day,
    startTime,
    endTime,
    room,
  ];
  return JSON.stringify([identity(first), identity(second)].sort((a, b) =>
    JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

function describeMeeting(meeting) {
  return `${meeting.courseCode || meeting.courseName || 'Course'} ${meeting.type} group ${meeting.groupNumber} (${meeting.day} ${meeting.startTime}-${meeting.endTime})`;
}

function findAssignmentOverlaps(courses) {
  const meetings = allCourseMeetings(courses);
  const conflicts = [];
  for (let i = 0; i < meetings.length; i += 1) {
    for (const other of meetings.slice(i + 1)) {
      const current = meetings[i];
      if (current.day !== other.day || current.startTime >= other.endTime || other.startTime >= current.endTime) continue;
      conflicts.push({ first: current, second: other, key: overlapKey(current, other) });
    }
  }
  return conflicts;
}

function assertNoNewAssignmentOverlaps(courses, existingConflicts) {
  const conflicts = findAssignmentOverlaps(courses);
  const newConflict = conflicts.find((conflict) => !existingConflicts.has(conflict.key));
  if (newConflict) {
    fail(`${describeMeeting(newConflict.first)} overlaps ${describeMeeting(newConflict.second)}.`);
  }
}

// The draft and all seat deltas commit together. MongoDB retries write conflicts,
// then rechecks capacity and revision using a fresh transaction snapshot.
export async function assignDraftGroups(studentId, { revision, courses: selections, groupNumber }, selectedCourseId = null, slotChange = null) {
  if (!mongoose.isValidObjectId(studentId)) fail('Open advising draft not found.', 404);
  if (slotChange && !SLOT_TYPES.some(([type]) => type === slotChange.type)) fail('Choose lecture, tutorial or lab.');
  if (slotChange && !slotChange.remove && (typeof groupNumber !== 'string' || !groupNumber.trim())) fail('Select a group to assign.');
  return mongoose.connection.transaction(async (session) => {
    if (!await User.exists({ _id: studentId, role: 'advising_student' }).session(session)) fail('Open advising draft not found.', 404);
    const draft = await ScheduleDraft.findOne({ student: studentId, finalizedAt: null }).sort({ updatedAt: -1, _id: -1 }).session(session);
    if (!draft) fail('Open advising draft not found.', 404);
    if (draft.updatedAt.toISOString() !== revision) fail('The draft changed. Refresh before editing.', 409);
    if (slotChange) {
      const course = draft.courses.find((c) => String(c.course) === selectedCourseId);
      if (!course) fail('Selected course is not in this draft.', 404);
      selections = [{ course: selectedCourseId, [`${slotChange.type}Group`]: slotChange.remove ? '' : groupNumber }];
    }
    if (!Array.isArray(selections) || selections.some((s) => !s || typeof s.course !== 'string') ||
        new Set(selections.map((s) => s.course)).size !== selections.length ||
        selections.some((s) => !draft.courses.some((c) => String(c.course) === s.course)) ||
        (selectedCourseId ? selections.length !== 1 || selections[0].course !== selectedCourseId : selections.length !== draft.courses.length)) {
      fail('Provide each selected draft course exactly once.');
    }
    const offerings = await CourseOffering.find({ term: draft.term, course: { $in: selections.map((s) => s.course) } }).session(session);
    const deltas = [];
    const courses = draft.courses.map((course) => {
      const input = selections.find((s) => s.course === String(course.course));
      if (!input) return course.toObject();
      const offering = offerings.find((o) => String(o.course) === String(course.course));
      if (!offering?.isPublished) fail('Every selected course must have a published offering.');
      const updated = course.toObject();
      updated.requiredSlotTypes = SLOT_TYPES.filter(([, , count]) => offering[count] > 0).map(([type]) => type);
      for (const [type, label, count] of SLOT_TYPES) {
        if (slotChange && slotChange.type !== type) continue;
        const selected = input[`${type}Group`];
        if (selected != null && typeof selected !== 'string') fail('Group numbers must be strings.');
        const group = selected ? offering.groups.find((g) => g.type === label && g.groupNumber === selected) : null;
        if (selected && (!group || !offering[count] || meetingsOf(group).length !== offering[count] || !meetingsOf(group).every(validMeeting))) fail('A selected group has invalid or missing weekly meetings.');
        const previous = course[type]?.groupNumber;
        if (previous !== group?.groupNumber) {
          if (group) deltas.push({ offering, group, delta: 1 });
          const old = offering.groups.find((g) => g.type === label && g.groupNumber === previous);
          if (old) deltas.push({ offering, group: old, delta: -1 });
        }
        updated[type] = snapshotGroup(group);
      }
      return updated;
    });
    assertNoAssignmentOverlaps(courses, draft.courses);
    for (const { offering, group, delta } of deltas) {
      const index = offering.groups.findIndex((candidate) =>
        candidate.type === group.type && candidate.groupNumber === group.groupNumber);
      if (index < 0) fail('The selected group changed. Refresh and choose again.', 409);
      const path = `groups.${index}.assignedCount`;
      const filter = {
        _id: offering._id,
        isPublished: true,
        [`groups.${index}.type`]: group.type,
        [`groups.${index}.groupNumber`]: group.groupNumber,
      };
      if (delta > 0) {
        if (group.assignedCount >= group.maxCapacity) {
          fail(`${group.type} group ${group.groupNumber} has no remaining seats. Refresh and choose another group.`, 409);
        }
      } else {
        // Legacy drafts may predate seat accounting; never make a count negative.
        filter[path] = { $gt: 0 };
      }
      const result = await CourseOffering.updateOne(filter, { $inc: { [path]: delta } }, { session });
      if (delta > 0 && !result.matchedCount) fail('The selected group changed while saving. Refresh and choose again.', 409);
    }
    const wasReadyForReview = Boolean(draft.readyForStudentReviewAt);
    const result = await ScheduleDraft.updateOne({ _id: draft._id, updatedAt: draft.updatedAt, finalizedAt: null }, { $set: { courses } }, { session, runValidators: true });
    if (!result.matchedCount) fail('The draft changed. Refresh before editing.', 409);
    const updated = await ScheduleDraft.findById(draft._id).select('updatedAt').session(session);
    return { draftId: draft._id, revision: updated.updatedAt.toISOString(), wasReadyForReview };
  });
}
