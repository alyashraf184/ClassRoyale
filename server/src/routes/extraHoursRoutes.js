import mongoose from 'mongoose';
import { postWalletTransaction, WalletError } from '../services/walletService.js';
import { notifyWalletTransaction } from '../services/studentNotificationService.js';
import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createExtraHoursRequest } from '../services/extraHoursService.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import CourseOffering from '../models/CourseOffering.js';
import User from '../models/User.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js';

const router = Router();

const staffAccess = [requireAuth, requireRole('advisor', 'coordinator')];

router.get('/staff/options', ...staffAccess, async (_req, res) => {
  const ids = await ScheduleDraft.distinct('student', { finalizedAt: null });
  const students = await User.find({ _id: { $in: ids }, role: 'advising_student' })
    .select('fullName studentProfile.studentId').sort({ fullName: 1 }).lean();
  return res.json({ students: students.map((s) => ({ id: s._id, fullName: s.fullName, studentId: s.studentProfile?.studentId })) });
});

router.get('/staff/options/:student', ...staffAccess, async (req, res) => {
  const draft = await ScheduleDraft.findOne({ student: req.params.student, finalizedAt: null })
    .sort({ updatedAt: -1, _id: -1 }).populate('term', 'name').lean();
  if (!draft?.term) return res.status(404).json({ error: 'No open draft is available.' });
  const offerings = await CourseOffering.find({ term: draft.term._id, isPublished: true }).select('course')
    .populate('course', 'code name creditHours').lean();
  const courses = new Map(offerings.filter((o) => o.course).map((o) => [String(o.course._id), o.course]));
  return res.json({ term: draft.term, courses: [...courses.values()].sort((a, b) => a.code.localeCompare(b.code)) });
});

router.get('/staff/mine', ...staffAccess, async (req, res) => {
  const requests = await ExtraHoursRequest.find({ advisor: req.authenticatedUserId }).populate('student', 'fullName')
    .sort({ createdAt: -1 }).lean();
  return res.json({ requests });
});

// Req 84: Advisor requests extra hours
router.post('/', requireAuth, requireRole('advisor', 'coordinator'), async (req, res) => {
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
    return res.status(400).json({ error: error.message || 'Unable to create request.' });
  }
});

// Req 85, 86, 87: Coordinator views, searches, and filters requests
router.get('/', requireAuth, requireRole('coordinator'), async (req, res) => {
  try {
    const { search, status } = req.query;
    let query = {};

    // Req 87: Filter by status
    if (status && status !== 'All') {
      query.status = status;
    }

    // Req 86: Search by Student ID (we will fetch all and filter by populated student ID below)
    let requests = await ExtraHoursRequest.find(query)
      .populate('student', 'fullName email studentProfile.studentId')
      .populate('advisor', 'fullName email')
      .populate('courses.course', 'code name')
      .sort({ createdAt: -1 })
      .lean();

    if (search) {
      const searchLower = search.toLowerCase();
      requests = requests.filter(r => 
        r.student?.studentProfile?.studentId?.toLowerCase().includes(searchLower) ||
        r.student?.fullName?.toLowerCase().includes(searchLower)
      );
    }

    return res.json({ requests });
  } catch (error) {
    console.error('Failed to load requests:', error);
    return res.status(500).json({ error: 'Unable to load requests.' });
  }
});

// Req 88: Coordinator approves or rejects
router.patch('/:id/decision', requireAuth, requireRole('coordinator'), async (req, res) => {
  try {
    const { decision, note } = req.body; // decision: 'Approved' or 'Rejected'
    
    if (!['Approved', 'Rejected'].includes(decision)) {
      return res.status(400).json({ error: 'Invalid decision. Must be Approved or Rejected.' });
    }

    const request = await ExtraHoursRequest.findOneAndUpdate({ _id: req.params.id, status: 'Pending' }, { $set: {
      status: decision === 'Approved' ? 'Awaiting Payment Choice' : 'Rejected', coordinatorNote: note, coordinatorDecisionAt: new Date(),
    } }, { new: true, runValidators: true });
    if (!request) return res.status(409).json({ error: 'This request is no longer pending or does not exist.' });

    return res.json({ message: `Request ${decision.toLowerCase()}.`, request });
  } catch (error) {
    return res.status(500).json({ error: 'Unable to process decision.' });
  }
});

// Req 90, 97: Student views their requests and history
router.get('/me', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const requests = await ExtraHoursRequest.find({ student: req.authenticatedUserId })
      .populate('term', 'name season year')
      .sort({ createdAt: -1 });
    return res.json({ requests });
  } catch (error) {
    return res.status(500).json({ error: 'Unable to load your requests.' });
  }
});

