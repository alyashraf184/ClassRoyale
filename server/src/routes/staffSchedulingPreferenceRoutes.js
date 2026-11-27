import { Router } from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import Term from '../models/Term.js';
import CourseOffering from '../models/CourseOffering.js';
import SchedulingPreference from '../models/SchedulingPreference.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { cairoToday, isAdvisingOpen } from '../services/advisingDeadlineService.js';
import { hasSubmittedPreferences, preferenceItemSummary, rankedItems } from '../services/schedulingPreferenceSerializer.js';
import { sendError } from '../utils/userFacingError.js';
import { findSchedulingTerm } from '../services/enrolledTerm.js';

// Requirement 58: Advisors and Coordinators READ an advising student's preferences while
// preparing a schedule. Mounted at /api/scheduling-preferences/students. There are no
// write routes here, and nothing in this file writes to the database.
export function createStaffSchedulingPreferenceRouter({ now = () => new Date() } = {}) {
const router = Router();
// Same access as the advising-student details (requirement 53): any Advisor with active
// membership and any Coordinator, whoever the student is assigned to.
router.use(requireAuth, requireRole('advisor', 'coordinator'));
router.use(async (request, response, next) => {
  if (request.authenticatedUserRole === 'advisor' && !await AdvisorMembership.exists({ advisor: request.authenticatedUserId, status: 'active' })) {
    return response.status(403).json({ error: 'Active advising membership is required for this action.' });
  }
  return next();
});

async function findAdvisingStudent(id) {
  if (!mongoose.isValidObjectId(id)) return null;
  return User.findOne({ _id: id, role: 'advising_student' })
    .select('fullName studentProfile.studentId studentProfile.major studentProfile.processedSchedule.term studentProfile.processedSchedule.processedAt').lean();
}

router.get('/:id/terms', async (request, response) => {
  const student = await findAdvisingStudent(request.params.id);
  if (!student) return response.status(404).json({ error: 'Advising student not found.' });
  const saved = (await SchedulingPreference.find({ student: student._id }).select('term items.rank note updatedAt').lean())
    .filter(hasSubmittedPreferences);
  const byTerm = new Map(saved.map((preference) => [String(preference.term), preference]));
  // Terms with submitted preferences, plus current and upcoming terms so "none submitted" is visible.
  const terms = await Term.find({ $or: [{ _id: { $in: saved.map((preference) => preference.term) } }, { termEnd: { $gte: cairoToday(now()) } }] })
    .select('name advisingDeadline termStart').sort({ termStart: -1, _id: 1 }).lean();
  const processed = student.studentProfile?.processedSchedule;
  const processedTerm = processed?.processedAt && processed.term ? String(processed.term) : null;
  const schedulingTerm = await findSchedulingTerm(now());
  return response.json({ terms: terms.map((term) => ({
    // Drafts are created only for the term being scheduled now, never for later ones.
    schedulingTerm: String(term._id) === String(schedulingTerm?._id),
    // A processed term is changed through Reopen, so no new draft can be created for it.
    processed: String(term._id) === processedTerm,
    id: term._id,
    name: term.name,
    advisingDeadline: term.advisingDeadline,
    isOpen: isAdvisingOpen(term, now()),
    hasPreferences: byTerm.has(String(term._id)),
    updatedAt: byTerm.get(String(term._id))?.updatedAt ?? null,
  })) });
});

router.get('/:id/terms/:termId', async (request, response) => {
  const student = await findAdvisingStudent(request.params.id);
  if (!student) return response.status(404).json({ error: 'Advising student not found.' });
  const term = mongoose.isValidObjectId(request.params.termId)
    ? await Term.findById(request.params.termId).select('name season year advisingDeadline').lean() : null;
  if (!term) return response.status(404).json({ error: 'Term not found.' });

  const preference = await SchedulingPreference.findOne({ student: student._id, term: term._id }).lean();
  let preferences = null;
  if (hasSubmittedPreferences(preference)) {
    const items = rankedItems(preference);
    // Information only: a preferred group may have been unpublished, moved or removed since it was saved.
    const offerings = await CourseOffering.find({
      _id: { $in: items.filter((item) => item.courseOffering).map((item) => item.courseOffering) }, term: term._id,
    }).select('isPublished groups.type groups.groupNumber').lean();
    const byId = new Map(offerings.map((offering) => [String(offering._id), offering]));
    preferences = {
      items: items.map((item) => {
        const { courseOffering, ...summary } = preferenceItemSummary(item);
        if (item.type !== 'preferred_group') return summary;
        const offering = byId.get(String(courseOffering));
        const groups = offering?.groups ?? [];
        return { ...summary, currentlyAvailable: offering?.isPublished === true && groups.some((group) => group.type === item.groupType && group.groupNumber === item.groupNumber) };
      }),
      note: preference.note ?? '',
      submittedAt: preference.submittedAt ?? null,
      updatedAt: preference.updatedAt ?? null,
    };
  }
  const profile = student.studentProfile ?? {};
  return response.json({
    student: { fullName: student.fullName, studentId: profile.studentId ?? null, major: profile.major ?? null },
    term: { id: term._id, name: term.name, season: term.season, year: term.year, advisingDeadline: term.advisingDeadline },
    isOpen: isAdvisingOpen(term, now()),
    preferences,
  });
});

// Staff can never create, change or delete a student's preferences: every other method
// and path under /students ends here instead of reaching the student routes.
router.use((_request, response) => response.status(404).json({ error: 'Not found.' }));

router.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  console.error('Staff scheduling preference request failed:', error.message);
  return sendError(response, error, 'loading scheduling preferences', 500);
});

return router;
}

export default createStaffSchedulingPreferenceRouter();
