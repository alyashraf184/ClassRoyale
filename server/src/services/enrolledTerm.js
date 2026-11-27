import mongoose from 'mongoose';
import User from '../models/User.js';
import Term from '../models/Term.js';
import { cairoToday } from './advisingDeadlineService.js';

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

// The term being advised and scheduled now: the earliest term that has not ended yet (Cairo
// date). Advising runs before a term starts, so a term that has not begun can still be it.
// Later terms have no offerings or groups to schedule yet, so drafts are limited to this one.
export function findSchedulingTerm(now = new Date()) {
  return Term.findOne({ termEnd: { $gte: cairoToday(now) } })
    .sort({ termStart: 1, _id: 1 })
    .select('name season year termStart termEnd advisingDeadline')
    .lean();
}

export function sameTerm(left, right) {
  return Boolean(left && right && mongoose.isValidObjectId(left) && String(left) === String(right));
}
