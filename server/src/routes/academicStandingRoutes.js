import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { errorResponse } from '../utils/userFacingError.js';
import { recordAcademicStanding } from '../services/probationWarningService.js';

const router = Router();

router.post('/students/:id', requireAuth, requireRole('advisor', 'coordinator', 'administrator'), async (req, res) => {
  try {
    const { termId, standing } = req.body ?? {};
    if (typeof standing !== 'string' || !standing.trim()) return res.status(400).json({ error: 'Standing is required.' });
    if (!termId) return res.status(400).json({ error: 'Term is required.' });
    const result = await recordAcademicStanding({ studentId: req.params.id, termId, standing });
    return res.status(201).json({
      standing: result.record,
      warning: { sent: result.warning.sent, reason: result.warning.reason ?? null },
    });
  } catch (error) {
    const { status, message } = errorResponse(error, 'loading the academic standing', 502);
    return res.status(error.message?.includes('not found') ? 404 : status).json({ error: message });
  }
});

export default router;
