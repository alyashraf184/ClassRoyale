import { Router } from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Term from '../models/Term.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import CourseOffering from '../models/CourseOffering.js';
import SlotChangeRequest, { SLOT_CHANGE_COMPONENTS, SLOT_CHANGE_STATUSES } from '../models/SlotChangeRequest.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { assessDraft } from '../services/draftReviewService.js';
import { hasCurrentReview } from '../services/scheduleVisibility.js';
import { isAdvisingOpen } from '../services/advisingDeadlineService.js';
import { snapshotGroup, meetingsOf } from '../services/scheduleMeetings.js';
import { notifyAdvisor } from '../services/advisorNotificationService.js';
import { SlotChangeError, syncDirectory, compareSlotAlternatives, buildStaffFilter, parseStaffQuery } from '../services/slotChangeService.js';
import { decideSlotChange, mayReviewSlotChange } from '../services/slotChangeReviewService.js';

const router = Router();
const id = (value) => String(value?._id ?? value);
const fail = (res, error, fallback) => {
  if (error instanceof SlotChangeError) return res.status(error.status).json({ error: error.message });
  if (error?.code === 20 || error?.codeName === 'IllegalOperation') return res.status(503).json({ error: 'Slot changes need MongoDB running as a replica set. No changes were saved.' });
  console.error(error);
  return res.status(500).json({ error: fallback });
};
const COMPONENT_LABEL = { lecture: 'lecture', tutorial: 'tutorial', lab: 'lab' };

const slotView = (slot) => (slot ? { groupNumber: slot.groupNumber, meetings: meetingsOf(slot).map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room })) } : null);
const studentView = (request) => ({
  id: request._id, courseCode: request.courseCode, courseName: request.courseName, componentType: request.componentType,
  currentSlot: slotView(request.currentSlot), preferredGroups: (request.preferredGroups ?? []).map(slotView),
  preferenceNote: request.preferenceNote, status: request.status,
  submittedAt: request.createdAt, withdrawnAt: request.withdrawnAt, revision: request.updatedAt,
  response: request.response?.respondedAt ? { note: request.response.note, respondedByName: request.response.respondedByName,
    respondedByRole: request.response.respondedByRole, respondedAt: request.response.respondedAt, replacementSlot: slotView(request.response.replacementSlot) } : null,
});
const scheduleView = (courses) => (courses ?? []).map((c) => ({ course: id(c.course), courseCode: c.courseCode, courseName: c.courseName,
  lecture: slotView(c.lecture), tutorial: slotView(c.tutorial), lab: slotView(c.lab) }));

// ---- Advising Student: Req 40, 41, 42 --------------------------------------------------------
// Req 40 / 81: requests are open only while the completed schedule is Ready for Student Review,
// before the advising deadline, and never once it has been processed.
async function requestWindow(studentId) {
  const draft = await ScheduleDraft.findOne({ student: studentId, finalizedAt: null }).sort({ updatedAt: -1, _id: -1 }).lean();
  const student = await User.findById(studentId).select('fullName studentProfile.processedSchedule.processedAt studentProfile.assignedAdvisor').lean();
  const processedAt = student?.studentProfile?.processedSchedule?.processedAt;
  const closed = (state, reason, extra = {}) => ({ open: false, state, reason, student, draft: null, term: null, ...extra });
  if (processedAt && (!draft || new Date(processedAt) >= new Date(draft.updatedAt))) {
    return closed('processed', 'Your schedule has been processed, so slot changes are closed for it.');
  }
  if (!draft) return closed('no-schedule', 'Your Advisor has not prepared your schedule yet.');
  const term = await Term.findById(draft.term).select('name advisingDeadline').lean();
  const assessment = await assessDraft(draft);
  if (!assessment.complete || !assessment.reviewerValid || !hasCurrentReview(draft, assessment.offerings)) {
    return closed('not-ready', 'Your Advisor is still preparing your schedule. You can ask for a slot change once it is Ready for Student Review.', { term });
  }
  if (!term || !isAdvisingOpen(term)) return closed('deadline', 'The advising deadline has passed, so slot changes are closed.', { term });
  return { open: true, state: 'open', reason: null, student, draft, term };
}
const windowView = (window) => ({ open: window.open, state: window.state, reason: window.reason,
  term: window.term ? { name: window.term.name, advisingDeadline: window.term.advisingDeadline } : null });

