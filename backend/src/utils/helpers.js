import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

// Express 5 forwards rejected promises itself; this keeps controllers explicit and portable.
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function signAccessToken(user) {
  return jwt.sign({ sub: user.id, email: user.email }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
    algorithm: 'HS256',
  });
}

/** Returns the decoded payload or throws. */
export function verifyAccessToken(token) {
  return jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
}

export const publicUser = (u) => (u ? { id: u.id, name: u.name, email: u.email, createdAt: u.createdAt } : null);

/** Collaboration room name for a document. One isolated Yjs room per document. */
export const roomName = (documentId) => `document-${documentId}`;

const ROOM_RE = /^document-([0-9a-f-]{36})$/i;
export const documentIdFromRoom = (name) => ROOM_RE.exec(name)?.[1] ?? null;
