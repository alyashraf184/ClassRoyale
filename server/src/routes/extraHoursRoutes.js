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
import Term from '../models/Term.js';

const router = Router();
const staffAccess = [requireAuth, requireRole('advisor', 'coordinator')];

// Req 84: Advisor loads student options
router.get('/staff/options', requireAuth, requireRole('advisor'), async (_req, res) => {
  const students = await User.find({ role: 'advising_student' })
    .select('fullName studentProfile.studentId').sort({ fullName: 1 }).lean();
  return res.json({ students: students.map((s) => ({ id: s._id, fullName: s.fullName, studentId: s.studentProfile?.studentId })) });
});

// Req 84: Advisor loads draft courses
router.get('/staff/options/:student', requireAuth, requireRole('advisor'), async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.student)) return res.status(400).json({ error: 'Invalid student ID.' });
  
  const draft = await ScheduleDraft.findOne({ student: req.params.student, finalizedAt: null })
    .sort({ updatedAt: -1, _id: -1 }).populate('term', 'name').lean();

  let termId;
  let termName;
  let coursesList = [];

  if (!draft?.term) {
    const fallbackTerm = await Term.findOne({ name: 'Winter 2026' }).lean();
    termId = fallbackTerm?._id || new mongoose.Types.ObjectId();
    termName = fallbackTerm?.name || 'Winter 2026';
    coursesList = []; // Empty list for students with no draft
  } else {
    termId = draft.term._id;
    termName = draft.term.name;
    const offerings = await CourseOffering.find({ term: termId, isPublished: true }).select('course')
      .populate('course', 'code name creditHours').lean();
    const courses = new Map(offerings.filter((o) => o.course).map((o) => [String(o.course._id), o.course]));
    coursesList = [...courses.values()].sort((a, b) => a.code.localeCompare(b.code));
  }
  
  return res.json({ term: { _id: termId, name: termName }, courses: coursesList });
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
    if (error.name === 'CastError') {
      return res.status(400).json({ error: 'Invalid ID format provided.' });
    }
    if (
      error.message.includes('Probation students') ||
      error.message.includes('not found or is inactive') ||
      error.message.includes('No open draft schedule') ||
      error.message.includes('Cannot exceed') ||
      error.message.includes('Select each course once')
    ) {
      return res.status(400).json({ error: error.message });
    }
    return res.status(500).json({ error: 'An unexpected error occurred while creating the request.' });
  }
});

// Req 85, 86, 87: Coordinator views, searches, and filters requests
router.get('/', requireAuth, requireRole('coordinator'), async (req, res) => {
  try {
    const { search, status } = req.query;
    let query = {};
    if (status && status !== 'All') query.status = status;

    let requests = await ExtraHoursRequest.find(query)
      .populate('student', 'fullName email studentProfile.studentId')
      .populate('advisor', 'fullName email')
      .populate('courses.course', 'code name')
      .sort({ createdAt: -1 })
      .lean();

    if (search) {
      const s = search.toLowerCase();
      requests = requests.filter(r => 
        r.student?.studentProfile?.studentId?.toLowerCase().includes(s) ||
        r.student?.fullName?.toLowerCase().includes(s)
      );
    }
    return res.json({ requests });
  } catch (error) {
    return res.status(500).json({ error: 'Unable to load requests.' });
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
    return res.status(500).json({ error: 'Unable to process decision.' });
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
    return res.status(500).json({ error: 'Unable to load your requests.' });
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
    return res.status(500).json({ error: 'Unable to process payment.' });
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
    return res.status(500).json({ error: 'Unable to load history.' });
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
    return res.status(500).json({ error: 'Unable to withdraw request.' });
  }
});

export default router;