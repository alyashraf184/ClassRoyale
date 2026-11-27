import User from '../models/User.js';
import AcademicRecord from '../models/AcademicRecord.js';
import { ADVISING_REASONS } from '../models/advisingReasons.js';
import '../models/Term.js';
import { gpaOf, PROBATION_GPA_MIN, termsWithManyFailures } from './academicHistoryService.js';

// Requirement 59 advising reasons. Three follow from the academic record and are recalculated;
// two describe how the student arrived and are kept as recorded:
//   probation           cumulative GPA (latest result per course) is 3.70 or above, right now
//   failed_courses      some term had more than two courses still failed after its makeups
//   unattended_courses  the student was registered for a course and did not attend it
//   undeclared_major    recorded: entered without a declared CS or DMET major
//   transfer            recorded: joined from another major or university (see transferCredit)
// Failed and unattended courses are history: a later pass does not remove the reason, because
// the student's study plan already left the standard path.
export const DERIVED_REASONS = ['probation', 'failed_courses', 'unattended_courses'];
export const RECORDED_REASONS = ['undeclared_major', 'transfer'];
const ORDER = Object.keys(ADVISING_REASONS);

export function deriveAcademicStatus(records) {
  const gpa = gpaOf(records);
  const probation = gpa != null && gpa >= PROBATION_GPA_MIN;
  const reasons = [];
  if (probation) reasons.push('probation');
  if (termsWithManyFailures(records).length) reasons.push('failed_courses');
  if (records.some((record) => record.status === 'unattended')) reasons.push('unattended_courses');
  return { gpa, standing: probation ? 'Probation' : 'Good standing', reasons };
}

// The full reason list: recalculated reasons plus the recorded ones already stored.
export function combineReasons(storedReasons, derivedReasons) {
  const recorded = (storedReasons ?? []).filter((reason) => RECORDED_REASONS.includes(reason));
  const all = new Set([...derivedReasons, ...recorded]);
  return ORDER.filter((reason) => all.has(reason));
}

export async function loadStatusRecords(studentId, session = null) {
  return AcademicRecord.find({ student: studentId, status: { $in: ['completed', 'unattended'] } })
    .select('course courseCode creditHours term termName status examPeriod transferCredit grade')
    .populate({ path: 'term', select: 'name season year' }).session(session).lean();
}

// Recalculates and stores advisingReasons and academicStanding for advising students (all of
// them when `studentIds` is omitted). Returns one change entry per student whose values moved.
export async function syncAdvisingStatus({ studentIds = null, apply = true, session = null } = {}) {
  const filter = { role: 'advising_student', ...(studentIds ? { _id: { $in: studentIds } } : {}) };
  const students = await User.find(filter).select('fullName studentProfile.advisingReasons studentProfile.academicStanding')
    .session(session).lean();
  const changes = [];
  for (const student of students) {
    const profile = student.studentProfile ?? {};
    const status = deriveAcademicStatus(await loadStatusRecords(student._id, session));
    const reasons = combineReasons(profile.advisingReasons, status.reasons);
    // Students with no graded results keep their recorded standing.
    const standing = status.gpa == null ? profile.academicStanding ?? 'Good standing' : status.standing;
    const before = { reasons: profile.advisingReasons ?? [], standing: profile.academicStanding ?? null };
    if (before.reasons.join() === reasons.join() && before.standing === standing) continue;
    changes.push({ id: student._id, fullName: student.fullName, gpa: status.gpa, before, after: { reasons, standing } });
    if (apply) {
      await User.updateOne({ _id: student._id }, {
        $set: { 'studentProfile.advisingReasons': reasons, 'studentProfile.academicStanding': standing },
      }, { session });
    }
  }
  return changes;
}
