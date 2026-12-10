import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getAdvisorPriority } from '../services/advisorPriorityService.js';

const router = Router();
router.use(requireAuth, requireRole('advisor', 'coordinator'));
router.get('/', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    return res.json(await getAdvisorPriority({ id: req.authenticatedUserId, role: req.authenticatedUserRole }));
  } catch (error) { next(error); }
});
export default router;
