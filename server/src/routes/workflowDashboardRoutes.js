import { Router } from 'express';
import User from '../models/User.js';
import SwapRequest from '../models/SwapRequest.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import AdvisingRequest, { ADVISING_REQUEST_TYPES } from '../models/AdvisingRequest.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getWorkflowStateMap } from '../services/workflowStatus.js';
import { sendError } from '../utils/userFacingError.js';

const router = Router();

function titleCase(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

router.get('/', requireAuth, requireRole('coordinator'), async (_request, response) => {
  try {
    const students = await User.find({ role: { $in: ['normal_student', 'advising_student'] } })
      .select('fullName email role isActive studentProfile.studentId studentProfile.studentType studentProfile.assignedAdvisor studentProfile.processedSchedule.processedAt studentProfile.scheduleStatus studentProfile.standardScheduleGroup updatedAt')
      .populate({ path: 'studentProfile.assignedAdvisor', select: 'fullName email isActive' })
      .sort({ fullName: 1, _id: 1 })
      .lean();
    const studentIds = students.map((student) => student._id);
    const [workflowStates, swaps, drafts, advisingRequests] = await Promise.all([
      getWorkflowStateMap(students),
      SwapRequest.find({ student: { $in: studentIds } })
        .select('student term status requestedAt resolvedAt updatedAt')
        .populate('term', 'name season year')
        .sort({ updatedAt: -1, _id: -1 })
        .lean(),
      ScheduleDraft.find({ student: { $in: studentIds }, finalizedAt: null })
        .select('student term readyForStudentReviewAt updatedAt')
        .populate('term', 'name season year')
        .sort({ updatedAt: -1, _id: -1 })
        .lean(),
      AdvisingRequest.find({ student: { $in: studentIds } })
        .select('student type status sourceModel sourceId createdAt updatedAt')
        .sort({ updatedAt: -1, _id: -1 })
        .lean(),
    ]);

    const swapsByStudent = new Map();
    for (const swap of swaps) {
      const key = String(swap.student);
      if (!swapsByStudent.has(key)) swapsByStudent.set(key, []);
      swapsByStudent.get(key).push(swap);
    }
    const draftsByStudent = new Map();
    for (const draft of drafts) {
      const key = String(draft.student);
      if (!draftsByStudent.has(key)) draftsByStudent.set(key, []);
      draftsByStudent.get(key).push(draft);
    }
    const requestsByStudent = new Map();
    for (const request of advisingRequests) {
      const key = String(request.student);
      if (!requestsByStudent.has(key)) requestsByStudent.set(key, []);
      requestsByStudent.get(key).push(request);
    }

    const result = students.map((student) => {
      const key = String(student._id);
      const state = workflowStates.get(key) ?? { status: null, blockingStep: null, lastUpdated: student.updatedAt };
      const profile = student.studentProfile ?? {};
      const advisor = profile.assignedAdvisor?.isActive
        ? { id: profile.assignedAdvisor._id, fullName: profile.assignedAdvisor.fullName, email: profile.assignedAdvisor.email }
        : null;
      const requests = [];

      for (const swap of swapsByStudent.get(key) ?? []) {
        requests.push({
          type: 'Group swap',
          status: titleCase(swap.status),
          awaitingAction: swap.status === 'Open',
          term: swap.term,
          updatedAt: swap.updatedAt,
        });
      }
      for (const draft of draftsByStudent.get(key) ?? []) {
        requests.push({
          type: 'Schedule workflow',
          status: state.status ?? 'Draft',
          awaitingAction: Boolean(state.blockingStep),
          term: draft.term,
          updatedAt: draft.updatedAt,
        });
      }
      for (const request of requestsByStudent.get(key) ?? []) {
        requests.push({
          type: ADVISING_REQUEST_TYPES[request.type] ?? request.type,
          status: titleCase(request.status),
          awaitingAction: request.status === 'pending',
          term: null,
          updatedAt: request.updatedAt,
        });
      }
      if (!requests.length) {
        requests.push({
          type: student.role === 'normal_student' ? 'Standard schedule' : 'Schedule workflow',
          status: state.status ?? 'Not Started',
          awaitingAction: Boolean(state.blockingStep),
          term: null,
          updatedAt: state.lastUpdated,
        });
      }

      return {
        id: student._id,
        fullName: student.fullName,
        email: student.email,
        studentId: profile.studentId ?? null,
        studentType: profile.studentType ?? (student.role === 'normal_student' ? 'Normal Student' : 'Advising Student'),
        role: student.role,
        advisor,
        workflowStatus: state.status,
        blockingStep: state.blockingStep,
        lastUpdated: state.lastUpdated,
        requests,
      };
    });

    return response.json({ count: result.length, students: result });
  } catch (error) {
    console.error('Unable to load workflow dashboard:', error.message);
    return sendError(response, error, 'loading the pending-work dashboard', 500);
  }
});

export default router;
