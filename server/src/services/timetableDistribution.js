import { meetingsOf, allCourseMeetings } from './scheduleMeetings.js';
export const TEACHING_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const TEACHING_BLOCKS = [
  ['08:00', '10:00'], ['10:15', '12:15'], ['13:00', '15:00'], ['15:15', '17:15'],
];

export function slotsOverlap(left, right) {
  return left.day === right.day && left.startTime < right.endTime && right.startTime < left.endTime;
}

export function assertScheduleHasNoClashes(courses) {
  const slots = allCourseMeetings(courses).map((slot) => ({ ...slot, code: slot.courseCode }));
  for (let i = 0; i < slots.length; i += 1) {
    for (const other of slots.slice(i + 1)) {
      if (slotsOverlap(slots[i], other)) {
        throw new Error(`Timetable clash: ${slots[i].code} ${slots[i].type} and ${other.code} ${other.type} on ${other.day}.`);
      }
    }
  }
}

export function groupKey(offering, group) {
  return `${offering}|${group.type}|${group.groupNumber}`;
}

// Keep the existing group identities and seat counts. Cohorts, actual selections,
// rooms and instructors are resources that cannot occupy two meetings at once.
export function distributeOfferingGroups(offerings, selections = [], { repeated = false, blocks = TEACHING_BLOCKS } = {}) {
  const selectionResources = new Map();
  for (const [index, selection] of selections.entries()) {
    for (const key of selection) {
      const resources = selectionResources.get(key) ?? [];
      resources.push(`selection:${index}`);
      selectionResources.set(key, resources);
    }
  }
  const jobs = offerings.flatMap((offering) => offering.groups.flatMap((group, index) => {
    const term = String(offering.term);
    const cohorts = (offering.eligibleMajors ?? []).flatMap((major) => (offering.eligibleSemesters ?? [])
      .map((semester) => `${term}|cohort:${major}:${semester}:${group.groupNumber}`));
    const job = {
      offering, group, index, cohorts,
      resources: [...cohorts, `${term}|room:${group.room.trim().toLowerCase()}`,
        ...(offering.instructors ?? []).map((email) => `${term}|instructor:${email.toLowerCase()}`),
        ...(selectionResources.get(groupKey(offering._id, group)) ?? []).map((key) => `${term}|${key}`)],
    };
    const count = repeated ? offering[`${group.type.toLowerCase()}Slots`] : 1;
    if (!Number.isInteger(count) || count < 1) throw new Error('Every group must have a positive weekly meeting count.');
    return Array.from({ length: count }, (_, meetingIndex) => ({ ...job, meetingIndex }));
  }));
  const pressure = new Map();
  for (const job of jobs) for (const resource of job.resources) pressure.set(resource, (pressure.get(resource) ?? 0) + 1);
  for (const [resource, count] of pressure) if (count > TEACHING_DAYS.length * blocks.length) {
    throw new Error(`Cannot fit ${count} meetings for ${resource} into ${TEACHING_DAYS.length * blocks.length} weekday teaching blocks. No data was changed.`);
  }
  const ordered = [...jobs].sort((a, b) => Math.max(...b.resources.map((r) => pressure.get(r)))
    - Math.max(...a.resources.map((r) => pressure.get(r))) || b.resources.length - a.resources.length
    || String(a.offering._id).localeCompare(String(b.offering._id)) || a.index - b.index);
  // A few deterministic orderings avoid a greedy dead end without writing a partial plan.
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const occupied = new Map();
    const dayLoads = new Map();
    const assignments = new Map();
    let complete = true;
    const sequence = attempt === 0 ? ordered : [...ordered.slice(attempt % ordered.length), ...ordered.slice(0, attempt % ordered.length)];
    for (const job of sequence) {
      const options = TEACHING_DAYS.flatMap((day, dayIndex) => blocks.map(([startTime, endTime], block) => {
        const key = `${day}|${startTime}`;
        const busy = job.resources.some((resource) => occupied.get(resource)?.has(key));
        const loads = job.cohorts.length ? job.cohorts : job.resources;
        const load = loads.reduce((sum, resource) => sum + (dayLoads.get(`${resource}|${day}`) ?? 0), 0);
        // Balance days first; rotate the preferred block as the cohort fills up.
        const preferred = assignments.size % blocks.length;
        return { day, startTime, endTime, key, busy,
          score: load * 100 + ((block - preferred + blocks.length) % blocks.length) * 5
            + ((dayIndex + job.index + attempt) % TEACHING_DAYS.length) };
      })).filter((option) => !option.busy).sort((a, b) => a.score - b.score);
      const time = options[0];
      if (!time) { complete = false; break; }
      assignments.set(`${groupKey(job.offering._id, job.group)}|${job.meetingIndex}`, { day: time.day, startTime: time.startTime, endTime: time.endTime, room: job.group.room });
      for (const resource of job.resources) {
        const set = occupied.get(resource) ?? new Set();
        set.add(time.key); occupied.set(resource, set);
        const key = `${resource}|${time.day}`;
        dayLoads.set(key, (dayLoads.get(key) ?? 0) + 1);
      }
    }
    if (complete) return offerings.map((offering) => ({ ...offering,
      groups: offering.groups.map((group) => {
        const count = repeated ? offering[`${group.type.toLowerCase()}Slots`] : 1;
        const meetings = Array.from({ length: count }, (_, i) => assignments.get(`${groupKey(offering._id, group)}|${i}`));
        return { ...group, ...meetings[0], ...(repeated ? { meetings } : {}) };
      }),
    }));
  }
  throw new Error('Unable to distribute all groups without clashes in the weekday teaching blocks. No data was changed.');
}
