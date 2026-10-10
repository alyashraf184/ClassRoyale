import { Router } from 'express';
import User from '../models/User.js';
<<<<<<< HEAD
import mongoose from 'mongoose';
import ScheduleDraft from '../models/ScheduleDraft.js';
import { selectVisibleSchedule } from '../services/scheduleVisibility.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
=======
import { requireAuth } from '../middleware/auth.js';
>>>>>>> origin/main

const router = Router();
const STUDENT_ROLES = ['normal_student', 'advising_student'];

<<<<<<< HEAD
async function currentSchedule(req, res, staff = false) {
  try {
    const id = staff ? req.params.id : req.authenticatedUserId;
    if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Student not found.' });
    const student = await User.findOne({ _id: id, role: { $in: STUDENT_ROLES } })
      .select('fullName email role studentProfile')
      .populate('studentProfile.processedSchedule.term', 'name season year').lean();
    if (!student) return res.status(404).json({ error: 'Student not found.' });
    if (req.authenticatedUserRole === 'advisor' && student.role !== 'advising_student') return res.status(403).json({ error: 'Advisors may view advising students only.' });
    const draft = student.role === 'advising_student' ? await ScheduleDraft.findOne({ student: id, finalizedAt: null })
      .sort({ updatedAt: -1, _id: -1 }).populate('term', 'name season year').lean() : null;
    // Review authorization must still belong to an Advisor or Coordinator.
    if (draft?.readyForStudentReviewBy && !staff) {
      const reviewer = await User.exists({ _id: draft.readyForStudentReviewBy, role: { $in: ['advisor', 'coordinator'] } });
      if (!reviewer) draft.readyForStudentReviewAt = null;
    }
    const schedule = selectVisibleSchedule(student, draft, staff);
    if (!schedule) return res.status(404).json({ error: 'No schedule is available for viewing yet.' });
    const profile = student.studentProfile || {};
    // Explicit projection keeps validation and workflow metadata private.
    return res.json({ student: { id: student._id, fullName: student.fullName, email: student.email, studentId: profile.studentId, major: profile.major, currentSemester: profile.currentSemester },
      schedule: { status: schedule.status, term: schedule.term, groupNumber: schedule.groupNumber, courses: schedule.courses,
        processedAt: schedule.processedAt || null, updatedAt: schedule.updatedAt || null } });
  } catch {
    return res.status(500).json({ error: 'Unable to load the schedule.' });
  }
}

router.get('/me/current', requireAuth, requireRole(...STUDENT_ROLES), (req, res) => currentSchedule(req, res));
router.get('/students/:id/current', requireAuth, requireRole('advisor', 'coordinator', 'administrator'), (req, res) => currentSchedule(req, res, true));

=======
>>>>>>> origin/main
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
