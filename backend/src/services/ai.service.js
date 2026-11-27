/**
 * AI agent workflow with conflict protection.
 *
 * 1. requestRewrite: capture BASE (text of every block in the section + stable Yjs ids +
 *    state vector + document version) from the live document, store an AIEdit (PENDING),
 *    and return immediately. Humans keep editing while the AI works.
 * 2. processProposal (background): call the AI provider, then run the three-way merge against
 *    the CURRENT live document and store the analysis (PENDING = safe to apply, CONFLICT = overlap).
 * 3. applyProposal: re-run the merge against the latest state *inside one Yjs transaction* and
 *    apply only safe block changes as minimal text diffs. Conflicting blocks keep the human text
 *    unless the reviewer explicitly accepts the AI version for that block.
 */
import * as Y from 'yjs';
import { prisma } from '../config/prisma.js';
import { ApiError } from '../utils/ApiError.js';
import { requireDocumentAccess } from './permission.service.js';
import { broadcastToDocument, mutateLiveDocument, readLiveDocument } from '../sockets/collaboration.js';
import {
  blockText,
  extractUnits,
  hasChangedSince,
  indexTextBlocks,
  listSections,
  resolveSection,
  setBlockText,
} from './ai/ydoc.js';
import { threeWayMerge } from './ai/merge.js';
import { describeProvider, generateRewrite } from './ai/providers.js';

const MAX_BLOCKS = 80;
const MAX_CHARS = 20000;

function inferSection(instruction) {
  const m = /\bsection\s*#?\s*(\d+)\b/i.exec(instruction || '');
  return m ? `section:${m[1]}` : null;
}

function analyse(doc, edit) {
  const { units } = JSON.parse(edit.originalContent);
  const aiTexts = JSON.parse(edit.proposedContent);
  const byId = indexTextBlocks(doc);
  const currentById = new Map(units.map((u) => [u.id, byId.has(u.id) ? blockText(byId.get(u.id)) : null]));
  const result = threeWayMerge({ baseUnits: units, aiTexts, currentById });
  result.documentChangedSinceBase = hasChangedSince(doc, edit.baseStateVector);
  return { result, byId };
}

function serialize(edit, liveAnalysis) {
  const original = JSON.parse(edit.originalContent);
  return {
    id: edit.id,
    documentId: edit.documentId,
    status: edit.status,
    processing: edit.status === 'PENDING' && !edit.proposedContent,
    instruction: edit.instruction,
    sectionIdentifier: edit.sectionIdentifier,
    sectionLabel: original.label,
    baseVersion: edit.baseVersion,
    original: original.units,
    proposed: edit.proposedContent ? JSON.parse(edit.proposedContent) : null,
    provider: edit.provider,
    model: edit.model,
    error: edit.error,
    requester: edit.requester ? { id: edit.requester.id, name: edit.requester.name } : undefined,
    analysis: liveAnalysis ?? edit.mergeReport ?? null,
    createdAt: edit.createdAt,
    updatedAt: edit.updatedAt,
    resolvedAt: edit.resolvedAt,
  };
}

const notify = (edit) =>
  broadcastToDocument(edit.documentId, { type: 'ai-proposal', id: edit.id, status: edit.status });

export async function requestRewrite(user, { documentId, instruction, sectionIdentifier, autoApply }) {
  const { document } = await requireDocumentAccess(user.id, documentId, 'EDITOR');
  const identifier = sectionIdentifier || inferSection(instruction);
  if (!identifier) {
    throw ApiError.badRequest('Select text in the editor, pick a section, or mention it in the instruction (e.g. "section 3")');
  }

  // Capture BASE from the live, authoritative server-side document.
  const base = await readLiveDocument(documentId, (doc) => {
    const range = resolveSection(doc, identifier);
    return {
      label: range.label,
      units: extractUnits(doc, range).filter((u) => u.text.trim().length > 0),
      stateVector: Y.encodeStateVector(doc),
    };
  });
  if (!base.units.length) throw ApiError.badRequest('The selected section has no text to rewrite');
  if (base.units.length > MAX_BLOCKS || base.units.reduce((n, u) => n + u.text.length, 0) > MAX_CHARS) {
    throw ApiError.badRequest('The selected section is too large for one AI request; select a smaller part');
  }

  const provider = describeProvider();
  const edit = await prisma.aIEdit.create({
    data: {
      documentId,
      requestedBy: user.id,
      sectionIdentifier: identifier,
      instruction,
      originalContent: JSON.stringify({ label: base.label, units: base.units }),
      baseVersion: document.version,
      baseStateVector: Buffer.from(base.stateVector),
      provider: provider.name,
      model: provider.model,
      status: 'PENDING',
    },
    include: { requester: { select: { id: true, name: true } } },
  });
  notify(edit);

  // Fire and forget: the HTTP request returns now, the document stays editable.
  processProposal(edit.id, { autoApply, userId: user.id }).catch((err) =>
    console.error(`[ai] processing ${edit.id} crashed:`, err),
  );

  return serialize(edit);
}

