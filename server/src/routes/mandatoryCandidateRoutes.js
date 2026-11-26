import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { buildMandatoryCandidates } from '../services/mandatoryCandidatesService.js';
import { sendError } from '../utils/userFacingError.js';

const router = Router();
// Requirement 61: read-only, for any Advisor with active membership and any Coordinator,
// whoever the student is assigned to (as in requirement 53).
router.use(requireAuth, requireRole('advisor', 'coordinator'));

router.get('/students/:id', async (request, response) => {
  const candidates = await buildMandatoryCandidates(request.params.id);
  if (!candidates) return response.status(404).json({ error: 'Advising student not found.' });
  return response.json(candidates);
});

// Nothing here creates, approves or revokes a removal: every other method and path ends here.
router.use((_request, response) => response.status(404).json({ error: 'Not found.' }));

router.use((error, _request, response, _next) => {
  console.error('Mandatory-course candidates request failed:', error.message);
  return sendError(response, error, 'loading mandatory-course candidates', 500);
});

export default router;
