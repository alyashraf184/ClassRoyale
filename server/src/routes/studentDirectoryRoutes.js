import { Router } from 'express';
import User from '../models/User.js';
import mongoose from 'mongoose';
import AdvisorMembership from '../models/AdvisorMembership.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getWorkflowStateMap } from '../services/workflowStatus.js';
import { blockingStepsForRole, STUDENT_WORKFLOW_STATUSES } from '../utils/workflowStatus.js';
import { STUDENT_MAJORS } from '../utils/majors.js';
import { notifyAdvisor } from '../services/advisorNotificationService.js';
import { ADVISING_REASONS } from '../models/advisingReasons.js';
import { buildAdvisingStudentOverview } from '../services/advisingStudentOverview.js';
import { sendError } from '../utils/userFacingError.js';

const router = Router();

const STUDENT_ROLES = ['normal_student', 'advising_student'];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

router.get(
  '/',
  requireAuth,
  requireRole('coordinator', 'administrator'),
  async (request, response) => {
    try {
      const {
        search,
        studentType,
        advisor,
        major,
        semester,
        academicStanding,
        workflowStatus,
        blockingStep,
        accountStatus,
      } = request.query;

      const query = {
        role: { $in: STUDENT_ROLES },
      };

      if (typeof search === 'string' && search.trim()) {
        const searchRegex = new RegExp(
          escapeRegex(search.trim()),
          'i'
        );

        query.$or = [
          { fullName: searchRegex },
          { email: searchRegex },
          { 'studentProfile.studentId': searchRegex },
        ];
      }

      if (typeof studentType === 'string' && studentType.trim()) {
        query['studentProfile.studentType'] = studentType.trim();
      }

      if (typeof major === 'string' && major.trim()) {
        query['studentProfile.major'] = major.trim();
      }

      if (typeof semester === 'string' && semester.trim()) {
        query['studentProfile.currentSemester'] = semester.trim();
      }

      if (
        typeof academicStanding === 'string' &&
        academicStanding.trim()
      ) {
        query['studentProfile.academicStanding'] =
          academicStanding.trim();
      }

      const requestedWorkflowStatus = typeof workflowStatus === 'string'
        ? workflowStatus.trim()
        : '';
      if (requestedWorkflowStatus && !STUDENT_WORKFLOW_STATUSES.includes(requestedWorkflowStatus)) {
        return response.status(400).json({ error: 'Select a valid workflow status.' });
      }

      if (typeof advisor === 'string' && advisor.trim()) {
        if (!mongoose.isValidObjectId(advisor.trim())) {
          return response.status(400).json({ error: 'Select a valid advisor.' });
        }
        query.role = 'advising_student';
        query['studentProfile.assignedAdvisor'] = new mongoose.Types.ObjectId(advisor.trim());
      }

      if (accountStatus === 'active') {
        query.isActive = true;
      }

      if (accountStatus === 'inactive') {
        query.isActive = false;
      }

      const students = await User.find(query)
        .select(
          'fullName email role isActive studentProfile.studentId studentProfile.studentType studentProfile.major studentProfile.currentSemester studentProfile.academicStanding studentProfile.assignedAdvisor studentProfile.scheduleStatus studentProfile.standardScheduleGroup studentProfile.processedSchedule.processedAt advisorAssignmentVersion createdAt updatedAt'
        )
        .populate({
          path: 'studentProfile.assignedAdvisor',
          select: 'fullName email isActive',
        })
        .sort({ fullName: 1 })
        .lean();
      const workflowStates = await getWorkflowStateMap(students);

      const result = students.map((student) => {
        const profile = student.studentProfile ?? {};

        return {
          id: student._id,
          role: student.role,
          fullName: student.fullName,
          email: student.email,
          studentId: profile.studentId ?? null,
          studentType: profile.studentType ?? (student.role === 'normal_student' ? 'Normal Student' : 'Advising Student'),
          major: profile.major ?? null,
          currentSemester: profile.currentSemester ?? null,
          academicStanding: profile.academicStanding ?? null,
          assignedAdvisor: student.role === 'advising_student' && profile.assignedAdvisor?.isActive
            ? {
                id: profile.assignedAdvisor._id,
                fullName: profile.assignedAdvisor.fullName,
                email: profile.assignedAdvisor.email,
              }
            : null,
          workflowStatus: workflowStates.get(String(student._id))?.status ?? null,
          blockingStep: workflowStates.get(String(student._id))?.blockingStep ?? null,
          isActive: student.isActive,
          lastUpdated: workflowStates.get(String(student._id))?.lastUpdated ?? student.updatedAt,
        };
      });

      const requestedBlockingStep = typeof blockingStep === 'string' ? blockingStep.trim() : '';
      const filteredStudents = result.filter((student) => (
        (!requestedWorkflowStatus || student.workflowStatus === requestedWorkflowStatus)
        && (!requestedBlockingStep || student.blockingStep === requestedBlockingStep)
      ));

      return response.json({
        count: filteredStudents.length,
        students: filteredStudents,
      });
    } catch (error) {
      console.error('Unable to load student directory:', error.message);
      return response.status(500).json({
        error: 'Unable to load student directory.',
      });
    }
  }
);

