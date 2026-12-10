import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import SwapMatchSubscription from '../models/SwapMatchSubscription.js';

const router = Router();
router.use(requireAuth, requireRole('normal_student'));
const publicStatus = (row) => ({ enabled: row?.enabled ?? false,
  lastCheckedAt: row?.lastCheckedAt ?? null, lastSentAt: row?.lastSentAt ?? null,
  deliveryFailed: row?.deliveryFailed ?? false, checkIntervalSeconds: 60 });

router.get('/me', async (req, res, next) => {
  try {
    return res.json(publicStatus(await SwapMatchSubscription.findOne({ student: req.authenticatedUserId }).lean()));
  } catch (error) { next(error); }
});
router.put('/me', async (req, res, next) => {
  if (typeof req.body?.enabled !== 'boolean' || Object.keys(req.body).some((key) => key !== 'enabled')) {
    return res.status(400).json({ error: 'Provide enabled as true or false only.' });
  }
  try {
    await SwapMatchSubscription.init();
    const row = await SwapMatchSubscription.findOneAndUpdate({ student: req.authenticatedUserId },
      { $set: { enabled: req.body.enabled } }, { upsert: true, new: true, runValidators: true }).lean();
    return res.json(publicStatus(row));
  } catch (error) { next(error); }
});
export default router;