// The other groups of one component of the student's schedule: meetings, seats left and clashes
// with the rest of their schedule, so they can pick the groups they would accept.
async function componentOptions(draft, course, componentType) {
  if (!mongoose.isValidObjectId(course) || !SLOT_CHANGE_COMPONENTS.includes(componentType)) throw new SlotChangeError(400, 'Choose a course and a lecture, tutorial or lab.');
  const entry = draft.courses.find((item) => id(item.course) === String(course));
  const slot = entry?.[componentType];
  if (!slot?.groupNumber) throw new SlotChangeError(404, 'That course component is not part of your schedule.');
  const offering = await CourseOffering.findOne({ term: draft.term, course: entry.course }).lean();
  const comparison = offering?.isPublished ? compareSlotAlternatives({ courses: draft.courses, courseId: entry.course, componentType, offering }) : null;
  return { entry, slot, alternatives: comparison?.alternatives ?? [] };
}

router.get('/options', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const window = await requestWindow(req.authenticatedUserId);
    if (!window.open) throw new SlotChangeError(409, window.reason);
    const { slot, alternatives } = await componentOptions(window.draft, req.query.course, req.query.componentType);
    return res.json({ current: slotView(slot), alternatives });
  } catch (error) { return fail(res, error, 'Unable to load the other groups.'); }
});

router.post('/', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const { course, componentType, currentGroupNumber, preferenceNote, preferredGroupNumbers = [] } = req.body ?? {};
    if (!mongoose.isValidObjectId(course) || !SLOT_CHANGE_COMPONENTS.includes(componentType)) throw new SlotChangeError(400, 'Choose a course and a lecture, tutorial or lab.');
    if (preferenceNote != null && (typeof preferenceNote !== 'string' || preferenceNote.trim().length > 500)) throw new SlotChangeError(400, 'The reason must be at most 500 characters.');
    if (!Array.isArray(preferredGroupNumbers) || preferredGroupNumbers.some((value) => typeof value !== 'string')) throw new SlotChangeError(400, 'Choose the groups you would accept from the list.');
    const window = await requestWindow(req.authenticatedUserId);
    if (!window.open) throw new SlotChangeError(409, window.reason);
    const { draft, student } = window;
    const { entry, slot, alternatives } = await componentOptions(draft, course, componentType);
    if (currentGroupNumber != null && String(currentGroupNumber) !== slot.groupNumber) throw new SlotChangeError(409, 'Your schedule changed. Refresh and try again.');
    // Only real alternatives that could be approved: they exist, have a seat and fit the schedule.
    const wanted = [...new Set(preferredGroupNumbers)];
    const preferred = wanted.map((number) => alternatives.find((group) => group.groupNumber === number));
    const problem = wanted.find((number, index) => !preferred[index] || !preferred[index].hasSeats || !preferred[index].clashFree);
    if (problem) {
      const group = preferred[wanted.indexOf(problem)];
      throw new SlotChangeError(409, !group ? `Group ${problem} is not another group of this ${COMPONENT_LABEL[componentType]}.`
        : !group.hasSeats ? `Group ${problem} is full. Refresh and choose again.` : `Group ${problem} clashes with your schedule.`);
    }
    let created;
    try {
      created = await SlotChangeRequest.create({
        student: req.authenticatedUserId, draft: draft._id, term: draft.term, course: entry.course, courseCode: entry.courseCode, courseName: entry.courseName,
        componentType, currentSlot: snapshotGroup(slot), preferenceNote: (preferenceNote ?? '').trim(),
        preferredGroups: preferred.map((group) => ({ groupNumber: group.groupNumber, meetings: group.meetings })),
      });
    } catch (error) {
      if (error?.code === 11000) throw new SlotChangeError(409, `You already have a pending request for your ${entry.courseCode} ${COMPONENT_LABEL[componentType]}.`);
      throw error;
    }
    await syncDirectory(created);
    // Requirement 117: tell the assigned Advisor.
    try {
      await notifyAdvisor({ advisorId: student?.studentProfile?.assignedAdvisor, title: 'Slot-change request submitted',
        message: `${student?.fullName ?? 'A student'} asked to change their ${entry.courseCode} ${COMPONENT_LABEL[componentType]} (Group ${slot.groupNumber})${
          preferred.length ? `, preferring Group ${preferred.map((group) => group.groupNumber).join(' or ')}` : ''}.`,
        eventKey: `slot-change:${created._id}:submitted` });
    } catch (error) { console.error('Unable to notify the advisor of a slot-change request:', error.message); }
    return res.status(201).json({ request: studentView(created.toObject()), message: 'Slot-change request submitted. Your Advisor has been notified.' });
  } catch (error) { return fail(res, error, 'Unable to submit the slot-change request.'); }
});

