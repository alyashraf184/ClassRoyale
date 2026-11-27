import mongoose from 'mongoose';
import User from '../models/User.js';
import Course from '../models/Course.js';
import AcademicRecord from '../models/AcademicRecord.js';
import '../models/Term.js';
import { STUDENT_MAJORS } from '../utils/majors.js';
import { hasTermEnded } from './advisingDeadlineService.js';

// GUC scale: lower is better. An attempt is passed when its grade is at most this value.
export const PASSING_GRADE_MAX = 4.0;
export const GPA_DECIMALS = 2;
// GUC scale: a cumulative GPA of 3.70 or above is probation (requirement 59).
export const PROBATION_GPA_MIN = 3.7;

// GPA rule: a credit-hour-weighted average of each course's LATEST result. Within one term a
// makeup replaces the regular exam (and a second makeup the first); a later retake replaces
// an earlier term's result. Transfer credits count toward completed hours and prerequisites
// but never toward the GPA. `records` need `examPeriod` and a term (populated with season and
// year) or a "Season Year" termName; see termOrderOf below.
const courseKey = (record) => (record.course ? String(record.course) : record.courseCode.replace(/\s+/g, '').toUpperCase());
const graded = (record) => record.status === 'completed' && !record.transferCredit && typeof record.grade === 'number';

export function latestResultPerCourse(records) {
  const latest = new Map();
  for (const record of records.filter(graded)) {
    const key = courseKey(record);
    const current = latest.get(key);
    if (!current || (termOrderOf(record) ?? -1) > (termOrderOf(current) ?? -1)) latest.set(key, record);
  }
  return [...latest.values()];
}

export function gpaOf(records) {
  const results = latestResultPerCourse(records);
  const hours = results.reduce((sum, record) => sum + record.creditHours, 0);
  return hours > 0
    ? Number((results.reduce((sum, record) => sum + record.grade * record.creditHours, 0) / hours).toFixed(GPA_DECIMALS))
    : null;
}

// Requirement 59 "more than two failed courses in a season": the terms in which more than two
// courses were still failed after that term's makeups. Returns [{ termName, courseCodes }].
export function termsWithManyFailures(records, limit = 2) {
  const byTerm = new Map();
  for (const record of records.filter(graded)) {
    const term = recordSeason(record);
    if (!term) continue;
    const name = `${term.season} ${term.year}`;
    const results = byTerm.get(name) ?? new Map();
    const key = courseKey(record);
    const current = results.get(key);
    if (!current || (EXAM_PERIOD_ORDER[record.examPeriod] ?? 0) > (EXAM_PERIOD_ORDER[current.examPeriod] ?? 0)) results.set(key, record);
    byTerm.set(name, results);
  }
  return [...byTerm].map(([termName, results]) => ({
    termName,
    courseCodes: [...results.values()].filter((record) => record.grade > PASSING_GRADE_MAX).map((record) => record.courseCode).sort(),
  })).filter((entry) => entry.courseCodes.length > limit);
}

// Students carry studentProfile.major ('CSEN' | 'DMET'); a catalogue course belongs to a
// programme when Course.majors lists that major (shared courses list both). This is the single
// place that links the two. The major is compared case-insensitively and trimmed; an unlisted
// major has no programme, so no remaining list.
export function programForMajor(major) {
  if (typeof major !== 'string') return null;
  const normalized = major.trim().toUpperCase();
  return STUDENT_MAJORS.includes(normalized) ? normalized : null;
}

// Course query for every course in a programme. Courses saved before Course.majors existed
// fall back to their owning faculty.
export function programCourseFilter(program) {
  return { $or: [{ majors: program }, { 'majors.0': { $exists: false }, faculty: program }] };
}

export function isProgramCourse(course, program) {
  return course.majors?.length ? course.majors.includes(program) : course.faculty === program;
}

const SEASON_ORDER = { spring: 1, summer: 2, winter: 3 };

// Newest term first: the linked term's start date when there is one, otherwise a
// "Season Year" term name, otherwise the time the record was written.
function termSortKey(record) {
  if (record.transferCredit) return -Infinity;
  if (record.term?.termStart) return new Date(record.term.termStart).getTime();
  const match = /^\s*(winter|spring|summer)\s+(\d{4})\s*$/i.exec(record.termName ?? '');
  if (match) return Date.UTC(Number(match[2]), SEASON_ORDER[match[1].toLowerCase()] * 3, 1);
  return new Date(record.createdAt ?? 0).getTime();
}

