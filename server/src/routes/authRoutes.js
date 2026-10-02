import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import {
  sendPasswordOtp,
  verifyAndConsumePasswordOtp,
} from '../services/passwordResetService.js';

const router = Router();
const studentRoles = new Set(['normal_student', 'advising_student']);
const invalidCredentials = { error: 'Invalid email or password.' };
const invalidOtp = { error: 'The code is invalid or expired. Request a new code and try again.' };
const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many code requests. Please try again later.' },
});
const otpConfirmLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many code attempts. Please try again later.' },
});

function emailMatchesRoleDomain(user) {
  const domain = studentRoles.has(user.role)
    ? '@student.guc.edu.eg'
    : '@guc.edu.eg';

  return user.email.endsWith(domain);
}

function regenerateSession(request) {
  return new Promise((resolve, reject) => {
    request.session.regenerate((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function saveSession(request) {
  return new Promise((resolve, reject) => {
    request.session.save((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

router.post('/login', async (request, response) => {
  const { email, password } = request.body ?? {};

  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return response.status(400).json({ error: 'Email and password are required.' });
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash');
  if (!user || !user.isActive || !emailMatchesRoleDomain(user)) {
    return response.status(401).json(invalidCredentials);
  }

  const passwordIsValid = await bcrypt.compare(password, user.passwordHash);
  if (!passwordIsValid) {
    return response.status(401).json(invalidCredentials);
  }

  await regenerateSession(request);
  request.session.userId = user._id.toString();
  await saveSession(request);

  return response.json({
    user: {
      id: user._id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
    },
  });
});

router.post('/logout', (request, response, next) => {
  request.session.destroy((error) => {
    if (error) return next(error);

    response.clearCookie('batates.sid', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    });

    return response.status(204).end();
  });
});

router.post('/password-reset/request', otpRequestLimiter, async (request, response) => {
  const email = typeof request.body?.email === 'string'
    ? request.body.email.trim().toLowerCase()
    : '';

  if (!email) {
    return response.status(400).json({ error: 'Email is required.' });
  }

  const user = await User.findOne({ email, isActive: true });
  if (!user || !emailMatchesRoleDomain(user)) {
    return response.status(202).json({
      message: 'If an active account exists for that email, a code has been sent.',
    });
  }

  try {
    await sendPasswordOtp(user, 'password_reset');
  } catch (error) {
    console.error(error.message);
    return response.status(503).json({
      error: 'The verification email could not be sent. Check the server mail settings and try again.',
    });
  }

  return response.status(202).json({
    message: 'If an active account exists for that email, a code has been sent.',
  });
});

router.post('/password-reset/confirm', otpConfirmLimiter, async (request, response) => {
  const { email, code, newPassword } = request.body ?? {};
  if (typeof email !== 'string' || typeof code !== 'string' || typeof newPassword !== 'string') {
    return response.status(400).json({ error: 'Email, code, and new password are required.' });
  }
  if (newPassword.length < 8) {
    return response.status(400).json({ error: 'New password must be at least 8 characters.' });
  }

  const user = await User.findOne({
    email: email.trim().toLowerCase(),
    isActive: true,
  });
  if (!user || !emailMatchesRoleDomain(user)) {
    return response.status(400).json(invalidOtp);
  }

  const codeIsValid = await verifyAndConsumePasswordOtp(user._id, 'password_reset', code.trim());
  if (!codeIsValid) {
    return response.status(400).json(invalidOtp);
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  const update = await User.updateOne(
    { _id: user._id, isActive: true },
    { $set: { passwordHash } },
  );
  if (update.matchedCount !== 1) {
    return response.status(400).json(invalidOtp);
  }

  await User.updateOne({ _id: user._id }, { $set: { updatedAt: new Date() } });
  return response.json({ message: 'Password updated. You can now sign in with the new password.' });
});

router.get('/me', async (request, response) => {
  if (!request.session.userId) {
    return response.status(401).json({ error: 'Authentication required.' });
  }

  const user = await User.findOne({ _id: request.session.userId, isActive: true });
  if (!user) {
    request.session.destroy(() => {});
    return response.status(401).json({ error: 'Authentication required.' });
  }

  return response.json({
    user: {
      id: user._id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
    },
  });
});

export default router;