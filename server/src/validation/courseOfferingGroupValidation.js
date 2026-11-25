const GROUP_TYPES = ['Lecture', 'Tutorial', 'Lab'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function validateOfferingGroups(value) {
  if (!Array.isArray(value) || value.length === 0) {
    return { error: 'Add at least one lecture, tutorial or lab group.', groups: [] };
  }

  const groups = [];
  const seen = new Set();
  for (const [index, raw] of value.entries()) {
    const group = raw && typeof raw === 'object' ? raw : {};
    const type = typeof group.type === 'string' ? group.type : '';
    const groupNumber = typeof group.groupNumber === 'string' ? group.groupNumber.trim() : '';
    const day = typeof group.day === 'string' ? group.day : '';
    const startTime = typeof group.startTime === 'string' ? group.startTime : '';
    const endTime = typeof group.endTime === 'string' ? group.endTime : '';
    const room = typeof group.room === 'string' ? group.room.trim() : '';
    const maxCapacity = Number(group.maxCapacity);

    if (!GROUP_TYPES.includes(type)) return { error: `Group ${index + 1} must be a Lecture, Tutorial or Lab.`, groups: [] };
    if (!groupNumber || groupNumber.length > 30) return { error: `Enter a group number for group ${index + 1} (max 30 characters).`, groups: [] };
    const identity = `${type}|${groupNumber.toLowerCase()}`;
    if (seen.has(identity)) return { error: `${type} group ${groupNumber} is listed more than once.`, groups: [] };
    seen.add(identity);
    if (!DAYS.includes(day)) return { error: `Choose a valid day for group ${groupNumber}.`, groups: [] };
    if (!TIME_PATTERN.test(startTime) || !TIME_PATTERN.test(endTime) || startTime >= endTime) {
      return { error: `Enter valid start and end times for group ${groupNumber}; the end must be later than the start.`, groups: [] };
    }
    if (!room || room.length > 100) return { error: `Enter a location for group ${groupNumber} (max 100 characters).`, groups: [] };
    if (!Number.isInteger(maxCapacity) || maxCapacity < 1) {
      return { error: `Maximum capacity for group ${groupNumber} must be a positive whole number.`, groups: [] };
    }

    const result = { type, groupNumber, day, startTime, endTime, room, maxCapacity, assignedCount: 0 };
    if (group.meetings !== undefined) {
      if (!Array.isArray(group.meetings) || !group.meetings.length) return { error: 'Add every weekly meeting for the group.', groups: [] };
      const meetings = group.meetings.map((m) => ({ day: m.day, startTime: m.startTime, endTime: m.endTime, room: typeof m.room === 'string' ? m.room.trim() : '' }));
      if (meetings.some((m) => !DAYS.includes(m.day) || !TIME_PATTERN.test(m.startTime) || !TIME_PATTERN.test(m.endTime) || m.startTime >= m.endTime || !m.room)) return { error: 'Every weekly meeting needs a valid day, time and location.', groups: [] };
      if (meetings.some((m, i) => meetings.slice(i + 1).some((other) => m.day === other.day && m.startTime < other.endTime && other.startTime < m.endTime))) return { error: 'Weekly meetings within a group must not overlap.', groups: [] };
      Object.assign(result, meetings[0], { meetings });
    }
    groups.push(result);
  }

  return { error: null, groups };
}

export function validateGroupMeetingCounts(groups, offering) {
  for (const type of GROUP_TYPES) {
    const required = Number(offering[`${type.toLowerCase()}Slots`]);
    const typed = groups.filter((g) => g.type === type);
    if (required > 0 && !typed.length) return `Add a ${type.toLowerCase()} group for the required weekly sessions.`;
    if (!required && typed.length) {
      return `This offering has no weekly ${type.toLowerCase()} sessions, so remove its ${type.toLowerCase()} groups or allocate ${type.toLowerCase()} sessions.`;
    }
    if (typed.some((g) => (g.meetings?.length ?? 1) !== required)) return `Each ${type.toLowerCase()} group needs exactly ${required} weekly meetings.`;
  }
  return null;
}

export function validateEligibleSemesters(value) {
  if (!Array.isArray(value) || value.length === 0
    || value.some((semester) => !Number.isInteger(semester) || semester < 1 || semester > 10)) {
    return { error: 'Choose one or more eligible semesters from 1 to 10.', semesters: [] };
  }
  if (new Set(value).size !== value.length) {
    return { error: 'Each eligible semester can only be selected once.', semesters: [] };
  }
  return { error: null, semesters: value };
}
