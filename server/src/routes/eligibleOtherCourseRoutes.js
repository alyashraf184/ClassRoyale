import { Router } from 'express';
import mongoose from 'mongoose';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getEligibleOtherCourses, listEligibleCourseTerms } from '../services/eligibleOtherCoursesService.js';

const router = Router();
// Requirement 70: read-only eligibility information for Advisors and Coordinators.
router.use(requireAuth, requireRole('advisor', 'coordinator'));

router.get('/students/:id/terms', async (request, response) => {
  const result = await listEligibleCourseTerms(request.params.id);
  if (!result) return response.status(404).json({ error: 'Advising student not found.' });
  return response.json(result);
});

router.get('/students/:id/terms/:termId', async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.termId)) {
    return response.status(404).json({ error: 'No eligible offerings are available for this term.' });
  }
  const result = await getEligibleOtherCourses(request.params.id, request.params.termId);
  if (!result) return response.status(404).json({ error: 'Advising student not found.' });
  if (!result.term) return response.status(404).json({ error: 'No eligible offerings are available for this term.' });
  return response.json(result);
});

router.use((_request, response) => response.status(404).json({ error: 'Not found.' }));

router.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  console.error('Eligible other courses request failed:', error.message);
  return response.status(500).json({ error: 'Unable to load eligible courses. Please try again.' });
});

export default router;