// Req 91, 92, 93: Student settles the payment (Wallet or Installment)
router.patch('/:id/settle', requireAuth, requireRole('advising_student'), async (req, res) => {
  try {
    const { settlementOption } = req.body; // 'Wallet' or 'Installment'
    
    if (!['Wallet', 'Installment'].includes(settlementOption)) {
      return res.status(400).json({ error: 'Invalid settlement option.' });
    }

    const result = await mongoose.connection.transaction(async (session) => {
      const request = await ExtraHoursRequest.findOne({ _id: req.params.id, student: req.authenticatedUserId }).session(session);
      if (!request) throw Object.assign(new Error('Request not found.'), { status: 404 });
      if (['Paid', 'Deferred'].includes(request.status) && request.settlementOption === settlementOption) return { request };
      if (request.status !== 'Awaiting Payment Choice') throw Object.assign(new Error('This request is not awaiting payment.'), { status: 409 });
      let payment;
      if (settlementOption === 'Wallet') {
        payment = await postWalletTransaction({ studentId: request.student, direction: 'debit', kind: 'payment', amountMinor: request.totalCostMinor,
          related: { type: 'payment', sourceModel: 'ExtraHoursRequest', sourceId: request._id, requestType: 'extra_credit_hours',
            label: 'Extra hours payment for ' + request.totalCreditHours + ' credits', reference: 'EXTRA-' + request._id },
        }, session);
      }
      request.status = settlementOption === 'Wallet' ? 'Paid' : 'Deferred';
      request.settlementOption = settlementOption;
      await request.save({ session });
      return { request, payment };
    });
    if (result.payment?.created) {
      try { await notifyWalletTransaction(result.request.student, result.payment.transaction); }
      catch (error) { console.error('Unable to notify student about the completed payment:', error.message); }
    }
    return res.json({ message: 'Request successfully settled via ' + settlementOption + '.', request: result.request });
  } catch (error) {
    if (error.status || error instanceof WalletError) return res.status(error.status ?? 400).json({ error: error.message });
    if (error.code === 11000) return res.status(409).json({ error: 'The wallet changed. Please retry settlement.' });
    console.error('Settlement failed:', error);
    return res.status(500).json({ error: 'Unable to process payment.' });
  }
});

// Req 96: View status and decision history (accessible by Student, Advisor, Coordinator)
router.get('/:id/history', requireAuth, async (req, res) => {
  try {
    const request = await ExtraHoursRequest.findById(req.params.id)
      .populate('student', 'fullName email')
      .populate('advisor', 'fullName email')
      .populate('courses.course', 'code name');

    if (!request) return res.status(404).json({ error: 'Request not found.' });

    // Authorization: Only the student it belongs to, their advisor, or a coordinator can view it
    const isStudent = String(req.authenticatedUserId) === String(request.student._id);
    const isAdvisor = String(req.authenticatedUserId) === String(request.advisor._id);
    const isCoordinator = req.authenticatedUserRole === 'coordinator';

    if (!isStudent && !isAdvisor && !isCoordinator) {
      return res.status(403).json({ error: 'You do not have permission to view this request.' });
    }

    // Build the history timeline based on the document's timestamps and status
    const history = [
      { action: 'Created by Advisor', date: request.createdAt, note: '' },
    ];
    if (request.coordinatorDecisionAt) {
      history.push({ 
        action: request.status === 'Rejected' ? 'Rejected by Coordinator' : 'Approved by Coordinator', 
        date: request.coordinatorDecisionAt, 
        note: request.coordinatorNote 
      });
    }
    if (request.settlementOption) {
      history.push({ 
        action: request.settlementOption === 'Wallet' ? 'Paid via Wallet' : 'Added to Installment', 
        date: request.updatedAt, 
        note: `Reference: ${request.paymentReference || 'N/A'}` 
      });
    }

    return res.json({ request, history });
  } catch (error) {
    return res.status(500).json({ error: 'Unable to load history.' });
  }
});

// Req 97: Advisor withdraws a pending request
router.patch('/:id/withdraw', ...staffAccess, async (req, res) => {
  try {
    const request = await ExtraHoursRequest.findOneAndUpdate({ _id: req.params.id, advisor: req.authenticatedUserId, status: 'Pending' },
      { $set: { status: 'Withdrawn' } }, { new: true, runValidators: true });
    if (!request) return res.status(409).json({ error: 'Only your own pending request can be withdrawn.' });

    return res.json({ message: 'Request withdrawn successfully.', request });
  } catch (error) {
    return res.status(500).json({ error: 'Unable to withdraw request.' });
  }
});

export default router;