// Within one term a makeup comes after (so, newest first, before) the exam it makes up for.
const EXAM_PERIOD_RANK = { regular: 0, first_makeup: 1, second_makeup: 2 };
function newestFirst(left, right) {
  return termSortKey(right) - termSortKey(left)
    || (EXAM_PERIOD_RANK[right.examPeriod] ?? 0) - (EXAM_PERIOD_RANK[left.examPeriod] ?? 0)
    || left.courseCode.localeCompare(right.courseCode);
}

const termName = (record) => record.termName ?? record.term?.name ?? null;

function matchesCourse(record, courseId, courseCode) {
  if (record.course && courseId) return String(record.course) === String(courseId);
  // Older schedule snapshots can identify a course by code alone.
  return record.courseCode.replace(/\s+/g, '').toUpperCase() === courseCode.replace(/\s+/g, '').toUpperCase();
}

function matchesTerm(left, right) {
  if (left.term?._id && right.term?._id) return String(left.term._id) === String(right.term._id);
  const name = termName(left)?.trim().toLowerCase();
  return Boolean(name && name === termName(right)?.trim().toLowerCase());
}

function currentEnrollments(records, schedule) {
  const enrollments = records.filter((record) => record.status === 'current');
  const outcomes = records.filter((record) => record.status === 'completed' || record.status === 'unattended');
  if (schedule?.processedAt && (!schedule.term?.termEnd || !hasTermEnded(schedule.term))) {
    for (const course of schedule.courses ?? []) {
      if (course.courseCode) enrollments.push({ ...course, term: schedule.term, createdAt: schedule.processedAt });
    }
  }

  const current = [];
  // Prefer a dated enrollment when an older current record has no term.
  enrollments.sort((a, b) => Number(Boolean(termName(b))) - Number(Boolean(termName(a))));
  for (const entry of enrollments) {
    const sameCourse = (row) => matchesCourse(row, entry.course, entry.courseCode);
    if (outcomes.some((row) => sameCourse(row) && matchesTerm(row, entry))) continue;
    if (current.some((row) => sameCourse(row) && (!termName(entry) || matchesTerm(row, entry)))) continue;
    current.push(entry);
  }
  return current.sort(newestFirst);
}

// Builds the whole academic-history response for one advising student. Returns null when
// the id is not an advising student, so callers can answer 404 without leaking the reason.
export async function buildAcademicHistory(studentId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const student = await User.findOne({ _id: studentId, role: 'advising_student' })
    .select('fullName email studentProfile.studentId studentProfile.major studentProfile.currentSemester studentProfile.assignedAdvisor')
    .select('studentProfile.processedSchedule.processedAt studentProfile.processedSchedule.term studentProfile.processedSchedule.courses.course studentProfile.processedSchedule.courses.courseCode studentProfile.processedSchedule.courses.courseName studentProfile.processedSchedule.courses.creditHours')
    .populate({ path: 'studentProfile.processedSchedule.term', select: 'name termStart termEnd' })
    .populate({ path: 'studentProfile.assignedAdvisor', select: 'fullName email isActive' }).lean();
  if (!student) return null;
  const profile = student.studentProfile ?? {};

  const records = await AcademicRecord.find({ student: student._id })
    .select('course courseCode courseName creditHours term termName status examPeriod transferCredit grade createdAt')
    .populate({ path: 'term', select: 'name termStart season year' }).lean();
  const completedRecords = records.filter((record) => record.status === 'completed').sort(newestFirst);
  const currentRecords = currentEnrollments(records, profile.processedSchedule);
  const passed = (record) => record.grade <= PASSING_GRADE_MAX;

  // Completed hours count each passed course once, even when it was passed again later.
  const passedCourses = new Map();
  for (const record of completedRecords) {
    if (passed(record) && !passedCourses.has(String(record.course))) passedCourses.set(String(record.course), record);
  }
  const completedHours = [...passedCourses.values()].reduce((sum, record) => sum + record.creditHours, 0);

  const gpa = gpaOf(completedRecords);

  const programMajor = programForMajor(profile.major);
  const catalogue = programMajor
    ? await Course.find(programCourseFilter(programMajor))
      .select('code name creditHours prerequisites offeringSeasons recommendedSemester')
      .sort({ recommendedSemester: 1, code: 1 }).lean()
    : [];
  // Prerequisites are stored as codes: accept the code on the record and the course's current code.
  const passedCodes = new Set([
    ...[...passedCourses.values()].map((record) => record.courseCode),
    ...catalogue.filter((course) => passedCourses.has(String(course._id))).map((course) => course.code),
  ]);
  const remaining = catalogue
    .filter((course) => !passedCourses.has(String(course._id)) && !currentRecords.some((row) => matchesCourse(row, course._id, course.code)))
    .map((course) => ({
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      prerequisites: (course.prerequisites ?? []).map((code) => ({ code, passed: passedCodes.has(code) })),
      offeringSeasons: course.offeringSeasons ?? [],
      recommendedSemester: course.recommendedSemester ?? null,
    }));

  return {
    student: {
      id: student._id,
      fullName: student.fullName,
      email: student.email,
      studentId: profile.studentId ?? null,
      major: profile.major ?? null,
      currentSemester: profile.currentSemester ?? null,
      assignedAdvisor: profile.assignedAdvisor?.isActive ? {
        fullName: profile.assignedAdvisor.fullName,
        email: profile.assignedAdvisor.email,
      } : null,
    },
    summary: { gpa, completedHours },
    programMajor,
    completed: completedRecords.map((record) => ({
      courseCode: record.courseCode, courseName: record.courseName, creditHours: record.creditHours,
      termName: termName(record), grade: record.grade, passed: passed(record),
      examPeriod: record.examPeriod ?? 'regular', transferCredit: record.transferCredit === true,
    })),
    current: currentRecords.map((record) => ({
      courseCode: record.courseCode, courseName: record.courseName, creditHours: record.creditHours,
      termName: termName(record),
    })),
    remaining,
  };
}

