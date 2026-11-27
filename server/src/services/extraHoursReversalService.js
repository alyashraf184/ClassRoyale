import mongoose from 'mongoose';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import ExtraHoursReversal, { MAX_REVERSAL_REASON_LENGTH } from '../models/ExtraHoursReversal.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import CourseOffering from '../models/CourseOffering.js';
import User from '../models/User.js';
import { postWalletTransaction, WalletError } from './walletService.js';
import { notifyStudent, notifyWalletTransaction } from './studentNotificationService.js';
import { SLOT_TYPES } from './scheduleMeetings.js';
import { P6_SETTLEMENT_METHODS } from './financialRecordSources.js';

// Requirement 102 (Person 7): reverse an extra-hours charge of a request the coordinator or
// administrator cancels.
//   - A PAID charge (Wallet or Gateway) is refunded to the student's wallet; the request
//     becomes `Refunded`. The wallet credit is keyed on the request, so it can never be
//     posted twice.
//   - An UNPAID DEFERRED charge (Installment) is cancelled, so it is no longer added to the
//     next installment; the request becomes `Cancelled` and the wallet is NOT credited.
// In both cases the extra hours the request granted are revoked (Person 6 only counts
// requests that are Paid or Deferred, see draftCreditHours.js) and the request's courses are
// removed from the student's open, not yet finalized, schedule draft, releasing their seats.
// Courses already on a finalized schedule are applied and are left as they are.
// Everything happens in one transaction, together with the reversal history entry
// (extra_hours_reversals), whose unique index makes a second reversal impossible.

// The reversal each settled state allows.
export const REVERSAL_RULES = [
  { kind: 'refund', fromStatus: 'Paid', methods: P6_SETTLEMENT_METHODS.pay_now, toStatus: 'Refunded' },
  { kind: 'cancellation', fromStatus: 'Deferred', methods: P6_SETTLEMENT_METHODS.defer_to_next_installment, toStatus: 'Cancelled' },
];

// Statuses in which another request still grants its courses (see draftCreditHours.js).
const ACTIVE_REQUEST_STATUSES = ['Approved', 'Awaiting Payment Choice', 'Paid', 'Deferred'];

// `code` → HTTP status in the route: INVALID_INPUT 400, NOT_FOUND 404, NOT_ELIGIBLE 409.
export class ExtraHoursReversalError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ExtraHoursReversalError';
    this.code = code;
  }
}

const fail = (code, message) => { throw new ExtraHoursReversalError(code, message); };

export function readReversalReason(value) {
  if (typeof value !== 'string') fail('INVALID_INPUT', 'Give a reason for the cancellation.');
  const reason = value.trim();
  if (!reason) fail('INVALID_INPUT', 'Give a reason for the cancellation.');
  if (reason.length > MAX_REVERSAL_REASON_LENGTH) fail('INVALID_INPUT', `The reason can be at most ${MAX_REVERSAL_REASON_LENGTH} characters.`);
  return reason;
}

// Which reversal (if any) a request allows right now. Used by the details view to decide
// whether to offer the action, and again inside the transaction before anything changes.
export function reversalEligibility(request) {
  if (!request) return { eligible: false, kind: null, reason: 'The request could not be found.' };
  if (request.status === 'Refunded') return { eligible: false, kind: null, reason: 'This charge has already been refunded.' };
  if (request.status === 'Cancelled') return { eligible: false, kind: null, reason: 'This deferred charge has already been cancelled.' };
  const rule = REVERSAL_RULES.find((candidate) => candidate.fromStatus === request.status
    && candidate.methods.includes(request.settlementOption));
  if (!rule) return { eligible: false, kind: null, reason: `A request with status "${request.status ?? 'unknown'}" has no charge to reverse.` };
  return { eligible: true, kind: rule.kind, reason: null };
}

const refundReferenceOf = (requestId) => `REFUND-${String(requestId).slice(-8).toUpperCase()}`;

// Gives back one seat in every group the removed course held (never below zero), as the
// draft assignment service does when a group is unassigned.
async function releaseSeats(draft, course, session) {
  const offering = await CourseOffering.findOne({ term: draft.term, course: course.course }).session(session);
  if (!offering) return;
  for (const [type, label] of SLOT_TYPES) {
    const groupNumber = course[type]?.groupNumber;
    if (!groupNumber) continue;
    const index = offering.groups.findIndex((group) => group.type === label && group.groupNumber === groupNumber);
    if (index < 0) continue;
    await CourseOffering.updateOne(
      { _id: offering._id, [`groups.${index}.type`]: label, [`groups.${index}.groupNumber`]: groupNumber, [`groups.${index}.assignedCount`]: { $gt: 0 } },
      { $inc: { [`groups.${index}.assignedCount`]: -1 } },
      { session },
    );
  }
}

