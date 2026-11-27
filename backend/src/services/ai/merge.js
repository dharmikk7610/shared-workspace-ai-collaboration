/**
 * Version-aware three-way merge between
 *   BASE    = section text when the AI request started (captured per block, with stable Yjs ids)
 *   AI      = the AI's revision of each base block
 *   CURRENT = the latest live text of the very same blocks (after concurrent human edits)
 *
 * Decisions per block:
 *   ai-unchanged  AI did not change the block                    -> keep CURRENT
 *   apply-ai      humans did not touch the block                 -> take AI (safe)
 *   same          humans already wrote exactly what the AI wrote -> nothing to do
 *   merged        both changed, but in disjoint word ranges      -> word-level diff3 result (safe)
 *   conflict      both changed overlapping words                 -> keep CURRENT (human wins), needs review
 *   deleted       humans deleted the block                       -> keep deletion, needs review if AI changed it
 *
 * Nothing in here ever replaces CURRENT wholesale with AI unless CURRENT === BASE.
 */
import { diff3Merge } from 'node-diff3';

/** Words, whitespace runs and punctuation as separate tokens. */
export function tokenize(text) {
  return text.match(/\s+|[\p{L}\p{N}_'’]+|[^\s\p{L}\p{N}_]/gu) || [];
}

export function mergeBlock(base, ai, current) {
  if (current === null || current === undefined) {
    return ai === base
      ? { decision: 'deleted', result: null, safe: true }
      : { decision: 'deleted', result: null, safe: false, conflict: true, reason: 'A collaborator deleted this block while the AI was working' };
  }
  if (ai === base) return { decision: 'ai-unchanged', result: current, safe: true };
  if (current === base) return { decision: 'apply-ai', result: ai, safe: true };
  if (current === ai) return { decision: 'same', result: current, safe: true };

  // Both sides changed the block: word-level three-way merge.
  // diff3Merge(a, o, b): a = ours (human/current), o = base, b = theirs (AI).
  const chunks = diff3Merge(tokenize(current), tokenize(base), tokenize(ai));
  const conflicts = chunks.filter((c) => c.conflict);
  if (conflicts.length) {
    return {
      decision: 'conflict',
      result: current, // human's latest content is preserved
      safe: false,
      conflict: true,
      reason: 'A collaborator edited the same words the AI wanted to change',
      overlaps: conflicts.slice(0, 5).map(({ conflict: c }) => ({
        base: c.o.join(''),
        human: c.a.join(''),
        ai: c.b.join(''),
      })),
    };
  }
  return { decision: 'merged', result: chunks.flatMap((c) => c.ok).join(''), safe: true };
}

/**
 * @param baseUnits  [{ id, type, text }]
 * @param aiTexts    [string] same length as baseUnits
 * @param currentById Map<id, string|null>
 */
export function threeWayMerge({ baseUnits, aiTexts, currentById }) {
  if (!Array.isArray(aiTexts) || aiTexts.length !== baseUnits.length) {
    return {
      structural: true,
      reason: `The AI returned ${aiTexts?.length ?? 0} block(s) for ${baseUnits.length} original block(s); it cannot be mapped safely onto the document.`,
      blocks: [],
      stats: { total: baseUnits.length, safeChanges: 0, conflicts: baseUnits.length, unchanged: 0, humanEdited: 0 },
    };
  }

  const blocks = baseUnits.map((unit, i) => {
    const current = currentById.has(unit.id) ? currentById.get(unit.id) : null;
    const ai = aiTexts[i];
    const r = mergeBlock(unit.text, ai, current);
    return {
      id: unit.id,
      type: unit.type,
      base: unit.text,
      ai,
      current,
      humanEdited: current !== unit.text,
      changesDocument: r.result !== null && r.result !== current,
      ...r,
    };
  });

  const stats = {
    total: blocks.length,
    safeChanges: blocks.filter((b) => b.safe && b.changesDocument).length,
    conflicts: blocks.filter((b) => b.conflict).length,
    unchanged: blocks.filter((b) => !b.changesDocument && !b.conflict).length,
    humanEdited: blocks.filter((b) => b.humanEdited).length,
  };
  return { structural: false, blocks, stats };
}
