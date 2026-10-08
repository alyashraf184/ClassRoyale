import mongoose from 'mongoose';
import User from '../models/User.js';
import Course from '../models/Course.js';
import AcademicRecord from '../models/AcademicRecord.js';
import MandatoryCourseRemoval from '../models/MandatoryCourseRemoval.js';
import '../models/Term.js';
import { PASSING_GRADE_MAX, termOrderOf } from './academicHistoryService.js';

// Requirement 61. Failed and unattended courses are mandatory unless an approved removal
// applies. Builds the read-only candidate lists for one advising student; returns null
// when the id is not an advising student.
//
// - Failed: a completed attempt above the passing threshold with no LATER passing attempt.
// - Unattended: an 'unattended' record with no LATER passing attempt.
// - "Later" follows term order (termOrderOf). A passing attempt whose term is unknown, such
//   as a transfer credit, clears the course; a failed attempt whose term is unknown is
//   treated as the earliest.
export async function buildMandatoryCandidates(studentId) {
  if (!mongoose.isValidObjectId(studentId)) return null;
  const student = await User.findOne({ _id: studentId, role: 'advising_student' })
    .select('fullName studentProfile.studentId studentProfile.major').lean();
  if (!student) return null;

  const records = await AcademicRecord.find({ student: student._id })
    .select('course courseCode courseName creditHours term termName status examPeriod grade createdAt')
    .populate({ path: 'term', select: 'name season year' }).lean();
  const [catalogue, removals] = await Promise.all([
    Course.find({ _id: { $in: records.map((record) => record.course) } })
      .select('code name creditHours prerequisites offeringSeasons recommendedSemester').lean(),
    MandatoryCourseRemoval.find({ student: student._id, status: 'approved' })
      .select('course approvedAt approvedBy.fullName approvedBy.role reason').lean(),
  ]);
  const courseById = new Map(catalogue.map((course) => [String(course._id), course]));
  const removalByCourse = new Map(removals.map((removal) => [String(removal.course), removal]));

  const passed = (record) => record.status === 'completed' && record.grade <= PASSING_GRADE_MAX;
  const byCourse = new Map();
  for (const record of records) {
    const key = String(record.course);
    byCourse.set(key, [...(byCourse.get(key) ?? []), record]);
  }
  // A prerequisite counts as passed once the student has any passing attempt of it.
  const passedCodes = new Set();
  for (const [key, attempts] of byCourse) {
    const pass = attempts.find(passed);
    if (!pass) continue;
    passedCodes.add(pass.courseCode);
    if (courseById.has(key)) passedCodes.add(courseById.get(key).code);
  }

  const candidates = [];
  for (const [key, courseRecords] of byCourse) {
    const attempts = courseRecords.filter((record) => record.status !== 'current');
    const passes = attempts.filter(passed);
    const clearedLater = (record) => passes.some((pass) => (termOrderOf(pass) ?? Infinity) > (termOrderOf(record) ?? -Infinity));
    const failed = attempts.some((record) => record.status === 'completed' && !passed(record) && !clearedLater(record));
    const unattended = attempts.some((record) => record.status === 'unattended' && !clearedLater(record));
    if (!failed && !unattended) continue;

    const order = (record) => termOrderOf(record) ?? -Infinity;
    const last = [...attempts].sort((left, right) => order(left) - order(right) || new Date(left.createdAt ?? 0) - new Date(right.createdAt ?? 0)).at(-1);
    const course = courseById.get(key);
    const removal = removalByCourse.get(key);
    candidates.push({
      sortKey: [course?.recommendedSemester ?? Infinity, course?.code ?? last.courseCode],
      removal,
      summary: {
        courseCode: course?.code ?? last.courseCode,
        courseName: course?.name ?? last.courseName,
        creditHours: course?.creditHours ?? last.creditHours,
        reasons: [...(failed ? ['failed'] : []), ...(unattended ? ['unattended'] : [])],
        lastAttempt: {
          termName: last.termName ?? last.term?.name ?? null,
          grade: last.status === 'completed' ? last.grade ?? null : null,
          status: last.status,
        },
        attemptsCount: attempts.length,
        prerequisites: (course?.prerequisites ?? []).map((code) => ({ code, passed: passedCodes.has(code) })),
        offeringSeasons: course?.offeringSeasons ?? [],
        currentlyEnrolled: courseRecords.some((record) => record.status === 'current'),
        inCatalogue: Boolean(course),
      },
    });
  }
  candidates.sort((left, right) => left.sortKey[0] - right.sortKey[0] || left.sortKey[1].localeCompare(right.sortKey[1]));

  const mandatory = candidates.filter((candidate) => !candidate.removal).map((candidate) => candidate.summary);
  const removalApproved = candidates.filter((candidate) => candidate.removal).map((candidate) => ({
    ...candidate.summary,
    removal: {
      approvedAt: candidate.removal.approvedAt ?? null,
      approvedBy: { fullName: candidate.removal.approvedBy?.fullName ?? null, role: candidate.removal.approvedBy?.role ?? null },
      reason: candidate.removal.reason ?? null,
    },
  }));
  const profile = student.studentProfile ?? {};
  return {
    student: { fullName: student.fullName, studentId: profile.studentId ?? null, major: profile.major ?? null },
    mandatory,
    removalApproved,
    totals: {
      mandatoryCount: mandatory.length,
      mandatoryCreditHours: mandatory.reduce((sum, course) => sum + course.creditHours, 0),
      removalApprovedCount: removalApproved.length,
    },
  };
}
