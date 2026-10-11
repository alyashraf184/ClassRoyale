import { Router } from 'express';
import { USER_ROLES } from '../models/User.js';
import User from '../models/User.js';
import { getWorkflowStateMap } from '../services/workflowStatus.js';

const router = Router();
const studentRoles = new Set(['normal_student', 'advising_student']);

router.get('/me', async (request, response) => {
  if (!request.session.userId) {
    return response.status(401).json({ error: 'Authentication required.' });
  }

  const user = await User.findOne({
    _id: request.session.userId,
    isActive: true,
    role: { $in: USER_ROLES },
  });

  if (user?.role === 'advising_student') {
    await user.populate({
      path: 'studentProfile.assignedAdvisor',
      select: 'fullName email role isActive',
    });
  }

  if (!user) {
    request.session.destroy(() => {});
    return response.status(401).json({ error: 'Authentication required.' });
  }

  const profile = {
    fullName: user.fullName,
    email: user.email,
    role: user.role,
  };

  if (studentRoles.has(user.role)) {
    const studentProfile = user.studentProfile ?? {};
    const workflowStates = await getWorkflowStateMap([user]);
    profile.studentId = studentProfile.studentId ?? null;
    profile.studentType = studentProfile.studentType ?? null;
    profile.major = studentProfile.major ?? null;
    profile.currentSemester = studentProfile.currentSemester ?? null;
    profile.academicStanding = studentProfile.academicStanding ?? null;
    if (user.role === 'advising_student') {
      profile.assignedAdvisor = studentProfile.assignedAdvisor?.isActive
        ? {
            fullName: studentProfile.assignedAdvisor.fullName,
            email: studentProfile.assignedAdvisor.email,
          }
        : null;
    }
    profile.scheduleStatus = workflowStates.get(String(user._id))?.status ?? null;
  }

  return response.json({ profile });
});

export default router;