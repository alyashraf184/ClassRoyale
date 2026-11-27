import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { EXIT_EXAM_STATUSES } from '../models/ExitExamRequest.js';
import { sendError } from '../utils/userFacingError.js';
import {
  createExitExamRequest,
  decideExitExamRequest,
  getExitExamRequest,
  getExitExamRequestOptions,
  listExitExamRequests,
  listExitExamRequestsForStudent,
} from '../services/exitExamRequestService.js';

const router = Router();
router.use(requireAuth);

// Requirement 115: an Advising Student's own exit-exam request history and statuses.
router.get('/me', requireRole('advising_student'), async (request, response) => {
  try {
    const result = await listExitExamRequestsForStudent(request.authenticatedUserId);
    if (!result) return response.status(404).json({ error: 'Student not found.' });
    return response.json(result);
  } catch (error) {
    console.error('Unable to load the student’s exit-exam requests:', error.message);
    return sendError(response, error, 'loading your exit-exam requests', 500);
  }
});

router.get('/', requireRole('coordinator'), async (request, response) => {
  try {
    const { status = '' } = request.query;
    if (typeof status !== 'string') return response.status(400).json({ error: 'Status must be a single text value.' });
    if (status && !EXIT_EXAM_STATUSES.includes(status)) return response.status(400).json({ error: 'Select a valid request status.' });
    return response.json(await listExitExamRequests({ status }));
  } catch (error) {
    if (error.status) return response.status(error.status).json({ error: error.message });
    console.error('Unable to list exit-exam requests:', error.message);
    return sendError(response, error, 'loading exit-exam requests', 500);
  }
});

router.get('/:id', requireRole('coordinator'), async (request, response) => {
  try {
    const exitExamRequest = await getExitExamRequest(request.params.id);
    if (!exitExamRequest) return response.status(404).json({ error: 'Exit-exam request not found.' });
    return response.json({ request: exitExamRequest });
  } catch (error) {
    console.error('Unable to load exit-exam request details:', error.message);
    return sendError(response, error, 'loading exit-exam request details', 500);
  }
});

router.post('/:id/decision', requireRole('coordinator'), async (request, response) => {
  try {
    const result = await decideExitExamRequest(request.params.id, request.authenticatedUserId, request.body);
    return response.json({ request: result });
  } catch (error) {
    const unavailable = error.code === 20 || error.codeName === 'IllegalOperation';
    if (!error.status && !unavailable) console.error('Unable to decide exit-exam request:', error.message);
    return response.status(unavailable ? 503 : error.status || 500).json({ error: unavailable
      ? 'Atomic exit-exam decisions require MongoDB configured as a replica set. No decision was saved.'
      : error.status ? error.message : 'Unable to decide the exit-exam request.' });
  }
});

router.get('/students/:id/options', requireRole('advisor'), async (request, response) => {
  try {
    const options = await getExitExamRequestOptions(request.params.id);
    if (!options) return response.status(404).json({ error: 'Advising student not found.' });
    return response.json(options);
  } catch (error) {
    if (!error.status) console.error('Unable to load exit-exam request options:', error.message);
    return response.status(error.status || 500).json({ error: error.status ? error.message : 'Unable to load exit-exam request options.' });
  }
});

router.post('/students/:id', requireRole('advisor'), async (request, response) => {
  try {
    const result = await createExitExamRequest(request.params.id, request.authenticatedUserId, request.body);
    return response.status(201).json({ request: result });
  } catch (error) {
    const unavailable = error.code === 20 || error.codeName === 'IllegalOperation';
    if (!error.status && !unavailable) console.error('Exit-exam request failed:', error.message);
    return response.status(unavailable ? 503 : error.status || 500).json({ error: unavailable
      ? 'Atomic exit-exam requests require MongoDB configured as a replica set. No request was saved.'
      : error.status ? error.message : 'Unable to submit the exit-exam request.' });
  }
});

export default router;
