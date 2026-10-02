import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';
import PasswordResetChallenge from '../models/PasswordResetChallenge.js';

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function digestOtp(code) {
  const secret = process.env.OTP_SECRET || process.env.SESSION_SECRET;
  if (!secret) throw new Error('OTP_SECRET or SESSION_SECRET must be configured.');

  return createHmac('sha256', secret).update(code).digest('hex');
}

function createTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS || !MAIL_FROM) {
    throw new Error('SMTP settings are incomplete.');
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });
}

function getRecipient(user) {
  if (process.env.NODE_ENV !== 'production' && process.env.OTP_TEST_RECIPIENT) {
    return process.env.OTP_TEST_RECIPIENT;
  }

  return user.email;
}

export async function sendPasswordOtp(user, purpose = 'password_reset') {
  await PasswordResetChallenge.deleteMany({ userId: user._id, purpose });

  const code = String(randomInt(100000, 1000000));
  const challenge = await PasswordResetChallenge.create({
    userId: user._id,
    purpose,
    codeHash: digestOtp(code),
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
  });

  try {
    await createTransporter().sendMail({
      from: process.env.MAIL_FROM,
      to: getRecipient(user),
      subject: purpose === 'password_reset' ? 'Password reset code' : 'Password change code',
      text: `Your one-time password code is ${code}. It expires in 10 minutes and can only be used once. If you did not request this, you can ignore this email.`,
    });
  } catch {
    await PasswordResetChallenge.deleteOne({ _id: challenge._id });
    throw new Error('Password reset email could not be sent. Check the SMTP settings.');
  }
}

export async function verifyAndConsumePasswordOtp(userId, purpose, code) {
  const challenge = await PasswordResetChallenge.findOneAndUpdate(
    {
      userId,
      purpose,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: MAX_OTP_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { new: true },
  );

  if (!challenge) return false;

  const submittedHash = Buffer.from(digestOtp(code), 'hex');
  const storedHash = Buffer.from(challenge.codeHash, 'hex');
  if (!timingSafeEqual(submittedHash, storedHash)) return false;

  const consumed = await PasswordResetChallenge.deleteOne({
    _id: challenge._id,
    attempts: challenge.attempts,
  });

  return consumed.deletedCount === 1;
}

export async function verifyEmailTransport() {
  await createTransporter().verify();
}