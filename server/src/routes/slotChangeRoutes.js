import { Router } from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Term from '../models/Term.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import CourseOffering from '../models/CourseOffering.js';
import SlotChangeRequest, { SLOT_CHANGE_COMPONENTS } from '../models/SlotChangeRequest.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { assessDraft } from '../services/draftReviewService.js';
import { hasCurrentReview } from '../services/scheduleVisibility.js';
import { isAdvisingOpen } from '../services/advisingDeadlineService.js';
import { snapshotGroup, meetingsOf } from '../services/scheduleMeetings.js';
import { SlotChangeError, syncDirectory, compareSlotAlternatives, buildStaffFilter, parseStaffQuery } from '../services/slotChangeService.js';

const router = Router();
const id = (value) => String(value?._id ?? value);
const fail = (res, error, fallback) => {
  if (error instanceof SlotChangeError) return res.status(error.status).json({ error: error.message });
  console.error(error);
  return res.status(500).json({ error: fallback });
};

const slotView = (slot) => (slot ? { groupNumber: slot.groupNumber, meetings: meetingsOf(slot).map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room })) } : null);
const studentView = (request) => ({
  id: request._id, courseCode: request.courseCode, courseName: request.courseName, componentType: request.componentType,
  currentSlot: slotView(request.currentSlot), preferenceNote: request.preferenceNote, status: request.status,
  submittedAt: request.createdAt, withdrawnAt: request.withdrawnAt,
  response: request.response?.respondedAt ? { note: request.response.note, respondedByName: request.response.respondedByName,
    respondedByRole: request.response.respondedByRole, respondedAt: request.response.respondedAt, replacementSlot: slotView(request.response.replacementSlot) } : null,
});

// ---- Advising Student: Req 40, 41, 42 --------------------------------------------------------
// Req 40: only while the completed schedule is Ready for Student Review and before the advising deadline.
router.post('/', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const { course, componentType, currentGroupNumber, preferenceNote } = req.body ?? {};
    if (!mongoose.isValidObjectId(course) || !SLOT_CHANGE_COMPONENTS.includes(componentType)) throw new SlotChangeError(400, 'Choose a course and a lecture, tutorial or lab.');
    if (preferenceNote != null && (typeof preferenceNote !== 'string' || preferenceNote.trim().length > 500)) throw new SlotChangeError(400, 'The preference note must be at most 500 characters.');
    const draft = await ScheduleDraft.findOne({ student: req.authenticatedUserId, finalizedAt: null }).sort({ updatedAt: -1, _id: -1 }).lean();
    if (!draft) throw new SlotChangeError(409, 'You have no completed schedule to change.');
    const student = await User.findById(req.authenticatedUserId).select('studentProfile.processedSchedule').lean();
    const processedAt = student?.studentProfile?.processedSchedule?.processedAt;
    if (processedAt && new Date(processedAt) >= new Date(draft.updatedAt)) throw new SlotChangeError(409, 'Your schedule has already been processed.');
    const assessment = await assessDraft(draft);
    if (!assessment.complete || !assessment.reviewerValid || !hasCurrentReview(draft, assessment.offerings)) {
      throw new SlotChangeError(409, 'Slot changes can only be requested while your schedule is Ready for Student Review.');
    }
    const term = await Term.findById(draft.term).lean();
    if (!term || !isAdvisingOpen(term)) throw new SlotChangeError(409, 'The advising deadline has passed.');
    const entry = draft.courses.find((item) => id(item.course) === String(course));
    const slot = entry?.[componentType];
    if (!slot?.groupNumber) throw new SlotChangeError(404, 'That course component is not part of your schedule.');
    if (currentGroupNumber != null && String(currentGroupNumber) !== slot.groupNumber) throw new SlotChangeError(409, 'Your schedule changed. Refresh and try again.');
    try {
      const created = await SlotChangeRequest.create({
        student: req.authenticatedUserId, draft: draft._id, term: draft.term, course: entry.course, courseCode: entry.courseCode, courseName: entry.courseName,
        componentType, currentSlot: snapshotGroup(slot), preferenceNote: (preferenceNote ?? '').trim(),
      });
      await syncDirectory(created);
      return res.status(201).json({ request: studentView(created.toObject()) });
    } catch (error) {
      if (error?.code === 11000) throw new SlotChangeError(409, 'You already have a pending request for this component.');
      throw error;
    }
  } catch (error) { return fail(res, error, 'Unable to submit the slot-change request.'); }
});

router.get('/mine', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const requests = await SlotChangeRequest.find({ student: req.authenticatedUserId }).sort({ createdAt: -1 }).lean();
    return res.json({ requests: requests.map(studentView) });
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
    return res.json({ request: studentView(withdrawn), message: 'Request withdrawn.' });
  } catch (error) { return fail(res, error, 'Unable to withdraw the request.'); }
});

// ---- Advisor / Coordinator: Req 43-47 --------------------------------------------------------
const staff = [requireAuth, requireRole('advisor', 'coordinator')];
// An Advisor sees assigned advising students only; a Coordinator sees all.
async function scopeFor(req) {
  if (req.authenticatedUserRole === 'coordinator') return null;
  return User.find({ role: 'advising_student', 'studentProfile.assignedAdvisor': req.authenticatedUserId }).distinct('_id');
}
async function staffRows(requests) {
  const students = new Map((await User.find({ _id: { $in: requests.map((r) => r.student) } }).select('fullName email studentProfile.studentId studentProfile.major studentProfile.currentSemester studentProfile.assignedAdvisor').populate('studentProfile.assignedAdvisor', 'fullName email').lean())
    .map((user) => [id(user._id), user]));
  return requests.map((request) => {
    const student = students.get(id(request.student));
    const advisor = student?.studentProfile?.assignedAdvisor;
    return { ...studentView(request), student: { id: student?._id, fullName: student?.fullName, studentId: student?.studentProfile?.studentId ?? null,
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
    return res.json({ statuses: ['pending', 'approved', 'rejected', 'withdrawn'], courses: courses.sort(), advisors: advisors.map((a) => ({ id: a._id, fullName: a.fullName })), currentAdvisorId: req.authenticatedUserRole === 'advisor' ? req.authenticatedUserId : null });
  } catch (error) { return fail(res, error, 'Unable to load the filter options.'); }
});

// Req 43 (list), 44 (search), 45 (filters)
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
    const [requests, total] = await Promise.all([
      SlotChangeRequest.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      SlotChangeRequest.countDocuments(filter),
    ]);
    return res.json({ requests: await staffRows(requests), total, page, limit });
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

// Req 46
router.get('/:id', ...staff, async (req, res) => {
  try {
    const request = await visibleRequest(req);
    const [row] = await staffRows([request]);
    const draft = await ScheduleDraft.findById(request.draft).select('courses updatedAt').lean();
    return res.json({ request: row, schedule: (draft?.courses ?? []).map((c) => ({ courseCode: c.courseCode, courseName: c.courseName,
      lecture: slotView(c.lecture), tutorial: slotView(c.tutorial), lab: slotView(c.lab) })) });
  } catch (error) { return fail(res, error, 'Unable to load the request.'); }
});

// Req 47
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

export default router;