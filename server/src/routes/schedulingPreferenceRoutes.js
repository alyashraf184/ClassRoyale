import { Router } from 'express';
import mongoose from 'mongoose';
import Term from '../models/Term.js';
import CourseOffering from '../models/CourseOffering.js';
import '../models/Course.js';
import SchedulingPreference, { PREFERENCE_DAYS, PREFERENCE_GROUP_TYPES } from '../models/SchedulingPreference.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { hasTermEnded, isAdvisingOpen } from '../services/advisingDeadlineService.js';
import { preferenceSummary } from '../services/schedulingPreferenceSerializer.js';
import { validateSchedulingPreferences } from '../validation/schedulingPreferenceValidation.js';
import { createStaffSchedulingPreferenceRouter } from './staffSchedulingPreferenceRoutes.js';
import { findEnrolledTerm, sameTerm } from '../services/enrolledTerm.js';
import { sendError } from '../utils/userFacingError.js';

// `now` is injectable so the deadline rule can be tested at exact moments.
export function createSchedulingPreferenceRouter({ now = () => new Date() } = {}) {
const router = Router();
// Requirement 58: read-only staff routes. Mounted before the student-only guard below; that
// router authorises Advisors and Coordinators itself and never falls through to these routes.
router.use('/students', createStaffSchedulingPreferenceRouter({ now }));

// Requirement 57: Advising Students only, and always the session user. No route accepts
// a student id, so another student's preferences cannot be read or written.
router.use(requireAuth, requireRole('advising_student'));

// Unknown ids, unknown terms and terms that have already ended all read as "not found".
async function findCurrentTerm(termId, studentId) {
  if (!mongoose.isValidObjectId(termId)) return null;
  const term = await Term.findById(termId).select('name season year advisingDeadline termEnd').lean();
  const enrolledTerm = await findEnrolledTerm(studentId);
  return term && sameTerm(term._id, enrolledTerm?._id) && !hasTermEnded(term, now()) ? term : null;
}

router.get('/me/terms', async (request, response) => {
  const enrolledTerm = await findEnrolledTerm(request.authenticatedUserId);
  const terms = enrolledTerm && !hasTermEnded(enrolledTerm, now()) ? [enrolledTerm] : [];
  const saved = await SchedulingPreference.find({ student: request.authenticatedUserId, term: { $in: terms.map((term) => term._id) } })
    .select('term items.rank note').lean();
  const withPreferences = new Set(saved.filter((preference) => preference.items?.length || preference.note).map((preference) => String(preference.term)));
  return response.json({ terms: terms.map((term) => ({
    id: term._id,
    name: term.name,
    advisingDeadline: term.advisingDeadline,
    isOpen: isAdvisingOpen(term, now()),
    hasPreferences: withPreferences.has(String(term._id)),
  })) });
});

router.get('/me/terms/:termId', async (request, response) => {
  const term = await findCurrentTerm(request.params.termId, request.authenticatedUserId);
  if (!term) return response.status(404).json({ error: 'Term not found.' });
  const [preference, offerings] = await Promise.all([
    SchedulingPreference.findOne({ student: request.authenticatedUserId, term: term._id }).lean(),
    // Only what the group picker needs: no capacity, assigned counts, rooms or instructors.
    CourseOffering.find({ term: term._id, isPublished: true })
      .select('course groups.type groups.groupNumber groups.day groups.startTime groups.endTime')
      .populate({ path: 'course', select: 'code name' }).lean(),
  ]);
  return response.json({
    term: { id: term._id, name: term.name, season: term.season, year: term.year, advisingDeadline: term.advisingDeadline },
    isOpen: isAdvisingOpen(term, now()),
    preferences: preference ? preferenceSummary(preference) : null,
    options: {
      days: PREFERENCE_DAYS,
      groupTypes: PREFERENCE_GROUP_TYPES,
      offerings: offerings.filter((offering) => offering.course)
        .sort((left, right) => left.course.code.localeCompare(right.course.code))
        .map((offering) => ({
          id: offering._id,
          courseCode: offering.course.code,
          courseName: offering.course.name,
          groups: (offering.groups ?? []).map((group) => ({
            groupType: group.type ?? null, groupNumber: group.groupNumber ?? null,
            day: group.day ?? null, startTime: group.startTime ?? null, endTime: group.endTime ?? null,
          })),
        })),
    },
  });
});

// Creates or replaces the student's ranked preferences for one term. Nothing else is
// written: schedules, workflow status, offerings and capacity are never touched.
router.put('/me/terms/:termId', async (request, response) => {
  const term = await findCurrentTerm(request.params.termId, request.authenticatedUserId);
  if (!term) return response.status(404).json({ error: 'Term not found.' });
  if (!isAdvisingOpen(term, now())) {
    return response.status(409).json({ error: 'The advising deadline for this term has passed. Preferences can no longer be changed.' });
  }
  const expectedVersion = request.body?.expectedVersion ?? 0;
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
    return response.status(400).json({ error: 'Reload your preferences before saving.' });
  }
  const { fieldErrors, value, isValid } = await validateSchedulingPreferences(request.body ?? {}, term._id);
  if (!isValid) return response.status(400).json({ error: 'Please correct the highlighted preferences.', fieldErrors });
  const submittedAt = now();
  // Validation may await the database across the Cairo deadline boundary.
  if (!isAdvisingOpen(term, submittedAt)) return response.status(409).json({ error: 'The advising deadline for this term has passed. Preferences can no longer be changed.' });

  const conflict = () => response.status(409).json({ error: 'Your preferences were changed elsewhere. Reload and try again.' });
  try {
    // One atomic write. The version in the filter makes a stale update match nothing; the
    // first save (version 0) upserts, and the unique index rejects a second concurrent insert.
    const saved = await SchedulingPreference.findOneAndUpdate(
      { student: request.authenticatedUserId, term: term._id, version: expectedVersion },
      { $set: { items: value.items, note: value.note }, $inc: { version: 1 }, $setOnInsert: { submittedAt } },
      { new: true, upsert: expectedVersion === 0, runValidators: true, setDefaultsOnInsert: false },
    ).lean();
    if (!saved) return conflict();
    return response.json({ message: 'Your scheduling preferences were saved.', preferences: preferenceSummary(saved) });
  } catch (error) {
    if (error.code === 11000) return conflict();
    throw error;
  }
});

router.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  console.error('Scheduling preference request failed:', error.message);
  return sendError(response, error, 'loading scheduling preferences', 500);
});

return router;
}

export default createSchedulingPreferenceRouter();
