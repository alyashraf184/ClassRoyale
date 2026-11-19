import { CURRICULUM, planSemester, slotComposition } from './curriculum.js';
import { distributeOfferingGroups, groupKey, slotsOverlap } from '../../services/timetableDistribution.js';
import { SLOT_TYPES, snapshotGroup, meetingsOf } from '../../services/scheduleMeetings.js';
import { oid, id } from './util.js';

// GUC's five daily teaching slots, Sunday to Thursday.
export const GUC_BLOCKS = [
  ['08:15', '09:45'], ['10:00', '11:30'], ['11:45', '13:15'], ['13:45', '15:15'], ['15:45', '17:15'],
];

// Study groups per programme semester in Winter 2026. CSEN cohorts use offering groups 1-3,
// DMET cohorts use offering groups 4-5, so the two majors get distinct weekly timetables even
// for the shared semester 1-4 courses. Templates still number their study groups from 1.
export const COHORT_GROUPS = {
  CSEN: { 1: 3, 3: 3, 5: 3, 7: 2, 9: 2 },
  DMET: { 1: 2, 3: 2, 5: 2, 7: 2, 9: 1 },
};
const FIRST_GROUP = { CSEN: 1, DMET: 4 };
export const offeringGroupFor = (major, studyGroup) => String(FIRST_GROUP[major] + Number(studyGroup) - 1);
const cohortGroupNumbers = (major, semester) => Array.from({ length: COHORT_GROUPS[major][semester] ?? 0 },
  (_, index) => String(FIRST_GROUP[major] + index));

const CAPACITY = { Lecture: 40, Tutorial: 25, Lab: 20 };
const ROOMS = {
  Lecture: Array.from({ length: 16 }, (_, index) => `H${index + 1}`),
  Tutorial: Array.from({ length: 30 }, (_, index) => `C${3 + Math.floor(index / 10)}.${101 + (index % 10)}`),
  Lab: Array.from({ length: 14 }, (_, index) => `C7.${201 + index}`),
};
const MAX_MEETINGS_PER_ROOM = 22;
const MAX_MEETINGS_PER_INSTRUCTOR = 20;

const inSeason = (entry, season) => entry.offeringSeasons.includes(season)
  && Object.values(entry.plan).some((semester) => (semester % 2 ? 'Winter' : 'Spring') === season);

// Builds every Winter 2026 offering (without times yet). `courseIds` maps code -> Course _id and
// `existingIds` maps code -> an existing offering _id to keep.
export function buildOfferings({ termId, courseIds, existingIds, instructors, unpublished }) {
  const offerings = [];
  for (const entry of CURRICULUM.filter((item) => item.offeringSeasons.includes('Winter'))) {
    const counts = slotComposition(entry);
    const cohortOffering = inSeason(entry, 'Winter');
    const groupNumbers = cohortOffering
      ? entry.majors.flatMap((major) => cohortGroupNumbers(major, planSemester(entry, major)))
      : ['1', '2']; // off-season repeat offering, open to every programme
    if (!groupNumbers.length) continue;
    const groups = SLOT_TYPES.flatMap(([, label, field]) => (counts[field] ? groupNumbers : []).map((number) => ({
      type: label, groupNumber: number, maxCapacity: CAPACITY[label], assignedCount: 0,
    })));
    const lowest = Math.min(...Object.values(entry.plan));
    offerings.push({
      _id: existingIds.get(entry.code) ?? oid(`offering:${termId}:${entry.code}`),
      course: courseIds.get(entry.code), courseCode: entry.code, term: termId, ...counts,
      instructors: [],
      eligibleMajors: [...entry.majors],
      // A course is open from its study-plan semester onwards (later semesters retake it).
      eligibleSemesters: Array.from({ length: 10 - lowest + 1 }, (_, index) => lowest + index),
      isPublished: !unpublished.includes(entry.code),
      conflictFlags: [],
      groups,
      cohortOffering,
    });
  }
  assignRooms(offerings);
  assignInstructors(offerings, instructors);
  return offerings;
}

function meetingCount(offering, group) {
  return offering[`${group.type.toLowerCase()}Slots`];
}

function assignRooms(offerings) {
  const load = new Map();
  for (const offering of offerings) {
    for (const group of offering.groups) {
      const pool = ROOMS[group.type];
      const room = [...pool].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))[0];
      const meetings = meetingCount(offering, group);
      if ((load.get(room) ?? 0) + meetings > MAX_MEETINGS_PER_ROOM) throw new Error(`Not enough ${group.type} rooms for the timetable.`);
      load.set(room, (load.get(room) ?? 0) + meetings);
      group.room = room;
    }
  }
}

// One instructor per offering, balancing weekly meetings so nobody is double-booked.
function assignInstructors(offerings, instructors) {
  const load = new Map(instructors.map((email) => [email, 0]));
  const sorted = [...offerings].sort((a, b) => totalMeetings(b) - totalMeetings(a));
  for (const offering of sorted) {
    const meetings = totalMeetings(offering);
    const [email] = [...load.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))[0];
    if (load.get(email) + meetings > MAX_MEETINGS_PER_INSTRUCTOR) {
      throw new Error(`Not enough instructors: ${offering.courseCode} needs ${meetings} weekly meetings.`);
    }
    load.set(email, load.get(email) + meetings);
    offering.instructors = [email];
  }
}

