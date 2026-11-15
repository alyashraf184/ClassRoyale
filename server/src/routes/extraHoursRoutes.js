import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createExtraHoursRequest } from '../services/extraHoursService.js/index.js';
import ExtraHoursRequest from '../models/ExtraHoursRequest.js/index.js';

const router = Router();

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

    const request = await ExtraHoursRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ error: 'Request not found.' });
    if (request.status !== 'Pending') return res.status(400).json({ error: 'Only Pending requests can be reviewed.' });

    request.status = decision === 'Approved' ? 'Awaiting Payment Choice' : 'Rejected';
    request.coordinatorNote = note;
    request.coordinatorDecisionAt = new Date();
    
    await request.save();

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

    const request = await ExtraHoursRequest.findOne({ _id: req.params.id, student: req.authenticatedUserId });
    if (!request) return res.status(404).json({ error: 'Request not found.' });
    if (request.status !== 'Awaiting Payment Choice') {
      return res.status(400).json({ error: 'This request is not awaiting payment.' });
    }

    if (settlementOption === 'Wallet') {
      // Call the existing wallet service (Req 89) to deduct funds
      const { postWalletTransaction } = await import('../services/walletService.js');
      
      try {
        await postWalletTransaction({
          studentId: req.authenticatedUserId,
          direction: 'debit',
          kind: 'payment',
          amountMinor: request.totalCostMinor,
          related: {
            type: 'payment',
            sourceModel: 'ExtraHoursRequest',
            sourceId: request._id,
            requestType: 'extra_credit_hours',
            label: `Extra hours payment for ${request.totalCreditHours} credits`,
            reference: `EXTRA-${request._id}`
          }
        });
      } catch (walletError) {
         return res.status(400).json({ error: walletError.message || 'Wallet payment failed.' });
      }
      
      request.status = 'Paid';
      request.settlementOption = 'Wallet';
    } else {
      // Installment logic
      request.status = 'Deferred';
      request.settlementOption = 'Installment';
    }

    await request.save();
    return res.json({ message: `Request successfully settled via ${settlementOption}.`, request });
  } catch (error) {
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
    const isStudent = req.authenticatedUserId === String(request.student._id);
    const isAdvisor = req.authenticatedUserId === String(request.advisor._id);
    const isCoordinator = req.authenticatedRole === 'coordinator';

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
router.patch('/:id/withdraw', requireAuth, requireRole('advisor'), async (req, res) => {
  try {
    const request = await ExtraHoursRequest.findOne({ _id: req.params.id, advisor: req.authenticatedUserId });
    
    if (!request) return res.status(404).json({ error: 'Request not found or you are not the owner.' });
    if (request.status !== 'Pending') {
      return res.status(400).json({ error: 'Only Pending requests can be withdrawn. Approved or paid requests must use the refund/cancel flow.' });
    }

    request.status = 'Withdrawn';
    await request.save();

    return res.json({ message: 'Request withdrawn successfully.', request });
  } catch (error) {
    return res.status(500).json({ error: 'Unable to withdraw request.' });
  }
});

export default router;