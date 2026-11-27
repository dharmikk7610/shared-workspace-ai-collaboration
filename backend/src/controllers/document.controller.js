import * as docs from '../services/document.service.js';

export const create = async (req, res) => res.status(201).json(await docs.createDocument(req.user.id, req.body));
export const listByWorkspace = async (req, res) =>
  res.json(await docs.listWorkspaceDocuments(req.user.id, req.params.workspaceId));
export const get = async (req, res) => res.json(await docs.getDocument(req.user.id, req.params.id));
export const update = async (req, res) => res.json(await docs.updateDocument(req.user.id, req.params.id, req.body));
export const remove = async (req, res) => {
  await docs.deleteDocument(req.user.id, req.params.id);
  res.status(204).end();
};
export const dashboard = async (req, res) => res.json(await docs.getDashboard(req.user.id));
