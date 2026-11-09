import Notification from '../models/Notification.js';

export async function notifyAdvisor({ advisorId, title, message, eventKey }) {
  if (!advisorId) return null;
  return Notification.findOneAndUpdate(
    { eventKey },
    { $setOnInsert: { userId: advisorId, title, message, eventKey } },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
  ).lean();
}