// ---------------------------------------------------------------------------
// Requirement 55: transcripts per attended academic year. Everything below reads the
// same records with the same passing and GPA constants; buildAcademicHistory is unchanged.
// ---------------------------------------------------------------------------

export const TRANSCRIPT_SEASONS = ['Winter', 'Spring', 'Summer'];
export const ACADEMIC_YEAR_PATTERN = /^(\d{4})-(\d{4})$/;

// The single academic-year rule. An academic year starts with its Winter term and ends
// with the following Spring and Summer: Winter Y belongs to "Y-(Y+1)", while Spring Y and
// Summer Y belong to "(Y-1)-Y". So Winter 2025, Spring 2026 and Summer 2026 form "2025-2026".
export function academicYearFor(season, year) {
  if (!Number.isInteger(year)) return null;
  if (season === 'Winter') return `${year}-${year + 1}`;
  if (season === 'Spring' || season === 'Summer') return `${year - 1}-${year}`;
  return null;
}

export function isAcademicYear(value) {
  const match = ACADEMIC_YEAR_PATTERN.exec(typeof value === 'string' ? value : '');
  return Boolean(match) && Number(match[2]) === Number(match[1]) + 1;
}

// Season and calendar year of a record: the linked term when there is one, otherwise a
// "Season Year" term name. Returns null when neither tells, which keeps the record off transcripts.
function recordSeason(record) {
  if (TRANSCRIPT_SEASONS.includes(record.term?.season) && Number.isInteger(record.term?.year)) {
    return { season: record.term.season, year: record.term.year };
  }
  const match = /^\s*(winter|spring|summer)\s+(\d{4})\s*$/i.exec(record.termName ?? '');
  if (!match) return null;
  return { season: match[1].charAt(0).toUpperCase() + match[1].slice(1).toLowerCase(), year: Number(match[2]) };
}

const EXAM_PERIOD_ORDER = { regular: 0, first_makeup: 1, second_makeup: 2 };

// Requirement 61: a sortable position in time for one record, or null when its season and
// year cannot be determined. Order follows the academic-year rule above (Winter, then Spring,
// then Summer), and within one term a makeup exam comes after the exam it makes up for.
// The record's `term` must be populated with `season` and `year` when it has one.
export function termOrderOf(record) {
  const term = recordSeason(record);
  if (!term) return null;
  const startYear = term.season === 'Winter' ? term.year : term.year - 1;
  return startYear * 100 + TRANSCRIPT_SEASONS.indexOf(term.season) * 10 + (EXAM_PERIOD_ORDER[record.examPeriod] ?? 0);
}

