import mongoose from 'mongoose';
import User from '../models/User.js';
import Term from '../models/Term.js';
import SwapRequest from '../models/SwapRequest.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import '../models/CourseOffering.js';
import '../models/Course.js';
import { cairoDateOf } from './advisingDeadlineService.js';
import { eligibleSwapDestinations } from './swapDestinationService.js';
import { notifyStudent } from './studentNotificationService.js';

export class SwapError extends Error {
  constructor(status, message) { super(message); this.name = 'SwapError'; this.status = status; }
}
const id = (value) => String(value?._id ?? value);
const dateOnly = (value) => new Date(value).toISOString().slice(0, 10);

// Requirement 35/37: swaps are allowed up to and including the term's swap-deadline date (Cairo time).
export const swapWindowOpen = (term, now = new Date()) => !!term?.swapDeadline && cairoDateOf(now) <= dateOnly(term.swapDeadline);
// Open requests expire when the semester starts.
export const termHasStarted = (term, now = new Date()) => !!term?.termStart && cairoDateOf(now) >= dateOnly(term.termStart);

export const courseCodesOf = (courses) => [...new Set((courses ?? []).map((course) => course.courseCode))].sort();
export const sameCourseCodes = (left, right) => {
  const a = courseCodesOf(left), b = courseCodesOf(right);
  return a.length > 0 && a.length === b.length && a.every((code, index) => code === b[index]);
};
export const isProcessed = (schedule) => !!(schedule?.processedAt && schedule.term && schedule.templateId && schedule.groupNumber && schedule.courses?.length);

// Requirement 36 / 37 rules, shared by the visible-requests list and the completion revalidation.
// Returns null when the viewer may complete the request, otherwise the reason it cannot be completed.
export function swapBlockReason(request, viewerSchedule, requesterSchedule) {
  if (!request || request.status !== 'Open') return 'This swap request is no longer open.';
  if (!isProcessed(viewerSchedule) || !isProcessed(requesterSchedule)) return 'Both schedules must be processed.';
  if (id(viewerSchedule.term) !== id(request.term) || id(requesterSchedule.term) !== id(request.term)) return 'The swap must be within the same term.';
  if (id(requesterSchedule.templateId) !== id(request.currentTemplate)) return 'The requester\'s schedule has changed since the request was made.';
  if (!request.desiredGroups.some((group) => id(group.template) === id(viewerSchedule.templateId))) return 'Your current group is not one of the desired groups.';
  if (!sameCourseCodes(viewerSchedule.courses, requesterSchedule.courses) || !sameCourseCodes(request.courseCodes.map((courseCode) => ({ courseCode })), viewerSchedule.courses)) return 'The registered subjects are not exactly the same.';
  return null;
}

function publicRequest(request, role = 'owner') {
  return {
    id: request._id, status: request.status, role, term: request.term,
    currentGroup: request.currentGroup, courses: request.currentSchedule,
    desiredGroups: (request.desiredGroups ?? []).map((group) => ({ id: group.template, groupNumber: group.groupNumber })),
    submittedAt: request.createdAt, completedAt: request.completedAt, withdrawnAt: request.withdrawnAt, expiredAt: request.expiredAt,
    completedGroup: request.completedGroup,
  };
}

async function setStatus(userId, status, options = {}) {
  await User.updateOne({ _id: userId }, { $set: { 'studentProfile.scheduleStatus': status } }, options);
}

// Called before every swap action and read: open requests of a term that has started become Expired.
export async function expireDueSwapRequests(now = new Date()) {
  const candidates = await Term.find({ termStart: { $lte: new Date(now.getTime() + 24 * 3600 * 1000) } }).select('termStart').lean();
  const started = candidates.filter((term) => termHasStarted(term, now)).map((term) => term._id);
  if (!started.length) return 0;
  const due = await SwapRequest.find({ status: 'Open', term: { $in: started } }).select('student').lean();
  if (!due.length) return 0;
  await SwapRequest.updateMany({ _id: { $in: due.map((r) => r._id) }, status: 'Open' }, { $set: { status: 'Expired', expiredAt: now } });
  for (const request of due) {
    await User.updateOne({ _id: request.student, 'studentProfile.scheduleStatus': 'Swap Request Open' }, { $set: { 'studentProfile.scheduleStatus': 'Swap Expired' } });
  }
  // Requirement 117 (and so nobody misses a lapsed request): tell each requester it expired.
  const expired = await SwapRequest.find({ _id: { $in: due.map((request) => request._id) } }).select('student currentGroup desiredGroups').lean();
  for (const request of expired) {
    await notifySwapEvent(request.student, `swap-request:${request._id}:expired`, 'Schedule swap request expired',
      `Your request to move to ${groupList(request.desiredGroups)} expired because the term started before anyone accepted it. You stay in Group ${request.currentGroup}.`);
  }
  return due.length;
}

