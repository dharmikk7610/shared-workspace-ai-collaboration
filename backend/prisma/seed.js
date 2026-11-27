/**
 * Demo data seed.
 *
 *   npm run seed
 *
 * Creates demo users, workspaces with mixed roles, documents with real rich-text content
 * (stored exactly like the editor stores it: an encoded Yjs snapshot of TipTap's
 * Y.XmlFragment "default") and AI proposal history (applied, rejected, and one open
 * conflict to review).
 *
 * Idempotent: every user on the demo email domain is deleted first (cascades to their
 * workspaces, documents, snapshots and AI edits), then everything is recreated.
 * Real (non-demo) accounts are never touched.
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import * as Y from 'yjs';
import { PrismaClient } from '@prisma/client';
import { extractUnits, listSections } from '../src/services/ai/ydoc.js';
import { threeWayMerge } from '../src/services/ai/merge.js';

const prisma = new PrismaClient();
const DOMAIN = 'demo.cowrite.dev';
const PASSWORD = 'Demo@1234';

const daysAgo = (d, h = 0) => new Date(Date.now() - d * 86400000 - h * 3600000);

// ------------------------------------------------------------------ TipTap-shaped Yjs content
// Text runs: 'plain' or { t: 'text', bold, italic, underline }
function text(runs) {
  // The XmlText is not attached to a document yet, so its length cannot be read:
  // track the insert offset ourselves (inserts are queued and replayed in order).
  const xt = new Y.XmlText();
  let pos = 0;
  // Every run states all marks explicitly (null = off); otherwise Yjs would inherit the
  // formatting of the text on its left.
  for (const r of runs) {
    const run = typeof r === 'string' ? { t: r } : r;
    xt.insert(pos, run.t, {
      bold: run.bold ? {} : null,
      italic: run.italic ? {} : null,
      underline: run.underline ? {} : null,
    });
    pos += run.t.length;
  }
  return xt;
}
function el(name, attrs, children) {
  const e = new Y.XmlElement(name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.insert(0, children);
  return e;
}
const h = (level, s) => el('heading', { level }, [text([s])]);
const p = (...runs) => el('paragraph', {}, [text(runs)]);
const ul = (...items) => el('bulletList', {}, items.map((i) => el('listItem', {}, [p(...[].concat(i))])));
const ol = (...items) => el('orderedList', { start: 1 }, items.map((i) => el('listItem', {}, [p(...[].concat(i))])));
const quote = (...runs) => el('blockquote', {}, [p(...runs)]);
const b = (t) => ({ t, bold: true });
const i = (t) => ({ t, italic: true });
const u = (t) => ({ t, underline: true });

function buildDoc(blocks) {
  const doc = new Y.Doc();
  doc.getXmlFragment('default').insert(0, blocks());
  return doc;
}

// ------------------------------------------------------------------ demo content
const USERS = [
  { key: 'aarav', name: 'Aarav Shah' },
  { key: 'priya', name: 'Priya Patel' },
  { key: 'rahul', name: 'Rahul Mehta' },
  { key: 'sneha', name: 'Sneha Iyer' },
  { key: 'vikram', name: 'Vikram Rao' },
];

const WORKSPACES = [
  {
    name: 'Product Launch 2026',
    description: 'Everything for the Cowrite 2.0 launch: positioning, marketing and the release checklist.',
    owner: 'aarav',
    members: { priya: 'EDITOR', rahul: 'EDITOR', sneha: 'VIEWER' },
    age: 12,
    documents: [
      {
        title: 'Launch Brief',
        creator: 'aarav',
        age: 0.1,
        content: () => [
          h(1, 'Cowrite 2.0 Launch Brief'),
          p('Owner: ', b('Aarav Shah'), ' · Target date: ', b('15 January 2026'), ' · Status: ', i('in progress')),
          h(2, 'Overview'),
          // Result of the APPLIED AI proposal seeded below (bold kept on untouched words).
          p('Cowrite 2.0 enables teams and AI agents to edit the same document simultaneously. Its headline capability is ', b('safe AI rewriting'), ': the agent never overwrites what a person is typing.'),
          h(2, 'Goals'),
          ul(
            ['Reach ', b('5,000'), ' weekly active workspaces within 90 days'],
            'Convert 8% of free teams to the paid plan',
            'Cut time-to-first-document below two minutes',
          ),
          h(2, 'Plan'),
          p('we gonna ship stuff in three waves and its kinda exciting for the whole team'),
          p('we need to fix the onboarding flow before the public beta, it is really confusing right now'),
          p('marketing wants to start the campaign maybe two weeks before launch'),
          h(2, 'Risks'),
          ul('Free AI providers rate-limit heavy usage', 'Holiday season may slow down enterprise sign-offs'),
          quote(i('"Humans always win a conflict with the AI." — product principle #1')),
        ],
      },
      {
        title: 'Marketing Plan',
        creator: 'priya',
        age: 1,
        content: () => [
          h(1, 'Marketing Plan — Q1'),
          p('This plan covers channels, messaging and budget for the Cowrite 2.0 launch.'),
          h(2, 'Messaging'),
          p(b('Tagline: '), i('One document. Humans and AI agents, writing together.')),
          p('the main thing we wanna show is that the AI helps you but doesnt mess up your work'),
          h(2, 'Channels'),
          ol(
            [b('Product Hunt'), ' launch on day one'],
            'Founder posts on LinkedIn and X',
            'Webinar: "Writing with AI agents without losing control"',
            'Partner newsletters (3 confirmed)',
          ),
          h(2, 'Budget'),
          p('Total budget is ', b('₹12,00,000'), ', split 50% paid social, 30% content, 20% events.'),
        ],
      },
      {
        title: 'Release Checklist',
        creator: 'rahul',
        age: 3,
        content: () => [
          h(1, 'Release Checklist'),
          h(2, 'Before release'),
          ul(
            'Load test collaboration server with 100 editors per document',
            'Rotate production secrets and API keys',
            'Run database migrations on staging',
            ['Sign-off from ', b('Security'), ' and ', b('Legal')],
          ),
          h(2, 'Release day'),
          ol('Deploy backend (blue/green)', 'Deploy frontend', 'Smoke-test login, editor and AI agent', 'Announce in #general'),
          h(2, 'After release'),
          p('Monitor error rate and WebSocket reconnects for ', u('48 hours'), '.'),
        ],
      },
    ],
  },
  {
    name: 'Engineering Handbook',
    description: 'How the engineering team works: onboarding, code review and incident response.',
    owner: 'priya',
    members: { aarav: 'EDITOR', vikram: 'EDITOR', rahul: 'VIEWER' },
    age: 30,
    documents: [
      {
        title: 'Onboarding Guide',
        creator: 'priya',
        age: 2,
        content: () => [
          h(1, 'Welcome to Engineering 👋'),
          p('This guide gets you from laptop to first merged pull request in your first week.'),
          h(2, 'Day 1'),
          ul('Get access to GitHub, Slack and the staging environment', 'Pair with your onboarding buddy', 'Run the app locally (backend + frontend)'),
          h(2, 'Day 2–3'),
          p('pick a small bug from the good-first-issue label and try to fix it, ask lots of questions its totally ok'),
          h(2, 'Day 4–5'),
          p('Ship your first pull request. Every PR needs ', b('one approval'), ' and green CI before merge.'),
        ],
      },
      {
        title: 'Code Review Guidelines',
        creator: 'vikram',
        age: 6,
        content: () => [
          h(1, 'Code Review Guidelines'),
          quote('Review the code, not the person.'),
          h(2, 'What reviewers check'),
          ol('Correctness and edge cases', 'Security: auth, input validation, secrets', 'Tests for new behaviour', 'Readability and naming'),
          h(2, 'Response time'),
          p('Aim to give a first review within ', b('one working day'), '. Small PRs get faster reviews.'),
        ],
      },
      {
        title: 'Incident Response Runbook',
        creator: 'aarav',
        age: 9,
        content: () => [
          h(1, 'Incident Response Runbook'),
          h(2, 'Severity levels'),
          ul([b('SEV1'), ' — product down for everyone'], [b('SEV2'), ' — major feature broken'], [b('SEV3'), ' — minor issue with a workaround']),
          h(2, 'First 15 minutes'),
          ol('Acknowledge the alert', 'Open an incident channel', 'Assign an incident commander', 'Post a status page update'),
          h(2, 'After the incident'),
          p('Write a blameless post-mortem within ', b('3 days'), '.'),
        ],
      },
    ],
  },
  {
    name: 'Customer Research',
    description: 'Interview notes and personas from customer discovery.',
    owner: 'sneha',
    members: { aarav: 'VIEWER', vikram: 'EDITOR' },
    age: 20,
    documents: [
      {
        title: 'Interview Notes — Q3',
        creator: 'sneha',
        age: 4,
        content: () => [
          h(1, 'Interview Notes — Q3'),
          p(i('12 interviews with team leads at companies of 10–200 people.')),
          h(2, 'Key findings'),
          ul(
            'Teams already paste text into ChatGPT and copy it back — and lose edits',
            ['The biggest fear is ', b('AI silently overwriting'), " a colleague's work"],
            'Reviewers want to see what changed before accepting',
          ),
          h(2, 'Quotes'),
          quote('"If the AI touches my paragraph while I am typing, I want to know."'),
          quote('"Show me the diff and let me decide."'),
        ],
      },
      {
        title: 'Persona: Small Business Owner',
        creator: 'vikram',
        age: 8,
        content: () => [
          h(1, 'Persona: Meera, small business owner'),
          p(b('Age: '), '38 · ', b('Team: '), '6 people · ', b('Tools: '), 'Google Docs, WhatsApp, Tally'),
          h(2, 'Needs'),
          ul('Write proposals and policies quickly', 'Keep one source of truth for the team', 'Professional tone without hiring a writer'),
          h(2, 'Frustrations'),
          p('she doesnt have time to fix formatting and stuff and the docs get really messy when many people edit'),
        ],
      },
    ],
  },
];

// ------------------------------------------------------------------ AI history for the Launch Brief
function aiHistory(doc) {
  const sections = listSections(doc);
  const plan = sections.find((s) => s.title === 'Plan');
  const overview = sections.find((s) => s.title === 'Overview');
  const planUnits = extractUnits(doc, plan).filter((x) => x.text.trim());
  const overviewUnits = extractUnits(doc, overview).filter((x) => x.text.trim());

  // 1) Open CONFLICT proposal: Rahul asked the AI to rewrite "Plan" while Priya was editing
  //    the second paragraph (her edit is what the document contains now).
  const base = planUnits.map((x) =>
    x.text.startsWith('we need to fix')
      ? { ...x, text: 'we need to fix the onboarding flow before beta, it is really confusing' } // text before Priya's edit
      : x,
  );
  const ai = [
    'Plan',
    'We will ship in three waves, and the whole team is excited about the release.',
    'We must resolve the onboarding issues before the beta, as the current flow is confusing.',
    'Marketing intends to start the campaign approximately two weeks before launch.',
  ];
  const current = new Map(planUnits.map((x) => [x.id, x.text]));
  const conflictReport = threeWayMerge({ baseUnits: base, aiTexts: ai, currentById: current });

  // 2) APPLIED proposal on "Overview" (history).
  const ovAi = [
    'Overview',
    'Cowrite 2.0 enables teams and AI agents to edit the same document simultaneously. Its headline capability is safe AI rewriting: the agent never overwrites what a person is typing.',
  ];
  const ovBase = overviewUnits.map((x, k) => (k === 1 ? { ...x, text: 'Cowrite 2.0 lets teams and AI agents edit the same doc at once. The big feature is safe AI rewriting, the agent never overwrites what people type.' } : x));
  const appliedReport = threeWayMerge({ baseUnits: ovBase, aiTexts: ovAi, currentById: new Map(ovBase.map((x) => [x.id, x.text])) });
  appliedReport.blocks.forEach((blk) => blk.changesDocument && (blk.applied = true));
  appliedReport.appliedCount = appliedReport.blocks.filter((blk) => blk.applied).length;

  return [
    {
      requester: 'rahul',
      instruction: 'Rewrite section 3 in professional language.',
      sectionIdentifier: 'section:3',
      label: `Section 3: Plan`,
      units: base,
      proposed: ai,
      status: 'CONFLICT',
      report: conflictReport,
      age: 0.05,
    },
    {
      requester: 'aarav',
      instruction: 'Make the overview more professional.',
      sectionIdentifier: 'section:1',
      label: 'Section 1: Overview',
      units: ovBase,
      proposed: ovAi,
      status: 'APPLIED',
      report: appliedReport,
      age: 1,
    },
    {
      requester: 'priya',
      instruction: 'Make the risks sound less alarming.',
      sectionIdentifier: 'section:4',
      label: 'Section 4: Risks',
      units: [],
      proposed: [],
      status: 'REJECTED',
      report: null,
      age: 2,
    },
  ];
}

// ------------------------------------------------------------------ main
async function main() {
  console.log('Seeding demo data...');
  const removed = await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
  if (removed.count) console.log(`  removed ${removed.count} previous demo users (and their data)`);

  const hash = await bcrypt.hash(PASSWORD, 12);
  const users = {};
  for (const [k, u] of USERS.entries()) {
    users[u.key] = await prisma.user.create({
      data: { name: u.name, email: `${u.key}@${DOMAIN}`, password: hash, createdAt: daysAgo(40 - k * 2) },
    });
  }

  let docCount = 0;
  let aiCount = 0;
  for (const ws of WORKSPACES) {
    const workspace = await prisma.workspace.create({
      data: {
        name: ws.name,
        description: ws.description,
        ownerId: users[ws.owner].id,
        createdAt: daysAgo(ws.age),
        members: {
          create: [
            { userId: users[ws.owner].id, role: 'OWNER', joinedAt: daysAgo(ws.age) },
            ...Object.entries(ws.members).map(([k, role], n) => ({ userId: users[k].id, role, joinedAt: daysAgo(ws.age - 1, n) })),
          ],
        },
      },
    });

    for (const d of ws.documents) {
      const ydoc = buildDoc(d.content);
      const document = await prisma.document.create({
        data: {
          title: d.title,
          workspaceId: workspace.id,
          createdBy: users[d.creator].id,
          version: 1,
          createdAt: daysAgo(d.age + 3),
          updatedAt: daysAgo(d.age),
          snapshots: { create: { version: 1, snapshotData: Buffer.from(Y.encodeStateAsUpdate(ydoc)), createdAt: daysAgo(d.age) } },
        },
      });
      docCount++;

      if (d.title === 'Launch Brief') {
        for (const e of aiHistory(ydoc)) {
          await prisma.aIEdit.create({
            data: {
              documentId: document.id,
              requestedBy: users[e.requester].id,
              sectionIdentifier: e.sectionIdentifier,
              instruction: e.instruction,
              originalContent: JSON.stringify({ label: e.label, units: e.units }),
              proposedContent: e.proposed.length ? JSON.stringify(e.proposed) : null,
              baseVersion: 1,
              status: e.status,
              provider: 'mock',
              model: 'mock-rewriter (seed data)',
              mergeReport: e.report ?? undefined,
              createdAt: daysAgo(e.age),
              resolvedAt: e.status === 'CONFLICT' ? null : daysAgo(e.age),
            },
          });
          aiCount++;
        }
      }
    }
    console.log(`  workspace "${ws.name}" — ${ws.documents.length} documents`);
  }

  console.log(`\nDone: ${USERS.length} users, ${WORKSPACES.length} workspaces, ${docCount} documents, ${aiCount} AI proposals.`);
  console.log(`\nLog in with any of these (password: ${PASSWORD}):`);
  for (const u of USERS) console.log(`  ${u.key}@${DOMAIN}  (${u.name})`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