router.get(
  '/filter-options',
  requireAuth,
  requireRole('coordinator', 'administrator'),
  async (_request, response) => {
    try {
      const [advisors, academicStandings] = await Promise.all([
        User.find({ role: 'advisor', isActive: true }).select('fullName').sort({ fullName: 1, _id: 1 }).lean(),
        User.distinct('studentProfile.academicStanding', { role: { $in: STUDENT_ROLES } }),
      ]);

      const options = (values) => values
        .filter((value) => typeof value === 'string' && value.trim())
        .map((value) => value.trim())
        .filter((value, index, items) => items.indexOf(value) === index)
        .sort((left, right) => left.localeCompare(right));

      return response.json({
        studentTypes: ['Normal Student', 'Advising Student'],
        advisors: advisors.map(({ _id, fullName }) => ({ id: _id, fullName })),
        majors: STUDENT_MAJORS,
        semesters: Array.from({ length: 10 }, (_, index) => `Semester ${index + 1}`),
        academicStandings: options(academicStandings),
        workflowStatuses: STUDENT_WORKFLOW_STATUSES,
        blockingSteps: [
          ...new Set([
            ...blockingStepsForRole('normal_student'),
            ...blockingStepsForRole('advising_student'),
          ]),
        ].sort((left, right) => left.localeCompare(right)),
        accountStatuses: [
          { value: 'active', label: 'Active' },
          { value: 'inactive', label: 'Inactive' },
        ],
      });
    } catch (error) {
      console.error('Unable to load student directory filter options:', error.message);
      return sendError(response, error, 'loading student directory filter options', 500);
    }
  },
);

router.get(
  '/:id',
  requireAuth,
  requireRole('coordinator', 'administrator'),
  async (request, response) => {
    if (!mongoose.isValidObjectId(request.params.id)) {
      return response.status(400).json({ error: 'Invalid student ID.' });
    }
    try {
      const student = await User.findOne({
        _id: request.params.id,
        role: { $in: STUDENT_ROLES },
      })
        .select(
          'fullName email role isActive studentProfile advisorAssignmentVersion createdAt updatedAt'
        )
        .populate({
          path: 'studentProfile.assignedAdvisor',
          select: 'fullName email isActive',
        });

      if (!student) {
        return response.status(404).json({
          error: 'Student not found.',
        });
      }

      const profile = student.studentProfile ?? {};
      const workflowStates = await getWorkflowStateMap([student]);
      const overview = student.role === 'advising_student'
        ? await buildAdvisingStudentOverview(student._id)
        : null;
      if (student.role === 'advising_student' && !overview) {
        return response.status(404).json({ error: 'Advising student not found.' });
      }

      return response.json({
        student: {
          id: student._id,
          fullName: student.fullName,
          email: student.email,
          studentId: profile.studentId ?? null,
          studentType: profile.studentType ?? (student.role === 'normal_student' ? 'Normal Student' : 'Advising Student'),
          major: profile.major ?? null,
          currentSemester: profile.currentSemester ?? null,
          academicStanding: profile.academicStanding ?? null,
          advisingReasons: student.role === 'advising_student' && profile.advisingReasons != null
            ? profile.advisingReasons.map((value) => ({ value, label: ADVISING_REASONS[value] ?? value }))
            : null,
          ...(overview ?? {}),
          assignedAdvisor: student.role === 'advising_student' && profile.assignedAdvisor?.isActive
            ? {
                id: profile.assignedAdvisor._id,
                fullName: profile.assignedAdvisor.fullName,
                email: profile.assignedAdvisor.email,
              }
            : null,
          workflowStatus: workflowStates.get(String(student._id))?.status ?? null,
          blockingStep: workflowStates.get(String(student._id))?.blockingStep ?? null,
          isActive: student.isActive,
          createdAt: student.createdAt,
          role: student.role,
          advisorAssignmentVersion: student.advisorAssignmentVersion ?? 0,
          lastUpdated: workflowStates.get(String(student._id))?.lastUpdated ?? student.updatedAt,
        },
      });
    } catch (error) {
      console.error('Unable to load student details:', error.message);
      return sendError(response, error, 'loading student details', 500);
    }
  }
);

router.get('/:id/advisor-history', requireAuth, requireRole('coordinator'), async (request, response) => {
  if (!mongoose.isValidObjectId(request.params.id)) return response.status(404).json({ error: 'Advising student not found.' });
  const student = await User.findOne({ _id: request.params.id, role: 'advising_student' })
    .select('advisorAssignmentHistory').lean();
  if (!student) return response.status(404).json({ error: 'Advising student not found.' });
  return response.json({ history: [...(student.advisorAssignmentHistory ?? [])].reverse() });
});

