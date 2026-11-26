import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { GRADUATION_PLAN_STATUSES } from '../models/GraduationPlan.js';
import { sendError } from '../utils/userFacingError.js';
import {
  createGraduationPlan,
  decideGraduationPlan,
  deleteGraduationPlan,
  getAcceptedGraduationPlanForStudent,
  getGraduationPlan,
  getGraduationPlanForAdvisor,
  listGraduationPlans,
  listGraduationPlansForAdvisor,
  submitGraduationPlan,
  updateGraduationPlan,
} from '../services/graduationPlanService.js';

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

// Requirement 114: an Advising Student's own accepted plan, if one exists.
router.get('/me', requireRole('advising_student'), async (request, response) => {
  try {
    const result = await getAcceptedGraduationPlanForStudent(request.authenticatedUserId);
    if (!result) return response.status(404).json({ error: 'Student not found.' });
    return response.json(result);
  } catch (error) {
    console.error('Unable to load the student’s graduation plan:', error.message);
    return sendError(response, error, 'loading your graduation plan', 500);
  }
});

// Requirement 110: an Advisor's own submitted (and since-decided) plans.
router.get('/mine', requireRole('advisor'), async (request, response) => {
  try {
    return response.json(await listGraduationPlansForAdvisor(request.authenticatedUserId));
  } catch (error) {
    console.error('Unable to list the Advisor’s graduation plans:', error.message);
    return sendError(response, error, 'loading your graduation plans', 500);
  }
});

// Requirements 110-112: a Coordinator lists, filters and searches submitted plans.
router.get('/', requireRole('coordinator'), async (request, response) => {
  try {
    const { search = '', advisorId = '', status = '', from = '', to = '' } = request.query;
    if ([search, advisorId, status, from, to].some((value) => typeof value !== 'string')) {
      return response.status(400).json({ error: 'Search and filter values must each be a single text value.' });
    }
    if (search.length > 254) return response.status(400).json({ error: 'Search must be 254 characters or fewer.' });
    if (status && !['submitted', 'accepted'].includes(status)) return response.status(400).json({ error: 'Select a valid plan status.' });
    const startDate = parseDate(from, 'From date');
    const endDate = parseDate(to, 'To date');
    if (from && to && from > to) return response.status(400).json({ error: 'From date must not be after the to date.' });
    return response.json(await listGraduationPlans({ search, advisorId, status, from: startDate, to: endDate }));
  } catch (error) {
    if (error.status) return response.status(error.status).json({ error: error.message });
    console.error('Unable to list graduation plans:', error.message);
    return sendError(response, error, 'loading graduation plans', 500);
  }
});

// Requirement 103 (preview half): the Advisor's own draft for this student, or a preview of
// what a new one would look like, with the remaining-course eligibility table either way.
router.get('/students/:id', requireRole('advisor'), async (request, response) => {
  try {
    const result = await getGraduationPlanForAdvisor(request.params.id, request.authenticatedUserId);
    if (!result) return response.status(404).json({ error: 'Advising student not found.' });
    return response.json(result);
  } catch (error) {
    if (!error.status) console.error('Unable to load the graduation plan:', error.message);
    return response.status(error.status || 500).json({ error: error.status ? error.message : 'Unable to load the graduation plan.' });
  }
});

// Requirement 103 (create half).
router.post('/students/:id', requireRole('advisor'), async (request, response) => {
  try {
    const result = await createGraduationPlan(request.params.id, request.authenticatedUserId, request.body);
    return response.status(201).json({ plan: result });
  } catch (error) {
    if (!error.status) console.error('Unable to create the graduation plan:', error.message);
    return response.status(error.status || 500).json({ error: error.status ? error.message : 'Unable to create the graduation plan.' });
  }
});

// Requirement 110 (detail view): the creating Advisor, or any Coordinator once it is no
// longer a draft.
router.get('/:id', requireRole('advisor', 'coordinator'), async (request, response) => {
  try {
    const result = await getGraduationPlan(request.params.id, {
      userId: request.authenticatedUserId, role: request.authenticatedUserRole,
    });
    if (!result) return response.status(404).json({ error: 'Graduation plan not found.' });
    return response.json({ plan: result });
  } catch (error) {
    console.error('Unable to load graduation plan details:', error.message);
    return sendError(response, error, 'loading graduation plan details', 500);
  }
});

// Requirement 104: update a draft while it is still a draft.
router.put('/:id', requireRole('advisor'), async (request, response) => {
  try {
    const result = await updateGraduationPlan(request.params.id, request.authenticatedUserId, request.body);
    return response.json({ plan: result });
  } catch (error) {
    if (!error.status) console.error('Unable to update the graduation plan:', error.message);
    return response.status(error.status || 500).json({ error: error.status ? error.message : 'Unable to update the graduation plan.' });
  }
});

// Requirement 107: submit a finalized draft for Coordinator review.
router.post('/:id/submit', requireRole('advisor'), async (request, response) => {
  try {
    const result = await submitGraduationPlan(request.params.id, request.authenticatedUserId);
    return response.json({ plan: result });
  } catch (error) {
    if (!error.status) console.error('Unable to submit the graduation plan:', error.message);
    return response.status(error.status || 500).json({
      error: error.status ? error.message : 'Unable to submit the graduation plan.',
      ...(error.details || {}),
    });
  }
});

// Requirement 113: a Coordinator accepts or rejects a submitted plan.
router.post('/:id/decision', requireRole('coordinator'), async (request, response) => {
  try {
    const result = await decideGraduationPlan(request.params.id, request.authenticatedUserId, request.body);
    return response.json({ plan: result });
  } catch (error) {
    if (!error.status) console.error('Unable to decide the graduation plan:', error.message);
    return response.status(error.status || 500).json({ error: error.status ? error.message : 'Unable to decide the graduation plan.' });
  }
});

// Requirement 105: delete a draft while it is still a draft.
router.delete('/:id', requireRole('advisor'), async (request, response) => {
  try {
    const result = await deleteGraduationPlan(request.params.id, request.authenticatedUserId);
    return response.json(result);
  } catch (error) {
    if (!error.status) console.error('Unable to delete the graduation plan:', error.message);
    return response.status(error.status || 500).json({ error: error.status ? error.message : 'Unable to delete the graduation plan.' });
  }
});

export default router;
