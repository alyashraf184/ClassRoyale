import mongoose from 'mongoose';
import { postWalletTransaction, WalletError } from '../services/walletService.js';
import { notifyStudent, notifyWalletTransaction } from '../services/studentNotificationService.js';
import { coordinatorLabel, notifyCoordinatorsSafely } from '../services/coordinatorNotificationService.js';
import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createExtraHoursRequest, getExtraHoursOptions } from '../services/extraHoursService.js';
import User from '../models/User.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { sendError } from '../utils/userFacingError.js';
import { readStudentDirectoryFilters } from '../utils/studentDirectoryFilters.js';
import { createCheckoutSession, retrieveCheckoutSession } from '../services/paymentGateway.js';
import { applySettledCourses, nextInstallmentFor } from '../services/extraHoursSettlement.js';

const router = Router();

// Notifications never undo the action that triggered them: failures are logged, not thrown.
async function notifyStudentSafely(notification) {
  try { await notifyStudent(notification); } catch (error) { console.error('Unable to notify student:', error.message); }
}
const staffAccess = [requireAuth, requireRole('advisor', 'coordinator')];

// Req 84: Advisor loads student options
router.get('/staff/options', requireAuth, requireRole('advisor'), async (_req, res) => {
  // Inactive students can never receive extra hours, so they are not offered.
  const students = await User.find({ role: 'advising_student', isActive: true })
    .select('fullName studentProfile.studentId').sort({ fullName: 1 }).lean();
  return res.json({ students: students.map((s) => ({ id: s._id, fullName: s.fullName, studentId: s.studentProfile?.studentId })) });
});

// Req 83/84: the courses an Advisor can request extra hours for, or the rule that stops it.
router.get('/staff/options/:student', requireAuth, requireRole('advisor'), async (req, res) => {
  try {
    return res.json(await getExtraHoursOptions(req.params.student));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return sendError(res, error, 'loading extra-hours options', 500);
  }
});

// Req 96 & 97: Advisor views their requests
router.get('/staff/mine', requireAuth, requireRole('advisor'), async (req, res) => {
  const requests = await ExtraHoursRequest.find({ advisor: req.authenticatedUserId }).populate('student', 'fullName')
    .sort({ createdAt: -1 }).lean();
  return res.json({ requests });
});

// Req 84: Advisor submits request
router.post('/', requireAuth, requireRole('advisor'), async (req, res) => {
  try {
    const { studentId, termId, courses } = req.body;
    if (!studentId || !termId || !Array.isArray(courses) || courses.length === 0) {
      return res.status(400).json({ error: 'Student ID, term ID, and a list of courses are required.' });
    }

    const request = await createExtraHoursRequest(req.authenticatedUserId, studentId, termId, courses);
    // Requirement 120: the request awaits a Coordinator decision.
    const [student, advisor] = await Promise.all([
      User.findById(request.student).select('fullName studentProfile.studentId').lean(),
      User.findById(req.authenticatedUserId).select('fullName').lean(),
    ]);
    await notifyCoordinatorsSafely({
      eventKey: `extra-hours-requested:${request._id}`,
      title: 'Extra-hours request awaiting decision',
      message: `${advisor?.fullName ?? 'An Advisor'} requested ${request.totalCreditHours} extra hours (${request.courses.map((course) => course.courseCode).join(', ')}) for ${coordinatorLabel(student)}.`,
    });
    
    return res.status(201).json({ 
      message: 'Extra hours request created successfully.', 
      request 
    });
  } catch (error) {
    console.error('Extra hours request failed:', error.message);
    
    if (error.code === 11000) {
      return res.status(409).json({ error: 'This student already has a pending extra-hours request for this term.' });
    }
    if (error.status) return res.status(error.status).json({ error: error.message });
    return sendError(res, error, 'creating the extra-hours request', 500);
  }
});

