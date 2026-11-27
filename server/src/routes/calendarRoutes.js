import { Router } from 'express';
import crypto from 'node:crypto';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { sendError } from '../utils/userFacingError.js';
import { calendarConnectionStatus, connectGoogleCalendar, disconnectGoogleCalendar, googleAuthorizationUrl, syncGoogleCalendar } from '../services/googleCalendarService.js';

const router = Router();
const studentRole = requireRole('normal_student', 'advising_student');

router.get('/google/connect', requireAuth, studentRole, (req, res) => {
  const state = crypto.randomBytes(24).toString('hex');
  req.session.googleCalendarState = state;
  return res.redirect(googleAuthorizationUrl(state));
});

router.get('/google/callback', requireAuth, async (req, res) => {
  const configuredOrigin = process.env.CLIENT_ORIGIN ?? 'http://localhost:5173';
  try {
    if (!req.query.code || !req.query.state || req.query.state !== req.session.googleCalendarState) throw new Error('Invalid Google Calendar authorization state.');
    delete req.session.googleCalendarState;
    await connectGoogleCalendar(req.session.userId, String(req.query.code));
    return res.redirect(`${configuredOrigin}/?calendar=connected`);
  } catch (error) {
    return res.redirect(`${configuredOrigin}/?calendar=error&message=${encodeURIComponent(error.message)}`);
  }
});

router.get('/status', requireAuth, studentRole, async (req, res) => res.json(await calendarConnectionStatus(req.session.userId)));
router.post('/sync', requireAuth, studentRole, async (req, res) => {
  try { return res.json({ status: await syncGoogleCalendar(req.session.userId) }); }
  catch (error) { return sendError(res, error, 'syncing your Google Calendar', 400); }
});
router.delete('/', requireAuth, studentRole, async (req, res) => {
  try { await disconnectGoogleCalendar(req.session.userId); return res.json({ message: 'Google Calendar disconnected.' }); }
  catch (error) { return sendError(res, error, 'disconnecting your Google Calendar', 400); }
});
export default router;
