import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { aiLimiter, authLimiter } from '../middleware/rateLimit.js';
import { asyncHandler as h } from '../utils/helpers.js';
import { schemas } from '../utils/validators.js';
import * as auth from '../controllers/auth.controller.js';
import * as workspaces from '../controllers/workspace.controller.js';
import * as documents from '../controllers/document.controller.js';
import * as ai from '../controllers/ai.controller.js';

const uuid = z.string().uuid('Invalid id');
const params = (shape) => validate(z.object(shape).passthrough(), 'params');

// ---------------------------------------------------------------- auth
const authRouter = Router();
authRouter.post('/register', authLimiter, validate(schemas.register), h(auth.register));
authRouter.post('/login', authLimiter, validate(schemas.login), h(auth.login));
authRouter.get('/me', requireAuth, h(auth.me));
authRouter.put('/me', requireAuth, validate(schemas.updateProfile), h(auth.updateMe));
authRouter.put('/password', requireAuth, authLimiter, validate(schemas.changePassword), h(auth.changePassword));

// ---------------------------------------------------------------- workspaces
const wsRouter = Router();
wsRouter.use(requireAuth);
wsRouter.post('/', validate(schemas.createWorkspace), h(workspaces.create));
wsRouter.get('/', h(workspaces.list));
wsRouter.get('/:id', params({ id: uuid }), h(workspaces.get));
wsRouter.put('/:id', params({ id: uuid }), validate(schemas.updateWorkspace), h(workspaces.update));
wsRouter.delete('/:id', params({ id: uuid }), h(workspaces.remove));
wsRouter.post('/:id/members', params({ id: uuid }), validate(schemas.addMember), h(workspaces.addMember));
wsRouter.get('/:id/members', params({ id: uuid }), h(workspaces.listMembers));
wsRouter.put('/:id/members/:memberId', params({ id: uuid, memberId: uuid }), validate(schemas.updateMember), h(workspaces.updateMember));
wsRouter.delete('/:id/members/:memberId', params({ id: uuid, memberId: uuid }), h(workspaces.removeMember));

// ---------------------------------------------------------------- documents
const docRouter = Router();
docRouter.use(requireAuth);
docRouter.get('/dashboard', h(documents.dashboard));
docRouter.post('/', validate(schemas.createDocument), h(documents.create));
docRouter.get('/workspace/:workspaceId', params({ workspaceId: uuid }), h(documents.listByWorkspace));
docRouter.get('/:id', params({ id: uuid }), h(documents.get));
docRouter.put('/:id', params({ id: uuid }), validate(schemas.updateDocument), h(documents.update));
docRouter.delete('/:id', params({ id: uuid }), h(documents.remove));

// ---------------------------------------------------------------- AI agent
const aiRouter = Router();
aiRouter.use(requireAuth);
aiRouter.post('/rewrite', aiLimiter, validate(schemas.aiRewrite), h(ai.rewrite));
aiRouter.get('/proposals/:documentId', params({ documentId: uuid }), h(ai.listProposals));
aiRouter.get('/sections/:documentId', params({ documentId: uuid }), h(ai.sections));
aiRouter.post('/proposals/:id/apply', params({ id: uuid }), validate(schemas.aiApply), h(ai.apply));
aiRouter.post('/proposals/:id/reject', params({ id: uuid }), h(ai.reject));

const api = Router();
api.use('/auth', authRouter);
api.use('/workspaces', wsRouter);
api.use('/documents', docRouter);
api.use('/ai', aiRouter);
export default api;