// Only completed records reach a transcript; current courses have no result yet.
async function loadTranscriptRecords(studentId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const student = await User.findOne({ _id: studentId, role: 'advising_student' })
    .select('fullName studentProfile.studentId studentProfile.major').lean();
  if (!student) return null;
  // Transfer credits have no GUC term, so they never appear on a transcript.
  const records = await AcademicRecord.find({ student: student._id, status: 'completed', transferCredit: { $ne: true } })
    .select('course courseCode courseName creditHours term termName status examPeriod grade')
    .populate({ path: 'term', select: 'season year' }).lean();
  const placed = [];
  for (const record of records) {
    const term = recordSeason(record);
    const academicYear = term && academicYearFor(term.season, term.year);
    if (academicYear) placed.push({ ...record, season: term.season, year: term.year, academicYear, examPeriod: record.examPeriod ?? 'regular' });
  }
  return { student, records: placed };
}

// The academic years in which the student has at least one completed record, newest
// first. Returns null when the id is not an advising student.
export async function listAttendedYears(studentId) {
  const loaded = await loadTranscriptRecords(studentId);
  if (!loaded) return null;
  return [...new Set(loaded.records.map((record) => record.academicYear))].sort().reverse();
}

// Same GPA rule as requirement 54 (gpaOf), over one season's or one year's results.
function transcriptGpa(records) {
  return gpaOf(records);
}

// Credit hours of each distinct course in `records`, counted once however often it was examined.
function distinctCourseHours(records) {
  const courses = new Map();
  for (const record of records) if (!courses.has(String(record.course))) courses.set(String(record.course), record.creditHours);
  return [...courses.values()].reduce((sum, hours) => sum + hours, 0);
}

// Builds one academic year's transcript. Returns null when the id is not an advising
// student; `seasons` is empty when the student has no results in that academic year.
export async function buildTranscript(studentId, academicYear) {
  const loaded = await loadTranscriptRecords(studentId);
  if (!loaded) return null;
  const profile = loaded.student.studentProfile ?? {};
  const passed = (record) => record.grade <= PASSING_GRADE_MAX;
  const result = (record) => ({
    courseCode: record.courseCode, courseName: record.courseName, creditHours: record.creditHours,
    grade: record.grade, passed: passed(record),
  });
  const yearRecords = loaded.records.filter((record) => record.academicYear === academicYear);

  const seasons = [];
  const latestFirst = [];
  for (const season of TRANSCRIPT_SEASONS) {
    const seasonRecords = yearRecords.filter((record) => record.season === season)
      .sort((left, right) => left.courseCode.localeCompare(right.courseCode));
    if (!seasonRecords.length) continue;
    const period = (examPeriod) => seasonRecords.filter((record) => record.examPeriod === examPeriod);
    const [regular, firstMakeup, secondMakeup] = [period('regular'), period('first_makeup'), period('second_makeup')];
    const seasonLatestFirst = [...secondMakeup, ...firstMakeup, ...regular];
    latestFirst.unshift(...seasonLatestFirst);
    seasons.push({
      season,
      termName: `${season} ${seasonRecords[0].year}`,
      regular: regular.map(result),
      // Makeup sections exist only where the student sat a makeup in this term.
      ...(firstMakeup.length ? { firstMakeup: firstMakeup.map(result) } : {}),
      ...(secondMakeup.length ? { secondMakeup: secondMakeup.map(result) } : {}),
      totals: {
        attemptedHours: distinctCourseHours(seasonRecords),
        earnedHours: distinctCourseHours(seasonRecords.filter(passed)),
        gpa: transcriptGpa(seasonLatestFirst),
      },
    });
  }

  return {
    student: {
      fullName: loaded.student.fullName,
      studentId: profile.studentId ?? null,
      major: profile.major ?? null,
    },
    academicYear,
    seasons,
    totals: {
      // A course attempted in two terms of the year is attempted twice but earned once.
      attemptedHours: seasons.reduce((sum, season) => sum + season.totals.attemptedHours, 0),
      earnedHours: distinctCourseHours(yearRecords.filter(passed)),
      gpa: transcriptGpa(latestFirst),
    },
  };
}
