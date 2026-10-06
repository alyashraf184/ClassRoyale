import { Router } from 'express';
import User from '../models/User.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const STUDENT_ROLES = ['normal_student', 'advising_student'];

router.get('/me/processed-schedule', requireAuth, async (req, res) => {
  try {
    if (!STUDENT_ROLES.includes(req.authenticatedUserRole)) {
      return res.status(403).json({ error: 'Only students have a processed schedule.' });
    }

    const student = await User.findById(req.authenticatedUserId)
      .select('fullName email role studentProfile')
      .populate('studentProfile.processedSchedule.term', 'name season year');

    const profile = student?.studentProfile;
    if (!student || !profile?.processedSchedule?.processedAt) {
      return res.status(404).json({ error: 'No processed schedule is available yet.' });
    }

    const schedule = profile.processedSchedule.toObject
      ? profile.processedSchedule.toObject()
      : profile.processedSchedule;

    res.json({
      student: {
        id: student._id,
        fullName: student.fullName,
        email: student.email,
        studentId: profile.studentId || null,
        major: profile.major || null,
        currentSemester: profile.currentSemester || null,
      },
      schedule,
    });
  } catch (error) {
    res.status(500).json({ error: 'Unable to load your processed schedule.' });
  }
});

export default router;
