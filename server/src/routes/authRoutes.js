import { Router } from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';

const router = Router();
const studentRoles = new Set(['normal_student', 'advising_student']);
const invalidCredentials = { error: 'Invalid email or password.' };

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