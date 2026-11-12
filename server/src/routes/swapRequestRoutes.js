import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { SwapError, createSwapRequest, listEligibleOpenRequests, completeSwapRequest, listMySwapRequests, withdrawSwapRequest } from '../services/swapService.js';

const router = Router();
router.use(requireAuth, requireRole('normal_student'));
const handle = (work) => async (req, res) => {
  try { return res.json(await work(req)); } catch (error) {
    if (error instanceof SwapError) return res.status(error.status).json({ error: error.message });
    console.error(error);
    return res.status(500).json({ error: 'Unable to process the swap request. Please try again.' });
  }
};

router.post('/', async (req, res) => {
  try { return res.status(201).json({ request: await createSwapRequest(req.authenticatedUserId, req.body?.desiredGroups) }); } catch (error) {
    if (error instanceof SwapError) return res.status(error.status).json({ error: error.message });
    console.error(error);
    return res.status(500).json({ error: 'Unable to submit the swap request. Please try again.' });
  }
});
router.get('/eligible', handle(async (req) => ({ requests: await listEligibleOpenRequests(req.authenticatedUserId) })));
router.get('/mine', handle(async (req) => ({ requests: await listMySwapRequests(req.authenticatedUserId) })));
router.post('/:id/complete', handle(async (req) => ({ request: await completeSwapRequest(req.authenticatedUserId, req.params.id), message: 'Swap completed.' })));
router.post('/:id/withdraw', handle(async (req) => ({ request: await withdrawSwapRequest(req.authenticatedUserId, req.params.id), message: 'Swap request withdrawn.' })));
export default router;