import CourseOffering from '../models/CourseOffering.js';
import { meetingsOf, SLOT_TYPES } from './scheduleMeetings.js';

function meetingKey(slot) {
  return JSON.stringify(meetingsOf(slot).map(({ day, startTime, endTime, room }) =>
    [day, startTime, endTime, room]).sort());
}

export async function releaseCourseSeats(term, course, session) {
  const assigned = SLOT_TYPES.filter(([type]) => course[type]?.groupNumber);
  if (!assigned.length) return;
  const offerings = await CourseOffering.find({ term, course: course.course }).select('groups').session(session).lean();
  for (const [type, label] of assigned) {
    const slot = course[type];
    let matches = offerings.flatMap((offering) => offering.groups
      .flatMap((group, index) => group.type === label && group.groupNumber === slot.groupNumber
        ? [{ offering, group, index }]
        : []));
    if (matches.length > 1) matches = matches.filter(({ group }) => meetingKey(group) === meetingKey(slot));
    if (matches.length !== 1) throw Object.assign(new Error('Cannot identify the assigned offering group. Refresh and try again.'), { status: 409 });
    const { offering, group, index } = matches[0];
    const path = `groups.${index}.assignedCount`;
    const result = await CourseOffering.updateOne({
      _id: offering._id,
      [`groups.${index}.type`]: label,
      [`groups.${index}.groupNumber`]: group.groupNumber,
      [path]: { $gt: 0 },
    }, { $inc: { [path]: -1 } }, { session });
    if (!result.matchedCount) throw Object.assign(new Error('An offering group changed while removing the course. Refresh and try again.'), { status: 409 });
  }
}
