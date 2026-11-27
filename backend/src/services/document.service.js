import { prisma } from '../config/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { requireDocumentAccess, requireWorkspaceRole } from './permission.service.js';
import { closeDocumentRooms } from '../sockets/collaboration.js';

const docSelect = {
  id: true,
  title: true,
  workspaceId: true,
  createdBy: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  creator: { select: { id: true, name: true } },
};

export async function createDocument(userId, { workspaceId, title }) {
  await requireWorkspaceRole(userId, workspaceId, 'EDITOR');
  const [doc] = await prisma.$transaction([
    prisma.document.create({ data: { title, workspaceId, createdBy: userId }, select: docSelect }),
    prisma.workspace.update({ where: { id: workspaceId }, data: { updatedAt: new Date() } }),
  ]);
  return doc;
}

export async function listWorkspaceDocuments(userId, workspaceId) {
  await requireWorkspaceRole(userId, workspaceId, 'VIEWER');
  return prisma.document.findMany({ where: { workspaceId }, orderBy: { updatedAt: 'desc' }, select: docSelect });
}

export async function getDocument(userId, documentId) {
  const { membership } = await requireDocumentAccess(userId, documentId, 'VIEWER');
  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    select: { ...docSelect, workspace: { select: { id: true, name: true } } },
  });
  return { ...doc, role: membership.role };
}

export async function updateDocument(userId, documentId, { title }) {
  await requireDocumentAccess(userId, documentId, 'EDITOR');
  return prisma.document.update({ where: { id: documentId }, data: { title }, select: docSelect });
}

export async function deleteDocument(userId, documentId) {
  const { document, membership } = await requireDocumentAccess(userId, documentId, 'EDITOR');
  if (membership.role !== 'OWNER' && document.createdBy !== userId) {
    throw ApiError.forbidden('Only the workspace owner or the document creator can delete this document');
  }
  await prisma.document.delete({ where: { id: documentId } });
  closeDocumentRooms([documentId]);
}

/** Dashboard data: counts and recent documents across every workspace the user belongs to. */
export async function getDashboard(userId) {
  const memberships = await prisma.workspaceMember.findMany({ where: { userId }, select: { workspaceId: true } });
  const workspaceIds = memberships.map((m) => m.workspaceId);
  const [documentCount, recentDocuments, aiEditCount] = await Promise.all([
    prisma.document.count({ where: { workspaceId: { in: workspaceIds } } }),
    prisma.document.findMany({
      where: { workspaceId: { in: workspaceIds } },
      orderBy: { updatedAt: 'desc' },
      take: 8,
      select: { ...docSelect, workspace: { select: { id: true, name: true } } },
    }),
    prisma.aIEdit.count({ where: { document: { workspaceId: { in: workspaceIds } } } }),
  ]);
  return { workspaceCount: workspaceIds.length, documentCount, aiEditCount, recentDocuments };
}
