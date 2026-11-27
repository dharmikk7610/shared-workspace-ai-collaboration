import * as ai from '../services/ai.service.js';

// 202 Accepted: the AI works in the background; progress arrives over the collaboration socket.
export const rewrite = async (req, res) => res.status(202).json(await ai.requestRewrite(req.user, req.body));
export const listProposals = async (req, res) => res.json(await ai.listProposals(req.user, req.params.documentId));
export const apply = async (req, res) => res.json(await ai.applyProposal(req.user, req.params.id, req.body));
export const reject = async (req, res) => res.json(await ai.rejectProposal(req.user, req.params.id));
export const sections = async (req, res) => res.json(await ai.getSections(req.user, req.params.documentId));