async function loadStudent(studentId) {
  if (!mongoose.isValidObjectId(studentId)) throw new SwapError(404, 'Student not found.');
  const student = await User.findOne({ _id: studentId, role: 'normal_student' }).select('role studentProfile.processedSchedule').lean();
  if (!student) throw new SwapError(404, 'Student not found.');
  return student.studentProfile?.processedSchedule;
}

const groupList = (groups = []) => {
  const names = groups.map((group) => `Group ${group.groupNumber}`);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0] ?? 'another group';
};

// Notifications never undo a swap: one that fails to send is logged, not thrown.
async function notifySwapEvent(studentId, eventKey, title, message) {
  try {
    await notifyStudent({ studentId, eventKey, title, message });
  } catch (error) {
    console.error(`Swap notification ${eventKey} could not be sent:`, error);
  }
}

// "major|semester" of each standard schedule template, to keep swaps within one cohort.
async function cohortsOf(templateIds, session = null) {
  const templates = await StandardScheduleTemplate.find({ _id: { $in: templateIds.filter(Boolean) } }).select('major semester').session(session).lean();
  return new Map(templates.map((template) => [id(template._id), `${template.major}|${template.semester}`]));
}

// The student's own cohort, from their current template.
export async function cohortOfSchedule(schedule) {
  if (!schedule?.templateId) return null;
  return StandardScheduleTemplate.findById(schedule.templateId).select('major semester').lean();
}

// Req 35
export async function createSwapRequest(studentId, desiredIds, now = new Date()) {
  await expireDueSwapRequests(now);
  const schedule = await loadStudent(studentId);
  if (!isProcessed(schedule)) throw new SwapError(409, 'A processed schedule is required to request a swap.');
  const term = await Term.findById(schedule.term).lean();
  if (!term || termHasStarted(term, now) || !swapWindowOpen(term, now)) throw new SwapError(409, 'The swap deadline for this term has passed.');
  if (!Array.isArray(desiredIds) || !desiredIds.length || desiredIds.length > 50 || desiredIds.some((value) => !mongoose.isValidObjectId(value))) {
    throw new SwapError(400, 'Select at least one desired group.');
  }
  if (await SwapRequest.exists({ student: studentId, status: 'Open' })) throw new SwapError(409, 'You already have an active swap request.');
  const templates = await StandardScheduleTemplate.find({ term: schedule.term, isPublished: true })
    .populate({ path: 'courses.courseOffering', populate: { path: 'course', select: 'code name' } }).lean();
  const eligible = eligibleSwapDestinations(schedule, templates, await cohortOfSchedule(schedule));
  const chosen = [...new Set(desiredIds.map(String))].map((value) => eligible.find((group) => id(group.id) === value));
  if (chosen.some((group) => !group)) throw new SwapError(400, 'Every desired group must be an eligible destination group.');
  try {
    const created = await SwapRequest.create({
      student: studentId, term: schedule.term, currentGroup: schedule.groupNumber, currentTemplate: schedule.templateId,
      courseCodes: courseCodesOf(schedule.courses), currentSchedule: JSON.parse(JSON.stringify(schedule.courses)),
      desiredGroups: chosen.map((group) => ({ template: group.id, groupNumber: group.groupNumber })),
    });
    await setStatus(studentId, 'Swap Request Open');
    return publicRequest(created.toObject());
  } catch (error) {
    if (error?.code === 11000) throw new SwapError(409, 'You already have an active swap request.');
    throw error;
  }
}

// Req 36 - never exposes the requester's identity.
export async function listEligibleOpenRequests(studentId, now = new Date()) {
  await expireDueSwapRequests(now);
  const viewer = await loadStudent(studentId);
  if (!isProcessed(viewer)) return [];
  const term = await Term.findById(viewer.term).lean();
  if (!swapWindowOpen(term, now)) return [];
  const requests = await SwapRequest.find({ status: 'Open', term: viewer.term, student: { $ne: studentId }, 'desiredGroups.template': viewer.templateId }).sort({ createdAt: 1 }).lean();
  const requesters = new Map((await User.find({ _id: { $in: requests.map((r) => r.student) }, role: 'normal_student' }).select('studentProfile.processedSchedule').lean())
    .map((user) => [id(user._id), user.studentProfile?.processedSchedule]));
  const cohorts = await cohortsOf([viewer.templateId, ...requests.map((request) => request.currentTemplate)]);
  const viewerCohort = cohorts.get(id(viewer.templateId));
  return requests
    .filter((request) => viewerCohort && cohorts.get(id(request.currentTemplate)) === viewerCohort)
    .filter((request) => !swapBlockReason(request, viewer, requesters.get(id(request.student)))).map((request) => publicRequest(request, 'eligible'));
}

