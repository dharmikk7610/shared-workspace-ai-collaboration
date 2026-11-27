import * as ws from '../services/workspace.service.js';

export const create = async (req, res) => res.status(201).json(await ws.createWorkspace(req.user.id, req.body));
export const list = async (req, res) => res.json(await ws.listWorkspaces(req.user.id));
export const get = async (req, res) => res.json(await ws.getWorkspace(req.user.id, req.params.id));
export const update = async (req, res) => res.json(await ws.updateWorkspace(req.user.id, req.params.id, req.body));
export const remove = async (req, res) => {
  await ws.deleteWorkspace(req.user.id, req.params.id);
  res.status(204).end();
};

export const listMembers = async (req, res) => res.json(await ws.listMembers(req.user.id, req.params.id));
export const addMember = async (req, res) => res.status(201).json(await ws.addMember(req.user.id, req.params.id, req.body));
export const updateMember = async (req, res) =>
  res.json(await ws.updateMemberRole(req.user.id, req.params.id, req.params.memberId, req.body));
export const removeMember = async (req, res) => {
  await ws.removeMember(req.user.id, req.params.id, req.params.memberId);
  res.status(204).end();
};
