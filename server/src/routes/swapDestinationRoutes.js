import { Router } from 'express';
import User from '../models/User.js';
import SwapRequest from '../models/SwapRequest.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import '../models/CourseOffering.js';
import '../models/Course.js';
import '../models/Term.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { eligibleSwapDestinations } from '../services/swapDestinationService.js';
import { cohortOfSchedule, createSwapRequest, expireDueSwapRequests, withdrawSwapRequest } from '../services/swapService.js';
import { createStudentNotification } from '../services/studentNotificationService.js';
import { sendError } from '../utils/userFacingError.js';
const router = Router();
router.use(requireAuth, requireRole('normal_student'));
router.get('/', async (req, res) => {
  try {
    const student = await User.findById(req.authenticatedUserId).select('studentProfile.processedSchedule studentProfile.standardScheduleGroup').populate('studentProfile.processedSchedule.term', 'name season year').lean();
    const schedule = student?.studentProfile?.processedSchedule;
    if (!schedule?.processedAt || !schedule.term || !schedule.courses?.length) return res.status(404).json({ error: 'A processed schedule is required to view destination groups.' });
    await expireDueSwapRequests();
    const [templates, request] = await Promise.all([
      StandardScheduleTemplate.find({ term: schedule.term._id, isPublished: true }).populate({ path: 'courses.courseOffering', populate: { path: 'course', select: 'code name' } }).lean(),
      SwapRequest.findOne({ student: req.authenticatedUserId, status: 'Open' }).select('desiredGroups status createdAt').lean(),
    ]);
    const assignedTemplateId = schedule.templateId ?? student.studentProfile.standardScheduleGroup;
    const currentGroup = schedule.groupNumber || templates.find((template) => String(template._id) === String(assignedTemplateId))?.studyGroup;
    return res.json({
      term: schedule.term,
      currentGroup: currentGroup ?? null,
      destinations: eligibleSwapDestinations(schedule, templates, await cohortOfSchedule(schedule)),
      // Every group the open request would accept (requirement 35 allows several).
      request: request && {
        _id: request._id, status: request.status, requestedAt: request.createdAt,
        destinationTemplate: request.desiredGroups[0].template,
        desiredGroups: request.desiredGroups.map((group) => ({ id: group.template, groupNumber: group.groupNumber })),
      },
    });
  } catch (error) { return sendError(res, error, 'loading destination schedules', 500); }
});

router.post('/', async (req, res) => {
  try {
    // One or more desired groups (destinationTemplateIds); a single destinationTemplateId still works.
    const ids = Array.isArray(req.body?.destinationTemplateIds) ? req.body.destinationTemplateIds
      : req.body?.destinationTemplateId ? [req.body.destinationTemplateId] : [];
    if (!ids.length) return res.status(400).json({ error: 'Add at least one destination group to your list.' });
    const request = await createSwapRequest(req.authenticatedUserId, ids);
    const [destination] = request.desiredGroups;
    const groups = request.desiredGroups.map((group) => `Group ${group.groupNumber}`);
    await createStudentNotification({
      userId: req.authenticatedUserId,
      title: 'Schedule swap request opened',
      message: `Your request to move to ${groups.length > 1 ? `${groups.slice(0, -1).join(', ')} or ${groups.at(-1)}` : groups[0]} was submitted and is awaiting processing.`,
      eventKey: `swap-request:${request.id}:open`,
    });
    return res.status(201).json({ request: { id: request.id, status: request.status, destinationTemplate: destination.id, requestedAt: request.submittedAt } });
  } catch (error) {
    return sendError(res, error, 'submitting the swap request', 500);
  }
});

router.delete('/', async (req, res) => {
  try {
    const open = await SwapRequest.findOne({ student: req.authenticatedUserId, status: 'Open' }).select('_id').lean();
    if (!open) return res.status(404).json({ error: 'No open swap request exists.' });
    const request = await withdrawSwapRequest(req.authenticatedUserId, open._id);
    return res.json({ request: { id: request.id, status: request.status, resolvedAt: request.withdrawnAt } });
  } catch (error) {
    return sendError(res, error, 'withdrawing the swap request', 500);
  }
});
export default router;
