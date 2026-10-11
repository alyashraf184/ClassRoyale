import mongoose from 'mongoose';
import AdvisorMembership from '../models/AdvisorMembership.js';
import { createMailTransport } from './mailTransport.js';

export function membershipHistoryEntry(advisor, action, coordinatorId, performedAt) {
  return {
    _id: new mongoose.Types.ObjectId(), action, performedBy: coordinatorId, performedAt,
    email: { recipient: advisor.email, fullName: advisor.fullName, status: 'pending', attempts: 0 },
  };
}

export async function sendAdvisorMembershipEmail(entry, transport = createMailTransport()) {
  const recipient = process.env.NODE_ENV !== 'production' && process.env.OTP_TEST_RECIPIENT
    ? process.env.OTP_TEST_RECIPIENT : entry.email.recipient;
  const added = entry.action === 'added';
  const changedAt = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Cairo',
  }).format(new Date(entry.performedAt));
  const result = await transport.sendMail({
    from: process.env.MAIL_FROM,
    to: recipient,
    messageId: `<advisor-membership-${entry._id}@batates.local>`,
    subject: added ? 'You have been added to the GUC advising system' : 'You have been removed from the GUC advising system',
    text: `Hello ${entry.email.fullName},\n\nYou have been ${added ? 'added to' : 'removed from'} the GUC advising system by a Coordinator on ${changedAt} (Cairo time).\n\n${added
      ? 'You can participate in advising using your existing GUC account. Your account has been changed to the Advisor role. Students reassigned since your removal will stay with their current Advisor.'
      : 'Your account remains active as a Teaching Assistant, and you can continue signing in with your existing credentials. Your currently assigned students have been unassigned; their schedules and previous advising actions have been preserved. If you are added as an Advisor again, students who have not been assigned another Advisor may be reassigned to you automatically.'}\n\nIf you have questions about this change, please contact your Coordinator.\n\nGUC Advising — Batates`,
  });
  if (result.rejected?.length || (Array.isArray(result.accepted) && !result.accepted.length)) {
    throw new Error('The mail server rejected the recipient.');
  }
}

// The email is persisted in the same atomic write as its membership transition.
// Claiming prevents simultaneous retries from sending the same event concurrently.
export async function deliverMembershipEmail(eventId, sendEmail = sendAdvisorMembershipEmail) {
  const now = new Date();
  const membership = await AdvisorMembership.findOneAndUpdate(
    { history: { $elemMatch: { _id: eventId, $or: [
      { 'email.status': { $in: ['pending', 'failed'] } },
      { 'email.status': 'sending', 'email.lockedUntil': { $lte: now } },
    ] } } },
    {
      $set: { 'history.$.email.status': 'sending', 'history.$.email.lockedUntil': new Date(now.getTime() + 60000) },
      $inc: { 'history.$.email.attempts': 1 },
    },
    { new: true },
  );
  if (!membership) return null;
  const entry = membership.history.id(eventId);
  let status = 'sent';
  try {
    await sendEmail(entry);
  } catch {
    status = 'failed';
  }
  await AdvisorMembership.updateOne(
    { _id: membership._id, history: { $elemMatch: { _id: eventId, 'email.status': 'sending', 'email.attempts': entry.email.attempts } } },
    {
      $set: { 'history.$.email.status': status, ...(status === 'sent' ? { 'history.$.email.sentAt': new Date() } : {}) },
      $unset: { 'history.$.email.lockedUntil': '' },
    },
  );
  return { id: String(eventId), status };
}
