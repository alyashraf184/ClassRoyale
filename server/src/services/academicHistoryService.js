import mongoose from 'mongoose';
import User from '../models/User.js';
import Course from '../models/Course.js';
import AcademicRecord from '../models/AcademicRecord.js';
import '../models/Term.js';

// GUC scale: lower is better. An attempt is passed when its grade is at most this value.
export const PASSING_GRADE_MAX = 4.0;
// GPA rule: credit-hour-weighted average over ALL completed attempts, including failed
// attempts and retakes. Set to false to count only the latest attempt of each course.
export const GPA_COUNTS_EVERY_ATTEMPT = true;
export const GPA_DECIMALS = 2;

// The catalogue groups courses by Course.faculty ('MET' | 'DMET'), while students carry a
// free-text studentProfile.major. This is the single place that links the two. Keys are
// compared lower-cased and trimmed; an unlisted major has no program, so no remaining list.
export const MAJOR_TO_FACULTY = {
  'computer science': 'MET',
  cs: 'MET',
  met: 'MET',
  dmet: 'DMET',
};

export function facultyForMajor(major) {
  if (typeof major !== 'string') return null;
  return MAJOR_TO_FACULTY[major.trim().toLowerCase()] ?? null;
}

const SEASON_ORDER = { spring: 1, summer: 2, winter: 3 };

// Newest term first: the linked term's start date when there is one, otherwise a
// "Season Year" term name, otherwise the time the record was written.
function termSortKey(record) {
  if (record.term?.termStart) return new Date(record.term.termStart).getTime();
  const match = /^\s*(winter|spring|summer)\s+(\d{4})\s*$/i.exec(record.termName ?? '');
  if (match) return Date.UTC(Number(match[2]), SEASON_ORDER[match[1].toLowerCase()] * 3, 1);
  return new Date(record.createdAt ?? 0).getTime();
}

function newestFirst(left, right) {
  return termSortKey(right) - termSortKey(left) || left.courseCode.localeCompare(right.courseCode);
}

// Builds the whole academic-history response for one advising student. Returns null when
// the id is not an advising student, so callers can answer 404 without leaking the reason.
export async function buildAcademicHistory(studentId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const student = await User.findOne({ _id: studentId, role: 'advising_student' })
    .select('fullName email studentProfile.studentId studentProfile.major studentProfile.currentSemester studentProfile.assignedAdvisor')
    .populate({ path: 'studentProfile.assignedAdvisor', select: 'fullName email' }).lean();
  if (!student) return null;
  const profile = student.studentProfile ?? {};

  const records = await AcademicRecord.find({ student: student._id })
    .select('course courseCode courseName creditHours term termName status grade createdAt')
    .populate({ path: 'term', select: 'name termStart' }).lean();
  const termName = (record) => record.termName ?? record.term?.name ?? null;
  const completedRecords = records.filter((record) => record.status === 'completed').sort(newestFirst);
  const currentRecords = records.filter((record) => record.status === 'current').sort(newestFirst);
  const passed = (record) => record.grade <= PASSING_GRADE_MAX;

  // Completed hours count each passed course once, even when it was passed again later.
  const passedCourses = new Map();
  for (const record of completedRecords) {
    if (passed(record) && !passedCourses.has(String(record.course))) passedCourses.set(String(record.course), record);
  }
  const completedHours = [...passedCourses.values()].reduce((sum, record) => sum + record.creditHours, 0);

  // completedRecords is newest first, so the first record seen per course is its latest attempt.
  const latestAttempts = new Map();
  for (const record of completedRecords) if (!latestAttempts.has(String(record.course))) latestAttempts.set(String(record.course), record);
  const gpaRecords = GPA_COUNTS_EVERY_ATTEMPT ? completedRecords : [...latestAttempts.values()];
  const gpaHours = gpaRecords.reduce((sum, record) => sum + record.creditHours, 0);
  const gpa = gpaHours > 0
    ? Number((gpaRecords.reduce((sum, record) => sum + record.grade * record.creditHours, 0) / gpaHours).toFixed(GPA_DECIMALS))
    : null;

  const programFaculty = facultyForMajor(profile.major);
  const currentIds = new Set(currentRecords.map((record) => String(record.course)));
  const catalogue = programFaculty
    ? await Course.find({ faculty: programFaculty })
      .select('code name creditHours prerequisites offeringSeasons recommendedSemester')
      .sort({ recommendedSemester: 1, code: 1 }).lean()
    : [];
  // Prerequisites are stored as codes: accept the code on the record and the course's current code.
  const passedCodes = new Set([
    ...[...passedCourses.values()].map((record) => record.courseCode),
    ...catalogue.filter((course) => passedCourses.has(String(course._id))).map((course) => course.code),
  ]);
  const remaining = catalogue
    .filter((course) => !passedCourses.has(String(course._id)) && !currentIds.has(String(course._id)))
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
      assignedAdvisor: profile.assignedAdvisor ? {
        fullName: profile.assignedAdvisor.fullName,
        email: profile.assignedAdvisor.email,
      } : null,
    },
    summary: { gpa, completedHours },
    programFaculty,
    completed: completedRecords.map((record) => ({
      courseCode: record.courseCode, courseName: record.courseName, creditHours: record.creditHours,
      termName: termName(record), grade: record.grade, passed: passed(record),
    })),
    current: currentRecords.map((record) => ({
      courseCode: record.courseCode, courseName: record.courseName, creditHours: record.creditHours,
      termName: termName(record),
    })),
    remaining,
  };
}