// Removes the request's courses from the student's open draft for that term. A course stays
// when another active request also grants it, when it is a required course of the draft, or
// when the schedule is already finalized (applied).
async function revokeScheduleAdditions(request, session) {
  const requestCourses = request.courses ?? [];
  const removed = [];
  const kept = [];
  if (!requestCourses.length) return { draftId: null, removed, kept };

  const others = await ExtraHoursRequest.find({
    _id: { $ne: request._id }, student: request.student, term: request.term, status: { $in: ACTIVE_REQUEST_STATUSES },
  }).select('courses.course').session(session).lean();
  const stillGranted = new Set(others.flatMap((other) => other.courses.map((item) => String(item.course))));

  const draft = await ScheduleDraft.findOne({ student: request.student, term: request.term, finalizedAt: null })
    .sort({ updatedAt: -1, _id: -1 }).session(session);
  if (!draft) {
    const finalized = await ScheduleDraft.exists({ student: request.student, term: request.term, finalizedAt: { $ne: null } }).session(session);
    for (const item of requestCourses) {
      kept.push({ course: item.course, courseCode: item.courseCode ?? null, creditHours: item.creditHours ?? null,
        note: finalized ? 'Already on the finalized schedule.' : 'Not on any schedule draft.' });
    }
    return { draftId: null, removed, kept };
  }

  const required = new Set((draft.requiredCourses ?? []).map(String));
  const removeIds = new Set();
  for (const item of requestCourses) {
    const key = String(item.course);
    const summary = { course: item.course, courseCode: item.courseCode ?? null, creditHours: item.creditHours ?? null };
    const inDraft = draft.courses.find((course) => String(course.course) === key);
    if (!inDraft) kept.push({ ...summary, note: 'Not in the open schedule draft.' });
    else if (stillGranted.has(key)) kept.push({ ...summary, note: 'Still granted by another extra-hours request.' });
    else if (required.has(key)) kept.push({ ...summary, note: 'A required course of the draft.' });
    else {
      removeIds.add(key);
      removed.push(summary);
      await releaseSeats(draft, inDraft, session);
    }
  }
  // The draft's credit allowance shrank even when no course could be removed, so its
  // validation and review state are always cleared: it has to be checked again before it can
  // be processed. (ScheduleDraft's own update hook clears the same fields when courses change.)
  const update = { $set: {
    validatedAt: null, validatedFingerprint: null, readyForStudentReviewAt: null, readyForStudentReviewBy: null, reviewFingerprint: null,
  } };
  if (removeIds.size) {
    update.$set.courses = draft.courses.filter((course) => !removeIds.has(String(course.course))).map((course) => course.toObject());
  }
  const result = await ScheduleDraft.updateOne({ _id: draft._id, finalizedAt: null }, update, { session, runValidators: true });
  if (!result.matchedCount) fail('NOT_ELIGIBLE', 'The student\'s schedule changed while cancelling. Try again.');
  return { draftId: draft._id, removed, kept };
}

