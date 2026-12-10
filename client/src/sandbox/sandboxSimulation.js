import { snapshotSchedule, scheduleMetrics } from '../comparison/scheduleComparison.js';

export const SANDBOX_TYPES = ['lecture', 'tutorial', 'lab'];
const days = new Set(['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const meetingsOf = (slot) => slot?.meetings?.length ? slot.meetings : slot ? [slot] : [];
export const clonePlan = (plan = {}) => ({ courses: (plan.courses ?? []).map((course) => ({
  course: String(course.course ?? ''), courseCode: course.courseCode, courseName: course.courseName, creditHours: course.creditHours,
  ...Object.fromEntries(SANDBOX_TYPES.map((type) => [type, course[type] ? { groupNumber: course[type].groupNumber,
    meetings: meetingsOf(course[type]).map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room })) } : null])),
})), bachelorProject: plan.bachelorProject?.season ? { season: plan.bachelorProject.season } : null });
export const emptyPlan = () => clonePlan();
export function addSandboxCourse(plan, offering) {
  if (plan.courses.some((course) => course.course === offering.course)) return clonePlan(plan);
  const next = clonePlan(plan);
  next.courses.push({ course: offering.course, courseCode: offering.courseCode, courseName: offering.courseName, creditHours: offering.creditHours,
    lecture: null, tutorial: null, lab: null });
  return next;
}
export function chooseSandboxGroup(plan, courseId, type, group) {
  const next = clonePlan(plan);
  if (!SANDBOX_TYPES.includes(type)) return next;
  const course = next.courses.find((item) => item.course === courseId);
  if (course) course[type] = group ? { groupNumber: group.groupNumber,
    meetings: meetingsOf(group).map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room })) } : null;
  return next;
}
const valid = (meeting) => days.has(meeting.day) && time.test(meeting.startTime) && time.test(meeting.endTime)
  && meeting.startTime < meeting.endTime && Boolean(meeting.room);
const signature = (slot) => JSON.stringify(meetingsOf(slot).map(({ day, startTime, endTime, room }) => [day, startTime, endTime, room]).sort());

// Diagnostics only. They never approve, reserve, rank academic outcomes or write data.
export function inspectSandbox(plan, offerings = [], allowance = {}, baseline = {}) {
  const issues = [], sessions = [], seen = new Set();
  const add = (kind, message) => issues.push({ kind, message });
  for (const course of plan.courses) {
    if (seen.has(course.course)) add('duplicate', `${course.courseCode}: course appears more than once.`);
    seen.add(course.course);
    const offering = offerings.find((item) => item.course === course.course);
    if (!offering) add('unavailable', `${course.courseCode}: not in the current eligible published offerings. Check with advising staff.`);
    for (const type of SANDBOX_TYPES) {
      const slot = course[type];
      if (offering?.requiredTypes.includes(type) && !slot?.groupNumber) add('missing', `${course.courseCode}: choose a ${type} group.`);
      if (!slot) continue;
      const group = offering?.groups.find((item) => item.type.toLowerCase() === type && item.groupNumber === slot.groupNumber);
      if (offering && !group) add('unavailable', `${course.courseCode}: ${type} group ${slot.groupNumber} is no longer published.`);
      if (group && (signature(slot) !== signature(group) || meetingsOf(slot).length !== offering.meetingCounts[type])) {
        add('changed', `${course.courseCode}: ${type} meetings differ from the published offering. Reselect the group.`);
      }
      const held = baseline.courses?.find((item) => item.course === course.course)?.[type];
      if (group?.remainingCapacity === 0 && held?.groupNumber !== slot.groupNumber) {
        add('capacity', `${course.courseCode}: ${type} group ${slot.groupNumber} is currently full. Trying it here does not reserve a seat.`);
      }
      if (group?.remainingCapacity == null && group) add('capacity', `${course.courseCode}: ${type} seat availability is unknown.`);
      for (const [index, meeting] of meetingsOf(slot).entries()) {
        if (!valid(meeting)) add('invalid', `${course.courseCode}: ${type} has incomplete or invalid meeting details.`);
        else sessions.push({ ...meeting, label: `${course.courseCode} ${type}`, key: `${course.course}:${type}:${index}` });
      }
    }
  }
  for (let i = 0; i < sessions.length; i++) for (let j = i + 1; j < sessions.length; j++) {
    const a = sessions[i], b = sessions[j];
    if (a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime) {
      add('clash', `${a.label} and ${b.label} overlap on ${a.day} (${a.startTime}–${a.endTime} / ${b.startTime}–${b.endTime}).`);
    }
  }
  const metrics = scheduleMetrics(snapshotSchedule(plan));
  const allowed = typeof allowance.allowed === 'number' && Number.isFinite(allowance.allowed) ? allowance.allowed : null;
  const extra = plan.courses.reduce((sum, course) => {
    const approved = allowance.approvedByCourse?.[course.course];
    return sum + (typeof approved === 'number' && Number.isFinite(approved) ? Math.max(0, Math.min(Number(course.creditHours) || 0, approved)) : 0);
  }, 0);
  if (allowed !== null && metrics.courseCredits !== null && metrics.courseCredits > allowed + extra) {
    add('credits', `${metrics.courseCredits} course credits exceed the current recorded allowance of ${allowed} plus ${extra} settled extra hours for these courses.`);
  }
  if (plan.bachelorProject) add('project', 'Bachelor project copied from the baseline. Project eligibility and companion-course rules are not assessed by this simulation.');
  return { metrics, allowed, extra, issues };
}
