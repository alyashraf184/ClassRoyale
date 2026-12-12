import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getDeadlineRescue } from '../services/deadlineRescueService.js';

const router = Router();
router.use(requireAuth, requireRole('normal_student', 'advising_student'));
router.get('/me', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const data = await getDeadlineRescue(req.authenticatedUserId);
    return data ? res.json(data) : res.status(404).json({ error: 'Student not found.' });
  } catch (error) { next(error); }
});
export default router;
