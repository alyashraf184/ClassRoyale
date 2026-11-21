export const SLOT_TYPES = [['lecture', 'Lecture', 'lectureSlots'], ['tutorial', 'Tutorial', 'tutorialSlots'], ['lab', 'Lab', 'labSlots']];
export function meetingsOf(slot) { return !slot ? [] : slot.meetings?.length ? slot.meetings : [slot]; }
export function snapshotGroup(group) {
  if (!group) return null;
  const meetings = meetingsOf(group).map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room }));
  return { groupNumber: group.groupNumber, ...meetings[0], meetings };
}
export function allCourseMeetings(courses) {
  return (courses ?? []).flatMap((course) => SLOT_TYPES.flatMap(([type]) => {
    const slot = course[type];
    if (!slot?.groupNumber) return [];
    return meetingsOf(slot).map((meeting) => ({
      day: meeting.day,
      startTime: meeting.startTime,
      endTime: meeting.endTime,
      room: meeting.room,
      type,
      groupNumber: slot.groupNumber,
      courseCode: course.courseCode ?? course.course?.code,
      courseName: course.courseName,
    }));
  }));
}