// Reverses the charge of one extra-hours request. `actor` is { id, role } of the signed-in
// coordinator or administrator. Returns the reversal history entry.
export async function reverseExtraHoursCharge(requestId, { reason: rawReason, actor }) {
  const reason = readReversalReason(rawReason);
  if (!mongoose.isValidObjectId(requestId)) fail('INVALID_INPUT', 'The record ID is not valid.');
  if (!['coordinator', 'administrator'].includes(actor?.role)) fail('INVALID_INPUT', 'Only a coordinator or administrator can reverse a charge.');

  // The history collection and its unique index must exist before the transaction writes.
  await ExtraHoursReversal.init();
  let walletPost = null;
  const reversal = await mongoose.connection.transaction(async (session) => {
    walletPost = null;
    const request = await ExtraHoursRequest.findById(requestId).session(session).lean();
    if (!request) fail('NOT_FOUND', 'Financial record not found.');
    const eligibility = reversalEligibility(request);
    if (!eligibility.eligible) fail('NOT_ELIGIBLE', eligibility.reason);
    if (await ExtraHoursReversal.exists({ request: request._id }).session(session)) {
      fail('NOT_ELIGIBLE', 'This charge has already been reversed.');
    }
    const rule = REVERSAL_RULES.find((candidate) => candidate.kind === eligibility.kind);

    // Cancel the request first, conditionally, so two reversals racing each other cannot
    // both pass: only the one that still sees the settled status changes it.
    const flipped = await ExtraHoursRequest.updateOne(
      { _id: request._id, status: rule.fromStatus, settlementOption: { $in: rule.methods } },
      { $set: { status: rule.toStatus } },
      { session, runValidators: true },
    );
    if (!flipped.modifiedCount) fail('NOT_ELIGIBLE', 'This charge changed while cancelling. Refresh and try again.');

    let refundReference = null;
    if (rule.kind === 'refund' && request.totalCostMinor > 0) {
      refundReference = refundReferenceOf(request._id);
      walletPost = await postWalletTransaction({
        studentId: request.student, direction: 'credit', kind: 'refund', amountMinor: request.totalCostMinor,
        related: {
          type: 'request', sourceModel: 'ExtraHoursRequest', sourceId: request._id, requestType: 'extra_credit_hours',
          label: `Refund of extra hours (${request.totalCreditHours} credit hours)`, reference: refundReference,
        },
      }, session);
    }

    const schedule = await revokeScheduleAdditions(request, session);
    const [entry] = await ExtraHoursReversal.create([{
      request: request._id,
      student: request.student,
      term: request.term ?? null,
      kind: rule.kind,
      amountMinor: request.totalCostMinor,
      settlementMethod: request.settlementOption,
      chargeReference: request.paymentReference ?? null,
      previousStatus: rule.fromStatus,
      newStatus: rule.toStatus,
      reason,
      performedBy: actor.id,
      performedByRole: actor.role,
      walletTransaction: walletPost?.transaction?._id ?? null,
      refundReference,
      revokedCreditHours: request.totalCreditHours ?? 0,
      draft: schedule.draftId,
      removedCourses: schedule.removed,
      keptCourses: schedule.kept,
    }], { session });
    return entry.toObject();
  }).catch((error) => {
    if (error?.code === 11000) fail('NOT_ELIGIBLE', 'This charge has already been reversed.');
    if (error instanceof WalletError) fail('NOT_ELIGIBLE', error.message);
    throw error;
  });

  // Notifications only after the transaction has committed; a failure here never undoes
  // the reversal.
  try {
    if (walletPost?.created) await notifyWalletTransaction(reversal.student, walletPost.transaction);
    await notifyStudent({
      studentId: reversal.student,
      eventKey: `extra-hours-reversal:${reversal._id}`,
      title: reversal.kind === 'refund' ? 'Extra hours refunded' : 'Deferred extra-hours charge cancelled',
      message: reversal.kind === 'refund'
        ? 'Your extra-hours request was cancelled and its payment was refunded to your wallet.'
        : 'Your extra-hours request was cancelled and its charge was removed from your next installment.',
    });
  } catch (error) {
    console.warn('Extra-hours reversal notification failed:', error.message);
  }
  return reversal;
}

// Requirement 102: a request's retained reversal history for the details view, newest first.
export async function listReversalHistory(requestId) {
  const entries = await ExtraHoursReversal.find({ request: requestId }).sort({ createdAt: -1, _id: -1 }).lean();
  const people = await User.find({ _id: { $in: entries.map((entry) => entry.performedBy) } }).select('fullName email').lean();
  const byId = new Map(people.map((person) => [String(person._id), person]));
  return entries.map((entry) => toReversalDto(entry, byId.get(String(entry.performedBy))));
}

export function toReversalDto(entry, performer = null) {
  const course = (item) => ({ id: String(item.course), code: item.courseCode ?? null, creditHours: item.creditHours ?? null, note: item.note ?? null });
  return {
    id: String(entry._id),
    kind: entry.kind,
    amount: { minor: entry.amountMinor, currency: entry.currency },
    settlementMethod: entry.settlementMethod,
    chargeReference: entry.chargeReference ?? null,
    previousStatus: entry.previousStatus,
    newStatus: entry.newStatus,
    reason: entry.reason,
    performedBy: { id: String(entry.performedBy), name: performer?.fullName ?? null, email: performer?.email ?? null, role: entry.performedByRole },
    walletCredited: Boolean(entry.walletTransaction),
    walletTransactionId: entry.walletTransaction ? String(entry.walletTransaction) : null,
    refundReference: entry.refundReference ?? null,
    revokedCreditHours: entry.revokedCreditHours,
    draftId: entry.draft ? String(entry.draft) : null,
    removedCourses: (entry.removedCourses ?? []).map(course),
    keptCourses: (entry.keptCourses ?? []).map(course),
    createdAt: entry.createdAt,
  };
}
