import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { buildAcademicHistory } from '../services/academicHistoryService.js';

const router = Router();
router.use(requireAuth);

// Requirement 54: an Advising Student reads only their own history. The id always comes
// from the session; nothing supplied by the client can select another student.
router.get('/me', requireRole('advising_student'), async (request, response) => {
  const academicHistory = await buildAcademicHistory(request.authenticatedUserId);
  if (!academicHistory) return response.status(404).json({ error: 'Advising student not found.' });
  return response.json({ academicHistory });
});

// Advisors (with active membership) and Coordinators may open any advising student,
// including inactive accounts and students assigned to another Advisor.
router.get('/students/:id', requireRole('advisor', 'coordinator'), async (request, response) => {
  const academicHistory = await buildAcademicHistory(request.params.id);
  if (!academicHistory) return response.status(404).json({ error: 'Advising student not found.' });
  return response.json({ academicHistory });
});

router.use((error, _request, response, _next) => {
  console.error('Academic history request failed:', error.message);
  return response.status(500).json({ error: 'Unable to load academic history. Please try again.' });
});

export default router;