// Req 85, 86, 87: Coordinator views, searches, and filters requests
// Requirement 86's filters, each derived from the request status. Values inside one filter are
// alternatives (OR); different filters must all match (AND), as on the site's other lists.
export const EXTRA_HOURS_DECISIONS = {
  Pending: ['Pending'],
  Approved: ['Approved', 'Awaiting Payment Choice', 'Paid', 'Deferred', 'Cancelled', 'Refunded'],
  Rejected: ['Rejected'],
  Withdrawn: ['Withdrawn'],
};
export const EXTRA_HOURS_SETTLEMENT_OPTIONS = ['Wallet', 'Gateway', 'Installment', 'None'];
export const EXTRA_HOURS_SETTLEMENT_STATUSES = {
  'Awaiting Payment Choice': ['Approved', 'Awaiting Payment Choice'],
  Paid: ['Paid'],
  Deferred: ['Deferred'],
  Cancelled: ['Cancelled'],
  Refunded: ['Refunded'],
};
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.get('/', requireAuth, requireRole('coordinator'), async (req, res) => {
  try {
    const { search = '' } = req.query;
    if (typeof search !== 'string') return res.status(400).json({ error: 'Search must be a single text value.' });
    if (search.length > 254) return res.status(400).json({ error: 'Search must be 254 characters or fewer.' });
    const { filters, error } = readStudentDirectoryFilters(req.query, ['advisorId', 'decision', 'settlementOption', 'settlementStatus']);
    if (error) return res.status(400).json({ error });
    if (filters.advisorId.some((value) => !mongoose.isValidObjectId(value))) return res.status(400).json({ error: 'Select a valid Advisor.' });
    if (filters.decision.some((value) => !EXTRA_HOURS_DECISIONS[value])) return res.status(400).json({ error: 'Select a valid Coordinator decision.' });
    if (filters.settlementOption.some((value) => !EXTRA_HOURS_SETTLEMENT_OPTIONS.includes(value))) return res.status(400).json({ error: 'Select a valid settlement option.' });
    if (filters.settlementStatus.some((value) => !EXTRA_HOURS_SETTLEMENT_STATUSES[value])) return res.status(400).json({ error: 'Select a valid settlement status.' });

    const conditions = [];
    const query = search.trim();
    if (query) {
      // Requirement 85: search by student ID (and, as elsewhere on the site, by name).
      const pattern = new RegExp(escapeRegExp(query), 'i');
      const students = await User.find({ role: 'advising_student', $or: [{ 'studentProfile.studentId': pattern }, { fullName: pattern }] })
        .select('_id').lean();
      conditions.push({ student: { $in: students.map((student) => student._id) } });
    }
    if (filters.advisorId.length) conditions.push({ advisor: { $in: filters.advisorId } });
    if (filters.decision.length) conditions.push({ status: { $in: filters.decision.flatMap((value) => EXTRA_HOURS_DECISIONS[value]) } });
    if (filters.settlementStatus.length) conditions.push({ status: { $in: filters.settlementStatus.flatMap((value) => EXTRA_HOURS_SETTLEMENT_STATUSES[value]) } });
    if (filters.settlementOption.length) {
      const options = filters.settlementOption.filter((value) => value !== 'None');
      conditions.push({ $or: [
        ...(options.length ? [{ settlementOption: { $in: options } }] : []),
        ...(filters.settlementOption.includes('None') ? [{ settlementOption: null }] : []),
      ] });
    }
    const filter = conditions.length > 1 ? { $and: conditions } : conditions[0] ?? {};

    const [requests, advisorIds] = await Promise.all([
      ExtraHoursRequest.find(filter)
        .populate('student', 'fullName email studentProfile.studentId')
        .populate('advisor', 'fullName email')
        .populate('courses.course', 'code name')
        .sort({ createdAt: -1, _id: -1 })
        .lean(),
      ExtraHoursRequest.distinct('advisor'),
    ]);
    // Only Advisors who have submitted a request are offered in the Advisor filter.
    const advisors = (await User.find({ _id: { $in: advisorIds } }).select('fullName').sort({ fullName: 1, _id: 1 }).lean())
      .map((advisor) => ({ id: String(advisor._id), fullName: advisor.fullName }));
    return res.json({ requests, advisors });
  } catch (error) {
    return sendError(res, error, 'loading requests', 500);
  }
});

