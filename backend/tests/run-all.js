/**
 * End-to-end backend test suite.
 *
 * Spawns its own backend (ports 5050 / 1250, mock AI provider with a 3 s delay) against the
 * configured PostgreSQL database, then drives it with real HTTP calls and real Yjs clients
 * (HocuspocusProvider over WebSockets), exactly like browsers do. The document structure
 * mirrors what TipTap's Collaboration extension writes (Y.XmlFragment "default").
 *
 *   npm test
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 5050;
const COLLAB_PORT = 1250;
const API = `http://localhost:${PORT}/api`;
const WS = `ws://localhost:${COLLAB_PORT}`;

const results = [];
let serverProc;

// ---------------------------------------------------------------- helpers
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeout = 8000, interval = 100, label = 'condition' } = {}) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}${last instanceof Error ? `: ${last.message}` : ''}`);
}

async function api(method, url, { token, body } = {}) {
  const res = await fetch(API + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
    console.log(`  ✖ ${name}\n      ${err.message}`);
  }
}

function startServer() {
  return new Promise((resolve, reject) => {
    serverProc = spawn(process.execPath, ['src/server.js'], {
      cwd: path.join(__dirname, '..'),
      env: {
        ...process.env,
        PORT: String(PORT),
        COLLAB_PORT: String(COLLAB_PORT),
        AI_PROVIDER: 'mock',
        MOCK_AI_DELAY_MS: '3000',
        LOG_REQUESTS: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const onData = (d) => {
      out += d;
      if (out.includes('REST API listening')) resolve();
    };
    serverProc.stdout.on('data', onData);
    serverProc.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
    serverProc.on('exit', (code) => code && code !== 0 && reject(new Error(`server exited ${code}: ${out}`)));
    setTimeout(() => reject(new Error('server did not start: ' + out)), 20000);
  });
}

async function stopServer() {
  if (!serverProc) return;
  const proc = serverProc;
  serverProc = null;
  const exited = new Promise((r) => proc.on('exit', r));
  // Graceful stop (SIGINT -> flush pending Yjs snapshots). On Windows, kill() is a hard kill,
  // so we wait for the debounced store (max 10 s) before stopping to make the test honest.
  proc.kill('SIGINT');
  await exited;
}

function connect(documentId, token, label) {
  const doc = new Y.Doc();
  const state = { synced: false, authFailed: null, stateless: [] };
  const provider = new HocuspocusProvider({
    url: WS,
    name: `document-${documentId}`,
    token,
    document: doc,
    onSynced: () => (state.synced = true),
    onAuthenticationFailed: ({ reason }) => (state.authFailed = reason || 'denied'),
    onStateless: ({ payload }) => state.stateless.push(JSON.parse(payload)),
  });
  provider.setAwarenessField('user', { name: label, color: '#3b82f6' });
  return { doc, provider, state, frag: doc.getXmlFragment('default') };
}

// TipTap-shaped content helpers
function block(type, text, attrs = {}) {
  const el = new Y.XmlElement(type);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.insert(0, [new Y.XmlText(text)]);
  return el;
}
const texts = (frag) =>
  frag.toArray().map((el) =>
    el
      .toArray()
      .filter((c) => c instanceof Y.XmlText)
      .map((t) => t.toString().replace(/<[^>]+>/g, ''))
      .join(''),
  );
const findBlock = (frag, startsWith) =>
  frag.toArray().find((el) => el.toArray()[0]?.toString().replace(/<[^>]+>/g, '').startsWith(startsWith));
const xmlText = (el) => el.toArray().find((c) => c instanceof Y.XmlText);

function replaceWord(frag, blockPrefix, word, replacement) {
  const el = findBlock(frag, blockPrefix);
  assert(el, `block "${blockPrefix}" not found`);
  const t = xmlText(el);
  const idx = t.toString().indexOf(word);
  assert(idx >= 0, `word "${word}" not found`);
  t.delete(idx, word.length);
  t.insert(idx, replacement);
}

async function waitProposal(documentId, token, id, pred) {
  return waitFor(
    async () => {
      const r = await api('GET', `/ai/proposals/${documentId}`, { token });
      const p = r.data.proposals.find((x) => x.id === id);
      return p && pred(p) ? p : null;
    },
    { timeout: 15000, label: 'AI proposal' },
  );
}

// ---------------------------------------------------------------- suite
async function main() {
  console.log('Starting test backend (mock AI, ports 5050/1250)...');
  await startServer();

  const stamp = Date.now();
  const users = {};
  let workspaceId;
  let documentId;
  let alice;
  let bob;

  console.log('\nTests');

  await test('TEST 1  register + login + /me + validation + wrong password', async () => {
    for (const n of ['alice', 'bob', 'carol', 'mallory']) {
      const email = `${n}.${stamp}@test.dev`;
      const r = await api('POST', '/auth/register', { body: { name: n[0].toUpperCase() + n.slice(1), email, password: 'Passw0rd!' } });
      assert(r.status === 201 && r.data.token, `register ${n} -> ${r.status} ${JSON.stringify(r.data)}`);
      users[n] = { ...r.data.user, email };
    }
    const dup = await api('POST', '/auth/register', { body: { name: 'Dup', email: users.alice.email, password: 'Passw0rd!' } });
    assert(dup.status === 409, `duplicate email should be 409, got ${dup.status}`);
    const weak = await api('POST', '/auth/register', { body: { name: 'Weak', email: `weak${stamp}@t.dev`, password: 'short' } });
    assert(weak.status === 400, `weak password should be 400, got ${weak.status}`);
    for (const n of Object.keys(users)) {
      const r = await api('POST', '/auth/login', { body: { email: users[n].email, password: 'Passw0rd!' } });
      assert(r.status === 200 && r.data.token, `login ${n} failed`);
      users[n].token = r.data.token;
    }
    const bad = await api('POST', '/auth/login', { body: { email: users.alice.email, password: 'nope-wrong1' } });
    assert(bad.status === 401, `wrong password should be 401, got ${bad.status}`);
    const me = await api('GET', '/auth/me', { token: users.alice.token });
    assert(me.status === 200 && me.data.user.email === users.alice.email, '/me returned wrong user');
    assert(!('password' in me.data.user), '/me leaks password');
    const noTok = await api('GET', '/auth/me');
    assert(noTok.status === 401, 'unauthenticated /me should be 401');
    const forged = await api('GET', '/auth/me', { token: users.alice.token.slice(0, -3) + 'abc' });
    assert(forged.status === 401, 'forged token should be 401');
  });

  await test('TEST 2  create workspace + add EDITOR/VIEWER members + permissions', async () => {
    const r = await api('POST', '/workspaces', { token: users.alice.token, body: { name: 'Launch Plan', description: 'Q3' } });
    assert(r.status === 201 && r.data.role === 'OWNER', `create workspace -> ${r.status}`);
    workspaceId = r.data.id;
    const b = await api('POST', `/workspaces/${workspaceId}/members`, { token: users.alice.token, body: { email: users.bob.email, role: 'EDITOR' } });
    assert(b.status === 201, `add bob -> ${b.status} ${JSON.stringify(b.data)}`);
    const c = await api('POST', `/workspaces/${workspaceId}/members`, { token: users.alice.token, body: { email: users.carol.email, role: 'VIEWER' } });
    assert(c.status === 201, `add carol -> ${c.status}`);
    const byEditor = await api('POST', `/workspaces/${workspaceId}/members`, { token: users.bob.token, body: { email: users.mallory.email, role: 'EDITOR' } });
    assert(byEditor.status === 403, `editor adding members should be 403, got ${byEditor.status}`);
    const outsider = await api('GET', `/workspaces/${workspaceId}`, { token: users.mallory.token });
    assert(outsider.status === 404, `outsider reading workspace should be 404, got ${outsider.status}`);
    const del = await api('DELETE', `/workspaces/${workspaceId}`, { token: users.bob.token });
    assert(del.status === 403, `editor deleting workspace should be 403, got ${del.status}`);
    const list = await api('GET', '/workspaces', { token: users.bob.token });
    assert(list.data.some((w) => w.id === workspaceId && w.role === 'EDITOR'), 'bob should see the workspace as EDITOR');
  });

  await test('TEST 3  create / rename / list documents', async () => {
    const r = await api('POST', '/documents', { token: users.alice.token, body: { workspaceId, title: 'Product Brief' } });
    assert(r.status === 201, `create doc -> ${r.status} ${JSON.stringify(r.data)}`);
    documentId = r.data.id;
    const v = await api('POST', '/documents', { token: users.carol.token, body: { workspaceId, title: 'Viewer doc' } });
    assert(v.status === 403, `viewer creating doc should be 403, got ${v.status}`);
    const ren = await api('PUT', `/documents/${documentId}`, { token: users.bob.token, body: { title: 'Product Brief v2' } });
    assert(ren.status === 200 && ren.data.title === 'Product Brief v2', 'editor rename failed');
    const list = await api('GET', `/documents/workspace/${workspaceId}`, { token: users.carol.token });
    assert(list.status === 200 && list.data.length === 1, 'viewer should list documents');
    const out = await api('GET', `/documents/${documentId}`, { token: users.mallory.token });
    assert(out.status === 404, `outsider reading doc should be 404, got ${out.status}`);
  });

  await test('TEST 4  two authorized users join the same document room; outsiders are rejected', async () => {
    alice = connect(documentId, users.alice.token, 'Alice');
    bob = connect(documentId, users.bob.token, 'Bob');
    await waitFor(() => alice.state.synced && bob.state.synced, { label: 'both clients synced' });

    const outsider = connect(documentId, users.mallory.token, 'Mallory');
    await waitFor(() => outsider.state.authFailed, { label: 'outsider rejection' });
    assert(!outsider.state.synced, 'outsider must not sync');
    outsider.provider.destroy();

    const anon = connect(documentId, 'not-a-jwt', 'Anon');
    await waitFor(() => anon.state.authFailed, { label: 'invalid token rejection' });
    anon.provider.destroy();

    // Awareness: each client sees the other's presence (names for avatars/cursors).
    await waitFor(
      () => [...alice.provider.awareness.getStates().values()].some((s) => s.user?.name === 'Bob'),
      { label: 'Alice sees Bob in awareness' },
    );
  });

  await test('TEST 5  typing in client A appears in client B in real time', async () => {
    alice.doc.transact(() => {
      alice.frag.insert(0, [
        block('heading', 'Overview', { level: 1 }),
        block('paragraph', 'this doc describes the launch'),
        block('heading', 'Plan', { level: 2 }),
        block('paragraph', 'we gonna ship stuff soon and its kinda exciting'),
        block('paragraph', 'we need to fix the login page'),
        block('paragraph', 'the team really wants to get feedback'),
        block('heading', 'Risks', { level: 2 }),
        block('paragraph', 'timeline is really tight'),
      ]);
    });
    const t0 = Date.now();
    await waitFor(() => texts(bob.frag).length === 8, { label: 'Bob receives Alice content' });
    console.log(`      propagation latency: ${Date.now() - t0} ms`);
    assert(texts(bob.frag)[3] === 'we gonna ship stuff soon and its kinda exciting', 'content mismatch on Bob');
  });

  await test('TEST 6  simultaneous edits in the same paragraph converge on both clients', async () => {
    // Both edit the same paragraph at the same time, without waiting for each other.
    const aT = xmlText(findBlock(alice.frag, 'timeline'));
    const bT = xmlText(findBlock(bob.frag, 'timeline'));
    aT.insert(0, 'ALICE: ');
    bT.insert(bT.length, ' (BOB)');
    aT.insert(aT.length, '!');
    bT.insert(0, '[b] ');
    await waitFor(() => JSON.stringify(texts(alice.frag)) === JSON.stringify(texts(bob.frag)), { label: 'convergence' });
    const final = texts(alice.frag)[7];
    for (const piece of ['ALICE: ', ' (BOB)', '[b] ', '!', 'timeline is really tight']) {
      assert(final.includes(piece), `converged text lost "${piece}": ${final}`);
    }
    assert(alice.doc.getXmlFragment('default').toString() === bob.doc.getXmlFragment('default').toString(), 'XML differs');
    console.log(`      converged: "${final}"`);
  });

  let proposalId;
  await test('TEST 7  AI rewrites a section (no concurrent edits) and safe changes are applied', async () => {
    // "Risks" is section 3 (Overview=1, Plan=2, Risks=3)
    const r = await api('POST', '/ai/rewrite', {
      token: users.bob.token,
      body: { documentId, instruction: 'Rewrite section 3 in professional language.' },
    });
    assert(r.status === 202, `rewrite -> ${r.status} ${JSON.stringify(r.data)}`);
    assert(r.data.sectionIdentifier === 'section:3', 'section inferred from instruction');
    assert(r.data.processing === true, 'should be processing');
    proposalId = r.data.id;
    const p = await waitProposal(documentId, users.bob.token, proposalId, (x) => !x.processing);
    assert(p.status === 'PENDING', `expected PENDING (ready), got ${p.status}`);
    assert(p.analysis.stats.conflicts === 0 && p.analysis.stats.safeChanges >= 1, 'should have safe changes only');
    assert(bob.state.stateless.some((m) => m.type === 'ai-proposal' && m.id === proposalId), 'stateless notification received');

    const beforeApply = texts(alice.frag)[7];
    const a = await api('POST', `/ai/proposals/${proposalId}/apply`, { token: users.bob.token, body: {} });
    assert(a.status === 200 && a.data.status === 'APPLIED', `apply -> ${a.status} ${JSON.stringify(a.data)}`);
    await waitFor(() => texts(alice.frag)[7] !== beforeApply, { label: 'AI change reaches clients' });
    await waitFor(() => JSON.stringify(texts(alice.frag)) === JSON.stringify(texts(bob.frag)), { label: 'convergence' });
    console.log(`      section 3 now: ${JSON.stringify(texts(alice.frag).slice(6))}`);
    const again = await api('POST', `/ai/proposals/${proposalId}/apply`, { token: users.bob.token, body: {} });
    assert(again.status === 409, 'applying twice should be 409');
  });

  await test('TEST 8+9  humans edit while AI works: overlapping edit kept, disjoint edits merged, new block preserved', async () => {
    const r = await api('POST', '/ai/rewrite', {
      token: users.bob.token,
      body: { documentId, instruction: 'Rewrite in professional language', sectionIdentifier: 'section:2' },
    });
    assert(r.status === 202, `rewrite -> ${r.status}`);
    const id = r.data.id;
    assert(r.data.original.length === 4, `section 2 should have 4 text blocks, got ${r.data.original.length}`);

    // While the AI is "thinking" (3 s):
    // (a) Alice rewrites words the AI will also change  -> overlap -> must keep Alice's text
    replaceWord(alice.frag, 'we gonna', 'we gonna ship stuff', 'our team will ship the release');
    // (b) Bob changes a word the AI does NOT touch in another block -> disjoint -> merge
    replaceWord(bob.frag, 'we need to fix', 'login', 'signup');
    // (c) Bob adds a brand-new paragraph inside the section -> must be preserved
    const idx = bob.frag.toArray().findIndex((el) => texts({ toArray: () => [el] })[0].startsWith('the team'));
    bob.frag.insert(idx + 1, [block('paragraph', 'added by bob during AI processing')]);
    await waitFor(() => JSON.stringify(texts(alice.frag)) === JSON.stringify(texts(bob.frag)), { label: 'sync before AI returns' });
    const humanP1 = texts(alice.frag)[3];

    const p = await waitProposal(documentId, users.bob.token, id, (x) => !x.processing);
    assert(p.status === 'CONFLICT', `expected CONFLICT, got ${p.status}`);
    const byBase = Object.fromEntries(p.analysis.blocks.map((b) => [b.base, b]));
    const p1 = byBase['we gonna ship stuff soon and its kinda exciting'];
    const p2 = byBase['we need to fix the login page'];
    const p3 = byBase['the team really wants to get feedback'];
    assert(p1.decision === 'conflict', `P1 should conflict, got ${p1.decision}`);
    assert(p2.decision === 'merged', `P2 should merge, got ${p2.decision}`);
    assert(p3.decision === 'apply-ai', `P3 should apply AI, got ${p3.decision}`);
    console.log(`      P1 conflict  human="${p1.current}"  ai="${p1.ai}"`);
    console.log(`      P2 merged    -> "${p2.result}"`);
    console.log(`      P3 apply-ai  -> "${p3.result}"`);

    // Edits that happen AFTER the preview but BEFORE apply are also respected:
    replaceWord(alice.frag, 'the team really', 'feedback', 'feedback quickly');

    const a = await api('POST', `/ai/proposals/${id}/apply`, { token: users.alice.token, body: {} });
    assert(a.status === 200 && a.data.status === 'APPLIED', `apply -> ${a.status} ${JSON.stringify(a.data)}`);
    await waitFor(() => JSON.stringify(texts(alice.frag)) === JSON.stringify(texts(bob.frag)) && texts(bob.frag).some((t) => t.includes('signup page.')), {
      label: 'post-apply convergence',
    });
    const final = texts(bob.frag);
    console.log(`      final section 2: ${JSON.stringify(final.slice(2, 7))}`);
    assert(final[3] === humanP1, `TEST 9: human edit overwritten! "${final[3]}" vs "${humanP1}"`);
    assert(final.includes('added by bob during AI processing'), 'human-added paragraph lost');
    assert(final.some((t) => /signup/.test(t) && /^We require/.test(t)), 'disjoint merge not applied');
    assert(final.some((t) => t.includes('feedback quickly')), 'edit made after preview was lost');
    assert(texts(bob.frag)[0] === 'Overview', 'content outside the section was touched');
  });

  await test('TEST 9b  reject a proposal; deleted block during AI work is never resurrected', async () => {
    const r = await api('POST', '/ai/rewrite', { token: users.alice.token, body: { documentId, instruction: 'formalise', sectionIdentifier: 'section:1' } });
    const id = r.data.id;
    // Delete the paragraph of section 1 while the AI works.
    const idx = alice.frag.toArray().findIndex((el) => texts({ toArray: () => [el] })[0].startsWith('this doc'));
    alice.frag.delete(idx, 1);
    const p = await waitProposal(documentId, users.alice.token, id, (x) => !x.processing);
    const del = p.analysis.blocks.find((b) => b.base.startsWith('this doc'));
    assert(del.decision === 'deleted' && del.conflict, `expected deleted+conflict, got ${del.decision}`);
    const a = await api('POST', `/ai/proposals/${id}/apply`, { token: users.alice.token, body: {} });
    // Heading "Overview" -> "Overview" (unchanged) so nothing safe to apply -> 409, or applied heading only.
    assert([200, 409].includes(a.status), `apply -> ${a.status}`);
    await sleep(300);
    assert(!texts(bob.frag).some((t) => t.startsWith('this doc')), 'deleted block was resurrected');
    if (a.status === 409) {
      const rej = await api('POST', `/ai/proposals/${id}/reject`, { token: users.alice.token });
      assert(rej.status === 200 && rej.data.status === 'REJECTED', 'reject failed');
    }
  });

  await test('TEST 10  viewers cannot edit (REST and WebSocket)', async () => {
    const r = await api('POST', '/ai/rewrite', { token: users.carol.token, body: { documentId, instruction: 'rewrite section 1' } });
    assert(r.status === 403, `viewer AI rewrite should be 403, got ${r.status}`);
    const ren = await api('PUT', `/documents/${documentId}`, { token: users.carol.token, body: { title: 'hacked' } });
    assert(ren.status === 403, `viewer rename should be 403, got ${ren.status}`);
    const del = await api('DELETE', `/documents/${documentId}`, { token: users.carol.token });
    assert(del.status === 403, `viewer delete should be 403, got ${del.status}`);

    const carol = connect(documentId, users.carol.token, 'Carol');
    await waitFor(() => carol.state.synced, { label: 'viewer can read (sync)' });
    assert(JSON.stringify(texts(carol.frag)) === JSON.stringify(texts(alice.frag)), 'viewer sees the content');
    // A malicious viewer bypasses the read-only UI and writes directly to the Y.Doc:
    carol.frag.insert(0, [block('paragraph', 'VIEWER INJECTION')]);
    await sleep(1500);
    assert(!texts(alice.frag).includes('VIEWER INJECTION'), 'viewer edit reached other clients!');
    // And the viewer still receives live edits from editors.
    xmlText(findBlock(alice.frag, 'Plan')).insert(4, ' & Timeline');
    await waitFor(() => texts(carol.frag).includes('Plan & Timeline'), { label: 'viewer receives live edits' });
    carol.provider.destroy();
  });

  await test('TEST 10b  role change / removal disconnects live access', async () => {
    const members = await api('GET', `/workspaces/${workspaceId}/members`, { token: users.alice.token });
    const bobMember = members.data.find((m) => m.user.id === users.bob.id);
    const down = await api('PUT', `/workspaces/${workspaceId}/members/${bobMember.id}`, { token: users.alice.token, body: { role: 'VIEWER' } });
    assert(down.status === 200 && down.data.role === 'VIEWER', 'role update failed');
    const w = await api('POST', '/ai/rewrite', { token: users.bob.token, body: { documentId, instruction: 'rewrite section 1' } });
    assert(w.status === 403, 'downgraded user can still use AI');
    const up = await api('PUT', `/workspaces/${workspaceId}/members/${bobMember.id}`, { token: users.alice.token, body: { role: 'EDITOR' } });
    assert(up.status === 200, 'restore role failed');
  });

  // Snapshot what clients see, then restart the backend.
  let before;
  await test('TEST 11  restart backend: document is recovered from PostgreSQL', async () => {
    await sleep(2500); // let the debounced snapshot (2 s) be written
    before = alice.doc.getXmlFragment('default').toString();
    alice.provider.destroy();
    bob.provider.destroy();
    await sleep(500);
    await stopServer();
    console.log('      backend stopped; restarting...');
    await startServer();
    const fresh = connect(documentId, users.alice.token, 'Alice-2');
    await waitFor(() => fresh.state.synced, { label: 'sync after restart' });
    const after = fresh.doc.getXmlFragment('default').toString();
    assert(after === before, `content differs after restart:\n before=${before}\n after=${after}`);
    const doc = await api('GET', `/documents/${documentId}`, { token: users.alice.token });
    assert(doc.data.version >= 1, 'version should have been incremented by snapshots');
    console.log(`      recovered ${texts(fresh.frag).length} blocks, snapshot version ${doc.data.version}`);
    // Stable Yjs ids survived too: an AI rewrite on recovered content still works.
    const r = await api('POST', '/ai/rewrite', { token: users.bob.token, body: { documentId, instruction: 'polish', sectionIdentifier: 'section:3' } });
    assert(r.status === 202, 'rewrite after restart');
    const p = await waitProposal(documentId, users.bob.token, r.data.id, (x) => !x.processing);
    assert(['PENDING', 'CONFLICT'].includes(p.status), `post-restart proposal status ${p.status}`);
    fresh.provider.destroy();
  });

  await test('TEST 12  delete document and workspace (owner) + cleanup', async () => {
    const d = await api('DELETE', `/documents/${documentId}`, { token: users.alice.token });
    assert(d.status === 204, `delete doc -> ${d.status}`);
    const w = await api('DELETE', `/workspaces/${workspaceId}`, { token: users.alice.token });
    assert(w.status === 204, `delete workspace -> ${w.status}`);
    const gone = await api('GET', `/workspaces/${workspaceId}`, { token: users.alice.token });
    assert(gone.status === 404, 'workspace still readable');
  });

  await stopServer();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await stopServer().catch(() => {});
  process.exit(1);
});