async function processProposal(editId, { autoApply, userId }) {
  const edit = await prisma.aIEdit.findUnique({ where: { id: editId } });
  const { units } = JSON.parse(edit.originalContent);

  let output;
  try {
    output = await generateRewrite({ instruction: edit.instruction, blocks: units });
  } catch (err) {
    const failed = await prisma.aIEdit.update({
      where: { id: editId },
      data: { status: 'FAILED', error: err.message, resolvedAt: new Date() },
    });
    notify(failed);
    return;
  }

  // The proposal may have been rejected (or the document deleted) while the AI was working.
  const fresh = await prisma.aIEdit.findUnique({ where: { id: editId } });
  if (!fresh || fresh.status !== 'PENDING') return;

  const withProposal = { ...fresh, proposedContent: JSON.stringify(output.texts) };
  const analysis = await readLiveDocument(edit.documentId, (doc) => analyse(doc, withProposal).result);
  const status = analysis.structural || analysis.stats.conflicts > 0 ? 'CONFLICT' : 'PENDING';

  const updated = await prisma.aIEdit.update({
    where: { id: editId },
    data: {
      proposedContent: withProposal.proposedContent,
      provider: output.provider,
      model: output.model,
      error: output.note || null,
      mergeReport: analysis,
      status,
    },
  });
  notify(updated);

  if (autoApply && !analysis.structural && analysis.stats.safeChanges > 0) {
    await applyProposal({ id: userId }, editId, { acceptAi: [], automatic: true }).catch((err) =>
      console.warn(`[ai] auto-apply of ${editId} skipped: ${err.message}`),
    );
  }
}

export async function listProposals(user, documentId) {
  await requireDocumentAccess(user.id, documentId, 'VIEWER');
  const edits = await prisma.aIEdit.findMany({
    where: { documentId },
    orderBy: { createdAt: 'desc' },
    take: 25,
    include: { requester: { select: { id: true, name: true } } },
  });

  // Open proposals get a fresh analysis against the live document, so the preview shows
  // the CURRENT content and up-to-date conflict information.
  const open = edits.filter((e) => ['PENDING', 'CONFLICT'].includes(e.status) && e.proposedContent);
  let live = new Map();
  if (open.length) {
    live = await readLiveDocument(documentId, (doc) => new Map(open.map((e) => [e.id, analyse(doc, e).result])));
  }
  return { provider: describeProvider(), proposals: edits.map((e) => serialize(e, live.get(e.id))) };
}

async function loadOpenProposal(user, editId) {
  const edit = await prisma.aIEdit.findUnique({ where: { id: editId } });
  if (!edit) throw ApiError.notFound('AI proposal not found');
  await requireDocumentAccess(user.id, edit.documentId, 'EDITOR');
  return edit;
}

export async function applyProposal(user, editId, { acceptAi = [], automatic = false } = {}) {
  const edit = await loadOpenProposal(user, editId);
  if (!['PENDING', 'CONFLICT'].includes(edit.status) || !edit.proposedContent) {
    throw ApiError.conflict(edit.proposedContent ? `This proposal is already ${edit.status.toLowerCase()}` : 'The AI is still working on this proposal');
  }
  const accept = new Set(acceptAi);

  // Analyse and apply inside ONE synchronous Yjs transaction against the latest state.
  const report = await mutateLiveDocument(edit.documentId, (doc) => {
    const { result, byId } = analyse(doc, edit);
    if (result.structural) return result;
    for (const block of result.blocks) {
      const el = byId.get(block.id);
      if (!el) continue; // deleted by a human: never resurrect it
      if (block.safe && block.changesDocument) {
        setBlockText(el, block.result);
        block.applied = true;
      } else if (block.conflict && accept.has(block.id)) {
        // Explicit reviewer decision to take the AI text for this conflicting block.
        setBlockText(el, block.ai);
        block.applied = true;
        block.resolution = 'reviewer-accepted-ai';
      } else if (block.conflict) {
        block.resolution = 'kept-human';
      }
    }
    result.appliedCount = result.blocks.filter((b) => b.applied).length;
    result.automatic = automatic;
    return result;
  });

  if (report.structural) {
    throw ApiError.conflict(report.reason);
  }
  if (report.appliedCount === 0) {
    const stillOpen = await prisma.aIEdit.update({
      where: { id: editId },
      data: { mergeReport: report, status: report.stats.conflicts > 0 ? 'CONFLICT' : edit.status },
    });
    notify(stillOpen);
    throw ApiError.conflict(
      report.stats.conflicts > 0
        ? 'Nothing safe to apply: every AI change overlaps a human edit. Review the conflicts or reject the proposal.'
        : 'Nothing to apply: the document already matches the AI proposal.',
    );
  }

  const applied = await prisma.aIEdit.update({
    where: { id: editId },
    data: { status: 'APPLIED', mergeReport: report, resolvedAt: new Date() },
    include: { requester: { select: { id: true, name: true } } },
  });
  notify(applied);
  return serialize(applied);
}

export async function rejectProposal(user, editId) {
  const edit = await loadOpenProposal(user, editId);
  if (!['PENDING', 'CONFLICT', 'FAILED'].includes(edit.status)) {
    throw ApiError.conflict(`This proposal is already ${edit.status.toLowerCase()}`);
  }
  const rejected = await prisma.aIEdit.update({
    where: { id: editId },
    data: { status: 'REJECTED', resolvedAt: new Date() },
    include: { requester: { select: { id: true, name: true } } },
  });
  notify(rejected);
  return serialize(rejected);
}

/** Section outline of the live document (for the AI sidebar section picker). */
export async function getSections(user, documentId) {
  await requireDocumentAccess(user.id, documentId, 'VIEWER');
  return readLiveDocument(documentId, (doc) => listSections(doc).map(({ number, level, title }) => ({ number, level, title })));
}