// Req 87: Coordinator approves or rejects
router.patch('/:id/decision', requireAuth, requireRole('coordinator'), async (req, res) => {
  try {
    const { decision, note } = req.body;
    if (!['Approved', 'Rejected'].includes(decision)) return res.status(400).json({ error: 'Invalid decision.' });

    const request = await ExtraHoursRequest.findOneAndUpdate(
      { _id: req.params.id, status: 'Pending' }, 
      { $set: {
        status: decision === 'Approved' ? 'Awaiting Payment Choice' : 'Rejected', 
        coordinatorNote: note, 
        coordinatorDecisionAt: new Date() 
      } }, 
      { new: true, runValidators: true }
    );
    if (!request) return res.status(409).json({ error: 'Request is no longer pending.' });
    // Requirement 117: the student hears the Coordinator's decision.
    await notifyStudentSafely({
      studentId: request.student,
      eventKey: `extra-hours-decision:${request._id}`,
      title: decision === 'Approved' ? 'Extra-hours request approved' : 'Extra-hours request rejected',
      message: decision === 'Approved'
        ? `Your extra-hours request (${request.courses.map((course) => course.courseCode).join(', ')}) was approved. Choose how to pay it under Extra-hours payments.`
        : `Your extra-hours request (${request.courses.map((course) => course.courseCode).join(', ')}) was rejected.${note ? ` Coordinator's note: ${String(note).slice(0, 400)}` : ''}`,
    });
    return res.json({ message: `Request ${decision.toLowerCase()}.`, request });
  } catch (error) {
    return sendError(res, error, 'processing decision', 500);
  }
});

// Req 90: Student views their requests
router.get('/me', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const requests = await ExtraHoursRequest.find({ student: req.authenticatedUserId })
      .populate('term', 'name season year')
      .sort({ createdAt: -1 });
    return res.json({ requests });
  } catch (error) {
    return sendError(res, error, 'loading your requests', 500);
  }
});

// Requirement 98's financial records read the request itself (status, settlementOption and
// paymentReference; see financialRecordSources.js), so settling needs no separate record.
const clientOrigin = () => (process.env.CLIENT_ORIGIN?.trim() || 'http://localhost:5173').replace(/\/+$/, '');

