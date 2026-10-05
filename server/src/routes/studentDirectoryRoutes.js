import { Router } from 'express';
import User from '../models/User.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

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

      if (
        typeof workflowStatus === 'string' &&
        workflowStatus.trim()
      ) {
        query['studentProfile.scheduleStatus'] =
          workflowStatus.trim();
      }

      if (
        typeof blockingStep === 'string' &&
        blockingStep.trim()
      ) {
        query['studentProfile.blockingStep'] =
          blockingStep.trim();
      }

      if (typeof advisor === 'string' && advisor.trim()) {
        query['studentProfile.assignedAdvisor'] = advisor.trim();
      }

      if (accountStatus === 'active') {
        query.isActive = true;
      }

      if (accountStatus === 'inactive') {
        query.isActive = false;
      }

      const students = await User.find(query)
        .select(
          'fullName email role isActive studentProfile createdAt updatedAt'
        )
        .populate({
          path: 'studentProfile.assignedAdvisor',
          select: 'fullName email',
        })
        .sort({ fullName: 1 });

      const result = students.map((student) => {
        const profile = student.studentProfile ?? {};

        return {
          id: student._id,
          fullName: student.fullName,
          email: student.email,
          studentId: profile.studentId ?? null,
          studentType: profile.studentType ?? null,
          major: profile.major ?? null,
          currentSemester: profile.currentSemester ?? null,
          academicStanding: profile.academicStanding ?? null,
          assignedAdvisor: profile.assignedAdvisor
            ? {
                id: profile.assignedAdvisor._id,
                fullName: profile.assignedAdvisor.fullName,
                email: profile.assignedAdvisor.email,
              }
            : null,
          workflowStatus: profile.scheduleStatus ?? null,
          blockingStep: profile.blockingStep ?? null,
          isActive: student.isActive,
          lastUpdated: student.updatedAt,
        };
      });

      return response.json({
        count: result.length,
        students: result,
      });
    } catch (error) {
      return response.status(500).json({
        error: 'Unable to load student directory.',
      });
    }
  }
);

router.get(
  '/:id',
  requireAuth,
  requireRole('coordinator', 'administrator'),
  async (request, response) => {
    try {
      const student = await User.findOne({
        _id: request.params.id,
        role: { $in: STUDENT_ROLES },
      })
        .select(
          'fullName email role isActive studentProfile createdAt updatedAt'
        )
        .populate({
          path: 'studentProfile.assignedAdvisor',
          select: 'fullName email',
        });

      if (!student) {
        return response.status(404).json({
          error: 'Student not found.',
        });
      }

      const profile = student.studentProfile ?? {};

      return response.json({
        student: {
          id: student._id,
          fullName: student.fullName,
          email: student.email,
          studentId: profile.studentId ?? null,
          studentType: profile.studentType ?? null,
          major: profile.major ?? null,
          currentSemester: profile.currentSemester ?? null,
          academicStanding: profile.academicStanding ?? null,
          assignedAdvisor: profile.assignedAdvisor
            ? {
                id: profile.assignedAdvisor._id,
                fullName: profile.assignedAdvisor.fullName,
                email: profile.assignedAdvisor.email,
              }
            : null,
          workflowStatus: profile.scheduleStatus ?? null,
          blockingStep: profile.blockingStep ?? null,
          isActive: student.isActive,
          createdAt: student.createdAt,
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

export default router;