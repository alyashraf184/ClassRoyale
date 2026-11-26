import { Router } from 'express';
import User from '../models/User.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import mongoose from 'mongoose';
import { deliverMembershipEmail, membershipHistoryEntry, sendAdvisorMembershipEmail } from '../services/advisorMembershipEmailService.js';
import { sendError } from '../utils/userFacingError.js';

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
    role: advisor.role,
    isActive: advisor.isActive,
  };
}

router.get('/', async (_request, response) => {
  const memberships = await AdvisorMembership.find({ status: 'active' })
    .populate({ path: 'advisor', select: 'fullName email isActive role' })
    .lean();
  const advisors = memberships
    .filter((membership) => membership.advisor?.role === 'advisor' && membership.advisor.isActive)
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

  const advisor = await User.findOne({ email, role: { $in: ['advisor', 'teaching_assistant'] } })
    .select('fullName email role isActive').lean();
  if (!advisor) return response.status(404).json({ error: 'No existing Advisor or Teaching Assistant account was found for this GUC email.' });

  const membership = await AdvisorMembership.findOne({ advisor: advisor._id }).select('status').lean();
  const inAdvisingSystem = membership?.status === 'active';
  const assignedStudentCount = await User.countDocuments({ role: 'advising_student', 'studentProfile.assignedAdvisor': advisor._id });
  return response.json({
    advisor: {
      ...advisorSummary(advisor),
      role: advisor.role,
      isTeachingAssistant: advisor.role === 'teaching_assistant',
      inAdvisingSystem,
      canRestoreMembership: membership?.status === 'removed',
      assignedStudentCount,
    },
  });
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
  const advisor = await User.findOne({ email, role: { $in: ['advisor', 'teaching_assistant'] } })
    .select('fullName email role isActive').lean();
  if (!advisor) return response.status(404).json({ error: 'No existing Advisor or Teaching Assistant account was found for this GUC email.' });

  const performedAt = new Date();
  const entry = membershipHistoryEntry(advisor, 'added', request.authenticatedUserId, performedAt);
  const session = await mongoose.startSession();
  try {
    let membership;
    let restoredMembership = false;
    let promotedTeachingAssistant = false;
    let inactiveAccount = false;
    let alreadyActive = false;
    let restoredStudentCount = 0;
    await session.withTransaction(async () => {
      membership = undefined;
      restoredMembership = false;
      promotedTeachingAssistant = false;
      inactiveAccount = false;
      alreadyActive = false;
      restoredStudentCount = 0;
      const currentAdvisor = await User.findOne({ _id: advisor._id, role: { $in: ['advisor', 'teaching_assistant'] } })
        .select('fullName email role isActive').session(session).lean();
      if (!currentAdvisor) throw new Error('ADVISOR_NOT_FOUND');

      const currentMembership = await AdvisorMembership.findOne({ advisor: advisor._id }).session(session);
      if (currentMembership?.status === 'active') {
        if (currentAdvisor.role === 'teaching_assistant') {
          await User.updateOne(
            { _id: advisor._id, role: 'teaching_assistant' },
            { $set: { role: 'advisor' } },
            { session },
          );
        }
        alreadyActive = true;
        return;
      }

      if (!currentAdvisor.isActive && currentMembership?.status !== 'removed') {
        inactiveAccount = true;
        return;
      }

      if (currentMembership?.status === 'removed') {
        restoredMembership = true;
        promotedTeachingAssistant = currentAdvisor.role === 'teaching_assistant';
        const update = await User.updateOne(
          { _id: advisor._id, role: currentAdvisor.role },
          { $set: { isActive: true, role: 'advisor' } },
          { session },
        );
        if (update.matchedCount !== 1) throw new Error('ADVISOR_CHANGED');
        for (const assignment of currentMembership.removedStudentAssignments ?? []) {
          const assignmentVersionFilter = assignment.advisorAssignmentVersion === 0
            ? {
                $or: [
                  { advisorAssignmentVersion: 0 },
                  { advisorAssignmentVersion: { $exists: false } },
                ],
              }
            : { advisorAssignmentVersion: assignment.advisorAssignmentVersion };
          const restored = await User.updateOne(
            {
              _id: assignment.student,
              role: 'advising_student',
              'studentProfile.assignedAdvisor': null,
              ...assignmentVersionFilter,
            },
            {
              $set: { 'studentProfile.assignedAdvisor': advisor._id },
              $inc: { advisorAssignmentVersion: 1 },
            },
            { session },
          );
          restoredStudentCount += restored.modifiedCount;
        }
        currentMembership.removedStudentAssignments = [];
        currentMembership.status = 'active';
        currentMembership.history.push(entry);
        await currentMembership.save({ session });
        membership = currentMembership;
        return;
      }

      if (currentAdvisor.role === 'teaching_assistant') {
        promotedTeachingAssistant = true;
        const update = await User.updateOne(
          { _id: advisor._id, role: 'teaching_assistant', isActive: true },
          { $set: { role: 'advisor' } },
          { session },
        );
        if (update.matchedCount !== 1) throw new Error('ADVISOR_CHANGED');
      }

      [membership] = await AdvisorMembership.create([{
        advisor: advisor._id,
        status: 'active',
        history: [entry],
      }], { session });
    });
    if (alreadyActive) return response.status(409).json({ error: 'This advisor is already in the advising system.' });
    if (inactiveAccount) return response.status(409).json({ error: 'This advisor account is inactive. An Administrator must activate it before it can be added.' });
    if (!membership) return response.status(404).json({ error: 'No existing advisor account was found for this GUC email.' });

    const restoredAdvisor = await User.findById(advisor._id).select('fullName email role isActive').lean();
    const emailNotification = await notifyMembershipChange(entry);
    return response.status(201).json({
      message: promotedTeachingAssistant
        ? `${advisor.fullName} was promoted from Teaching Assistant to Advisor and added to the advising system. Their account details were preserved.${restoredMembership ? ` ${restoredStudentCount} unchanged student assignment(s) were restored; students assigned to another Advisor remain unchanged.` : ''}`
        : restoredMembership
          ? `${advisor.fullName} was added to the advising system. ${restoredStudentCount} unchanged student assignment(s) were restored; students assigned to another Advisor remain unchanged.`
          : `${advisor.fullName} was added to the advising system.`,
      advisor: { ...advisorSummary(restoredAdvisor), inAdvisingSystem: true, addedAt: membership.history.at(-1).performedAt },
      emailNotification,
    });
  } catch (error) {
    if (error.code === 11000) return response.status(409).json({ error: 'This advisor is already in the advising system.' });
    if (error.message === 'ADVISOR_NOT_FOUND') return response.status(404).json({ error: 'No existing advisor account was found for this GUC email.' });
    if (error.message === 'ADVISOR_CHANGED') return response.status(409).json({ error: 'This account changed while it was being added. Reload and try again.' });
    throw error;
  } finally {
    await session.endSession();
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
  const session = await mongoose.startSession();
  let membership;
  let removedStudentAssignments = [];
  try {
    await session.withTransaction(async () => {
      membership = undefined;
      removedStudentAssignments = [];
      const assignedStudents = await User.find({
        role: 'advising_student',
        'studentProfile.assignedAdvisor': advisor._id,
      }).select('_id advisorAssignmentVersion').session(session).lean();
      removedStudentAssignments = assignedStudents.map((student) => ({
        student: student._id,
        advisorAssignmentVersion: student.advisorAssignmentVersion ?? 0,
      }));
      membership = await AdvisorMembership.findOneAndUpdate(
        { advisor: advisor._id, status: 'active' },
        {
          $set: { status: 'removed', removedStudentAssignments },
          $push: { history: entry },
        },
        { new: true, runValidators: true, session },
      );
      if (membership) {
        const accountUpdate = await User.updateOne(
          { _id: advisor._id, role: 'advisor' },
          { $set: { role: 'teaching_assistant', isActive: true } },
          { session },
        );
        if (accountUpdate.matchedCount !== 1) throw new Error('ADVISOR_CHANGED');
        await User.updateMany(
          {
            role: 'advising_student',
            'studentProfile.assignedAdvisor': advisor._id,
          },
          { $unset: { 'studentProfile.assignedAdvisor': '' } },
          { session },
        );
      }
    });
  } finally {
    await session.endSession();
  }
  if (!membership) return response.status(409).json({ error: 'This advisor is not currently in the advising system.' });

  const emailNotification = await notifyMembershipChange(entry);
  return response.json({
    message: `${advisor.fullName} was removed from the advising system and returned to a Teaching Assistant account. They can continue to sign in as a TA. Their current student assignments were cleared; schedules and historical records were preserved.`,
    advisor: { ...advisorSummary(advisor), role: 'teaching_assistant', isActive: true, inAdvisingSystem: false, removedAt: performedAt },
    emailNotification,
  });
});

router.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  console.error('Advisor membership request failed:', error.message);
  return sendError(response, error, 'updating the advising system', 500);
});

return router;
}

export default createAdvisorRouter();
