import { Router } from 'express';
import User from '../models/User.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import '../models/CourseOffering.js';
import '../models/Course.js';
import '../models/Term.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { eligibleSwapDestinations } from '../services/swapDestinationService.js';
const router = Router();
router.get('/', requireAuth, requireRole('normal_student'), async (req, res) => {
  try {
    const student = await User.findById(req.authenticatedUserId).select('studentProfile.processedSchedule').populate('studentProfile.processedSchedule.term', 'name season year').lean();
    const schedule = student?.studentProfile?.processedSchedule;
    if (!schedule?.processedAt || !schedule.term || !schedule.courses?.length) return res.status(404).json({ error: 'A processed schedule is required to view destination groups.' });
    const templates = await StandardScheduleTemplate.find({ term: schedule.term._id, isPublished: true }).populate({ path: 'courses.courseOffering', populate: { path: 'course', select: 'code name' } }).lean();
    return res.json({ term: schedule.term, destinations: eligibleSwapDestinations(schedule, templates) });
  } catch { return res.status(500).json({ error: 'Unable to load destination schedules. Please try again.' }); }
});
export default router;
