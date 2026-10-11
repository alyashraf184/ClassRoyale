import '../config/loadEnvironment.js';
import mongoose from 'mongoose';
import Course from '../models/Course.js';
import CourseOffering from '../models/CourseOffering.js';
import SchedulingPreference from '../models/SchedulingPreference.js';
import Term from '../models/Term.js';
import User from '../models/User.js';
import { cairoToday } from '../services/advisingDeadlineService.js';
import { validateSchedulingPreferences } from '../validation/schedulingPreferenceValidation.js';
import { validateTermInput } from '../validation/termValidation.js';

const DEMO_STUDENT_EMAIL = 'advising.student@student.guc.edu.eg';
const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (date) => date.toISOString().slice(0, 10);
const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS);

function seasonFor(start) {
  const month = start.getUTCMonth() + 1;
  if (month >= 10) return { season: 'Winter', year: start.getUTCFullYear() };
  if (month === 1) return { season: 'Winter', year: start.getUTCFullYear() - 1 };
  return { season: month <= 6 ? 'Spring' : 'Summer', year: start.getUTCFullYear() };
}

// Uses a term whose advising deadline has not passed. Only when none exists, a demo term
// is inserted after every existing term, so its dates cannot overlap one of them.
async function ensureOpenTerm(today) {
  const open = await Term.findOne({ advisingDeadline: { $gte: today } }).sort({ termStart: 1 });
  if (open) return { term: open, created: false };

  const latest = await Term.findOne().sort({ termEnd: -1 }).select('termEnd');
  const start = latest && latest.termEnd >= today ? addDays(latest.termEnd, 1) : today;
  const end = addDays(start, 120);
  const { value, isValid, fieldErrors } = validateTermInput({
    ...seasonFor(start),
    termStart: isoDay(start), termEnd: isoDay(end),
    teachingStart: isoDay(start), teachingEnd: isoDay(addDays(start, 105)),
    advisingDeadline: isoDay(addDays(start, 30)), swapDeadline: isoDay(addDays(start, 30)),
  });
  if (!isValid) throw new Error(`The demo term dates are not valid: ${Object.values(fieldErrors).join(' ')}`);
  if (await Term.exists({ termStart: { $lte: value.termEnd }, termEnd: { $gte: value.termStart } })) {
    throw new Error('A demo term cannot be added without overlapping an existing term. Create an open term in Administration → Terms.');
  }
  await Term.updateOne({ name: value.name }, { $setOnInsert: value }, { upsert: true, runValidators: true });
  const term = await Term.findOne({ name: value.name });
  if (term.advisingDeadline < today) {
    throw new Error(`"${value.name}" already exists and its advising deadline has passed. Create an open term in Administration → Terms.`);
  }
  return { term, created: true };
}

// The group picker needs one published offering. Existing offerings are never modified:
// a new one is created only for a catalogue course that has no offering in this term.
async function ensurePublishedOffering(term) {
  const existing = await CourseOffering.findOne({ term: term._id, isPublished: true, 'groups.0': { $exists: true } });
  if (existing) return { offering: existing, created: false };
  const offered = await CourseOffering.distinct('course', { term: term._id });
  const course = await Course.findOne({ _id: { $nin: offered } }).sort({ recommendedSemester: 1, code: 1 }).select('_id faculty recommendedSemester creditHours');
  if (!course) return { offering: null, created: false };
  const offering = await CourseOffering.create({
    course: course._id, term: term._id, isPublished: true, instructors: ['Demo Instructor'],
    eligibleMajors: [course.faculty], eligibleSemesters: [course.recommendedSemester],
    lectureSlots: course.creditHours / 2, tutorialSlots: 0, labSlots: 0,
    groups: [
      { type: 'Lecture', groupNumber: 'L1', day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H1', maxCapacity: 30 },
      { type: 'Tutorial', groupNumber: 'T1', day: 'Monday', startTime: '10:00', endTime: '11:30', room: 'C1.01', maxCapacity: 30 },
    ],
  });
  return { offering, created: true };
}

async function seedSchedulingPreferences() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo scheduling preferences cannot be seeded in production.');
  }
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required.');

  await mongoose.connect(process.env.MONGODB_URI);

  try {
    const now = new Date();
    const { term, created: termCreated } = await ensureOpenTerm(cairoToday(now));
    console.log(`${termCreated ? 'Created' : 'Using'} term "${term.name}" (advising deadline ${isoDay(term.advisingDeadline)}).`);

    const { offering, created: offeringCreated } = await ensurePublishedOffering(term);
    if (!offering) console.log('No catalogue course is available for a demo offering; run seed:academic-history or import courses first. The sample set will have no preferred group.');
    else console.log(`${offeringCreated ? 'Created' : 'Using'} a published course offering for the group picker.`);

    const student = await User.findOne({ email: DEMO_STUDENT_EMAIL, role: 'advising_student' }).select('_id');
    if (!student) {
      console.log(`${DEMO_STUDENT_EMAIL} was not found; run the seed command first.`);
      return;
    }
    if (await SchedulingPreference.exists({ student: student._id, term: term._id })) {
      console.log('The demo student already has scheduling preferences for this term; they were preserved.');
      return;
    }

    // One item of each type, ranked in this order.
    const group = offering?.groups[0];
    const items = [
      { type: 'day_off', day: 'Saturday' },
      { type: 'prefer_day', day: 'Sunday' },
      ...(group ? [{ type: 'preferred_group', courseOffering: String(offering._id), groupType: group.type, groupNumber: group.groupNumber }] : []),
      { type: 'prefer_time_range', day: null, startTime: '08:15', endTime: '14:00' },
      { type: 'avoid_time_range', day: 'Monday', startTime: '16:00', endTime: '19:00' },
      { type: 'avoid_day', day: 'Thursday' },
    ].map((item, index) => ({ ...item, rank: index + 1 }));
    const { value, isValid, fieldErrors } = await validateSchedulingPreferences({ items, note: 'I commute from outside Cairo, so earlier classes work best for me.' }, term._id);
    if (!isValid) throw new Error(`The sample preferences are not valid: ${Object.values(fieldErrors).join(' ')}`);

    await SchedulingPreference.create({ student: student._id, term: term._id, items: value.items, note: value.note, version: 1, submittedAt: now });
    console.log(`Created ${value.items.length} sample scheduling preferences for ${DEMO_STUDENT_EMAIL}.`);
  } finally {
    await mongoose.disconnect();
  }
}

seedSchedulingPreferences().catch((error) => {
  console.error('Unable to seed demo scheduling preferences:', error.message);
  process.exitCode = 1;
});