router.get('/mine', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const [requests, window] = await Promise.all([
      SlotChangeRequest.find({ student: req.authenticatedUserId }).sort({ createdAt: -1 }).lean(),
      requestWindow(req.authenticatedUserId),
    ]);
    const draftId = window.draft?._id;
    return res.json({ requests: requests.map(studentView), window: windowView(window),
      schedule: window.open ? scheduleView(window.draft.courses) : null,
      pending: requests.filter((r) => r.status === 'pending' && id(r.draft) === id(draftId)).map((r) => ({ course: id(r.course), componentType: r.componentType })) });
  } catch (error) { return fail(res, error, 'Unable to load your slot-change requests.'); }
});

router.post('/:id/withdraw', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw new SlotChangeError(404, 'Request not found.');
    const existing = await SlotChangeRequest.findOne({ _id: req.params.id, student: req.authenticatedUserId }).lean();
    if (!existing) throw new SlotChangeError(404, 'Request not found.');
    if (existing.status !== 'pending') throw new SlotChangeError(409, `A ${existing.status} request cannot be withdrawn.`);
    const withdrawn = await SlotChangeRequest.findOneAndUpdate({ _id: existing._id, student: req.authenticatedUserId, status: 'pending' }, { $set: { status: 'withdrawn', withdrawnAt: new Date() } }, { new: true }).lean();
    if (!withdrawn) throw new SlotChangeError(409, 'This request can no longer be withdrawn.');
    await syncDirectory(withdrawn);
    // Requirement 119: tell the assigned Advisor.
    try {
      const student = await User.findById(req.authenticatedUserId).select('fullName studentProfile.assignedAdvisor').lean();
      await notifyAdvisor({ advisorId: student?.studentProfile?.assignedAdvisor, title: 'Slot-change request withdrawn',
        message: `${student?.fullName ?? 'A student'} withdrew their request to change their ${withdrawn.courseCode} ${COMPONENT_LABEL[withdrawn.componentType]}.`,
        eventKey: `slot-change:${withdrawn._id}:withdrawn` });
    } catch (error) { console.error('Unable to notify the advisor of a withdrawn slot-change request:', error.message); }
    return res.json({ request: studentView(withdrawn), message: 'Request withdrawn.' });
  } catch (error) { return fail(res, error, 'Unable to withdraw the request.'); }
});

// ---- Advisor / Coordinator: Req 43-48 --------------------------------------------------------
const staff = [requireAuth, requireRole('advisor', 'coordinator')];
const actorOf = (req) => ({ id: req.authenticatedUserId, role: req.authenticatedUserRole });
// An Advisor sees assigned advising students only; a Coordinator sees all.
async function scopeFor(req) {
  if (req.authenticatedUserRole === 'coordinator') return null;
  return User.find({ role: 'advising_student', 'studentProfile.assignedAdvisor': req.authenticatedUserId }).distinct('_id');
}
async function staffRows(requests, actor) {
  const students = new Map((await User.find({ _id: { $in: requests.map((r) => r.student) } })
    .select('fullName email role isActive studentProfile.studentId studentProfile.major studentProfile.currentSemester studentProfile.assignedAdvisor')
    .populate('studentProfile.assignedAdvisor', 'fullName email').lean())
    .map((user) => [id(user._id), user]));
  return requests.map((request) => {
    const student = students.get(id(request.student));
    const advisor = student?.studentProfile?.assignedAdvisor;
    const reviewable = student && mayReviewSlotChange(actor, { ...student, studentProfile: { assignedAdvisor: advisor?._id ?? advisor } });
    return { ...studentView(request), canReview: Boolean(reviewable && request.status === 'pending'),
      student: { id: student?._id, fullName: student?.fullName, studentId: student?.studentProfile?.studentId ?? null,
        major: student?.studentProfile?.major ?? null, currentSemester: student?.studentProfile?.currentSemester ?? null },
      advisor: advisor ? { id: advisor._id, fullName: advisor.fullName } : null };
  });
}

router.get('/filter-options', ...staff, async (req, res) => {
  try {
    const scope = await scopeFor(req);
    const match = scope ? { student: { $in: scope } } : {};
    const [courses, studentIds] = await Promise.all([SlotChangeRequest.distinct('courseCode', match), SlotChangeRequest.distinct('student', match)]);
    const advisorIds = await User.distinct('studentProfile.assignedAdvisor', { _id: { $in: studentIds } });
    const advisors = await User.find({ _id: { $in: advisorIds.filter(Boolean) } }).select('fullName').sort({ fullName: 1 }).lean();
    return res.json({ statuses: SLOT_CHANGE_STATUSES, courses: courses.sort(), advisors: advisors.map((a) => ({ id: a._id, fullName: a.fullName })), currentAdvisorId: req.authenticatedUserRole === 'advisor' ? req.authenticatedUserId : null });
  } catch (error) { return fail(res, error, 'Unable to load the filter options.'); }
});