// Req 37 - one transaction: the first valid completion wins, nothing is applied partially.
export async function completeSwapRequest(viewerId, requestId, now = new Date()) {
  await expireDueSwapRequests(now);
  if (!mongoose.isValidObjectId(requestId)) throw new SwapError(404, 'Swap request not found.');
  const session = await mongoose.startSession();
  try {
    let result;
    let moves;
    await session.withTransaction(async () => {
      const request = await SwapRequest.findById(requestId).session(session).lean();
      if (!request || id(request.student) === id(viewerId)) throw new SwapError(404, 'Swap request not found.');
      const term = await Term.findById(request.term).session(session).lean();
      if (!swapWindowOpen(term, now) || termHasStarted(term, now)) throw new SwapError(409, 'The swap deadline for this term has passed.');
      const [viewerDoc, requesterDoc] = await Promise.all([
        User.findOne({ _id: viewerId, role: 'normal_student' }).select('studentProfile').session(session).lean(),
        User.findOne({ _id: request.student, role: 'normal_student' }).select('studentProfile').session(session).lean(),
      ]);
      const viewer = viewerDoc?.studentProfile?.processedSchedule, requester = requesterDoc?.studentProfile?.processedSchedule;
      if (!viewerDoc) throw new SwapError(404, 'Student not found.');
      const reason = swapBlockReason(request, viewer, requester);
      if (reason) throw new SwapError(409, reason);
      const cohorts = await cohortsOf([viewer?.templateId, requester?.templateId], session);
      if (!cohorts.get(id(viewer?.templateId)) || cohorts.get(id(viewer.templateId)) !== cohorts.get(id(requester?.templateId))) {
        throw new SwapError(409, 'You can only swap with a student in your own major and semester.');
      }
      if (await SwapRequest.exists({ student: viewerId, status: 'Open' }).session(session)) throw new SwapError(409, 'Withdraw your own open swap request before completing another.');
      const claimed = await SwapRequest.findOneAndUpdate({ _id: request._id, status: 'Open' },
        { $set: { status: 'Completed', completedBy: viewerId, completedAt: now, completedGroup: viewer.groupNumber } }, { session, new: true });
      if (!claimed) throw new SwapError(409, 'This swap request is no longer open.');
      const exchange = async (userId, from, to) => {
        const written = await User.updateOne({ _id: userId, 'studentProfile.processedSchedule.templateId': from.templateId, 'studentProfile.processedSchedule.processedAt': from.processedAt },
          { $set: { 'studentProfile.processedSchedule.templateId': to.templateId, 'studentProfile.processedSchedule.groupNumber': to.groupNumber,
            'studentProfile.processedSchedule.courses': to.courses, 'studentProfile.standardScheduleGroup': to.templateId } }, { session });
        if (written.matchedCount !== 1) throw new SwapError(409, 'A schedule changed during the swap. Nothing was applied.');
      };
      await exchange(request.student, requester, viewer);
      await exchange(viewerId, viewer, requester);
      await setStatus(request.student, 'Swap Completed', { session });
      await setStatus(viewerId, 'Swap Completed', { session });
      result = claimed.toObject();
      moves = { requester: request.student, from: request.currentGroup, to: viewer.groupNumber };
    });
    // Requirement 117: both students hear about the completed swap (the other stays anonymous, req. 36).
    await notifySwapEvent(moves.requester, `swap-request:${result._id}:completed:requester`, 'Schedule swap completed',
      `Your swap request was completed: you moved from Group ${moves.from} to Group ${moves.to}. Your new timetable is in My schedule.`);
    await notifySwapEvent(viewerId, `swap-request:${result._id}:completed:completer`, 'Schedule swap completed',
      `You completed a swap: you moved from Group ${moves.to} to Group ${moves.from}. Your new timetable is in My schedule.`);
    return publicRequest(result, 'completed');
  } finally { await session.endSession(); }
}

// Req 38 - the student's own requests, plus the requests they completed (requester stays anonymous).
export async function listMySwapRequests(studentId, now = new Date()) {
  await expireDueSwapRequests(now);
  await loadStudent(studentId);
  const [own, completed] = await Promise.all([
    SwapRequest.find({ student: studentId }).sort({ createdAt: -1 }).lean(),
    SwapRequest.find({ completedBy: studentId, status: 'Completed' }).sort({ completedAt: -1 }).lean(),
  ]);
  return [...own.map((request) => publicRequest(request, 'submitted')),
    ...completed.map((request) => ({ ...publicRequest(request, 'completed-by-me'), desiredGroups: [] }))];
}

// Req 39
export async function withdrawSwapRequest(studentId, requestId, now = new Date()) {
  await expireDueSwapRequests(now);
  if (!mongoose.isValidObjectId(requestId)) throw new SwapError(404, 'Swap request not found.');
  const existing = await SwapRequest.findOne({ _id: requestId, student: studentId }).lean();
  if (!existing) throw new SwapError(404, 'Swap request not found.');
  if (existing.status !== 'Open') throw new SwapError(409, `A ${existing.status.toLowerCase()} request cannot be withdrawn.`);
  const withdrawn = await SwapRequest.findOneAndUpdate({ _id: requestId, student: studentId, status: 'Open' }, { $set: { status: 'Withdrawn', withdrawnAt: now } }, { new: true }).lean();
  if (!withdrawn) throw new SwapError(409, 'This request can no longer be withdrawn.');
  await setStatus(studentId, 'Swap Withdrawn');
  return publicRequest(withdrawn);
}