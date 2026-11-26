
import { Router } from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import ScheduleActivityHistory from '../models/ScheduleActivityHistory.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { sendError } from '../utils/userFacingError.js';

const router = Router();

router.use(requireAuth, requireRole('coordinator', 'administrator'));

// Global history of all advising students.
router.get('/', async (_req, res) => {
  try {
    const history = await ScheduleActivityHistory.find()
      .sort({ createdAt: -1 })
      .lean();

    res.json({ history });
  } catch (error) {
    sendError(res, error, 'loading schedule activity history', 500);
  }
});

// History for one advising student.
router.get('/students/:studentId', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.studentId)) {
      return res.status(400).json({ error: 'Invalid student ID.' });
    }

    const student = await User.findOne({
      _id: req.params.studentId,
      role: 'advising_student',
    }).lean();

    if (!student) {
      return res.status(404).json({ error: 'Advising student not found.' });
    }

    const history = await ScheduleActivityHistory.find({
      student: student._id,
    })
      .sort({ createdAt: -1 })
      .lean();

    res.json({ history });
  } catch (error) {
    sendError(res, error, 'loading student schedule history', 500);
  }
});

export default router;
