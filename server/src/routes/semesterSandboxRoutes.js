import { Router } from 'express';
import mongoose from 'mongoose';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getSandboxContext, listSandboxStudents } from '../services/semesterSandboxService.js';

const router = Router();
router.use(requireAuth, requireRole('normal_student', 'advising_student', 'advisor', 'coordinator'));
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const actor = (req) => ({ id: req.authenticatedUserId, role: req.authenticatedUserRole });
router.get('/students', requireRole('advisor', 'coordinator'), async (req, res) => res.json({ students: await listSandboxStudents(actor(req)) }));
router.get('/context', async (req, res) => {
  const staff = ['advisor', 'coordinator'].includes(req.authenticatedUserRole);
  if (!staff && req.query.studentId !== undefined) return res.status(403).json({ error: 'Students may open only their own Sandbox.' });
  if ((staff && (typeof req.query.studentId !== 'string' || !mongoose.isValidObjectId(req.query.studentId)))
    || (req.query.termId !== undefined && (typeof req.query.termId !== 'string' || !mongoose.isValidObjectId(req.query.termId)))) {
    return res.status(400).json({ error: 'Choose a valid student and term.' });
  }
  const context = await getSandboxContext(actor(req), staff ? req.query.studentId : req.authenticatedUserId, req.query.termId);
  if (!context || context.notFound) return res.status(404).json({ error: 'Student or available term not found.' });
  return res.json(context);
});
export default router;
