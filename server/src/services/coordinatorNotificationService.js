import Notification from '../models/Notification.js';
import User from '../models/User.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';

// Requirement 120: Coordinators are notified when a graduation plan is submitted, or when an
// exit-exam, mandatory-course removal, extra-hours or financial-reversal request needs action.
// One notification per active Coordinator; the event key makes each one idempotent.
export async function notifyCoordinators({ eventKey, title, message }) {
  const coordinators = await User.find({ role: 'coordinator', isActive: true }).select('_id').lean();
  await Promise.all(coordinators.map((coordinator) => Notification.findOneAndUpdate(
    { eventKey: `${eventKey}:${coordinator._id}` },
    { $setOnInsert: { userId: coordinator._id, title, message, eventKey: `${eventKey}:${coordinator._id}` } },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
  ).catch((error) => { if (error.code !== 11000) throw error; })));
  return coordinators.length;
}

// Notifications never undo the action that triggered them: failures are logged, not thrown.
export async function notifyCoordinatorsSafely(notification) {
  try {
    return await notifyCoordinators(notification);
  } catch (error) {
    console.error('Unable to notify Coordinators:', error.message);
    return 0;
  }
}

const label = (student) => `${student?.fullName ?? 'A student'}${student?.studentProfile?.studentId ? ` (${student.studentProfile.studentId})` : ''}`;

// A financial reversal needs action when a course that a Paid or Deferred extra-hours request
// covers is removed from the student's draft: the charge for it should now be refunded (paid)
// or cancelled (deferred) through requirement 102's reversal flow.
export async function notifyReversalNeeded(studentId, removedCourseIds, reason = 'was removed from the draft schedule') {
  try {
    const ids = [...new Set((removedCourseIds ?? []).map(String))];
    if (!ids.length) return 0;
    const requests = await ExtraHoursRequest.find({
      student: studentId, status: { $in: ['Paid', 'Deferred'] }, 'courses.course': { $in: ids },
    }).populate('student', 'fullName studentProfile.studentId').lean();
    let sent = 0;
    for (const request of requests) {
      for (const course of request.courses.filter((item) => ids.includes(String(item.course)))) {
        const action = request.status === 'Paid' ? 'a refund to the wallet' : 'cancelling the deferred charge';
        sent += await notifyCoordinators({
          eventKey: `extra-hours-reversal-needed:${request._id}:${course.course}`,
          title: 'Extra-hours charge may need reversal',
          message: `${course.courseCode} for ${label(request.student)} ${reason}, but its extra hours are ${request.status === 'Paid' ? 'paid' : 'deferred to the next installment'}. Review the financial record for ${action}.`,
        });
      }
    }
    return sent;
  } catch (error) {
    console.error('Unable to notify Coordinators about a needed reversal:', error.message);
    return 0;
  }
}

export const coordinatorLabel = label;