const totalMeetings = (offering) => offering.groups.reduce((sum, group) => sum + meetingCount(offering, group), 0);

// The cohort timetables: for each programme semester and study group, every group of the
// in-season courses that cohort takes. They are passed to the distributor so each cohort's
// week is clash-free, and they become the standard schedule templates.
export function cohortSelections(offerings) {
  const byCode = new Map(offerings.map((offering) => [offering.courseCode, offering]));
  const cohorts = [];
  for (const major of ['CSEN', 'DMET']) {
    for (const [semester, count] of Object.entries(COHORT_GROUPS[major])) {
      const courses = CURRICULUM.filter((entry) => entry.majors.includes(major) && planSemester(entry, major) === Number(semester)
        && inSeason(entry, 'Winter') && byCode.has(entry.code));
      for (let studyGroup = 1; studyGroup <= count; studyGroup += 1) {
        const number = offeringGroupFor(major, studyGroup);
        cohorts.push({
          major, semester: Number(semester), studyGroup: String(studyGroup), groupNumber: number,
          courses: courses.map((entry) => byCode.get(entry.code)),
        });
      }
    }
  }
  return cohorts;
}

export function distribute(offerings, cohorts) {
  const selections = cohorts.map((cohort) => cohort.courses.flatMap((offering) => offering.groups
    .filter((group) => group.groupNumber === cohort.groupNumber).map((group) => groupKey(offering._id, group))));
  // Cohorts are expressed through `selections`; eligibleMajors are cleared so the distributor
  // does not add its own (coarser) cohort keys.
  const plan = distributeOfferingGroups(offerings.map((offering) => ({ ...offering, eligibleMajors: [] })), selections,
    { repeated: true, blocks: GUC_BLOCKS });
  const byId = new Map(plan.map((offering) => [id(offering._id), offering]));
  for (const offering of offerings) {
    const timed = byId.get(id(offering._id));
    offering.groups = offering.groups.map((group, index) => {
      const meetings = timed.groups[index].meetings;
      return { ...group, meetings, day: meetings[0].day, startTime: meetings[0].startTime, endTime: meetings[0].endTime, room: meetings[0].room };
    });
  }
}

export function groupOf(offering, type, number) {
  return offering.groups.find((group) => group.type === type && group.groupNumber === number) ?? null;
}

// A schedule course (draft or processed) built from chosen group numbers.
export function scheduleCourse(offering, courseDoc, numbers) {
  const slots = Object.fromEntries(SLOT_TYPES.map(([key, label, field]) => [key,
    offering[field] ? snapshotGroup(groupOf(offering, label, numbers[key])) : null]));
  return {
    course: courseDoc._id, courseCode: courseDoc.code, courseName: courseDoc.name, creditHours: courseDoc.creditHours,
    ...slots,
    requiredSlotTypes: SLOT_TYPES.filter(([, , field]) => offering[field] > 0).map(([key]) => key),
  };
}

export function courseMeetings(course) {
  return SLOT_TYPES.flatMap(([key]) => meetingsOf(course[key]));
}

export function clashes(courses) {
  const meetings = courses.flatMap(courseMeetings);
  return meetings.some((meeting, index) => meetings.slice(index + 1).some((other) => slotsOverlap(meeting, other)));
}

// Picks clash-free groups for each requested course, preferring the student's cohort group
// number. Returns the schedule courses that fit (in order) and the codes that could not fit.
export function fitCourses(requests, { preferred = [] } = {}) {
  const chosen = [];
  const skipped = [];
  for (const { offering, courseDoc } of requests) {
    const numbers = [...new Set(offering.groups.map((group) => group.groupNumber))]
      .sort((a, b) => (preferred.includes(b) - preferred.includes(a)) || a.localeCompare(b));
    let placed = null;
    // Same group number for every component first, then any mix of groups.
    for (const number of numbers) {
      const candidate = scheduleCourse(offering, courseDoc, { lecture: number, tutorial: number, lab: number });
      if (!clashes([...chosen, candidate])) { placed = candidate; break; }
    }
    if (!placed) {
      const options = (label) => offering.groups.filter((group) => group.type === label).map((group) => group.groupNumber);
      outer: for (const lecture of options('Lecture').length ? options('Lecture') : [null]) {
        for (const tutorial of options('Tutorial').length ? options('Tutorial') : [null]) {
          for (const lab of options('Lab').length ? options('Lab') : [null]) {
            const candidate = scheduleCourse(offering, courseDoc, { lecture, tutorial, lab });
            if (!clashes([...chosen, candidate])) { placed = candidate; break outer; }
          }
        }
      }
    }
    if (placed) chosen.push(placed); else skipped.push(courseDoc.code);
  }
  return { courses: chosen, skipped };
}
