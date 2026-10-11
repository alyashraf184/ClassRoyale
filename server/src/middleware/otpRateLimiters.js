import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

export const otpRequestIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many code requests from this network. Please try again later.' },
});

export const otpRequestAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (request) => {
    const email = request.body?.email;
    if (typeof email === 'string' && email.trim()) {
      return `email:${email.trim().toLowerCase()}`;
    }

    return `ip:${ipKeyGenerator(request.ip)}`;
  },
  message: { error: 'Too many code requests for this account. Please try again later.' },
});
