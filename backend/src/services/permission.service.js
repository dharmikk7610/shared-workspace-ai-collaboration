import { prisma } from '../config/prisma.js';
import { ApiError } from '../utils/ApiError.js';

export const ROLE_RANK = { VIEWER: 1, EDITOR: 2, OWNER: 3 };

export const canEdit = (role) => ROLE_RANK[role] >= ROLE_RANK.EDITOR;

export function getMembership(userId, workspaceId) {
  return prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
}

/**
 * Ensures the authenticated user is a member of the workspace with at least `minRole`.
 * Non-members get 404 so workspace existence is not leaked.
 */
export async function requireWorkspaceRole(userId, workspaceId, minRole = 'VIEWER') {
  const membership = await getMembership(userId, workspaceId);
  if (!membership) throw ApiError.notFound('Workspace not found');
  if (ROLE_RANK[membership.role] < ROLE_RANK[minRole]) {
    throw ApiError.forbidden(`This action requires the ${minRole} role (you are ${membership.role})`);
  }
  return membership;
}

/** Loads a document and checks the user's role in its workspace. */
export async function requireDocumentAccess(userId, documentId, minRole = 'VIEWER') {
  const document = await prisma.document.findUnique({ where: { id: documentId } });
  if (!document) throw ApiError.notFound('Document not found');
  const membership = await getMembership(userId, document.workspaceId);
  if (!membership) throw ApiError.notFound('Document not found');
  if (ROLE_RANK[membership.role] < ROLE_RANK[minRole]) {
    throw ApiError.forbidden(
      minRole === 'EDITOR' ? 'Viewers have read-only access to documents' : `This action requires the ${minRole} role`,
    );
  }
  return { document, membership };
}
