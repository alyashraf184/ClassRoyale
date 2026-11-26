import { Router } from 'express';
import User from '../models/User.js';
import SlotChangeRequest from '../models/SlotChangeRequest.js';
import AdvisingRequest from '../models/AdvisingRequest.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { notifyAdvisor } from '../services/advisorNotificationService.js';
import { findEnrolledTerm, sameTerm } from '../services/enrolledTerm.js';
import mongoose from 'mongoose';
import { sendError } from '../utils/userFacingError.js';
import { reviewSlotChange, mayReviewSlotChange } from '../services/slotChangeReviewService.js';

const router = Router();
router.get('/students/:studentId', requireAuth, requireRole('advisor', 'coordinator'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.studentId)) return res.status(404).json({ error: 'Advising student not found.' });
    const student = await User.findOne({ _id: req.params.studentId, role: 'advising_student' })
      .select('role isActive studentProfile.assignedAdvisor').lean();
    if (!student) return res.status(404).json({ error: 'Advising student not found.' });
    const requests = await SlotChangeRequest.find({ student: student._id })
      .select('term reason status responseNote reviewedAt reviewedBy createdAt updatedAt')
      .populate('term', 'name').populate('reviewedBy', 'fullName').sort({ createdAt: -1, _id: -1 }).lean();
    return res.json({ requests, canReview: mayReviewSlotChange({ id: req.authenticatedUserId, role: req.authenticatedUserRole }, student) });
  } catch (error) { return sendError(res, error, 'loading slot-change requests', 500); }
});

router.post('/:id/decision', requireAuth, requireRole('advisor', 'coordinator'), async (req, res) => {
  try {
    const request = await reviewSlotChange(req.params.id, { id: req.authenticatedUserId, role: req.authenticatedUserRole }, req.body);
    return res.json({ request, message: `Slot-change request ${request.status}.` });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.status ? error.message : 'Unable to save the decision. No changes were saved.' });
  }
});

router.use(requireAuth, requireRole('advising_student'));

router.get('/', async (req, res) => {
  const term = await findEnrolledTerm(req.authenticatedUserId);
  const requests = await SlotChangeRequest.find({ student: req.authenticatedUserId })
    .populate('term', 'name termStart termEnd')
    .sort({ createdAt: -1 })
    .lean();
  return res.json({ term, requests });
});

router.post('/', async (req, res) => {
  try {
    const student = await User.findById(req.authenticatedUserId)
      .select('studentProfile.assignedAdvisor')
      .lean();
    if (!student?.studentProfile?.assignedAdvisor) return res.status(400).json({ error: 'An advisor must be assigned before requesting a slot change.' });
    const term = await findEnrolledTerm(req.authenticatedUserId);
    const termId = req.body?.termId;
    if (!term || !sameTerm(termId, term._id)) return res.status(400).json({ error: 'Requests can only be submitted for your currently enrolled term.' });
    const active = await SlotChangeRequest.findOne({ student: student._id, term: termId, status: 'pending' }).lean();
    if (active) return res.status(409).json({ error: 'You already have a pending slot-change request for this term.' });
    const request = await SlotChangeRequest.create({ student: student._id, term: termId, reason: String(req.body?.reason ?? '').trim() });
    await AdvisingRequest.create({ student: student._id, type: 'slot_change', status: 'pending', sourceModel: 'SlotChangeRequest', sourceId: request._id });
    const studentInfo = await User.findById(student._id).select('fullName').lean();
    await notifyAdvisor({
      advisorId: student.studentProfile.assignedAdvisor,
      title: 'Slot-change request submitted',
      message: `${studentInfo.fullName} submitted a slot-change request for your review.`,
      eventKey: `slot-change:${request._id}:submitted`,
    });
    return res.status(201).json({ request });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'This slot-change request already exists.' });
    return sendError(res, error, 'submitting the slot-change request', 400);
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const request = await SlotChangeRequest.findOneAndUpdate(
      { _id: req.params.id, student: req.authenticatedUserId, status: 'pending' },
      { $set: { status: 'withdrawn' } },
      { new: true },
    );
    if (!request) return res.status(404).json({ error: 'Pending slot-change request not found.' });
    await AdvisingRequest.updateOne({ sourceModel: 'SlotChangeRequest', sourceId: request._id, status: 'pending' }, { $set: { status: 'withdrawn' } });
    const student = await User.findById(req.authenticatedUserId).select('fullName studentProfile.assignedAdvisor').lean();
    await notifyAdvisor({
      advisorId: student.studentProfile?.assignedAdvisor,
      title: 'Slot-change request withdrawn',
      message: `${student.fullName} withdrew a slot-change request.`,
      eventKey: `slot-change:${request._id}:withdrawn`,
    });
    return res.json({ request });
  } catch (error) {
    return sendError(res, error, 'withdrawing the slot-change request', 500);
  }
});

export default router;
