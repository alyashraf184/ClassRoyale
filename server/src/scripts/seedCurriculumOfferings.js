import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import Term from '../models/Term.js';
import User from '../models/User.js';

const APPLY = process.argv.includes('--apply');
const GROUP_COUNT = 3;
const CAPACITY = 35;
const INSTRUCTOR_ROLES = ['teaching_assistant', 'advisor'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const BLOCKS = [
  ['08:00', '10:00'], ['10:15', '12:15'], ['13:00', '15:00'],
  ['15:15', '17:15'], ['17:30', '19:30'], ['19:45', '21:45'],
];
const sourceTerms = [{ season: 'Winter', year: 2026 }, { season: 'Spring', year: 2026 }];

function slotComposition(course) {
  const slots = course.creditHours / 2;
  const name = course.name.toLowerCase();
  if (name.includes('lab')) return { lectureSlots: 0, tutorialSlots: 0, labSlots: slots };
  if (name.includes('english') || name.includes('german') || name.includes('scientific methods')) {
    return { lectureSlots: 0, tutorialSlots: slots, labSlots: 0 };
  }
  return { lectureSlots: slots, tutorialSlots: 0, labSlots: 0 };
}

function eligibleMajors(course) {
  if (course.recommendedSemester <= 4) return ['MET', 'DMET'];
  const common = new Set([
    'MATH 501', 'DMET 501', 'CSEN 501', 'CSEN 503', 'CSEN 605',
    'CSEN 601', 'CSEN 602', 'MNGT 601', 'DMET 602', 'CSEN 701',
    'DMET 901', 'HUMA 1001', 'SEMN 1001',
  ]);
  if (common.has(course.code)) return ['MET', 'DMET'];
  return course.code.startsWith('DMET ') ? ['DMET'] : ['MET'];
}

function timeKey(day, start, end) {
  return `${day}|${start}|${end}`;
}

function nextTimeslot(used) {
  for (const day of DAYS) {
    for (const [startTime, endTime] of BLOCKS) {
      const key = timeKey(day, startTime, endTime);
      if (!used.has(key)) {
        used.add(key);
        return { day, startTime, endTime };
      }
    }
  }
  throw new Error('The timetable does not have enough weekly blocks for this curriculum.');
}

function makeGroups(course, composition, used) {
  const types = [
    ['Lecture', composition.lectureSlots],
    ['Tutorial', composition.tutorialSlots],
    ['Lab', composition.labSlots],
  ].filter(([, count]) => count > 0);
  return types.flatMap(([type]) => {
    const time = nextTimeslot(used);
    return Array.from({ length: GROUP_COUNT }, (_, index) => ({
      type, groupNumber: String(index + 1), ...time,
      room: `${type === 'Lab' ? 'LAB' : 'H'}-${course.recommendedSemester}${index + 1}`,
      maxCapacity: CAPACITY, assignedCount: 0,
    }));
  });
}

function overlaps(left, right) {
  return left.day === right.day
    && left.startTime < right.endTime
    && right.startTime < left.endTime;
}

function assertNoConflicts(offerings) {
  const cohorts = new Map();
  for (const offering of offerings) {
    for (const major of offering.eligibleMajors) {
      for (const semester of offering.eligibleSemesters) {
        const key = `${offering.term}|${major}|${semester}`;
        const existing = cohorts.get(key) || [];
        for (const group of offering.groups) {
          for (const prior of existing) {
            if (prior.groupNumber === group.groupNumber && overlaps(prior, group)) {
              throw new Error(`Timetable conflict for ${key}, group ${group.groupNumber}: ${prior.courseCode} and ${offering.courseCode} (${prior.day} ${prior.startTime}-${prior.endTime} / ${group.day} ${group.startTime}-${group.endTime})`);
            }
          }
        }
        existing.push(...offering.groups.map((group) => ({ ...group, courseCode: offering.courseCode })));
        cohorts.set(key, existing);
      }
    }
  }
}

async function normalizeTerm(term) {
  const termStart = new Date(term.season === 'Winter' ? '2026-10-05T00:00:00.000Z' : '2026-03-02T00:00:00.000Z');
  const termEnd = new Date(termStart);
  termEnd.setUTCDate(termEnd.getUTCDate() + 83);
  const advisingDeadline = new Date(termStart);
  advisingDeadline.setUTCDate(advisingDeadline.getUTCDate() - 7);
  const swapDeadline = new Date(termStart);
  swapDeadline.setUTCDate(swapDeadline.getUTCDate() + 56);
  Object.assign(term, {
    termStart, teachingStart: new Date(termStart), teachingEnd: new Date(termEnd),
    termEnd, advisingDeadline, swapDeadline,
  });
  if (APPLY) await term.save();
}

async function main() {
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const [courses, terms, instructors] = await Promise.all([
      Course.find({ recommendedSemester: { $gte: 1, $lte: 10 } }).sort({ recommendedSemester: 1, code: 1 }).lean(),
      Term.find({ $or: sourceTerms }),
      User.find({ isActive: true, role: { $in: INSTRUCTOR_ROLES } }).select('email').sort({ email: 1 }).lean(),
    ]);
    if (terms.length !== sourceTerms.length) throw new Error('Both Winter 2026 and Spring 2026 terms are required.');
    if (!instructors.length) throw new Error('No active teaching assistants or advisors are available as instructors.');

    const instructorEmails = instructors.map(({ email }) => email);
    const plans = [];
    for (const term of terms) {
      await normalizeTerm(term);
      const usedByCohort = new Map();
      for (const course of courses.filter((item) => item.offeringSeasons.includes(term.season))) {
        const composition = slotComposition(course);
        const majors = eligibleMajors(course);
        const semesters = [course.recommendedSemester];
        const cohortKeys = majors.flatMap((major) => semesters.map((semester) => `${term._id}|${major}|${semester}`));
        const used = cohortKeys.reduce((shared, key) => {
          const existing = usedByCohort.get(key);
          if (existing) for (const value of existing) shared.add(value);
          return shared;
        }, new Set());
        plans.push({
          courseCode: course.code, course: course._id, term: term._id, ...composition,
          instructors: [instructorEmails[plans.length % instructorEmails.length]],
          eligibleMajors: majors, eligibleSemesters: semesters, isPublished: false,
          groups: makeGroups(course, composition, used),
        });
        for (const key of cohortKeys) usedByCohort.set(key, used);
      }
    }

    assertNoConflicts(plans);
    const existing = await CourseOffering.find({
      term: { $in: terms.map((term) => term._id) },
      course: { $in: courses.map((course) => course._id) },
    }).lean();
    const existingByKey = new Map();
    const duplicateIds = [];
    for (const offering of existing) {
      const key = `${offering.course}|${offering.term}`;
      const current = existingByKey.get(key);
      if (!current) {
        existingByKey.set(key, offering);
        continue;
      }
      const currentAssigned = current.groups?.some((group) => group.assignedCount > 0);
      const offeringAssigned = offering.groups?.some((group) => group.assignedCount > 0);
      if (currentAssigned && offeringAssigned) throw new Error(`Cannot choose a duplicate offering for ${key}: more than one has assigned students.`);
      if (!currentAssigned && offeringAssigned) {
        duplicateIds.push(current._id);
        existingByKey.set(key, offering);
      } else {
        duplicateIds.push(offering._id);
      }
    }
    if (APPLY && duplicateIds.length) await CourseOffering.deleteMany({ _id: { $in: duplicateIds } });

    let changed = 0;
    for (const plan of plans) {
      const current = existingByKey.get(`${plan.course}|${plan.term}`);
      if (current?.groups?.some((group) => group.assignedCount > 0)) {
        throw new Error(`Refusing to rewrite ${plan.courseCode} because students are assigned to one of its groups.`);
      }
      const { courseCode: _courseCode, ...update } = plan;
      if (APPLY) {
        await CourseOffering.findOneAndUpdate(
          { course: plan.course, term: plan.term },
          { $set: update },
          { upsert: true, new: true, runValidators: true },
        );
      }
      changed += 1;
    }
    console.log(`${APPLY ? 'Applied' : 'Dry run'} ${changed} offerings for ${terms.length} terms.`);
    console.log(`All ${plans.length} offerings passed the major/semester/group conflict check.`);
    console.log(`Existing matching offerings: ${existing.length}; removed duplicates: ${duplicateIds.length}; instructor pool: ${instructorEmails.join(', ')}`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
