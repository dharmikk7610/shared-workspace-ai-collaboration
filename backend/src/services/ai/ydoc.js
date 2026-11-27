/**
 * Helpers to read and surgically modify the TipTap/ProseMirror content stored in a Y.Doc.
 *
 * TipTap's Collaboration extension stores the document in the Y.XmlFragment "default".
 * Top-level children correspond 1:1 to top-level ProseMirror blocks. "Text blocks"
 * (paragraph, heading, codeBlock) contain Y.XmlText with formatting attributes (bold, italic...).
 *
 * Every Yjs item has a globally unique, immutable id (clientID:clock). We use the id of each
 * text block as a stable anchor: when the AI answer comes back we can find the very same block
 * even if humans inserted, deleted or moved content around it in the meantime.
 */
import * as Y from 'yjs';
import { diffWordsWithSpace } from 'diff';
import { ApiError } from '../../utils/ApiError.js';

export const FRAGMENT = 'default';
const TEXT_BLOCKS = new Set(['paragraph', 'heading', 'codeBlock']);

export const typeId = (type) => (type?._item ? `${type._item.id.client}:${type._item.id.clock}` : null);

const xmlTextString = (xt) =>
  xt
    .toDelta()
    .map((op) => (typeof op.insert === 'string' ? op.insert : ''))
    .join('');

export function blockText(el) {
  return el
    .toArray()
    .filter((c) => c instanceof Y.XmlText)
    .map(xmlTextString)
    .join('');
}

function collectTextBlocks(node, out) {
  if (!(node instanceof Y.XmlElement)) return;
  if (TEXT_BLOCKS.has(node.nodeName)) {
    out.push(node);
    return;
  }
  for (const child of node.toArray()) collectTextBlocks(child, out);
}

export function topLevelBlocks(doc) {
  return doc.getXmlFragment(FRAGMENT).toArray();
}

/** All headings of the document, numbered 1..n. Used for "section N" identifiers. */
export function listSections(doc) {
  const blocks = topLevelBlocks(doc);
  const sections = [];
  blocks.forEach((b, i) => {
    if (b instanceof Y.XmlElement && b.nodeName === 'heading') {
      sections.push({ number: sections.length + 1, index: i, level: Number(b.getAttribute('level') || 1), title: blockText(b) });
    }
  });
  return sections.map((s, k) => {
    const next = sections.slice(k + 1).find((n) => n.level <= s.level);
    return { ...s, start: s.index, end: next ? next.index : blocks.length };
  });
}

/**
 * Resolve a section identifier into a range of top-level blocks [start, end).
 *  - "section:3" / "section 3"  -> 3rd heading and everything until the next heading of the same or higher level
 *                                   (if the document has no headings: the 3rd block)
 *  - "blocks:2-5"               -> top-level blocks 2..5 (0-based, inclusive) — used for editor selections
 *  - "all"                      -> the whole document
 */
export function resolveSection(doc, identifier) {
  const blocks = topLevelBlocks(doc);
  if (!blocks.length) throw ApiError.badRequest('The document is empty');
  const id = String(identifier).trim().toLowerCase();

  let m = /^section[\s:#-]*(\d+)$/.exec(id);
  if (m) {
    const n = Number(m[1]);
    const sections = listSections(doc);
    if (sections.length) {
      const s = sections[n - 1];
      if (!s) throw ApiError.badRequest(`Section ${n} does not exist — the document has ${sections.length} section(s)`);
      return { start: s.start, end: s.end, label: `Section ${n}: ${s.title || 'Untitled'}` };
    }
    if (n < 1 || n > blocks.length) throw ApiError.badRequest(`Section ${n} does not exist — the document has ${blocks.length} block(s)`);
    return { start: n - 1, end: n, label: `Block ${n}` };
  }

  m = /^blocks:(\d+)-(\d+)$/.exec(id);
  if (m) {
    const a = Math.min(Number(m[1]), Number(m[2]));
    const b = Math.max(Number(m[1]), Number(m[2]));
    if (a >= blocks.length) throw ApiError.badRequest('The selected blocks no longer exist');
    const end = Math.min(b, blocks.length - 1) + 1;
    return { start: a, end, label: end - a === 1 ? `Selected block` : `Selected blocks (${end - a})` };
  }

  if (id === 'all' || id === 'document') return { start: 0, end: blocks.length, label: 'Entire document' };

  throw ApiError.badRequest('Invalid section identifier. Use "section:N", "blocks:A-B" or "all".');
}

/** Text blocks (with stable ids) inside a top-level range. */
export function extractUnits(doc, { start, end }) {
  const out = [];
  for (const block of topLevelBlocks(doc).slice(start, end)) collectTextBlocks(block, out);
  return out.map((el) => ({
    id: typeId(el),
    type: el.nodeName === 'heading' ? `heading${el.getAttribute('level') || ''}` : el.nodeName,
    text: blockText(el),
  }));
}

/** Map of block id -> Y.XmlElement for every text block currently in the document. */
export function indexTextBlocks(doc) {
  const out = [];
  for (const block of topLevelBlocks(doc)) collectTextBlocks(block, out);
  return new Map(out.map((el) => [typeId(el), el]));
}

/**
 * Change the text of a block from its current value to `nextText` with a minimal word diff,
 * operating directly on the Y.XmlText. Untouched characters keep their identity and their
 * formatting (bold/italic/underline), and inserted text inherits the formatting on its left.
 */
export function setBlockText(el, nextText) {
  const texts = el.toArray().filter((c) => c instanceof Y.XmlText);
  if (texts.length === 0) {
    el.insert(el.length, [new Y.XmlText(nextText)]);
    return;
  }
  const segs = texts.map((t) => ({ t, len: t.length }));
  const current = texts.map(xmlTextString).join('');
  if (current === nextText) return;

  // Locate a global offset inside the XmlText segments.
  const locate = (pos, preferLeft) => {
    let acc = 0;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (pos < acc + s.len || (preferLeft && pos === acc + s.len) || i === segs.length - 1) {
        return { i, offset: Math.min(pos - acc, s.len) };
      }
      acc += s.len;
    }
    return { i: segs.length - 1, offset: segs[segs.length - 1].len };
  };

  let pos = 0;
  for (const part of diffWordsWithSpace(current, nextText)) {
    const len = part.value.length;
    if (part.added) {
      const { i, offset } = locate(pos, true);
      segs[i].t.insert(offset, part.value);
      segs[i].len += len;
      pos += len;
    } else if (part.removed) {
      let remaining = len;
      while (remaining > 0) {
        const { i, offset } = locate(pos, false);
        const take = Math.min(remaining, segs[i].len - offset);
        if (take <= 0) break;
        segs[i].t.delete(offset, take);
        segs[i].len -= take;
        remaining -= take;
      }
    } else {
      pos += len;
    }
  }
}

/** True if `sv` (current state vector) contains changes not in `baseSv`. */
export function hasChangedSince(doc, baseSv) {
  if (!baseSv) return true;
  const base = Y.decodeStateVector(new Uint8Array(baseSv));
  const now = Y.decodeStateVector(Y.encodeStateVector(doc));
  for (const [client, clock] of now) if ((base.get(client) || 0) < clock) return true;
  return false;
}