// Req 43 (list), 44 (search), 45 (filters). `counts` gives every status's total under the other
// filters, for the status tabs.
router.get('/', ...staff, async (req, res) => {
  try {
    const { problems, query } = parseStaffQuery(req.query);
    if (problems.length) throw new SlotChangeError(400, problems[0]);
    const scope = await scopeFor(req);
    let studentIds = null;
    if (query.search) {
      const pattern = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      studentIds = await User.find({ role: 'advising_student', $or: [{ fullName: pattern }, { 'studentProfile.studentId': pattern }] }).distinct('_id');
    }
    if (query.advisor.length) {
      const wanted = query.advisor.map((v) => (v === 'unassigned' ? null : v === 'me' ? new mongoose.Types.ObjectId(req.authenticatedUserId) : new mongoose.Types.ObjectId(v)));
      query.advisorStudentIds = await User.find({ role: 'advising_student', 'studentProfile.assignedAdvisor': { $in: wanted } }).distinct('_id');
    }
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const filter = buildStaffFilter({ query, studentIds, scopeStudentIds: scope });
    const countFilter = buildStaffFilter({ query: { ...query, status: [] }, studentIds, scopeStudentIds: scope });
    const [requests, total, grouped] = await Promise.all([
      SlotChangeRequest.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      SlotChangeRequest.countDocuments(filter),
      SlotChangeRequest.aggregate([{ $match: countFilter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    ]);
    const counts = Object.fromEntries(SLOT_CHANGE_STATUSES.map((status) => [status, grouped.find((g) => g._id === status)?.count ?? 0]));
    return res.json({ requests: await staffRows(requests, actorOf(req)), total, page, limit, counts });
  } catch (error) { return fail(res, error, 'Unable to load slot-change requests.'); }
});

async function visibleRequest(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new SlotChangeError(404, 'Request not found.');
  const request = await SlotChangeRequest.findById(req.params.id).lean();
  if (!request) throw new SlotChangeError(404, 'Request not found.');
  const scope = await scopeFor(req);
  if (scope && !scope.some((studentId) => id(studentId) === id(request.student))) throw new SlotChangeError(404, 'Request not found.');
  return request;
}

// Req 46: the request, the student's whole current schedule and (Req 47) every alternative group
// with its seats and clashes.
router.get('/:id', ...staff, async (req, res) => {
  try {
    const request = await visibleRequest(req);
    const [row] = await staffRows([request], actorOf(req));
    const draft = await ScheduleDraft.findById(request.draft).select('courses updatedAt finalizedAt').lean();
    let comparison = null;
    let compareError = null;
    if (request.status === 'pending') {
      const offering = await CourseOffering.findOne({ term: request.term, course: request.course }).lean();
      comparison = draft && !draft.finalizedAt ? compareSlotAlternatives({ courses: draft.courses, courseId: request.course, componentType: request.componentType, offering }) : null;
      if (!comparison) compareError = draft?.finalizedAt ? 'The student\'s schedule has been processed, so this slot can no longer change.' : 'The student\'s schedule no longer contains this slot.';
      else if (comparison.current.groupNumber !== request.currentSlot.groupNumber) compareError = `The student has moved to Group ${comparison.current.groupNumber} since asking.`;
    }
    return res.json({ request: row, schedule: scheduleView(draft?.courses), comparison, compareError });
  } catch (error) { return fail(res, error, 'Unable to load the request.'); }
});

router.get('/:id/compare', ...staff, async (req, res) => {
  try {
    const request = await visibleRequest(req);
    const draft = await ScheduleDraft.findById(request.draft).lean();
    const offering = await CourseOffering.findOne({ term: request.term, course: request.course }).lean();
    const comparison = compareSlotAlternatives({ courses: draft?.courses, courseId: request.course, componentType: request.componentType, offering });
    if (!comparison) throw new SlotChangeError(409, 'The student\'s schedule no longer contains this slot.');
    return res.json({ requestId: request._id, courseCode: request.courseCode, componentType: request.componentType, ...comparison });
  } catch (error) { return fail(res, error, 'Unable to compare alternatives.'); }
});

// Req 48: approve with an exact replacement group, or reject; either with an optional note.
router.post('/:id/decision', ...staff, async (req, res) => {
  try {
    await visibleRequest(req);
    const decided = await decideSlotChange(req.params.id, actorOf(req), req.body);
    const [row] = await staffRows([decided], actorOf(req));
    const message = decided.status === 'approved'
      ? `Approved. The student moved to Group ${decided.response.replacementSlot.groupNumber} and has been notified.`
      : 'Rejected. The student has been notified.';
    return res.json({ request: row, message });
  } catch (error) { return fail(res, error, 'Unable to save the decision. No changes were saved.'); }
});

export default router;
