/**
 * AI providers. All configuration comes from backend environment variables; API keys never
 * reach the browser.
 *
 *   AI_PROVIDER=openai  -> any OpenAI-compatible POST {AI_BASE_URL}/chat/completions
 *   AI_PROVIDER=ollama  -> local Ollama POST {OLLAMA_BASE_URL}/api/chat
 *   AI_PROVIDER=mock    -> deterministic offline rewriter (clearly labelled)
 */
import { env } from '../../config/env.js';

const SYSTEM_PROMPT = `You are an AI writing agent working inside a collaborative document editor.
You receive an instruction and a JSON array of text blocks (paragraphs, headings, list items) that make up one section of a document.
Rewrite each block according to the instruction.

Rules:
- Respond with ONLY a JSON object of the form {"blocks": ["...", "..."]}.
- "blocks" must contain EXACTLY the same number of strings as the input, in the same order; element i is the rewrite of input block i.
- Never merge, split, add or remove blocks. If a block needs no change, return it unchanged.
- Plain text only: no markdown, no numbering prefixes, no surrounding quotes.
- Keep headings short and keep them headings.`;

export function describeProvider() {
  const { provider, model, baseUrl, apiKey } = env.ai;
  if (provider === 'openai') {
    if (!apiKey || !model) return { name: 'mock', model: 'mock-rewriter', reason: 'AI_API_KEY or AI_MODEL not configured' };
    return { name: 'openai', model, baseUrl };
  }
  if (provider === 'ollama') return { name: 'ollama', model: model || 'llama3.2', baseUrl: env.ai.ollamaBaseUrl };
  return { name: 'mock', model: 'mock-rewriter' };
}

function buildUserPrompt(instruction, blocks) {
  return `Instruction: ${instruction}\n\nInput blocks (${blocks.length}):\n${JSON.stringify(
    blocks.map((b) => (b.type.startsWith('heading') ? `[heading] ${b.text}` : b.text)),
  )}\n\nReturn {"blocks": [...]} with exactly ${blocks.length} strings. Do not include the "[heading]" marker in the output.`;
}

/** Extract the blocks array from a model reply (tolerates code fences / chatter). */
export function parseBlocks(content) {
  if (!content) throw new Error('The AI returned an empty response');
  let text = String(content).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const candidates = [];
  const objStart = text.indexOf('{');
  const arrStart = text.indexOf('[');
  if (objStart !== -1) candidates.push(text.slice(objStart, text.lastIndexOf('}') + 1));
  if (arrStart !== -1) candidates.push(text.slice(arrStart, text.lastIndexOf(']') + 1));
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c);
      const arr = Array.isArray(parsed) ? parsed : parsed?.blocks;
      if (Array.isArray(arr) && arr.every((s) => typeof s === 'string')) {
        return arr.map((s) => s.replace(/^\[heading\]\s*/i, '').trim());
      }
    } catch {
      /* try next candidate */
    }
  }
  throw new Error('The AI response was not valid JSON in the expected {"blocks": [...]} format');
}

async function callOpenAICompatible(instruction, blocks) {
  const { baseUrl, apiKey, model, timeoutMs } = env.ai;
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'X-Title': 'Shared Workspace',
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserPrompt(instruction, blocks) },
      ],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = data?.error?.message || res.statusText || 'request failed';
    throw new Error(`AI provider error (${res.status}): ${msg}`);
  }
  return parseBlocks(data?.choices?.[0]?.message?.content);
}

async function callOllama(instruction, blocks, model) {
  const res = await fetch(`${env.ai.ollamaBaseUrl}/api/chat`, {
    method: 'POST',
    signal: AbortSignal.timeout(env.ai.timeoutMs),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      format: 'json',
      options: { temperature: 0.3 },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserPrompt(instruction, blocks) },
      ],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(`Ollama error (${res.status}): ${data.error || res.statusText}`);
  return parseBlocks(data?.message?.content);
}

// ---------------------------------------------------------------- mock provider
const REPLACEMENTS = [
  [/\bgonna\b/gi, 'going to'],
  [/\bwanna\b/gi, 'want to'],
  [/\bkinda\b/gi, 'somewhat'],
  [/\bsorta\b/gi, 'somewhat'],
  [/\btho\b/gi, 'though'],
  [/\bpretty much\b/gi, 'largely'],
  [/\ba lot of\b/gi, 'a significant amount of'],
  [/\blots of\b/gi, 'numerous'],
  [/\bstuff\b/gi, 'material'],
  [/\bthings\b/gi, 'items'],
  [/\bthing\b/gi, 'item'],
  [/\bget\b/gi, 'obtain'],
  [/\bgot\b/gi, 'obtained'],
  [/\bbig\b/gi, 'substantial'],
  [/\breally\b/gi, 'considerably'],
  [/\bvery\b/gi, 'highly'],
  [/\bfix\b/gi, 'resolve'],
  [/\bhelp\b/gi, 'assist'],
  [/\bshow\b/gi, 'demonstrate'],
  [/\bneed\b/gi, 'require'],
  [/\bstart\b/gi, 'commence'],
  [/\bbuy\b/gi, 'purchase'],
  [/\bmaybe\b/gi, 'possibly'],
  [/\bok\b/gi, 'acceptable'],
  [/\bguys\b/gi, 'everyone'],
  [/\bdon't\b/gi, 'do not'],
  [/\bcan't\b/gi, 'cannot'],
  [/\bwon't\b/gi, 'will not'],
  [/\bit's\b/gi, 'it is'],
  [/\bwe're\b/gi, 'we are'],
  [/\bisn't\b/gi, 'is not'],
  [/\bdoesn't\b/gi, 'does not'],
];

function mockRewrite(text, type) {
  let out = text.trim();
  for (const [re, rep] of REPLACEMENTS) {
    out = out.replace(re, (m) => (m[0] === m[0].toUpperCase() ? rep[0].toUpperCase() + rep.slice(1) : rep));
  }
  out = out.replace(/\s+/g, ' ');
  if (out) out = out[0].toUpperCase() + out.slice(1);
  if (type.startsWith('heading')) {
    out = out.replace(/[.!?]+$/, '').replace(/\b\w/g, (c) => c.toUpperCase());
  } else if (out && !/[.!?:;]$/.test(out)) {
    out += '.';
  }
  return out;
}

async function callMock(_instruction, blocks) {
  await new Promise((r) => setTimeout(r, env.ai.mockDelayMs));
  return blocks.map((b) => mockRewrite(b.text, b.type));
}

/**
 * Generate a rewrite for the given blocks.
 * @returns {{ texts: string[], provider: string, model: string, note?: string }}
 */
export async function generateRewrite({ instruction, blocks }) {
  const p = describeProvider();
  if (p.name === 'mock') {
    return { texts: await callMock(instruction, blocks), provider: 'mock', model: p.model, note: p.reason };
  }
  try {
    const texts = p.name === 'openai' ? await callOpenAICompatible(instruction, blocks) : await callOllama(instruction, blocks, p.model);
    return { texts, provider: p.name, model: p.model };
  } catch (err) {
    const message = err.name === 'TimeoutError' ? `AI provider timed out after ${env.ai.timeoutMs} ms` : err.message;
    if (!env.ai.fallbackToMock) throw new Error(message);
    console.warn(`[ai] ${p.name} failed (${message}); falling back to mock provider`);
    return {
      texts: await callMock(instruction, blocks),
      provider: 'mock (fallback)',
      model: 'mock-rewriter',
      note: `${p.name} provider failed: ${message}`,
    };
  }
}