router.patch('/:id/advisor', requireAuth, requireRole('coordinator'), async (request, response) => {
  const { advisorId, expectedAdvisorId, expectedAssignmentVersion } = request.body ?? {};
  if (!mongoose.isValidObjectId(request.params.id)) return response.status(404).json({ error: 'Advising student not found.' });
  if (typeof advisorId !== 'string' || !mongoose.isValidObjectId(advisorId)) {
    return response.status(400).json({ error: 'Select a valid advisor.' });
  }
  if (!(expectedAdvisorId === null || (typeof expectedAdvisorId === 'string' && mongoose.isValidObjectId(expectedAdvisorId)))
    || !Number.isSafeInteger(expectedAssignmentVersion) || expectedAssignmentVersion < 0) {
    return response.status(400).json({ error: 'Reload the student details before assigning an advisor.' });
  }
  const student = await User.findOne({ _id: request.params.id, role: 'advising_student' })
    .select('fullName studentProfile.assignedAdvisor advisorAssignmentVersion').lean();
  if (!student) return response.status(404).json({ error: 'Advising student not found.' });
  const previousId = student.studentProfile?.assignedAdvisor ?? null;
  if (String(previousId ?? '') !== String(expectedAdvisorId ?? '') || (student.advisorAssignmentVersion ?? 0) !== expectedAssignmentVersion) {
    return response.status(409).json({ error: 'The advisor assignment has changed. Reload the student details and try again.' });
  }
  const advisor = await User.findOne({ _id: advisorId, role: 'advisor', isActive: true }).select('fullName email').lean();
  const membership = advisor && await AdvisorMembership.exists({ advisor: advisor._id, status: 'active' });
  if (!membership) return response.status(409).json({ error: 'Select an active advisor who is currently in the advising system.' });
  const assignedAdvisor = { id: advisor._id, fullName: advisor.fullName, email: advisor.email };
  if (String(previousId) === String(advisor._id)) {
    return response.json({ changed: false, message: 'This advisor is already assigned to the student.', assignedAdvisor, advisorAssignmentVersion: expectedAssignmentVersion });
  }
  const [previousAdvisor, coordinator] = await Promise.all([
    previousId ? User.findById(previousId).select('fullName email').lean() : null,
    User.findById(request.authenticatedUserId).select('fullName email role').lean(),
  ]);
  const performedAt = new Date();
  const historyEntry = {
    previousAdvisor: { id: previousId, fullName: previousAdvisor?.fullName ?? null, email: previousAdvisor?.email ?? null },
    assignedAdvisor,
    performedBy: { id: request.authenticatedUserId, fullName: coordinator.fullName, email: coordinator.email, role: coordinator.role },
    performedAt,
  };
  const versionFilter = expectedAssignmentVersion === 0
    ? { $or: [{ advisorAssignmentVersion: 0 }, { advisorAssignmentVersion: { $exists: false } }] }
    : { advisorAssignmentVersion: expectedAssignmentVersion };
  // Current responsibility and its history change in one atomic document update.
  // Only this nested field changes; schedules, requests and plan authorship stay intact.
  const updated = await User.findOneAndUpdate(
    { _id: student._id, role: 'advising_student', 'studentProfile.assignedAdvisor': previousId, ...versionFilter },
    {
      $set: { 'studentProfile.assignedAdvisor': advisor._id },
      $push: { advisorAssignmentHistory: historyEntry },
      $inc: { advisorAssignmentVersion: 1 },
    },
    { new: true, runValidators: true },
  ).select('advisorAssignmentVersion updatedAt');
  if (!updated) return response.status(409).json({ error: 'The advisor assignment has changed. Reload the student details and try again.' });
  await notifyAdvisor({
    advisorId: advisor._id,
    title: 'Advising student assigned',
    message: `${student.fullName ?? 'An advising student'} has been assigned to you.`,
    eventKey: `advisor-assignment:${student._id}:${updated.advisorAssignmentVersion}`,
  });
  return response.json({
    changed: true, message: previousId ? 'Advisor reassigned successfully.' : 'Advisor assigned successfully.',
    assignedAdvisor, advisorAssignmentVersion: updated.advisorAssignmentVersion, lastUpdated: updated.updatedAt,
  });
});

router.patch(
  '/:id/status',
  requireAuth,
  requireRole('administrator'),
  async (request, response) => {
    try {
      const { isActive } = request.body ?? {};

      if (typeof isActive !== 'boolean') {
        return response.status(400).json({
          error: 'isActive must be true or false.',
        });
      }

      const student = await User.findOneAndUpdate(
        {
          _id: request.params.id,
          role: { $in: STUDENT_ROLES },
        },
        {
          $set: { isActive },
        },
        {
          new: true,
          runValidators: true,
        }
      ).select(
        'fullName email role isActive studentProfile createdAt updatedAt'
      );

      if (!student) {
        return response.status(404).json({
          error: 'Student not found.',
        });
      }

      return response.json({
        message: isActive
          ? 'Student account activated successfully.'
          : 'Student account deactivated successfully.',
        student: {
          id: student._id,
          fullName: student.fullName,
          email: student.email,
          isActive: student.isActive,
          lastUpdated: student.updatedAt,
        },
      });
    } catch (error) {
      return response.status(400).json({
        error: 'Invalid student ID.',
      });
    }
  }
);

router.use((error, _request, response, _next) => {
  console.error('Student directory request failed:', error.message);
  return sendError(response, error, 'completing the student directory request', 500);
});

export default router;
