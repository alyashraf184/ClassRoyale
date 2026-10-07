import { Router } from 'express';
import User from '../models/User.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import mongoose from 'mongoose';
import { deliverMembershipEmail, membershipHistoryEntry, sendAdvisorMembershipEmail } from '../services/advisorMembershipEmailService.js';

export function createAdvisorRouter({ sendEmail = sendAdvisorMembershipEmail } = {}) {
const router = Router();
router.use(requireAuth, requireRole('coordinator'));

async function notifyMembershipChange(entry) {
  try {
    return await deliverMembershipEmail(entry._id, sendEmail);
  } catch {
    // The transition already succeeded. Its durable email record remains available
    // for recovery; do not report the addition/removal itself as failed.
    console.error('Membership email delivery could not be completed.');
    return { id: String(entry._id), status: 'pending' };
  }
}

function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@guc\.edu\.eg$/.test(email) ? email : null;
}

function advisorSummary(advisor) {
  return {
    id: advisor._id,
    fullName: advisor.fullName,
    email: advisor.email,
    isActive: advisor.isActive,
  };
}

router.get('/', async (_request, response) => {
  const memberships = await AdvisorMembership.find({ status: 'active' })
    .populate({ path: 'advisor', select: 'fullName email isActive role' })
    .lean();
  const advisors = memberships
    .filter((membership) => membership.advisor?.role === 'advisor')
    .map((membership) => ({
      ...advisorSummary(membership.advisor),
      addedAt: membership.history.filter((entry) => entry.action === 'added').at(-1)?.performedAt ?? membership.createdAt,
    }))
    .sort((left, right) => left.fullName.localeCompare(right.fullName));
  return response.json({ advisors });
});

// Req 11: resolve the stored name when a valid GUC email is entered.
router.get('/lookup', async (request, response) => {
  const email = normalizeEmail(request.query.email);
  if (!email) return response.status(400).json({ error: 'Enter a valid advisor email ending in @guc.edu.eg.' });

  const advisor = await User.findOne({ email, role: 'advisor' }).select('fullName email isActive').lean();
  if (!advisor) return response.status(404).json({ error: 'No existing advisor account was found for this GUC email.' });

  const inAdvisingSystem = Boolean(await AdvisorMembership.exists({ advisor: advisor._id, status: 'active' }));
  const assignedStudentCount = await User.countDocuments({ role: 'advising_student', 'studentProfile.assignedAdvisor': advisor._id });
  return response.json({ advisor: { ...advisorSummary(advisor), inAdvisingSystem, assignedStudentCount } });
});

router.get('/email-notifications', async (_request, response) => {
  const memberships = await AdvisorMembership.find({ 'history.email.status': { $in: ['pending', 'failed', 'sending'] } }).lean();
  const notifications = memberships.flatMap((membership) => membership.history
    .filter((entry) => ['pending', 'failed', 'sending'].includes(entry.email?.status))
    .map((entry) => ({
      id: entry._id, fullName: entry.email.fullName, email: entry.email.recipient,
      action: entry.action, performedAt: entry.performedAt, status: entry.email.status,
      canRetry: entry.email.status !== 'sending' || new Date(entry.email.lockedUntil) <= new Date(),
    })))
    .sort((left, right) => new Date(right.performedAt) - new Date(left.performedAt));
  return response.json({ notifications });
});

router.post('/email-notifications/:eventId/retry', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.eventId)) return response.status(404).json({ error: 'Membership email not found.' });
  const notification = await deliverMembershipEmail(request.params.eventId, sendEmail);
  if (!notification) return response.status(409).json({ error: 'This email was already sent, is being sent, or is not available for retry.' });
  return response.json({ notification });
});

router.post('/', async (request, response) => {
  const email = normalizeEmail(request.body?.email);
  if (!email) return response.status(400).json({ error: 'Enter a valid advisor email ending in @guc.edu.eg.' });

  // Resolve identity again on submission; never trust a client-supplied name or role.
  const advisor = await User.findOne({ email, role: 'advisor' }).select('fullName email isActive').lean();
  if (!advisor) return response.status(404).json({ error: 'No existing advisor account was found for this GUC email.' });
  if (!advisor.isActive) return response.status(409).json({ error: 'This advisor account is inactive. An Administrator must activate it before it can be added.' });

  const performedAt = new Date();
  const entry = membershipHistoryEntry(advisor, 'added', request.authenticatedUserId, performedAt);
  try {
    // The unique advisor index makes concurrent additions safe. A future removed
    // membership can be reactivated while retaining every previous history entry.
    const membership = await AdvisorMembership.findOneAndUpdate(
      { advisor: advisor._id, status: 'removed' },
      {
        $set: { status: 'active' },
        $push: { history: entry },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    const emailNotification = await notifyMembershipChange(entry);
    return response.status(201).json({
      message: `${advisor.fullName} was added to the advising system.`,
      advisor: { ...advisorSummary(advisor), inAdvisingSystem: true, addedAt: membership.history.at(-1).performedAt },
      emailNotification,
    });
  } catch (error) {
    if (error.code === 11000) return response.status(409).json({ error: 'This advisor is already in the advising system.' });
    throw error;
  }
});

// Req 12: remove current participation, never the account or historical references.
router.patch('/remove', async (request, response) => {
  const email = normalizeEmail(request.body?.email);
  if (!email) return response.status(400).json({ error: 'Enter a valid advisor email ending in @guc.edu.eg.' });

  const advisor = await User.findOne({ email, role: 'advisor' }).select('fullName email isActive').lean();
  if (!advisor) return response.status(404).json({ error: 'No existing advisor account was found for this GUC email.' });

  const performedAt = new Date();
  const entry = membershipHistoryEntry(advisor, 'removed', request.authenticatedUserId, performedAt);
  const membership = await AdvisorMembership.findOneAndUpdate(
    { advisor: advisor._id, status: 'active' },
    {
      $set: { status: 'removed' },
      $push: { history: entry },
    },
    { new: true, runValidators: true },
  );
  if (!membership) return response.status(409).json({ error: 'This advisor is not currently in the advising system.' });

  const emailNotification = await notifyMembershipChange(entry);
  return response.json({
    message: `${advisor.fullName} was removed from the advising system. Their account, student assignments and history were preserved.`,
    advisor: { ...advisorSummary(advisor), inAdvisingSystem: false, removedAt: performedAt },
    emailNotification,
  });
});

router.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  console.error('Advisor membership request failed:', error.message);
  return response.status(500).json({ error: 'The advising system is unavailable. Please try again.' });
});

return router;
}

export default createAdvisorRouter();
