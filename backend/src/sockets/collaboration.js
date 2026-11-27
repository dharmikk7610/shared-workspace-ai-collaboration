/**
 * Real-time collaboration server (Hocuspocus + Yjs).
 *
 *  - One isolated Yjs room per document:  "document-<uuid>".
 *  - Every WebSocket connection is authenticated with the user's JWT and checked against
 *    workspace membership. VIEWERs get a read-only connection (their updates are dropped
 *    server side, not just hidden in the UI).
 *  - Document state is persisted to PostgreSQL as encoded Yjs snapshots. Hocuspocus debounces
 *    persistence (2 s, max 10 s), so we never write on every keystroke, and the full CRDT state
 *    (including item ids used by the AI merge) survives server restarts.
 */
import crypto from 'node:crypto';
import { Server } from '@hocuspocus/server';
import { Database } from '@hocuspocus/extension-database';
import { prisma } from '../config/prisma.js';
import { documentIdFromRoom, roomName, verifyAccessToken } from '../utils/helpers.js';

const KEEP_SNAPSHOTS = 20;
const lastStoredHash = new Map(); // documentId -> sha1 of last persisted state

let server = null;

export const AI_AGENT_CONTEXT = { user: { id: 'ai-agent', name: 'AI Agent' }, system: true };

export function getHocuspocus() {
  if (!server) throw new Error('Collaboration server is not running');
  return server.hocuspocus;
}

async function fetchDocument({ documentName }) {
  const documentId = documentIdFromRoom(documentName);
  if (!documentId) return null;
  const snapshot = await prisma.documentSnapshot.findFirst({
    where: { documentId },
    orderBy: { version: 'desc' },
  });
  if (!snapshot) return null;
  lastStoredHash.set(documentId, sha1(snapshot.snapshotData));
  return new Uint8Array(snapshot.snapshotData);
}

async function storeDocument({ documentName, state }) {
  const documentId = documentIdFromRoom(documentName);
  if (!documentId) return;

  const hash = sha1(state);
  if (lastStoredHash.get(documentId) === hash) return; // nothing changed since last snapshot

  try {
    await prisma.$transaction(async (tx) => {
      const doc = await tx.document.update({
        where: { id: documentId },
        data: { version: { increment: 1 } },
        select: { version: true },
      });
      await tx.documentSnapshot.create({
        data: { documentId, version: doc.version, snapshotData: Buffer.from(state) },
      });
      // Keep a bounded history of snapshots (latest is always used for recovery).
      await tx.documentSnapshot.deleteMany({
        where: { documentId, version: { lte: doc.version - KEEP_SNAPSHOTS } },
      });
    });
    lastStoredHash.set(documentId, hash);
  } catch (err) {
    if (err?.code === 'P2025') return; // document was deleted while still open
    console.error(`[collab] failed to persist ${documentName}:`, err.message);
    throw err;
  }
}

async function onAuthenticate({ token, documentName, connectionConfig }) {
  const documentId = documentIdFromRoom(documentName);
  if (!documentId) throw new Error('Invalid room name');
  if (!token) throw new Error('Missing token');

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw new Error('Invalid or expired token');
  }

  const document = await prisma.document.findUnique({
    where: { id: documentId },
    select: { id: true, workspaceId: true },
  });
  if (!document) throw new Error('Document not found');

  const membership = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: document.workspaceId, userId: payload.sub } },
    include: { user: { select: { id: true, name: true } } },
  });
  if (!membership) throw new Error('Not a member of this workspace');

  // Server-enforced read-only access for viewers.
  connectionConfig.readOnly = membership.role === 'VIEWER';

  return {
    user: membership.user,
    role: membership.role,
    documentId,
    workspaceId: document.workspaceId,
  };
}

export async function startCollaborationServer(port) {
  server = new Server({
    name: 'shared-workspace-collab',
    port,
    quiet: true,
    stopOnSignals: false, // server.js handles shutdown (flushes pending snapshots first)
    debounce: 2000,
    maxDebounce: 10000,
    onAuthenticate,
    extensions: [new Database({ fetch: fetchDocument, store: storeDocument })],
    async onListen() {
      console.log(`[collab] Hocuspocus listening on ws://localhost:${port}`);
    },
  });
  await server.listen();
  return server;
}

export async function stopCollaborationServer() {
  if (!server) return;
  server.hocuspocus.flushPendingStores();
  await server.destroy();
  server = null;
}

/** Send a JSON message to every client connected to a document room (no-op if nobody is). */
export function broadcastToDocument(documentId, payload) {
  const doc = server?.hocuspocus.documents.get(roomName(documentId));
  doc?.broadcastStateless(JSON.stringify(payload));
}

/** Kick a user's live connections in a workspace (after removal or role change). */
export function disconnectUserFromWorkspace(userId, workspaceId) {
  if (!server) return;
  for (const doc of server.hocuspocus.documents.values()) {
    for (const connection of doc.connections.keys()) {
      const ctx = connection.context;
      if (ctx?.user?.id === userId && ctx?.workspaceId === workspaceId) connection.close();
    }
  }
}

/** Close the rooms of deleted documents. */
export function closeDocumentRooms(documentIds) {
  if (!server) return;
  for (const id of documentIds) {
    server.hocuspocus.closeConnections(roomName(id));
    lastStoredHash.delete(id);
  }
}

/** Run `fn(ydoc)` against the LIVE server-side document (loading it from the DB if needed). */
export async function readLiveDocument(documentId, fn) {
  const connection = await getHocuspocus().openDirectConnection(roomName(documentId), AI_AGENT_CONTEXT);
  try {
    return fn(connection.document);
  } finally {
    await connection.disconnect();
  }
}

/**
 * Mutate the LIVE document. `fn` runs synchronously inside a single Yjs transaction, so the
 * state it reads is exactly the state it writes against — no human update can interleave.
 * The resulting update is broadcast to every connected editor and persisted like any other edit.
 */
export async function mutateLiveDocument(documentId, fn) {
  const connection = await getHocuspocus().openDirectConnection(roomName(documentId), AI_AGENT_CONTEXT);
  let result;
  try {
    await connection.transact((doc) => {
      result = fn(doc);
    });
  } finally {
    await connection.disconnect();
  }
  return result;
}

function sha1(data) {
  return crypto.createHash('sha1').update(data).digest('hex');
}
