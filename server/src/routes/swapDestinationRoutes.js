import { Router } from 'express';
import User from '../models/User.js';
import SwapRequest from '../models/SwapRequest.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import '../models/CourseOffering.js';
import '../models/Course.js';
import '../models/Term.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { eligibleSwapDestinations } from '../services/swapDestinationService.js';
import { createStudentNotification } from '../services/studentNotificationService.js';
import { sendError } from '../utils/userFacingError.js';
const router = Router();
router.get('/', requireAuth, requireRole('normal_student'), async (req, res) => {
  try {
    const student = await User.findById(req.authenticatedUserId).select('studentProfile.processedSchedule').populate('studentProfile.processedSchedule.term', 'name season year').lean();
    const schedule = student?.studentProfile?.processedSchedule;
    if (!schedule?.processedAt || !schedule.term || !schedule.courses?.length) return res.status(404).json({ error: 'A processed schedule is required to view destination groups.' });
    const [templates, request] = await Promise.all([
      StandardScheduleTemplate.find({ term: schedule.term._id, isPublished: true }).populate({ path: 'courses.courseOffering', populate: { path: 'course', select: 'code name' } }).lean(),
      SwapRequest.findOne({ student: req.authenticatedUserId, status: 'open' }).select('destinationTemplate status requestedAt').lean(),
    ]);
    return res.json({ term: schedule.term, destinations: eligibleSwapDestinations(schedule, templates), request });
  } catch (error) { return sendError(res, error, 'loading destination schedules', 500); }
});

router.post('/', requireAuth, requireRole('normal_student'), async (req, res) => {
  try {
    const student = await User.findById(req.authenticatedUserId)
      .select('role studentProfile')
      .populate('studentProfile.processedSchedule.term')
      .lean();
    const schedule = student?.studentProfile?.processedSchedule;
    if (!schedule?.processedAt || !schedule.term || !schedule.templateId || !schedule.courses?.length) {
      return res.status(400).json({ error: 'A processed schedule is required to submit a swap request.' });
    }
    if (!req.body?.destinationTemplateId) {
      return res.status(400).json({ error: 'Select a destination group.' });
    }
    const existing = await SwapRequest.findOne({ student: req.authenticatedUserId, status: 'open' }).select('_id').lean();
    if (existing) return res.status(409).json({ error: 'You already have an open swap request.' });

    const templates = await StandardScheduleTemplate.find({
      term: schedule.term._id,
      isPublished: true,
    }).populate({ path: 'courses.courseOffering', populate: { path: 'course', select: 'code name' } }).lean();
    const destinationId = String(req.body.destinationTemplateId);
    const destination = eligibleSwapDestinations(schedule, templates)
      .find((group) => String(group.id) === destinationId);
    if (!destination) return res.status(400).json({ error: 'The selected destination group is not eligible.' });

    const request = await SwapRequest.create({
      student: req.authenticatedUserId,
      term: schedule.term._id,
      sourceTemplate: schedule.templateId,
      destinationTemplate: destination.id,
      status: 'open',
    });
    await User.updateOne(
      { _id: req.authenticatedUserId },
      { $set: { 'studentProfile.scheduleStatus': 'Swap Request Open' } },
      { runValidators: true },
    );
    await createStudentNotification({
      userId: req.authenticatedUserId,
      title: 'Schedule swap request opened',
      message: `Your request to move to Group ${destination.groupNumber} was submitted and is awaiting processing.`,
      eventKey: `swap-request:${request._id}:open`,
    });
    return res.status(201).json({ request: { id: request._id, status: request.status, destinationTemplate: request.destinationTemplate, requestedAt: request.requestedAt } });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'You already have an open swap request.' });
    return sendError(res, error, 'submitting the swap request', 500);
  }
});

router.delete('/', requireAuth, requireRole('normal_student'), async (req, res) => {
  try {
    const request = await SwapRequest.findOneAndUpdate(
      { student: req.authenticatedUserId, status: 'open' },
      { $set: { status: 'withdrawn', resolvedAt: new Date() } },
      { new: true },
    );
    if (!request) return res.status(404).json({ error: 'No open swap request exists.' });
    await User.updateOne(
      { _id: req.authenticatedUserId },
      { $set: { 'studentProfile.scheduleStatus': 'Swap Withdrawn' } },
      { runValidators: true },
    );
    return res.json({ request: { id: request._id, status: request.status, resolvedAt: request.resolvedAt } });
  } catch (error) {
    return sendError(res, error, 'withdrawing the swap request', 500);
  }
});
export default router;
