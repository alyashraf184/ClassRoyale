import mongoose from 'mongoose';
import AcademicRecord from '../models/AcademicRecord.js';
import CourseOffering from '../models/CourseOffering.js';
import User from '../models/User.js';
import { PASSING_GRADE_MAX, facultyForMajor } from './academicHistoryService.js';

function semesterNumber(value) {
  const match = /^\s*(?:semester\s*)?(\d+)\s*$/i.exec(String(value ?? ''));
  const semester = match ? Number(match[1]) : null;
  return Number.isInteger(semester) && semester >= 1 && semester <= 10 ? semester : null;
}

function studentSummary(student) {
  const profile = student.studentProfile ?? {};
  return {
    fullName: student.fullName,
    studentId: profile.studentId ?? null,
    major: profile.major ?? null,
    currentSemester: semesterNumber(profile.currentSemester),
  };
}

function termSummary(term) {
  return { id: term._id, name: term.name, season: term.season, year: term.year };
}

async function loadContext(studentId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const student = await User.findOne({ _id: studentId, role: 'advising_student' })
    .select('fullName studentProfile.studentId studentProfile.major studentProfile.currentSemester').lean();
  if (!student) return null;

  const profile = student.studentProfile ?? {};
  const programFaculty = facultyForMajor(profile.major);
  const semester = semesterNumber(profile.currentSemester);
  let availabilityMessage = null;
  if (!programFaculty) availabilityMessage = 'A recognized major is required to determine course eligibility.';
  else if (!semester) availabilityMessage = 'A current semester from 1 to 10 is required to determine course eligibility.';

  if (!programFaculty || !semester) {
    return { student: studentSummary(student), studentRecordId: student._id, terms: [], offerings: [], availabilityMessage };
  }

  const offerings = await CourseOffering.find({
    isPublished: true,
    eligibleMajors: programFaculty,
    eligibleSemesters: semester,
  })
    .select('course term')
    .populate({ path: 'course', select: 'code name creditHours prerequisites offeringSeasons recommendedSemester' })
    .populate({ path: 'term', select: 'name season year termStart' })
    .lean();

  const validOfferings = offerings.filter((offering) => (
    offering.course && offering.term && offering.course.offeringSeasons?.includes(offering.term.season)
  ));
  const termsById = new Map();
  for (const offering of validOfferings) {
    const key = String(offering.term._id);
    if (!termsById.has(key)) termsById.set(key, offering.term);
  }
  const terms = [...termsById.values()]
    .sort((left, right) => new Date(right.termStart) - new Date(left.termStart) || String(left._id).localeCompare(String(right._id)))
    .map(termSummary);

  return { student: studentSummary(student), studentRecordId: student._id, terms, offerings: validOfferings, availabilityMessage };
}

export async function listEligibleCourseTerms(studentId) {
  const context = await loadContext(studentId);
  if (!context) return null;
  return {
    student: context.student,
    terms: context.terms,
    availabilityMessage: context.availabilityMessage,
  };
}

export async function getEligibleOtherCourses(studentId, termId) {
  const context = await loadContext(studentId);
  if (!context) return null;
  const term = context.terms.find((candidate) => String(candidate.id) === String(termId));
  if (!term) return { student: context.student, term: null, courses: [] };

  const passedRecords = await AcademicRecord.find({
    student: context.studentRecordId,
    status: 'completed',
    grade: { $lte: PASSING_GRADE_MAX },
  })
    .select('course courseCode')
    .populate({ path: 'course', select: 'code' })
    .lean();
  const passedCourseIds = new Set();
  const passedCourseCodes = new Set();
  for (const record of passedRecords) {
    if (record.course?._id) passedCourseIds.add(String(record.course._id));
    if (record.courseCode) passedCourseCodes.add(record.courseCode.toUpperCase());
    if (record.course?.code) passedCourseCodes.add(record.course.code.toUpperCase());
  }

  const selectedOfferings = context.offerings.filter((offering) => String(offering.term._id) === String(term.id));
  const coursesById = new Map();
  for (const offering of selectedOfferings) {
    const course = offering.course;
    const code = course.code.toUpperCase();
    const isCompleted = passedCourseIds.has(String(course._id)) || passedCourseCodes.has(code);
    const prerequisites = (course.prerequisites ?? []).map((prerequisite) => ({
      code: prerequisite,
      passed: passedCourseCodes.has(prerequisite.toUpperCase()),
    }));
    if (isCompleted || prerequisites.some((prerequisite) => !prerequisite.passed)) continue;
    coursesById.set(String(course._id), {
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      recommendedSemester: course.recommendedSemester,
      prerequisites,
    });
  }

  return {
    student: context.student,
    term,
    courses: [...coursesById.values()].sort((left, right) => left.code.localeCompare(right.code)),
  };
}
