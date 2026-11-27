# Cowrite — Shared Workspace for Humans and AI Agents

A full-stack collaborative document workspace where **several people edit the same document in real time** and an **AI agent rewrites sections while they keep typing** — without ever silently overwriting human work.

- **Real-time co-editing** with Yjs CRDTs, TipTap and a Hocuspocus WebSocket server (live cursors, presence, offline/reconnect).
- **AI section rewriting** through any OpenAI-compatible API, local Ollama, or a clearly labelled mock provider.
- **Version-aware three-way merge** (BASE / AI / CURRENT) that applies only safe, non-overlapping AI changes and turns overlaps into reviewable conflicts.
- **JWT auth + role-based access** (Owner / Editor / Viewer), enforced on every REST route *and* on the WebSocket.

---

## Table of contents

1. [Problem statement](#1-problem-statement)
2. [Features](#2-features)
3. [Technology stack](#3-technology-stack)
4. [System architecture](#4-system-architecture)
5. [Folder structure](#5-folder-structure)
6. [PostgreSQL setup](#6-postgresql-setup)
7. [Environment configuration](#7-environment-configuration)
8. [Installation](#8-installation)
9. [Running the app](#9-running-the-app)
10. [API endpoints](#10-api-endpoints)
11. [Real-time collaboration](#11-real-time-collaboration)
12. [AI integration](#12-ai-integration)
13. [Three-way merge & conflict resolution](#13-three-way-merge--conflict-resolution)
14. [Testing](#14-testing)
15. [Screenshots](#15-screenshots)
16. [Design note — scaling to 20,000 live documents and 100 editors per document](#design-note--scaling-to-20000-live-documents-and-100-editors-per-document)
17. [Known limitations](#known-limitations)

---

## 1. Problem statement

Collaborative editors solve *human ↔ human* concurrency: CRDTs such as Yjs guarantee that every replica converges. AI agents introduce a different problem. An agent reads a section, thinks for several seconds, and then returns a rewrite of **text that may no longer exist in that form**. Naively replacing the section with the AI answer would erase everything people typed in the meantime.

This project builds a shared workspace in which humans and AI agents edit the same documents, and in which **a stale AI response can never overwrite human edits**.

## 2. Features

| Area | Implemented |
| --- | --- |
| Auth | Register, login, JWT access tokens, bcrypt (12 rounds), persistent login after refresh, logout, profile & password change |
| Roles | `OWNER` (full control), `EDITOR` (edit docs, use AI), `VIEWER` (read-only — enforced server side on REST **and** WebSocket) |
| Workspaces | Create, list, open, update, delete (owner), add members by email, change roles, remove members / leave |
| Documents | Create, list, open, rename, delete, last-updated time, snapshot version |
| Editor | TipTap: headings, paragraphs, bold, italic, underline, strike, bullet & numbered lists, blockquotes, undo/redo (Yjs-aware) |
| Collaboration | Yjs CRDT sync over Hocuspocus, one room per document (`document-<uuid>`), live cursors with names/colours, presence avatars, sync status, auto-reconnect, persistence in PostgreSQL, recovery after restart |
| AI agent | Rewrite a selection, a heading section ("section 3") or the whole document; runs asynchronously; proposal preview (original / AI / current), conflict warnings, apply safe changes, reject, per-block "accept AI anyway", optional auto-apply of safe changes |
| Security | JWT verification, membership checks on every operation, zod input validation, Helmet, CORS allow-list, rate limiting (auth, AI, global), safe error handling, WebSocket auth + read-only viewers, kicking sessions on role change/removal |

## 3. Technology stack

**Frontend:** React 19, Vite 8, Tailwind CSS 4, React Router 7, Axios, TipTap 3 (`@tiptap/extension-collaboration`, `@tiptap/extension-collaboration-caret`), Yjs, `@hocuspocus/provider`, Lucide icons, Sonner toasts.

**Backend:** Node.js 24, Express 5, PostgreSQL 17, Prisma 6, jsonwebtoken, bcryptjs, zod, Helmet, express-rate-limit, `@hocuspocus/server` + `@hocuspocus/extension-database` (v4), Yjs, `node-diff3`, `diff`.

> Prisma 6 is used deliberately: Prisma 7 generates a TypeScript-only client and requires driver adapters, which does not fit a plain-JavaScript backend.

## 4. System architecture

```
 Browser (React + TipTap)                         Node.js backend (one process)
 ┌────────────────────────────┐   REST + JWT    ┌───────────────────────────────────────┐
 │ Pages / Auth / Workspaces  │ ──────────────▶ │ Express  :5000  /api/*                │
 │ AI sidebar (proposals)     │ ◀────────────── │  routes → controllers → services      │
 │                            │                 │  auth · workspace · document · ai     │
 │ TipTap ⇄ Y.Doc             │   WebSocket     │                                       │
 │ HocuspocusProvider         │ ◀════════════▶  │ Hocuspocus :1234  (Yjs rooms)         │
 │  (token, awareness,        │   Yjs sync +    │  onAuthenticate: JWT + membership     │
 │   stateless messages)      │   awareness     │  VIEWER ⇒ read-only connection        │
 └────────────────────────────┘                 │  Database ext: fetch / store snapshot │
                                                │                                       │
                                                │ AI service ──▶ OpenAI-compatible API  │
                                                │   (direct connection to live Y.Doc)   │   / Ollama / mock
                                                └──────────────┬────────────────────────┘
                                                               │ Prisma
                                                        ┌──────▼──────┐
                                                        │ PostgreSQL  │  users, workspaces,
                                                        │ "Sharedtask"│  members, documents,
                                                        └─────────────┘  snapshots, AI edits
```

The AI service talks to the **same in-memory Y.Doc** that collaborators are connected to (via Hocuspocus `openDirectConnection`), so AI changes are broadcast to every editor like any other edit and are persisted the same way.

## 5. Folder structure

```
shared-workspace/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma               # User, Workspace, WorkspaceMember, Document, DocumentSnapshot, AIEdit
│   │   └── migrations/                 # generated by `prisma migrate dev`
│   ├── src/
│   │   ├── config/                     # env.js (validated env), prisma.js
│   │   ├── controllers/                # auth, workspace, document, ai (thin HTTP layer)
│   │   ├── routes/index.js             # all /api routes + validation + rate limits
│   │   ├── middleware/                 # auth (JWT), validate (zod), rateLimit, errorHandler
│   │   ├── services/
│   │   │   ├── auth / workspace / document / permission services
│   │   │   ├── ai.service.js           # AI workflow: capture BASE → AI → analyse → apply
│   │   │   └── ai/
│   │   │       ├── providers.js        # openai-compatible, ollama, mock
│   │   │       ├── merge.js            # three-way merge (pure, testable)
│   │   │       └── ydoc.js             # section resolution + surgical Y.XmlText edits
│   │   ├── sockets/collaboration.js    # Hocuspocus server, auth, persistence, room helpers
│   │   ├── utils/                      # ApiError, helpers (jwt, room names), validators
│   │   ├── app.js                      # Express app
│   │   └── server.js                   # boots DB, Hocuspocus, HTTP; graceful shutdown
│   ├── tests/run-all.js                # end-to-end backend suite (real WebSocket clients)
│   ├── .env / .env.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/                 # ui kit, Modals, ProtectedRoute, Logo
│   │   ├── context/                    # AuthContext, WorkspacesContext
│   │   ├── editor/                     # CollaborativeEditor, Toolbar, AISidebar, ProposalCard
│   │   ├── hooks/                      # useCollaboration (Hocuspocus), useFetch
│   │   ├── layouts/                    # AppLayout, AuthLayout
│   │   ├── pages/                      # Login, Register, Dashboard, Workspace, DocumentEditor, Profile, NotFound
│   │   ├── services/api.js             # axios instance + typed endpoint helpers
│   │   ├── utils/                      # formatting, colours, word diff
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env / .env.example             # only public URLs — no secrets
│   └── package.json
├── e2e/browser-test.mjs                # Playwright test with 3 real browser sessions
├── docs/screenshots/                   # captured by the browser test
├── README.md
└── .gitignore
```

## 6. PostgreSQL setup

The project uses a local PostgreSQL database:

| Setting | Value |
| --- | --- |
| Database | `Sharedtask` |
| Host / Port | `localhost` / `5432` |
| User / Password | `postgres` / `root` |

```bash
# create the database once (or use pgAdmin → Create → Database → "Sharedtask")
psql -U postgres -h localhost -c 'CREATE DATABASE "Sharedtask";'

cd backend
npx prisma migrate deploy   # apply the committed migrations
# (during development: npx prisma migrate dev)
```

`DATABASE_URL="postgresql://postgres:root@localhost:5432/Sharedtask?schema=public"` lives in `backend/.env` only.

## 7. Environment configuration

### `backend/.env`

| Variable | Purpose | Example |
| --- | --- | --- |
| `PORT` | REST API port | `5000` |
| `COLLAB_PORT` | Hocuspocus WebSocket port | `1234` |
| `CLIENT_URL` | CORS allow-list (comma separated) | `http://localhost:5173,http://localhost:5174` |
| `DATABASE_URL` | PostgreSQL connection | see above |
| `JWT_SECRET` | HMAC secret (≥ 32 chars in production) | random 96 hex chars |
| `JWT_EXPIRES_IN` | Token lifetime | `7d` |
| `AI_PROVIDER` | `openai` \| `ollama` \| `mock` | `openai` |
| `AI_API_KEY` | Key for the OpenAI-compatible API (`OPENAI_API_KEY` also accepted) | `sk-...` |
| `AI_BASE_URL` | Base URL of the OpenAI-compatible API | `https://api.openai.com/v1`, `https://openrouter.ai/api/v1` |
| `AI_MODEL` | Model name — **not hardcoded**, always configurable | provider specific |
| `AI_TIMEOUT_MS` | Provider timeout | `60000` |
| `AI_FALLBACK_TO_MOCK` | Use the mock provider if the real one fails (labelled in the UI) | `true` |
| `MOCK_AI_DELAY_MS` | Artificial latency of the mock, to demo editing during AI work | `8000` |
| `OLLAMA_BASE_URL` | Local Ollama | `http://localhost:11434` |

If `AI_PROVIDER=openai` but no key/model is configured, the backend automatically uses the **mock** provider and says so in the UI.

> A ChatGPT (chat.openai.com) subscription does **not** include API credits. Any OpenAI-compatible endpoint works (OpenAI, OpenRouter, Groq, LM Studio, vLLM…), as does a free local Ollama model.

### `frontend/.env`

```
VITE_API_URL=http://localhost:5000/api
VITE_COLLAB_URL=ws://localhost:1234
```

The frontend never sees API keys; all AI calls go through the backend.

## 8. Installation

Requirements: Node.js ≥ 20 (tested on 24), PostgreSQL ≥ 14 (tested on 17).

```bash
cd shared-workspace

# backend
cd backend
npm install
cp .env.example .env        # then edit secrets / AI settings
npx prisma migrate deploy   # creates the tables in "Sharedtask"
npx prisma generate

# frontend
cd ../frontend
npm install
cp .env.example .env
```

## 9. Running the app

```bash
# terminal 1 — API (http://localhost:5000/api) + collaboration server (ws://localhost:1234)
cd backend
npm run dev        # or: npm start

# terminal 2 — React app (http://localhost:5173)
cd frontend
npm run dev
```

### Demo data (optional)

```bash
cd backend
npm run seed
```

This loads ready-made demo content. It is safe to re-run: it only deletes and recreates accounts on the `@demo.cowrite.dev` domain and never touches real accounts.

| Login (password `Demo@1234`) | Role highlights |
| --- | --- |
| `aarav@demo.cowrite.dev` — Aarav Shah | Owner of *Product Launch 2026*, editor in *Engineering Handbook*, **viewer** in *Customer Research* |
| `priya@demo.cowrite.dev` — Priya Patel | Owner of *Engineering Handbook*, editor in *Product Launch 2026* |
| `rahul@demo.cowrite.dev` — Rahul Mehta | Editor in *Product Launch 2026*, **viewer** in *Engineering Handbook* |
| `sneha@demo.cowrite.dev` — Sneha Iyer | Owner of *Customer Research*, **viewer** in *Product Launch 2026* |
| `vikram@demo.cowrite.dev` — Vikram Rao | Editor in *Engineering Handbook* and *Customer Research* |

It creates 3 workspaces and 8 documents with real rich text (headings, bold/italic, lists, quotes), stored as Yjs snapshots exactly like the editor saves them. The *Launch Brief* document also has AI history: one applied proposal, one rejected proposal, and one **open conflict proposal** (2 safe changes, 1 conflict with a human edit). Use that open proposal to demo the review flow.

### Manual demo

Open the app, register two accounts (e.g. one in a normal and one in a private window), create a workspace with the first, invite the second as **Editor**, and open the same document in both windows.

Health check: `GET http://localhost:5000/api/health` → database status, collaboration URL and the active AI provider.

## 10. API endpoints

All routes except register/login/health require `Authorization: Bearer <jwt>`. Identity is always taken from the token, never from the request body.

| Method | Route | Role | Description |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | — | Create account → `{ user, token }` (rate limited) |
| POST | `/api/auth/login` | — | Log in → `{ user, token }` (rate limited) |
| GET | `/api/auth/me` | any | Current user |
| PUT | `/api/auth/me` | any | Update display name |
| PUT | `/api/auth/password` | any | Change password |
| POST | `/api/workspaces` | any | Create workspace (caller becomes OWNER) |
| GET | `/api/workspaces` | any | My workspaces with role and counts |
| GET | `/api/workspaces/:id` | VIEWER+ | Workspace with members and documents |
| PUT | `/api/workspaces/:id` | OWNER | Update name/description |
| DELETE | `/api/workspaces/:id` | OWNER | Delete workspace (cascades) |
| POST | `/api/workspaces/:id/members` | OWNER | Add member by email + role |
| GET | `/api/workspaces/:id/members` | VIEWER+ | List members |
| PUT | `/api/workspaces/:id/members/:memberId` | OWNER | Change role (live sessions reconnect with the new role) |
| DELETE | `/api/workspaces/:id/members/:memberId` | OWNER / self | Remove member or leave |
| GET | `/api/documents/dashboard` | any | Counts + recent documents |
| POST | `/api/documents` | EDITOR+ | Create document |
| GET | `/api/documents/workspace/:workspaceId` | VIEWER+ | List documents |
| GET | `/api/documents/:id` | VIEWER+ | Document metadata + caller role |
| PUT | `/api/documents/:id` | EDITOR+ | Rename |
| DELETE | `/api/documents/:id` | OWNER or creator | Delete (closes the live room) |
| POST | `/api/ai/rewrite` | EDITOR+ | Start an AI rewrite → `202` with a PENDING proposal (rate limited per user) |
| GET | `/api/ai/proposals/:documentId` | VIEWER+ | Proposals with **live** merge analysis |
| GET | `/api/ai/sections/:documentId` | VIEWER+ | Heading outline of the live document |
| POST | `/api/ai/proposals/:id/apply` | EDITOR+ | Apply safe changes (`{ acceptAi: [blockId] }` to explicitly accept AI text for conflicting blocks) |
| POST | `/api/ai/proposals/:id/reject` | EDITOR+ | Reject (also cancels a proposal still being generated) |

**WebSocket:** `ws://localhost:1234`, room name `document-<documentId>`, token = JWT.

## 11. Real-time collaboration

- Each document is an isolated **Yjs room** `document-<uuid>` on the Hocuspocus server. TipTap's Collaboration extension binds the ProseMirror editor to the `Y.XmlFragment("default")` of a `Y.Doc`; there is no hand-written sync algorithm.
- **Concurrency & convergence** are provided by the Yjs CRDT: concurrent inserts/deletes from any number of clients merge deterministically, so every replica converges to the same state.
- **Authorization on connect:** `onAuthenticate` verifies the JWT, loads the document and checks workspace membership. Non-members are rejected; **viewers get a read-only connection**, so the server drops any update they send even if they bypass the UI.
- **Presence:** the awareness protocol carries `{ name, color, id }` per client — rendered as coloured carets with name labels and as avatars in the top bar.
- **Reconnect:** the provider reconnects with exponential backoff; edits made while offline are kept in the local Y.Doc and merged on reconnect. The top bar shows *Connecting / Syncing / Saved / Offline — reconnecting*.
- **Persistence:** the Hocuspocus Database extension stores the encoded Yjs state (`Y.encodeStateAsUpdate`) in `DocumentSnapshot` with a debounce of 2 s (max 10 s) — never on every keystroke. Each snapshot increments `Document.version`; the latest 20 snapshots are kept. On load, the latest snapshot is restored, so documents survive server restarts (including Yjs item ids, which the AI merge relies on). Shutdown (`SIGINT/SIGTERM`) flushes pending snapshots.
- **Server push:** AI proposal state changes are sent to the room as Hocuspocus *stateless* messages, so every collaborator's AI panel updates instantly.

## 12. AI integration

1. The user selects text (→ `blocks:A-B`), picks a heading section (→ `section:N`) or the whole document (→ `all`), and writes an instruction. Writing "section 3" in the instruction also works.
2. `POST /api/ai/rewrite` reads the **live** server-side Y.Doc and captures the **BASE**: every text block (paragraph / heading / list item) of the section with its **stable Yjs item id**, its text, the document version and the Yjs state vector. An `AIEdit` row is stored (`PENDING`) and the request returns `202` immediately.
3. In the background the backend sends the instruction + blocks to the configured provider with a strict JSON contract: `{"blocks": [...]}` with exactly one rewritten string per input block.
4. **Humans keep editing** the whole time — the document is never locked.
5. When the answer arrives the backend runs the three-way merge against the **current** live document and stores the analysis: `PENDING` (all safe) or `CONFLICT` (overlaps).
6. The AI panel shows, per block, *Original (when AI started)*, *AI suggestion* (word diff) and *Current document*, a conflict warning, and **Apply safe changes** / **Reject** buttons. The analysis refreshes live while people type.
7. **Apply** re-runs the merge against the latest state inside **one synchronous Yjs transaction** and writes the result as minimal word-level edits, so the update is atomic with respect to concurrent human edits and preserves formatting of untouched text.

Providers (`backend/src/services/ai/providers.js`):

- `openai` — any OpenAI-compatible `/chat/completions` endpoint (`AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`).
- `ollama` — `POST {OLLAMA_BASE_URL}/api/chat` with `format: "json"` (e.g. `AI_MODEL=llama3.2`).
- `mock` — deterministic offline "professionaliser" (expands contractions, replaces informal words, fixes capitalisation/punctuation) with configurable delay. It is always labelled *mock* in the UI. With `AI_FALLBACK_TO_MOCK=true` it is also used — and labelled *mock (fallback)* with the provider error — when the real provider fails (e.g. free-tier rate limits).

## 13. Three-way merge & conflict resolution

```
BASE    = text of each block when the AI started   (captured with its Yjs item id)
AI      = AI rewrite of each base block
CURRENT = live text of the *same* block (found by id) when the answer arrives / when applying
```

Because blocks are found by their **Yjs item id** rather than by position, the merge still targets the right paragraph after people insert, delete or move content around it. Per block (`backend/src/services/ai/merge.js`):

| Situation | Decision | Effect |
| --- | --- | --- |
| AI did not change the block | `ai-unchanged` | keep CURRENT |
| Humans did not touch the block (CURRENT = BASE) | `apply-ai` | **safe** — take AI |
| Humans already wrote what the AI wrote | `same` | nothing to do |
| Both changed it, in **disjoint word ranges** | `merged` | **safe** — word-level diff3 of CURRENT/BASE/AI |
| Both changed **overlapping words** | `conflict` | keep CURRENT (human wins), needs review |
| A human deleted the block | `deleted` | stay deleted — never resurrected |
| AI returned a different number of blocks | `structural` | whole proposal is a conflict; cannot be applied |

New blocks that humans add inside the section are not part of BASE, so they are never touched. Content outside the section is never touched. The AI result is never applied as a whole-document or whole-section replacement.

A reviewer may explicitly tick **"Replace with the AI version for this block"** on a conflicting block — that is a deliberate human decision, recorded as `resolution: reviewer-accepted-ai` in the merge report. Without it, human text always wins.

Example (from the automated test, AI request on section 2 while two people edit):

| Block | Human edit during AI work | Result |
| --- | --- | --- |
| `we gonna ship stuff soon…` | rewrote the same words | **conflict** — human text kept |
| `we need to fix the login page` | changed `login` → `signup` (AI changed other words) | **merged** → `We require to resolve the signup page.` |
| `the team really wants to get feedback` | none | **apply-ai** |
| new paragraph added by a human | — | preserved |

## 14. Testing

### Backend end-to-end suite (`backend/tests/run-all.js`)

Spawns its own backend (ports 5050/1250, mock AI with 3 s latency) on the real PostgreSQL database and drives it with HTTP calls and **real Yjs clients over WebSockets** (HocuspocusProvider) — the same protocol browsers use.

```bash
cd backend && npm test
```

Result of the last run: **13/13 passed** — registration/login/validation, workspaces & permissions, documents, two clients in one room + outsider/invalid-token rejection + awareness, real-time propagation (~100 ms locally), concurrent edits in the same paragraph converging, AI rewrite with safe apply, **AI while humans edit (conflict kept / disjoint merge / new block preserved / edit after preview respected)**, deleted block never resurrected, viewers blocked on REST and WebSocket (direct Y.Doc writes dropped by the server), role downgrade, **backend restart with recovery from PostgreSQL**, deletion cleanup.

### Browser end-to-end test (`e2e/browser-test.mjs`)

Playwright + Chromium with three isolated browser sessions (owner, editor, viewer) using the real UI; also produces the screenshots below.

```bash
cd e2e && npm install && npx playwright install chromium
APP_URL=http://localhost:5173 node browser-test.mjs
```

Result of the last run: **11/11 passed, no browser console errors.** The run used the real OpenRouter model (`baidu/ernie-5.5-flash-preview:free`), which answered in about 3 seconds.

| # | Scenario (real UI, three browser sessions) | Result |
| --- | --- | --- |
| 1 | Register, persistent login after refresh, login error message | ✅ |
| 2 | Create workspace, invite an editor and a viewer | ✅ |
| 3 | Create a document | ✅ |
| 4 | Two authorized users open the same document; presence avatars | ✅ |
| 5 | Typing in browser one appears in browser two (≈20–70 ms locally) | ✅ |
| 6 | Simultaneous typing (including in the same paragraph) converges | ✅ |
| 7+8 | AI rewrites section 2 while a human edits a paragraph of that section | ✅ |
| 9 | Applying the AI result keeps the human edit (conflict kept, untouched paragraph rewritten) | ✅ |
| 10 | Viewer sees live updates but cannot edit (contenteditable off, server drops writes, no AI form) | ✅ |
| 11 | Fresh session after reload gets identical content from the server | ✅ |

Example from that run: the untouched paragraph became *"The login page must be resolved before release."*, while the paragraph Alice edited during the AI request stayed exactly *"we gonna ship stuff soon and its kinda exciting (alice: confirmed for June 3)"*.

**Bug caught by the browser test and fixed:** refreshing the page logged the user out, because a React effect returned `logout` as its cleanup function.

## 15. Screenshots

Captured automatically by the browser test (`docs/screenshots/`):

| | |
| --- | --- |
| ![Register](docs/screenshots/01-register.png) | ![Dashboard](docs/screenshots/08-dashboard.png) |
| ![Workspace](docs/screenshots/09-workspace.png) | ![Two users editing](docs/screenshots/03-editor-two-users.png) |
| ![AI working](docs/screenshots/04-ai-working.png) | ![AI proposal review with conflict](docs/screenshots/05-ai-proposal-review.png) |
| ![AI safe changes applied](docs/screenshots/06-ai-applied.png) | ![Viewer read-only](docs/screenshots/07-viewer-readonly.png) |
| ![Demo data dashboard](docs/screenshots/10-demo-dashboard.png) | ![Demo Launch Brief with open AI conflict](docs/screenshots/11-demo-launch-brief.png) |

---

## Design Note — Scaling to 20,000 Live Documents and 100 Editors per Document

> **Scope.** Items marked ✅ are implemented in this MVP. Items marked 🧭 are the proposed production architecture. The MVP has been tested locally with a handful of concurrent clients; it has **not** been load-tested with 20,000 documents or 100 editors per document.

**1. Yjs CRDT + WebSocket rooms for concurrent editing.** ✅ Every document is a Yjs CRDT, synchronised over WebSockets through Hocuspocus. CRDT merges are commutative and idempotent, so the server never has to serialise edits or lock the document, and 100 concurrent editors converge without coordination. Clients batch updates and awareness, keeping message rates proportional to actual typing.

**2. Isolated document rooms.** ✅ One room per document (`document-<uuid>`): updates and awareness are fanned out only to that room's connections, so load scales with *active documents × editors per document* rather than with total users. 🧭 Idle rooms are unloaded from memory (Hocuspocus does this when the last client leaves), which bounds memory to *live* documents — at ~20k live documents of typical size this is a few GB spread across nodes.

**3. Horizontal scaling of collaboration servers.** 🧭 Run N stateless Hocuspocus nodes behind a WebSocket-aware load balancer with **room affinity** (consistent hashing on the document id), so most rooms live on exactly one node. For rooms whose clients land on different nodes (failover, very large rooms) use `@hocuspocus/extension-redis` (Redis pub/sub) to relay Yjs and awareness updates between nodes. The REST API scales independently; the AI workers become a separate queue-driven service (e.g. BullMQ/SQS) that opens direct connections to the room's node.

**4. Persistence: updates + periodic snapshots in PostgreSQL.** ✅ Debounced (2 s / max 10 s) encoded snapshots per document with a monotonic version and bounded history; recovery after restart is tested. 🧭 At scale, append incremental Yjs updates to an `update log` table (or a log stream) for durability between snapshots, compact them into a snapshot every N updates or minutes, partition the snapshot/update tables by document id hash, move old snapshots to object storage, and use PgBouncer for connection pooling.

**5. Connection management, authorization and backpressure.** ✅ JWT + membership check on every WebSocket connection, server-enforced read-only for viewers, sessions closed on role change/removal, rate limits on auth and AI. 🧭 For 100-editor rooms: cap connections per room and per user, set `maxPayload` and unauthenticated-queue limits (already configurable in Hocuspocus), throttle awareness broadcasts (cursor updates at ~10 Hz), drop or coalesce awareness for slow consumers, monitor `bufferedAmount` and disconnect clients that cannot keep up (they resync on reconnect thanks to Yjs state vectors), and cache membership/role lookups with short TTLs and invalidation on change.

**6. Version-aware AI patches and conflict detection.** ✅ AI edits are captured against a BASE (block ids + text + state vector + version), merged with a three-way merge against the CURRENT state inside one Yjs transaction, applied as minimal diffs, and conflicts are surfaced for human review — a stale AI response cannot overwrite human changes. 🧭 With many editors and agents per document, run AI jobs through a per-document queue, attach proposals to Yjs *relative positions* for sub-block precision, expire proposals whose BASE is too far behind the current version, and persist the merge report for auditability (already stored per proposal).

---

## Known limitations

- **Granularity:** the merge works on text blocks (paragraphs, headings, list items, code blocks) and words. Formatting the AI might want to add (e.g. bold) is not proposed; inline formatting of unchanged text is preserved, and inserted text inherits the formatting on its left.
- **Structure:** if the AI returns a different number of blocks than it received, the proposal is marked as a structural conflict and cannot be applied (by design).
- **Invites:** members are added by email and must already have an account (no email delivery).
- **Tokens:** a single JWT access token (7 days, stored in `localStorage`); no refresh-token rotation or server-side revocation list.
- **Single process:** REST API, collaboration server and AI jobs share one Node.js process; the multi-node setup in the design note is not implemented.
- **Free AI tiers:** free OpenRouter models are often rate-limited upstream; with `AI_FALLBACK_TO_MOCK=true` the workflow still completes using the clearly labelled mock provider.
