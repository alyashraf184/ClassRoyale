const TYPES = ['lecture', 'tutorial', 'lab'];
export const COMPARISON_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const text = (value) => value == null ? '' : String(value).trim();
const courseKey = (course) => text(course.courseCode).toUpperCase() || text(course.course?._id ?? course.course ?? course.id);
const minutes = (value) => {
  if (!/^\d{1,2}:\d{2}$/.test(text(value))) return null;
  const [hour, minute] = text(value).split(':').map(Number);
  return hour >= 0 && hour < 24 && minute >= 0 && minute < 60 ? hour * 60 + minute : null;
};

export function snapshotSchedule(schedule = {}) {
  return {
    courses: (schedule.courses ?? []).map((course) => ({
      key: courseKey(course), courseCode: text(course.courseCode) || courseKey(course), courseName: text(course.courseName),
      creditHours: course.creditHours == null || !Number.isFinite(Number(course.creditHours)) ? null : Number(course.creditHours),
      ...Object.fromEntries(TYPES.map((type) => {
        const slot = course[type];
        if (!slot?.groupNumber) return [type, null];
        const meetings = (slot.meetings?.length ? slot.meetings : [slot]).map((meeting) => ({
          day: text(meeting.day), startTime: text(meeting.startTime), endTime: text(meeting.endTime), room: text(meeting.room),
        })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        return [type, { groupNumber: text(slot.groupNumber), meetings }];
      })),
    })),
    bachelorProject: schedule.bachelorProject?.season ? { season: text(schedule.bachelorProject.season) } : null,
  };
}

const slotText = (slot) => !slot ? 'Not assigned' : `Group ${slot.groupNumber} · ${slot.meetings.map((meeting) =>
  [meeting.day, meeting.startTime && `${meeting.startTime}–${meeting.endTime || '?'}`, meeting.room].filter(Boolean).join(' · ')).join('; ') || 'Meeting details not recorded'}`;
const timeSignature = (slot) => JSON.stringify(slot?.meetings.map(({ day, startTime, endTime }) => ({ day, startTime, endTime })) ?? []);

export function scheduleMetrics(snapshot) {
  const meetings = snapshot.courses.flatMap((course) => TYPES.flatMap((type) => course[type]?.meetings ?? []));
  const days = [...new Set(meetings.map((meeting) => meeting.day).filter(Boolean))];
  let gapMinutes = 0;
  for (const day of days) {
    const intervals = meetings.filter((meeting) => meeting.day === day)
      .map((meeting) => [minutes(meeting.startTime), minutes(meeting.endTime)])
      .filter(([start, end]) => start !== null && end !== null && end > start).sort((a, b) => a[0] - b[0]);
    let previousEnd = null;
    for (const [start, end] of intervals) {
      if (previousEnd !== null && start > previousEnd) gapMinutes += start - previousEnd;
      previousEnd = previousEnd === null ? end : Math.max(previousEnd, end);
    }
  }
  const completeMeetings = meetings.every((meeting) => meeting.day && minutes(meeting.startTime) !== null
    && minutes(meeting.endTime) !== null && minutes(meeting.endTime) > minutes(meeting.startTime));
  return { courses: snapshot.courses.length,
    courseCredits: snapshot.courses.some((course) => course.creditHours === null) ? null : snapshot.courses.reduce((sum, course) => sum + course.creditHours, 0),
    campusDays: days.length, gapMinutes: completeMeetings ? gapMinutes : null };
}

export function compareSchedules(beforeInput, afterInput) {
  const before = snapshotSchedule(beforeInput), after = snapshotSchedule(afterInput);
  const oldCourses = new Map(before.courses.map((course) => [course.key, course]));
  const newCourses = new Map(after.courses.map((course) => [course.key, course]));
  const changes = [], highlights = {};
  for (const key of [...new Set([...oldCourses.keys(), ...newCourses.keys()])].sort()) {
    const oldCourse = oldCourses.get(key), newCourse = newCourses.get(key), course = newCourse ?? oldCourse;
    const add = (type, kind, beforeText, afterText) => {
      changes.push({ id: `${key}:${type}`, courseCode: course.courseCode, type, kind, beforeText, afterText });
      if (TYPES.includes(type)) highlights[`${key}:${type}`] = kind;
    };
    if (!oldCourse || !newCourse) add('course', newCourse ? 'added' : 'removed', oldCourse ? `${oldCourse.courseCode} · ${oldCourse.courseName}` : 'Not registered', newCourse ? `${newCourse.courseCode} · ${newCourse.courseName}` : 'Not registered');
    else if (oldCourse.creditHours !== newCourse.creditHours) add('credits', 'changed', oldCourse.creditHours === null ? 'Credits not supplied' : `${oldCourse.creditHours} course credits`, newCourse.creditHours === null ? 'Credits not supplied' : `${newCourse.creditHours} course credits`);
    for (const type of TYPES) {
      const oldSlot = oldCourse?.[type], newSlot = newCourse?.[type];
      if (JSON.stringify(oldSlot ?? null) === JSON.stringify(newSlot ?? null)) continue;
      const kind = !oldSlot ? 'added' : !newSlot ? 'removed' : timeSignature(oldSlot) !== timeSignature(newSlot) ? 'moved' : 'changed';
      add(type, kind, slotText(oldSlot), slotText(newSlot));
    }
  }
  if (before.bachelorProject?.season !== after.bachelorProject?.season) changes.push({ id: 'bachelor-project', courseCode: 'Bachelor project', type: 'project',
    kind: !before.bachelorProject ? 'added' : !after.bachelorProject ? 'removed' : 'changed',
    beforeText: before.bachelorProject?.season ?? 'Not selected', afterText: after.bachelorProject?.season ?? 'Not selected' });
  return { before, after, changes, highlights, beforeMetrics: scheduleMetrics(before), afterMetrics: scheduleMetrics(after) };
}
