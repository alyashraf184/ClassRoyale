import { Router } from 'express';
import mongoose from 'mongoose';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { REMOVAL_REQUEST_STATUSES } from '../models/MandatoryCourseRemovalRequest.js';
import { sendError } from '../utils/userFacingError.js';
import { readStudentDirectoryFilters } from '../utils/studentDirectoryFilters.js';
import {
  createMandatoryCourseRemovalRequest,
  decideMandatoryCourseRemovalRequest,
  getMandatoryCourseRemovalRequest,
  getMandatoryCourseRemovalRequestOptions,
  listMandatoryCourseRemovalRequests,
} from '../services/mandatoryCourseRemovalRequestService.js';

const router = Router();
router.use(requireAuth);

function parseDate(value, label) {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw Object.assign(new Error(`${label} must use YYYY-MM-DD format.`), { status: 400 });
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw Object.assign(new Error(`${label} must be a valid calendar date.`), { status: 400 });
  }
  return date;
}

router.get('/', requireRole('coordinator'), async (request, response) => {
  try {
    const { search = '', from = '', to = '' } = request.query;
    if ([search, from, to].some((value) => typeof value !== 'string')) {
      return response.status(400).json({ error: 'Search and dates must each be a single text value.' });
    }
    const { filters, error } = readStudentDirectoryFilters(request.query, ['advisorId', 'status']);
    if (error) return response.status(400).json({ error });
    if (search.length > 254) return response.status(400).json({ error: 'Search must be 254 characters or fewer.' });
    if (filters.advisorId.some((id) => !mongoose.isValidObjectId(id))) return response.status(400).json({ error: 'Select a valid Advisor.' });
    if (filters.status.some((value) => !REMOVAL_REQUEST_STATUSES.includes(value))) return response.status(400).json({ error: 'Select a valid request status.' });
    const startDate = parseDate(from, 'From date');
    const endDate = parseDate(to, 'To date');
    if (from && to && from > to) return response.status(400).json({ error: 'From date must not be after the to date.' });
    return response.json(await listMandatoryCourseRemovalRequests({
      search, advisorIds: filters.advisorId, statuses: filters.status, from: startDate, to: endDate,
    }));
  } catch (error) {
    if (error.status) return response.status(error.status).json({ error: error.message });
    console.error('Unable to list mandatory-course removal requests:', error.message);
    return sendError(response, error, 'loading mandatory-course removal requests', 500);
  }
});

router.get('/:id', requireRole('coordinator'), async (request, response) => {
  try {
    const removalRequest = await getMandatoryCourseRemovalRequest(request.params.id);
    if (!removalRequest) return response.status(404).json({ error: 'Mandatory-course removal request not found.' });
    return response.json({ request: removalRequest });
  } catch (error) {
    console.error('Unable to load mandatory-course removal request details:', error.message);
    return sendError(response, error, 'loading mandatory-course removal request details', 500);
  }
});

router.post('/:id/decision', requireRole('coordinator'), async (request, response) => {
  try {
    const result = await decideMandatoryCourseRemovalRequest(
      request.params.id,
      request.authenticatedUserId,
      request.body,
    );
    return response.json({ request: result });
  } catch (error) {
    const unavailable = error.code === 20 || error.codeName === 'IllegalOperation';
    if (!error.status && !unavailable) console.error('Unable to decide mandatory-course removal request:', error.message);
    return response.status(unavailable ? 503 : error.status || 500).json({ error: unavailable
      ? 'Atomic removal decisions require MongoDB configured as a replica set. No decision was saved.'
      : error.status ? error.message : 'Unable to decide the mandatory-course removal request.' });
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
