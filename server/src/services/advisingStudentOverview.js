import mongoose from 'mongoose';
import Course from '../models/Course.js';
import AcademicRecord from '../models/AcademicRecord.js';
import {
  buildAcademicHistory, isProgramCourse, PASSING_GRADE_MAX, programCourseFilter, programForMajor,
} from './academicHistoryService.js';

const PROBATION_GPA_MIN = 3.7;

function semesterNumber(value) {
  const match = /^semester\s+(\d+)$/i.exec(typeof value === 'string' ? value.trim() : '');
  return match ? Number(match[1]) : null;
}

function standardHoursForSemester(semester) {
  if (semester >= 3 && semester <= 4) return 34;
  if (semester >= 5 && semester <= 6) return 30;
  if (semester === 7) return 28;
  if (semester >= 8) return 24;
  return null;
}

export function calculateCreditHourAllowance(currentSemester, gpa) {
  const standardHours = standardHoursForSemester(semesterNumber(currentSemester));
  const isProbation = typeof gpa === 'number' ? gpa >= PROBATION_GPA_MIN : null;
  return {
    standardHours,
    allowedHours: standardHours === null || isProbation === null
      ? null
      : isProbation ? Math.ceil(standardHours * 0.75) : standardHours,
    gpa: typeof gpa === 'number' ? gpa : null,
    isProbation,
    canReceiveIncrease: isProbation === null ? null : !isProbation,
  };
}

function isEnglishCourse(course) {
  return /^(?:AS|RPW)\s/i.test(course.code ?? '')
    || /\benglish\b|\bresearch paper writing\b/i.test(course.name ?? '');
}

function unavailableEligibility(reason) {
  return {
    eligible: null,
    reason,
    failedCourseCodes: [],
    incompleteCourseCodes: [],
    missingEnglishCourseCodes: [],
  };
}

export function calculateBachelorProjectEligibility({ major, courses, records }) {
  const program = programForMajor(major);
  if (!program) return unavailableEligibility('A recognized major is required.');

  const programCourses = courses.filter((course) => isProgramCourse(course, program)
    && Number.isInteger(course.recommendedSemester)
    && course.recommendedSemester >= 1
    && course.recommendedSemester <= 6);
  const englishCourses = courses.filter(isEnglishCourse);
  if (!programCourses.length
    || !englishCourses.some((course) => /^AS\s/i.test(course.code ?? '') || /\benglish\b/i.test(course.name ?? ''))
    || !englishCourses.some((course) => /^RPW\s/i.test(course.code ?? ''))) {
    return unavailableEligibility('The required curriculum is not available.');
  }

  const attemptsFor = (course) => records.filter((record) => (
    String(record.course) === String(course._id)
    || record.courseCode?.trim().toUpperCase() === course.code.trim().toUpperCase()
  ));
  const passed = (attempts) => attempts.some((record) => record.status === 'completed'
    && typeof record.grade === 'number' && record.grade <= PASSING_GRADE_MAX);
  const failedWithoutPass = (attempts) => attempts.some((record) => record.status === 'completed'
    && typeof record.grade === 'number' && record.grade > PASSING_GRADE_MAX)
    && !attempts.some((record) => record.status === 'current' || record.status === 'unattended');

  const missingEnglishCourseCodes = englishCourses
    .filter((course) => !passed(attemptsFor(course)))
    .map((course) => course.code)
    .sort();
  const failedCourseCodes = [];
  const incompleteCourseCodes = [];

  for (const course of programCourses) {
    if (isEnglishCourse(course) || passed(attemptsFor(course))) continue;
    const attempts = attemptsFor(course);
    if (failedWithoutPass(attempts)) failedCourseCodes.push(course.code);
    else incompleteCourseCodes.push(course.code);
  }

  failedCourseCodes.sort();
  incompleteCourseCodes.sort();
  const eligible = missingEnglishCourseCodes.length === 0
    && incompleteCourseCodes.length === 0
    && failedCourseCodes.length <= 2;
  const reason = eligible
    ? failedCourseCodes.length ? `Eligible with ${failedCourseCodes.length} failed semester 1–6 course(s).` : 'All required courses are complete.'
    : missingEnglishCourseCodes.length ? 'All English courses, including RPW, must be passed.'
      : incompleteCourseCodes.length ? 'All other semester 1–6 courses must be completed.'
        : 'More than two semester 1–6 courses are failed.';

  return { eligible, reason, failedCourseCodes, incompleteCourseCodes, missingEnglishCourseCodes };
}

export async function buildAdvisingStudentOverview(studentId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const history = await buildAcademicHistory(studentId);
  if (!history) return null;
  const program = history.programMajor;
  if (!program) {
    return {
      creditHourAllowance: calculateCreditHourAllowance(history.student.currentSemester, history.summary.gpa),
      bachelorProjectEligibility: unavailableEligibility('A recognized major is required.'),
    };
  }

  const [courses, records] = await Promise.all([
    Course.find({
      $or: [
        { ...programCourseFilter(program), recommendedSemester: { $gte: 1, $lte: 6 } },
        { code: /^(?:AS|RPW)\s/i },
        { name: /\benglish\b|\bresearch paper writing\b/i },
      ],
    }).select('code name faculty majors recommendedSemester').lean(),
    AcademicRecord.find({ student: studentId }).select('course courseCode status grade').lean(),
  ]);
  return {
    creditHourAllowance: calculateCreditHourAllowance(history.student.currentSemester, history.summary.gpa),
    bachelorProjectEligibility: calculateBachelorProjectEligibility({
      major: history.student.major,
      courses,
      records,
    }),
  };
}
