import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

const handler = (_req, res) =>
  res.status(429).json({ message: 'Too many requests, please slow down and try again shortly.' });

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
});

export const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // Limit per authenticated user (requireAuth runs first), falling back to IP.
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
  handler,
});

export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
});
