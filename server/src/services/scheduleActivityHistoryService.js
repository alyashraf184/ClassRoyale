
import ScheduleActivityHistory from '../models/ScheduleActivityHistory.js';

export async function recordScheduleActivity({
  student,
  staff,
  action,
  scheduleVersion,
  reason = null,
  session = null,
}) {
  if (student?.role !== 'advising_student') {
    throw new Error('History is only recorded for advising students.');
  }

  if (!['Processed', 'Reopened'].includes(action)) {
    throw new Error('Invalid schedule activity.');
  }

  if (!staff?._id || !staff?.fullName || !staff?.email) {
    throw new Error('Valid staff information is required.');
  }

  if (!['advisor', 'coordinator', 'administrator'].includes(staff.role)) {
    throw new Error('Invalid staff role.');
  }

  if (!Number.isInteger(scheduleVersion) || scheduleVersion < 1) {
    throw new Error('A valid schedule version is required.');
  }

  if (action === 'Reopened' && !String(reason || '').trim()) {
    throw new Error('A reopening reason is required.');
  }

  const entry = {
    student: student._id,
    studentId: student.studentProfile?.studentId,
    action,
    scheduleVersion,
    staff: staff._id,
    staffName: staff.fullName,
    staffEmail: staff.email,
    staffRole: staff.role,
    reason: action === 'Reopened' ? String(reason).trim() : null,
  };

  const options = session ? { session } : {};
  const [record] = await ScheduleActivityHistory.create([entry], options);

  return record;
}
