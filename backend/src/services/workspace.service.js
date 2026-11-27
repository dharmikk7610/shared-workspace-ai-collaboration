import { prisma } from '../config/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { requireWorkspaceRole } from './permission.service.js';
import { disconnectUserFromWorkspace, closeDocumentRooms } from '../sockets/collaboration.js';

const memberSelect = {
  id: true,
  role: true,
  joinedAt: true,
  user: { select: { id: true, name: true, email: true } },
};

export async function createWorkspace(userId, { name, description }) {
  return prisma.$transaction(async (tx) => {
    const workspace = await tx.workspace.create({
      data: { name, description: description || null, ownerId: userId },
    });
    await tx.workspaceMember.create({ data: { workspaceId: workspace.id, userId, role: 'OWNER' } });
    return { ...workspace, role: 'OWNER', memberCount: 1, documentCount: 0 };
  });
}

export async function listWorkspaces(userId) {
  const memberships = await prisma.workspaceMember.findMany({
    where: { userId },
    orderBy: { workspace: { updatedAt: 'desc' } },
    include: {
      workspace: {
        include: {
          owner: { select: { id: true, name: true } },
          _count: { select: { members: true, documents: true } },
        },
      },
    },
  });
  return memberships.map(({ role, workspace: w }) => ({
    id: w.id,
    name: w.name,
    description: w.description,
    ownerId: w.ownerId,
    owner: w.owner,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
    role,
    memberCount: w._count.members,
    documentCount: w._count.documents,
  }));
}

export async function getWorkspace(userId, workspaceId) {
  const membership = await requireWorkspaceRole(userId, workspaceId, 'VIEWER');
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      members: { select: memberSelect, orderBy: { joinedAt: 'asc' } },
      documents: {
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          title: true,
          createdAt: true,
          updatedAt: true,
          version: true,
          creator: { select: { id: true, name: true } },
        },
      },
    },
  });
  return { ...workspace, role: membership.role };
}

export async function updateWorkspace(userId, workspaceId, data) {
  await requireWorkspaceRole(userId, workspaceId, 'OWNER');
  return prisma.workspace.update({
    where: { id: workspaceId },
    data: {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.description !== undefined && { description: data.description || null }),
    },
  });
}

export async function deleteWorkspace(userId, workspaceId) {
  await requireWorkspaceRole(userId, workspaceId, 'OWNER');
  const docs = await prisma.document.findMany({ where: { workspaceId }, select: { id: true } });
  await prisma.workspace.delete({ where: { id: workspaceId } });
  closeDocumentRooms(docs.map((d) => d.id));
}

export async function listMembers(userId, workspaceId) {
  await requireWorkspaceRole(userId, workspaceId, 'VIEWER');
  return prisma.workspaceMember.findMany({
    where: { workspaceId },
    select: memberSelect,
    orderBy: { joinedAt: 'asc' },
  });
}

export async function addMember(userId, workspaceId, { email, role }) {
  await requireWorkspaceRole(userId, workspaceId, 'OWNER');
  const invitee = await prisma.user.findUnique({ where: { email } });
  if (!invitee) throw ApiError.notFound('No registered user with that email. Ask them to sign up first.');

  const existing = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: invitee.id } },
  });
  if (existing) throw ApiError.conflict('This user is already a member of the workspace');

  return prisma.workspaceMember.create({
    data: { workspaceId, userId: invitee.id, role },
    select: memberSelect,
  });
}

async function loadMember(workspaceId, memberId) {
  const member = await prisma.workspaceMember.findUnique({ where: { id: memberId } });
  if (!member || member.workspaceId !== workspaceId) throw ApiError.notFound('Member not found');
  return member;
}

export async function updateMemberRole(userId, workspaceId, memberId, { role }) {
  await requireWorkspaceRole(userId, workspaceId, 'OWNER');
  const member = await loadMember(workspaceId, memberId);
  if (member.role === 'OWNER') throw ApiError.badRequest('The workspace owner role cannot be changed');

  const updated = await prisma.workspaceMember.update({
    where: { id: memberId },
    data: { role },
    select: memberSelect,
  });
  // Force live editors to reconnect so the new permission (e.g. read-only) applies immediately.
  disconnectUserFromWorkspace(member.userId, workspaceId);
  return updated;
}

export async function removeMember(userId, workspaceId, memberId) {
  const actor = await requireWorkspaceRole(userId, workspaceId, 'VIEWER');
  const member = await loadMember(workspaceId, memberId);
  if (member.role === 'OWNER') throw ApiError.badRequest('The workspace owner cannot be removed');
  // Owners can remove anyone; other members can only remove themselves (leave).
  if (actor.role !== 'OWNER' && member.userId !== userId) {
    throw ApiError.forbidden('Only the workspace owner can remove other members');
  }
  await prisma.workspaceMember.delete({ where: { id: memberId } });
  disconnectUserFromWorkspace(member.userId, workspaceId);
}
