import { Router } from 'express';
import User from '../models/User.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

// Requirement 50 permits any active advising-system Advisor to browse ALL
// advising students. Assignment constrains some later actions, not this list.
router.get('/', requireAuth, requireRole('advisor'), async (_request, response) => {
  const students = await User.find({ role: 'advising_student' })
    .select('fullName email studentProfile.studentId studentProfile.major studentProfile.currentSemester studentProfile.assignedAdvisor studentProfile.scheduleStatus studentProfile.blockingStep updatedAt')
    .populate({ path: 'studentProfile.assignedAdvisor', select: 'fullName email' })
    .sort({ fullName: 1, _id: 1 }).lean();

  const result = students.map((student) => {
    const profile = student.studentProfile ?? {};
    return {
      id: student._id,
      fullName: student.fullName,
      email: student.email,
      studentId: profile.studentId ?? null,
      major: profile.major ?? null,
      currentSemester: profile.currentSemester ?? null,
      assignedAdvisor: profile.assignedAdvisor ? {
        id: profile.assignedAdvisor._id,
        fullName: profile.assignedAdvisor.fullName,
        email: profile.assignedAdvisor.email,
      } : null,
      workflowStatus: profile.scheduleStatus ?? null,
      blockingStep: profile.blockingStep ?? null,
      lastUpdated: student.updatedAt ?? null,
    };
  });
  return response.json({ count: result.length, students: result });
});

router.use((error, _request, response, _next) => {
  console.error('Advising student directory failed:', error.message);
  return response.status(500).json({ error: 'Unable to load advising students. Please try again.' });
});

export default router;
