
import { Router } from 'express';
import mongoose from 'mongoose';
import User from '../models/User.js';
import ScheduleActivityHistory from '../models/ScheduleActivityHistory.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth, requireRole('coordinator', 'administrator'));

// Global history of all advising students.
router.get('/', async (_req, res) => {
  try {
    const history = await ScheduleActivityHistory.find()
      .sort({ createdAt: -1 })
      .lean();

    res.json({ history });
  } catch {
    res.status(500).json({ error: 'Unable to load schedule activity history.' });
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
  } catch {
    res.status(500).json({ error: 'Unable to load student schedule history.' });
  }
});

export default router;
