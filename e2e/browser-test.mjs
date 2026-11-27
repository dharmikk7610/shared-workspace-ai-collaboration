/**
 * Real-browser end-to-end test (Playwright + Chromium).
 * Three isolated browser sessions (Alice = owner, Bob = editor, Carol = viewer) use the actual UI.
 *
 *   APP_URL=http://localhost:5174 node browser-test.mjs
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const APP = process.env.APP_URL || 'http://localhost:5174';
const API = process.env.API_URL || 'http://localhost:5000/api';
const SHOTS = path.resolve('../docs/screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

const stamp = Date.now();
const PASSWORD = 'Passw0rd!';
const results = [];
const consoleErrors = [];

async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
    console.log(`  ✖ ${name}\n      ${err.message.slice(0, 900)}`);
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m);
};
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });

async function newSession(browser, label) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(`[${label}] ${m.text()}`));
  page.on('pageerror', (e) => consoleErrors.push(`[${label}] pageerror: ${e.message}`));
  return page;
}

async function registerViaApi(name, email) {
  const r = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password: PASSWORD }),
  });
  assert(r.status === 201, `register ${name} failed: ${r.status}`);
}

async function loginUi(page, email) {
  await page.goto(`${APP}/login`);
  await page.fill('#email', email);
  await page.fill('#password', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForURL(`${APP}/`);
}

// Strip collaborator caret labels (they differ per viewer) before comparing content.
const editorText = (page) =>
  page.locator('.tiptap').evaluate((el) => {
    const c = el.cloneNode(true);
    c.querySelectorAll('.collaboration-carets__caret').forEach((n) => n.remove());
    document.body.appendChild(c);
    const t = c.innerText;
    c.remove();
    return t.replace(/\s*\n\s*/g, '\n').trim();
  });

