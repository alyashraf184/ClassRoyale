import mongoose from 'mongoose';
import { postWalletTransaction, WalletError } from '../services/walletService.js';
import { notifyWalletTransaction } from '../services/studentNotificationService.js';
import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createExtraHoursRequest, getExtraHoursOptions } from '../services/extraHoursService.js';
import User from '../models/User.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';
import { sendError } from '../utils/userFacingError.js';
import { readStudentDirectoryFilters } from '../utils/studentDirectoryFilters.js';

const router = Router();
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

// Req 90, 91, 92, 93, 94: Student pays via Wallet, Gateway, or Installment
router.patch('/:id/settle', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const { settlementOption } = req.body;
    if (!['Wallet', 'Gateway', 'Installment'].includes(settlementOption)) {
      return res.status(400).json({ error: 'Invalid settlement option.' });
    }

    const result = await mongoose.connection.transaction(async (session) => {
      const request = await ExtraHoursRequest.findOne({ _id: req.params.id, student: req.authenticatedUserId }).session(session);
      if (!request) throw Object.assign(new Error('Request not found.'), { status: 404 });
      if (['Paid', 'Deferred'].includes(request.status) && request.settlementOption === settlementOption) return { request };
      if (request.status !== 'Awaiting Payment Choice') throw Object.assign(new Error('Request not awaiting payment.'), { status: 409 });
      
      let payment;
      if (settlementOption === 'Wallet') {
        payment = await postWalletTransaction({ 
          studentId: request.student, direction: 'debit', kind: 'payment', amountMinor: request.totalCostMinor,
          related: { type: 'payment', sourceModel: 'ExtraHoursRequest', sourceId: request._id, requestType: 'extra_credit_hours',
            label: `Extra hours payment for ${request.totalCreditHours} credits`, reference: `EXTRA-${request._id}` }
        }, session);
        request.paymentReference = `WALLET-${payment.transaction._id}`;
      } else if (settlementOption === 'Gateway') {
        // MOCK GATEWAY: Sandbox payment (no card details stored)
        request.paymentReference = `GW-${request._id.toString().slice(-8).toUpperCase()}`;
      } else if (settlementOption === 'Installment') {
        request.paymentReference = `INST-${request._id.toString().slice(-8).toUpperCase()}`;
      }
      
      request.status = (settlementOption === 'Installment') ? 'Deferred' : 'Paid';
      request.settlementOption = settlementOption;
      await request.save({ session });
      return { request, payment };
    });
    
    if (result.payment?.created) {
      try { await notifyWalletTransaction(result.request.student, result.payment.transaction); } catch (e) {}
    }
    return res.json({ message: `Request settled via ${settlementOption}.`, request: result.request });
  } catch (error) {
    if (error.status || error instanceof WalletError) return res.status(error.status ?? 400).json({ error: error.message });
    return sendError(res, error, 'processing payment', 500);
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