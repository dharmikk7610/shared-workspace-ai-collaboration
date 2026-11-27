/**
 * Visual check of the seeded demo data (run after `npm run seed` in backend/).
 *   APP_URL=http://localhost:5174 node seed-check.mjs
 */
import { chromium } from 'playwright';

const APP = process.env.APP_URL || 'http://localhost:5174';
const errors = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(15000);
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${APP}/login`);
await page.fill('#email', 'aarav@demo.cowrite.dev');
await page.fill('#password', 'Demo@1234');
await page.click('button[type=submit]');
await page.waitForURL(`${APP}/`);
await page.getByText('Recent documents').waitFor();
await page.getByText('Launch Brief').first().waitFor();
const stats = await page.locator('p.text-2xl').allInnerTexts();
console.log('dashboard stats (workspaces, documents, AI edits):', stats.join(', '));
await page.screenshot({ path: '../docs/screenshots/10-demo-dashboard.png' });

await page.getByText('Launch Brief').first().click();
await page.locator('.tiptap h1', { hasText: 'Cowrite 2.0 Launch Brief' }).waitFor();
console.log('bold runs rendered:', await page.locator('.tiptap strong').count(), '| list items:', await page.locator('.tiptap li').count(), '| blockquotes:', await page.locator('.tiptap blockquote').count());
await page.locator('text=Conflict').first().waitFor();
await page.waitForTimeout(800);
await page.screenshot({ path: '../docs/screenshots/11-demo-launch-brief.png' });

// Apply the seeded conflict proposal: safe blocks change, Priya's edited paragraph must stay.
const human = 'we need to fix the onboarding flow before the public beta, it is really confusing right now';
await page.getByRole('button', { name: /Apply safe/ }).first().click();
await page.getByText(/Applied \d/).first().waitFor();
await page.waitForTimeout(800);
const text = await page.locator('.tiptap').innerText();
console.log('human edit preserved:', text.includes(human));
console.log('safe AI change applied:', text.includes('We will ship in three waves'));
console.log('browser errors:', errors.filter((e) => !/401|403|Failed to load/.test(e)).length ? errors : 'none');
await browser.close();
