import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { SwapError, createSwapRequest, listEligibleOpenRequests, completeSwapRequest, listMySwapRequests, withdrawSwapRequest } from '../services/swapService.js';
import { sendError } from '../utils/userFacingError.js';

const router = Router();
router.use(requireAuth, requireRole('normal_student'));
const handle = (work) => async (req, res) => {
  try { return res.json(await work(req)); } catch (error) {
    if (error instanceof SwapError) return res.status(error.status).json({ error: error.message });
    console.error(error);
    return sendError(res, error, 'processing the swap request', 500);
  }
};

router.post('/', async (req, res) => {
  try { return res.status(201).json({ request: await createSwapRequest(req.authenticatedUserId, req.body?.desiredGroups) }); } catch (error) {
    if (error instanceof SwapError) return res.status(error.status).json({ error: error.message });
    console.error(error);
    return sendError(res, error, 'submitting the swap request', 500);
  }
});
router.get('/eligible', handle(async (req) => ({ requests: await listEligibleOpenRequests(req.authenticatedUserId) })));
router.get('/mine', handle(async (req) => ({ requests: await listMySwapRequests(req.authenticatedUserId) })));
router.post('/:id/complete', handle(async (req) => ({ request: await completeSwapRequest(req.authenticatedUserId, req.params.id), message: 'Swap completed.' })));
router.post('/:id/withdraw', handle(async (req) => ({ request: await withdrawSwapRequest(req.authenticatedUserId, req.params.id), message: 'Swap request withdrawn.' })));
export default router;