// Req 90, 91, 92, 93, 94: Student pays via Wallet, Gateway, or Installment
router.patch('/:id/settle', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const { settlementOption } = req.body;
    if (!['Wallet', 'Gateway', 'Installment'].includes(settlementOption)) {
      return res.status(400).json({ error: 'Invalid settlement option.' });
    }
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Request not found.' });

    // Requirement 91: a card payment happens on the gateway's own (sandbox) checkout page. This
    // only opens it; the request is marked Paid by /gateway/confirm once Stripe reports success.
    if (settlementOption === 'Gateway') {
      const request = await ExtraHoursRequest.findOne({ _id: req.params.id, student: req.authenticatedUserId });
      if (!request) return res.status(404).json({ error: 'Request not found.' });
      if (request.status !== 'Awaiting Payment Choice') return res.status(409).json({ error: 'Request not awaiting payment.' });
      const student = await User.findById(req.authenticatedUserId).select('email').lean();
      const returnTo = (outcome) => `${clientOrigin()}/?gateway=${outcome}&request=${request._id}${outcome === 'success' ? '&session_id={CHECKOUT_SESSION_ID}' : ''}#/student-extra-hours`;
      const checkout = await createCheckoutSession({ request, email: student?.email, successUrl: returnTo('success'), cancelUrl: returnTo('cancelled') });
      const saved = await ExtraHoursRequest.updateOne({ _id: request._id, status: 'Awaiting Payment Choice' }, { $set: { gatewaySessionId: checkout.id } });
      if (!saved.matchedCount) return res.status(409).json({ error: 'Request not awaiting payment.' });
      return res.json({ message: 'Continue to the payment gateway.', checkoutUrl: checkout.url });
    }

    const result = await mongoose.connection.transaction(async (session) => {
      const request = await ExtraHoursRequest.findOne({ _id: req.params.id, student: req.authenticatedUserId }).session(session);
      if (!request) throw Object.assign(new Error('Request not found.'), { status: 404 });
      if (['Paid', 'Deferred'].includes(request.status) && request.settlementOption === settlementOption) return { request };
      if (request.status !== 'Awaiting Payment Choice') throw Object.assign(new Error('Request not awaiting payment.'), { status: 409 });

      let payment;
      if (settlementOption === 'Wallet') {
        // Requirement 91: the wallet must cover the whole amount (no split payments).
        payment = await postWalletTransaction({
          studentId: request.student, direction: 'debit', kind: 'payment', amountMinor: request.totalCostMinor,
          related: { type: 'payment', sourceModel: 'ExtraHoursRequest', sourceId: request._id, requestType: 'extra_credit_hours',
            label: `Extra hours payment for ${request.totalCreditHours} credits`, reference: `EXTRA-${request._id}` }
        }, session);
        request.paymentReference = `WALLET-${payment.transaction._id}`;
      } else {
        request.paymentReference = `INST-${request._id.toString().slice(-8).toUpperCase()}`;
        // Requirement 92: the outstanding charge is linked to the next installment.
        request.installment = await nextInstallmentFor(request.term, session);
      }

      request.status = settlementOption === 'Installment' ? 'Deferred' : 'Paid';
      request.settlementOption = settlementOption;
      request.settledAt = new Date();
      // Requirements 91-92: the approved courses apply as soon as the request is settled.
      request.appliedCourseCodes = (await applySettledCourses(request, session)).applied;
      await request.save({ session });
      return { request, payment };
    });

    // Requirement 117: a deferred charge is confirmed to the student (wallet payments are
    // announced by the wallet notification below).
    if (result.request.status === 'Deferred') {
      await notifyStudentSafely({
        studentId: result.request.student,
        eventKey: `extra-hours-deferred:${result.request._id}`,
        title: 'Extra hours added to your next installment',
        message: `EGP ${(result.request.totalCostMinor / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} for your extra hours was added to the ${result.request.installment?.label ?? 'next university installment'} (reference ${result.request.paymentReference}).`,
      });
    }
    if (result.payment?.created) {
      try { await notifyWalletTransaction(result.request.student, result.payment.transaction); } catch (e) {}
    }
    return res.json({ message: `Request settled via ${settlementOption}.`, request: result.request });
  } catch (error) {
    if (error.status || error instanceof WalletError) return res.status(error.status ?? 400).json({ error: error.message });
    return sendError(res, error, 'processing payment', 500);
  }
});