async function main() {
  const browser = await chromium.launch();
  const alice = await newSession(browser, 'alice');
  const bob = await newSession(browser, 'bob');
  const carol = await newSession(browser, 'carol');
  const emails = { alice: `alice.${stamp}@demo.dev`, bob: `bob.${stamp}@demo.dev`, carol: `carol.${stamp}@demo.dev` };
  let docUrl;

  console.log('\nBrowser tests');

  await test('TEST 1  register in the UI, persistent login after refresh, logout/login', async () => {
    await alice.goto(`${APP}/register`);
    await shot(alice, '01-register');
    await alice.fill('#name', 'Alice Owner');
    await alice.fill('#email', emails.alice);
    await alice.fill('#password', PASSWORD);
    await alice.click('button[type=submit]');
    await alice.waitForURL(`${APP}/`);
    await alice.getByText('Alice 👋').waitFor();
    await alice.reload();
    await alice.getByText('Alice 👋').waitFor({ timeout: 8000 }); // session restored from token
    await registerViaApi('Bob Editor', emails.bob);
    await registerViaApi('Carol Viewer', emails.carol);
    await loginUi(bob, emails.bob);
    await loginUi(carol, emails.carol);
    // Wrong password shows an error.
    const tmp = await newSession(browser, 'tmp');
    await tmp.goto(`${APP}/login`);
    await tmp.fill('#email', emails.bob);
    await tmp.fill('#password', 'wrong-pass1');
    await tmp.click('button[type=submit]');
    await tmp.getByText('Invalid email or password').waitFor();
    await shot(tmp, '02-login-error');
    await tmp.context().close();
  });

  await test('TEST 2  create workspace and invite an editor and a viewer in the UI', async () => {
    await alice.getByRole('button', { name: 'New workspace', exact: true }).click();
    await alice.fill('#ws-name', 'Product Launch');
    await alice.fill('#ws-desc', 'Launch plan for Q3, written by humans and AI agents together.');
    await alice.getByRole('dialog').getByRole('button', { name: 'Create workspace' }).click();
    await alice.waitForURL(/\/workspaces\//);
    await alice.getByRole('heading', { name: 'Product Launch' }).waitFor();
    for (const [email, role] of [
      [emails.bob, 'EDITOR'],
      [emails.carol, 'VIEWER'],
    ]) {
      await alice.getByRole('button', { name: 'Invite', exact: true }).click();
      await alice.fill('#inv-email', email);
      await alice.selectOption('#inv-role', role);
      await alice.getByRole('dialog').getByRole('button', { name: 'Send invite' }).click();
      await alice.getByText(`added as ${role.toLowerCase()}`).waitFor();
    }
    await alice.reload();
    await alice.getByText('Bob Editor').waitFor();
    await alice.getByText('Carol Viewer').waitFor();
  });

  await test('TEST 3  create a document', async () => {
    await alice.getByRole('button', { name: 'New document' }).first().click();
    await alice.fill('#doc-title', 'Launch Brief');
    await alice.getByRole('dialog').getByRole('button', { name: 'Create & open' }).click();
    await alice.waitForURL(/\/documents\//);
    docUrl = alice.url();
    await alice.locator('.tiptap').waitFor();
    await alice.getByTestId('sync-status').getByText('Saved').waitFor({ timeout: 10000 });
  });

  await test('TEST 4  two authorized users open the same document; presence avatars shown', async () => {
    await bob.goto(docUrl);
    await bob.locator('.tiptap').waitFor();
    await bob.getByTestId('sync-status').getByText('Saved').waitFor({ timeout: 10000 });
    await alice.waitForFunction(() => document.querySelectorAll('[data-testid=presence] span[title]').length >= 2, null, { timeout: 8000 });
    const names = await alice.locator('[data-testid=presence] span[title]').evaluateAll((els) => els.map((e) => e.title));
    assert(names.some((n) => n.startsWith('Bob')), `Alice should see Bob, saw ${names}`);
  });

  await test('TEST 5  typing in browser one appears in browser two', async () => {
    await alice.locator('.tiptap').click();
    // Markdown-style input rules create headings.
    await alice.keyboard.type('# Launch Brief');
    await alice.keyboard.press('Enter');
    await alice.keyboard.type('this doc describes our launch plan');
    await alice.keyboard.press('Enter');
    await alice.keyboard.type('## Plan');
    await alice.keyboard.press('Enter');
    await alice.keyboard.type('we gonna ship stuff soon and its kinda exciting');
    await alice.keyboard.press('Enter');
    await alice.keyboard.type('we need to fix the login page before release');
    await alice.keyboard.press('Enter');
    await alice.keyboard.type('## Risks');
    await alice.keyboard.press('Enter');
    await alice.keyboard.type('the timeline is really tight');
    const t0 = Date.now();
    await bob.locator('.tiptap h2', { hasText: 'Risks' }).waitFor({ timeout: 5000 });
    await bob.locator('.tiptap p', { hasText: 'really tight' }).waitFor({ timeout: 5000 });
    console.log(`      visible in Bob's browser after ~${Date.now() - t0} ms`);
    assert((await bob.locator('.tiptap h1').innerText()) === 'Launch Brief', 'H1 not synced');
  });

  await test('TEST 6  simultaneous typing in both browsers converges', async () => {
    const aP = alice.locator('.tiptap p', { hasText: 'really tight' });
    const bP = bob.locator('.tiptap p', { hasText: 'this doc describes' });
    await aP.click();
    await alice.keyboard.press('End');
    await bP.click();
    await bob.keyboard.press('End');
    await Promise.all([alice.keyboard.type(' [alice typing at the same time]', { delay: 15 }), bob.keyboard.type(' [bob typing too]', { delay: 15 })]);
    // and both type into the SAME paragraph
    await bob.locator('.tiptap p', { hasText: 'really tight' }).click();
    await bob.keyboard.press('Home');
    await alice.keyboard.press('End');
    await Promise.all([alice.keyboard.type(' A1A2A3', { delay: 20 }), bob.keyboard.type('B1B2B3 ', { delay: 20 })]);
    await alice.waitForTimeout(800);
    const [a, b] = [await editorText(alice), await editorText(bob)];
    assert(a === b, `editors diverged:\nA=${a}\nB=${b}`);
    for (const s of ['[alice typing at the same time]', '[bob typing too]', 'A1A2A3', 'B1B2B3']) assert(a.includes(s), `lost "${s}"`);
    await shot(alice, '03-editor-two-users');
  });

  let rewriteStarted;
  await test('TEST 7+8  AI rewrites section 2 while a human edits the same section', async () => {
    // Bob asks the AI to rewrite section 2 ("Plan").
    await bob.selectOption('#ai-target', 'section:2');
    await bob.fill('#ai-instruction', 'Rewrite section 2 in professional language.');
    await bob.getByRole('button', { name: /^Rewrite section 2/ }).click();
    rewriteStarted = Date.now();
    // TEST 8: while the AI is working, Alice edits a paragraph of the same section.
    const p = alice.locator('.tiptap p', { hasText: 'we gonna ship' });
    await p.click();
    await alice.keyboard.press('End');
    await alice.keyboard.type(' (alice: confirmed for June 3)');
    await bob.getByText('AI working').first().waitFor({ timeout: 5000 }).catch(() => {});
    await shot(bob, '04-ai-working');
    await bob.locator('text=/Ready to review|Conflict$/').first().waitFor({ timeout: 70000 });
    console.log(`      AI answered after ${Date.now() - rewriteStarted} ms`);
    await bob.waitForTimeout(1500); // live analysis refresh
    await shot(bob, '05-ai-proposal-review');
  });

  await test('TEST 9  applying the AI result does not overwrite the human edit', async () => {
    const before = await editorText(alice);
    assert(before.includes('(alice: confirmed for June 3)'), 'human edit missing before apply');
    await bob.getByRole('button', { name: /Apply safe/ }).first().click();
    await bob.getByText(/Applied|Nothing safe to apply/).first().waitFor({ timeout: 10000 });
    await alice.waitForTimeout(1000);
    const after = await editorText(alice);
    assert(after.includes('(alice: confirmed for June 3)'), `HUMAN EDIT LOST after AI apply:\n${after}`);
    assert(after === (await editorText(bob)), 'editors diverged after apply');
    assert(after.includes('Launch Brief') && after.includes('Risks'), 'content outside section damaged');
    const fixLine = after.split('\n').find((l) => /login page/i.test(l));
    console.log(`      untouched paragraph after AI: "${fixLine}"`);
    console.log(`      human-edited paragraph kept : "${after.split('\n').find((l) => l.includes('alice: confirmed'))}"`);
    await shot(bob, '06-ai-applied');
  });

  await test('TEST 10  viewer sees live content but cannot edit', async () => {
    await carol.goto(docUrl);
    await carol.locator('.tiptap').waitFor();
    await carol.getByText('read-only mode').waitFor();
    const editable = await carol.locator('.tiptap').getAttribute('contenteditable');
    assert(editable === 'false', `viewer editor contenteditable=${editable}`);
    const before = await editorText(alice);
    await carol.locator('.tiptap').click();
    await carol.keyboard.type('VIEWER WAS HERE');
    await carol.waitForTimeout(1000);
    assert(!(await editorText(alice)).includes('VIEWER WAS HERE'), 'viewer edit reached editors');
    assert((await editorText(alice)) === before, 'document changed by viewer');
    assert((await carol.locator('#ai-instruction').count()) === 0, 'viewer has AI form');
    // live updates still reach the viewer
    await alice.locator('.tiptap h2', { hasText: 'Risks' }).click();
    await alice.keyboard.press('End');
    await alice.keyboard.type(' and Mitigations');
    await carol.locator('.tiptap h2', { hasText: 'Risks and Mitigations' }).waitFor({ timeout: 5000 });
    await shot(carol, '07-viewer-readonly');
  });

  await test('TEST 11  reload: content is recovered from the server', async () => {
    await alice.waitForTimeout(2500); // debounced snapshot
    const before = await editorText(alice);
    const fresh = await newSession(browser, 'alice-2');
    await loginUi(fresh, emails.alice);
    await fresh.goto(docUrl);
    await fresh.locator('.tiptap h2', { hasText: 'Risks and Mitigations' }).waitFor({ timeout: 8000 });
    assert((await editorText(fresh)) === before, 'content differs on a fresh session');
    await fresh.goto(`${APP}/`);
    await fresh.getByText('Launch Brief').first().waitFor();
    await shot(fresh, '08-dashboard');
    await fresh.goto(docUrl.replace(/documents\/.*/, '') + 'profile');
    await fresh.context().close();
  });

  await test('Workspace page screenshot', async () => {
    await alice.getByRole('link', { name: 'Product Launch' }).first().click();
    await alice.getByRole('heading', { name: 'Product Launch' }).waitFor();
    await shot(alice, '09-workspace');
  });

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  const realErrors = consoleErrors.filter((e) => !/401|403|Failed to load resource/.test(e));
  console.log(`\nBrowser console errors: ${realErrors.length ? '\n  ' + realErrors.slice(0, 10).join('\n  ') : 'none'}`);
  console.log(`\n${results.length - failed.length}/${results.length} passed. Screenshots: ${SHOTS}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
