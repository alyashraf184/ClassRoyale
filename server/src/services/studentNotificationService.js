import Notification from '../models/Notification.js';
import User from '../models/User.js';

export async function createStudentNotification({
  userId,
  title,
  message,
  eventKey,
}) {
  try {
    return await Notification.findOneAndUpdate(
      { eventKey },
      { $setOnInsert: { userId, title, message, eventKey } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    ).lean();
  } catch (error) {
    if (error.code === 11000) return Notification.findOne({ eventKey }).lean();
    throw error;
  }
}

export async function notifyStudent({ studentId, eventKey, title, message }) {
    const student = await User.findOne({
      _id: studentId,
      isActive: true,
      role: { $in: ['normal_student', 'advising_student'] },
    }).select('_id').lean();
    if (!student) return { created: false, notification: null };
    const notification = await createStudentNotification({ userId: student._id, eventKey, title, message });
    return { created: true, notification };
  }

export function notifyScheduleReviewReady(studentId, draftId, revision) {
    return notifyStudent({
      studentId, eventKey: `schedule-review-ready:${draftId}:${revision}`,
      title: 'Schedule ready for review', message: 'Your advisor has submitted a schedule for your review.',
    });
  }

export function notifyScheduleReviewReopened(studentId, draftId, revision) {
    return notifyStudent({
      studentId, eventKey: `schedule-review-reopened:${draftId}:${revision}`,
      title: 'Schedule review reopened', message: 'Your schedule changed and needs to be reviewed again.',
    });
  }

export function notifyScheduleProcessed(studentId, processedAt) {
    return notifyStudent({
      studentId, eventKey: `schedule-processed:${studentId}:${new Date(processedAt).toISOString()}`,
      title: 'Schedule processed', message: 'Your schedule has been processed and is available to view.',
    });
  }

export function notifyWalletTransaction(studentId, transaction) {
    const isRefund = transaction.kind === 'refund';
    return notifyStudent({
      studentId, eventKey: `wallet:${transaction._id}`,
      title: isRefund ? 'Refund posted' : 'Payment posted',
      message: isRefund ? 'A refund has been posted to your wallet.' : 'A payment has been posted to your wallet.',
    });
}