// Requirement 91: after Stripe's checkout returns, confirm the payment with Stripe itself
// (never trusting the browser) and only then mark the request Paid. Safe to call repeatedly.
router.post('/:id/gateway/confirm', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    if (!mongoose.isValidObjectId(req.params.id) || !sessionId) return res.status(400).json({ error: 'A request and checkout session are required.' });
    const request = await ExtraHoursRequest.findOne({ _id: req.params.id, student: req.authenticatedUserId });
    if (!request) return res.status(404).json({ error: 'Request not found.' });
    if (request.gatewaySessionId !== sessionId) return res.status(400).json({ error: 'This checkout session does not belong to the request.' });
    if (request.status === 'Paid' && request.settlementOption === 'Gateway') return res.json({ message: 'Payment already confirmed.', request });
    if (request.status !== 'Awaiting Payment Choice') return res.status(409).json({ error: 'Request not awaiting payment.' });

    const checkout = await retrieveCheckoutSession(sessionId);
    const matches = checkout.metadata?.requestId === String(request._id)
      && checkout.amount_total === request.totalCostMinor && checkout.currency === 'egp';
    if (!matches) return res.status(400).json({ error: 'The gateway payment does not match this request, so it was not applied.' });
    if (checkout.payment_status !== 'paid') {
      return res.status(402).json({ error: 'The payment was not completed on the gateway, so nothing was charged. You can try again.' });
    }

    const reference = typeof checkout.payment_intent === 'string' ? checkout.payment_intent : checkout.payment_intent?.id ?? checkout.id;
    // Requirement 91: marking the request paid and applying its courses happen together.
    const paid = await mongoose.connection.transaction(async (session) => {
      const updated = await ExtraHoursRequest.findOneAndUpdate(
        { _id: request._id, status: 'Awaiting Payment Choice', gatewaySessionId: sessionId },
        { $set: { status: 'Paid', settlementOption: 'Gateway', paymentReference: reference, settledAt: new Date() } },
        { new: true, session },
      );
      if (!updated) return null;
      updated.appliedCourseCodes = (await applySettledCourses(updated, session)).applied;
      await updated.save({ session });
      return updated;
    });
    if (!paid) {
      const current = await ExtraHoursRequest.findById(request._id);
      if (current?.status === 'Paid') return res.json({ message: 'Payment already confirmed.', request: current });
      return res.status(409).json({ error: 'Request not awaiting payment.' });
    }
    // Requirement 117: the student is told the card payment went through.
    await notifyStudentSafely({
      studentId: paid.student,
      eventKey: `extra-hours-paid:${paid._id}`,
      title: 'Extra-hours payment received',
      message: `Your card payment of EGP ${(paid.totalCostMinor / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} for extra hours was confirmed (reference ${reference}).`,
    });
    return res.json({ message: 'Payment confirmed by the gateway.', request: paid });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return sendError(res, error, 'confirming the gateway payment', 500);
  }
});

// Req 95: View decision history
router.get('/:id/history', requireAuth, async (req, res) => {
  try {
    const request = await ExtraHoursRequest.findById(req.params.id)
      .populate('student', 'fullName email')
      .populate('advisor', 'fullName email')
      .populate('courses.course', 'code name');

    if (!request) return res.status(404).json({ error: 'Request not found.' });

    const isStudent = String(req.authenticatedUserId) === String(request.student._id);
    const isAdvisor = String(req.authenticatedUserId) === String(request.advisor._id);
    const isCoordinator = req.authenticatedUserRole === 'coordinator';
    if (!isStudent && !isAdvisor && !isCoordinator) return res.status(403).json({ error: 'Permission denied.' });

    const history = [{ action: 'Created by Advisor', date: request.createdAt, note: '' }];
    if (request.coordinatorDecisionAt) {
      history.push({ action: request.status === 'Rejected' ? 'Rejected by Coordinator' : 'Approved by Coordinator', date: request.coordinatorDecisionAt, note: request.coordinatorNote });
    }
    if (request.settlementOption) {
      const paymentAction = request.settlementOption === 'Wallet' ? 'Paid via Wallet' : 
                            request.settlementOption === 'Gateway' ? 'Paid via Card Gateway' : 'Added to Installment';
      history.push({ action: paymentAction, date: request.updatedAt, note: `Reference: ${request.paymentReference || 'N/A'}` });
    }
    return res.json({ request, history });
  } catch (error) {
    return sendError(res, error, 'loading history', 500);
  }
});

// Req 96: Advisor withdraws request
router.patch('/:id/withdraw', requireAuth, requireRole('advisor'), async (req, res) => {
  try {
    const request = await ExtraHoursRequest.findOneAndUpdate(
      { _id: req.params.id, advisor: req.authenticatedUserId, status: 'Pending' },
      { $set: { status: 'Withdrawn' } }, 
      { new: true, runValidators: true }
    );
    if (!request) return res.status(409).json({ error: 'Only your own pending request can be withdrawn.' });
    return res.json({ message: 'Request withdrawn.', request });
  } catch (error) {
    return sendError(res, error, 'withdrawing request', 500);
  }
});

export default router;