import { Router } from 'express';
import mongoose from 'mongoose';
import { requireAuth, requireRole } from '../middleware/auth.js';
import Term from '../models/Term.js';
import { validateTermInput } from '../validation/termValidation.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import { offCycleStudyGroupProblem, studyGroupReductionProblem } from '../utils/studyGroups.js';

const router = Router();

router.use(requireAuth);
router.get('/', requireRole('administrator', 'coordinator'), async (_request, response) => {
  const terms = await Term.find().sort({ termStart: -1 }).lean();
  return response.json({ terms });
});

// Returns an error response body when the input is invalid or clashes with another term.
async function findTermProblem(body, ignoreTermId = null) {
  const { fieldErrors, value, isValid } = validateTermInput(body);
  if (!isValid) {
    return { status: 400, body: { error: 'Please correct the highlighted fields.', fieldErrors } };
  }

  const overlapQuery = {
    termStart: { $lte: value.termEnd },
    termEnd: { $gte: value.termStart },
  };
  if (ignoreTermId) overlapQuery._id = { $ne: ignoreTermId };
  const overlapping = await Term.findOne(overlapQuery).select('name').lean();
  if (overlapping) {
    return {
      status: 409,
      body: {
        error: `These dates overlap the existing term "${overlapping.name}".`,
        fieldErrors: { termStart: 'Overlaps another term.', termEnd: 'Overlaps another term.' },
      },
    };
  }

  return { value };
}

function duplicateNameResponse(response, name) {
  return response.status(409).json({
    error: `A term named "${name}" already exists.`,
    fieldErrors: { season: 'This season and year already exist.' },
  });
}

router.post('/', requireRole('administrator'), async (request, response) => {
  const problem = await findTermProblem(request.body);
  if (problem.status) return response.status(problem.status).json(problem.body);
  const cycle = problem.value.studyGroups && offCycleStudyGroupProblem(problem.value.studyGroups, problem.value.season);
  if (cycle) return response.status(400).json({ error: cycle, fieldErrors: { studyGroups: cycle } });

  try {
    const term = await Term.create(problem.value);
    return response.status(201).json({ term });
  } catch (error) {
    if (error.code === 11000) return duplicateNameResponse(response, problem.value.name);
    throw error;
  }
});

router.put('/:termId', requireRole('administrator'), async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.termId)) {
    return response.status(404).json({ error: 'Term not found.' });
  }

  if (!await Term.exists({ _id: request.params.termId })) {
    return response.status(404).json({ error: 'Term not found.' });
  }

  const problem = await findTermProblem(request.body, request.params.termId);
  if (problem.status) return response.status(problem.status).json(problem.body);
  if (problem.value.studyGroups) {
    // Off-cycle rows the term already had (same season) may stay; new ones are refused.
    const stored = await Term.findById(request.params.termId).select('season studyGroups').lean();
    const cycle = offCycleStudyGroupProblem(problem.value.studyGroups, problem.value.season,
      stored?.season === problem.value.season ? stored.studyGroups ?? [] : []);
    if (cycle) return response.status(400).json({ error: cycle, fieldErrors: { studyGroups: cycle } });
    const templates = await StandardScheduleTemplate.find({ term: request.params.termId }).select('major semester studyGroup').lean();
    const reduction = studyGroupReductionProblem(problem.value.studyGroups, templates);
    if (reduction) return response.status(409).json({ error: reduction, fieldErrors: { studyGroups: reduction } });
  }

  try {
    const term = await Term.findByIdAndUpdate(
      request.params.termId,
      { $set: problem.value },
      { new: true, runValidators: true },
    ).lean();
    if (!term) return response.status(404).json({ error: 'Term not found.' });
    return response.json({ term });
  } catch (error) {
    if (error.code === 11000) return duplicateNameResponse(response, problem.value.name);
    throw error;
  }
});

export default router;
