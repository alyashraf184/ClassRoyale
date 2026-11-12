import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  createMandatoryCourseRemovalRequest,
  getMandatoryCourseRemovalRequestOptions,
  listMandatoryCourseRemovalRequests,
} from '../services/mandatoryCourseRemovalRequestService.js';

const router = Router();
router.use(requireAuth);

router.get('/', requireRole('coordinator'), async (_request, response) => {
  try {
    const search = _request.query.search ?? '';
    if (typeof search !== 'string') return response.status(400).json({ error: 'Search must be a single text value.' });
    if (search.length > 254) return response.status(400).json({ error: 'Search must be 254 characters or fewer.' });
    return response.json(await listMandatoryCourseRemovalRequests(search));
  } catch (error) {
    console.error('Unable to list mandatory-course removal requests:', error.message);
    return response.status(500).json({ error: 'Unable to load mandatory-course removal requests.' });
  }
});

router.get('/students/:id/options', requireRole('advisor'), async (request, response) => {
  try {
    const options = await getMandatoryCourseRemovalRequestOptions(request.params.id);
    if (!options) return response.status(404).json({ error: 'Advising student not found.' });
    return response.json(options);
  } catch (error) {
    if (!error.status) console.error('Unable to load mandatory-course removal options:', error.message);
    return response.status(error.status || 500).json({ error: error.status ? error.message : 'Unable to load mandatory-course removal options.' });
  }
});

router.post('/students/:id', requireRole('advisor'), async (request, response) => {
  try {
    const result = await createMandatoryCourseRemovalRequest(
      request.params.id,
      request.authenticatedUserId,
      request.body,
    );
    return response.status(201).json({ request: result });
  } catch (error) {
    const unavailable = error.code === 20 || error.codeName === 'IllegalOperation';
    if (!error.status && !unavailable) console.error('Mandatory-course removal request failed:', error.message);
    return response.status(unavailable ? 503 : error.status || 500).json({ error: unavailable
      ? 'Atomic removal requests require MongoDB configured as a replica set. No request was saved.'
      : error.status ? error.message : 'Unable to submit the mandatory-course removal request.' });
  }
});

export default router;
