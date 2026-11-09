import mongoose from 'mongoose';
import User from '../models/User.js';
import Term from '../models/Term.js';

export async function findEnrolledTerm(studentId) {
  const student = await User.findById(studentId)
    .select('studentProfile.processedSchedule.term studentProfile.currentSemester')
    .populate({ path: 'studentProfile.processedSchedule.term', select: 'name season year termStart termEnd advisingDeadline' })
    .lean();
  const scheduledTerm = student?.studentProfile?.processedSchedule?.term;
  if (scheduledTerm) return scheduledTerm;

  const currentSemester = student?.studentProfile?.currentSemester?.trim();
  if (!currentSemester) return null;
  return Term.findOne({ name: new RegExp(`^${currentSemester.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') })
    .select('name season year termStart termEnd advisingDeadline')
    .lean();
}

export function sameTerm(left, right) {
  return Boolean(left && right && mongoose.isValidObjectId(left) && String(left) === String(right));
}
