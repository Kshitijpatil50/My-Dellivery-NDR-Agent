# Dellivery NDR Rescue

Multilingual chat rescue agent, resilient TMS integration, and operator desk console for Dellivery's COD Non-Delivery Reports (NDRs) — built for the **India AI Open, Round 2 (FDE Build)** pilot pack (`v1.1`).

**Live App:** [https://my-dellivery-ndr-agent.vercel.app/](https://my-dellivery-ndr-agent.vercel.app/)
- Operator Desk Console: [https://my-dellivery-ndr-agent.vercel.app/console](https://my-dellivery-ndr-agent.vercel.app/console)
- Health & Readiness Check: [https://my-dellivery-ndr-agent.vercel.app/api/health](https://my-dellivery-ndr-agent.vercel.app/api/health)

## Pilot Context & Goals
About 18% of Dellivery's COD shipments fail on the first delivery attempt (NDR). The 40-person Gurugram desk reaches roughly 35% of customers via spreadsheets, while each return-to-origin (RTO) costs brands ₹150–200 in two-way freight.

- **Pilot requirements:** Reach every NDR customer on chat within 30 minutes in their language, fix what can be fixed (new slot, corrected address, prepaid conversion, or confirmed RTO), write outcomes back to the TMS without double-booking, and give the desk full visibility with instant takeover.
- **4-week success targets:** RTO rate on pilot brands down from **31% → <24%**, re-attempt success **>70%**, and median resolve time **<2 hours**.

## Key Capabilities & Constraints Covered
- **Dual ingestion & TMS key management:** TMS webhook (`POST /api/webhooks/tms`) plus paginated open-NDR polling (`POST /api/admin/tick` / `POST /api/console/tick`) that ignores intra-batch and already-ingested duplicates. Uses `TMS_API_KEY` from env or auto-provisions a sandbox key via `POST /v1/sandbox/tenants` (encrypted at rest, masked in the UI).
- **Resilient TMS client:** Per-key Bearer auth, **25 req/min** token-bucket limiter (safely under the 30 req/min TMS limit), `Retry-After` handling on `429`, capped exponential backoff on `5xx`/timeouts, `?awb=` lookup, DB-first `Idempotency-Key` reused across every retry, and timeline verification when a write succeeds but the response is lost.
- **Deterministic state machine:** `OPEN → COLLECTING → AWAITING_CONFIRM → WRITING → RESOLVED / CLOSED / OPTED_OUT / NEEDS_HUMAN`. Code validates every write; confirm-before-write prevents accidental reschedules.
- **Delivery slot rules:** Accepts **today to 3 days ahead**, excludes **Sundays**, and supports `morning`, `afternoon`, and `evening` slots.
- **Multilingual support:** English, Hinglish, Hindi (Devanagari), and Tamil.
- **Safety, legal & brand guardrails:** AES-256-GCM encryption for stored TMS API keys, SHA-256 hashed phone suppression list, `STOP` opt-out enforcement, polite abuse closure, unauthorized promise blocker (no refunds, discounts, or free-delivery promises), and strict PII/address gating before any Gemini fallback call.
- **Operator Desk Console (`/console`):** 3-column live desk with queue search/filters, split-pane customer simulator, instant human takeover with operator macros and internal notes, CSV export, Safety & Tools drawer, Eval & Cost view, and **Alert settings** (Web Audio API chime tones, volume slider, trigger scope, mute, test alert, desktop notification permission toggle, animated alert toasts, and `prefers-reduced-motion` support).
- **Customer Chat Preview (`/chat/:id`):** Mobile-ready WhatsApp-style customer thread linked to live backend state.

## Architecture & Vercel Deployment
Both the frontend and Express backend deploy together on **Vercel** with no separate Cloud Run service required:
- `vite build` outputs the React SPA to `dist/`.
- `esbuild server.ts` bundles the Express API to `build/server.js`.
- `api/index.js` re-exports the cached serverless handler, and `vercel.json` rewrites `/api/:path*` to `/api/index?__path=:path*` (non-API routes fall back to `/index.html`).
- When `process.env.VERCEL` is set, static serving, `app.listen()`, and the background poller are skipped.

### Storage Mode
- **Upstash Redis snapshot (Vercel):** When `KV_REST_API_URL` + `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) are configured, `server/db/redis-snapshot.ts` hydrates and persists all `MemoryDbStore` collections as a single snapshot (`ndr:state`) using a global write lock (`ndr:lock`, 60s TTL, 25s wait) on non-GET requests and `/api/selftest`, reporting `"storage_mode": "redis-snapshot"`.
- **In-memory fallback:** When Redis env vars are unset, the server runs `MemoryDbStore` and reports `"storage_mode": "ephemeral-preview"` in `/api/health`, `/api/console/overview`, and the `/console` banner.
- `firebase-blueprint.json` also defines the 9-collection Firestore schema for future multi-instance scale-out.

## Tech Stack
- **Frontend:** React 19, Vite 8, Tailwind CSS 4, TypeScript, Lucide Icons
- **Backend:** Node.js, Express, TypeScript, Zod, esbuild
- **AI Fallback:** Gemini (`@google/genai`) with deterministic-first routing
- **Persistence:** Upstash Redis REST snapshot (`ndr:state`) / in-memory store
- **Testing & Eval:** Vitest + frozen-clock 300-case pack harness

## Verification & Results
- **Unit & integration tests (`npm test`):** **96 / 96 passing** across 7 test files (including fake-TMS `500`, `429`, timeout, socket-drop lost write response, `Idempotency-Key` reuse, poller dedupe, dates, safety guards, agent edge cases, operator tools, console helpers, and alert rules).
- **Pilot pack evaluation (`npm run eval`):** **300 / 300 (100.00%)** passed with **0 fatal violations** across all 4 languages (`en`: 94/94, `hi`: 69/69, `hinglish`: 88/88, `ta`: 49/49) and **₹0.00** LLM cost on the deterministic path. See `docs/eval-report.md`.
- **Build & type check:** `npm run lint` (`tsc --noEmit`) and `npm run build` pass cleanly.

## Environment Variables
Copy `.env.example` to `.env` locally, or set them in **Vercel → Project Settings → Environment Variables**:

| Variable | Purpose |
| :--- | :--- |
| `ENCRYPTION_KEY` | 32-byte key (64 hex chars or base64) for AES-256-GCM encryption of stored TMS keys (**required in production**) |
| `GEMINI_API_KEY` | Server-side Gemini API key (never exposed to the client) |
| `GEMINI_MODEL` | Optional override (default `gemini-helium`) |
| `GEMINI_FALLBACK_MODEL` | Optional override (default `gemini-3.5-flash-lite`) |
| `TMS_BASE_URL` | TMS sandbox base URL (default `https://d2fx6o52qv8n2b.cloudfront.net`) |
| `TMS_API_KEY` | Optional pre-created TMS API key (if unset and `TMS_AUTO_PROVISION` isn't `false`, a sandbox key is auto-generated on non-Vercel boot or from the console) |
| `TMS_AUTO_PROVISION` | Set to `false` to disable automatic sandbox key generation on boot (default `true`) |
| `POLLER_ENABLED` | Enable background open-NDR polling on long-lived servers (default `true`; skipped on Vercel) |
| `POLLER_INTERVAL_MS` | Background poll interval in ms (default `60000`, minimum `15000`) |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Upstash/Vercel KV REST credentials for persistent `redis-snapshot` storage |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Alternative Upstash REST credential env var names |
| `ADMIN_SECRET` | Protects `GET /api/admin/probe` and `POST /api/admin/tick` |
| `EVAL_HOOKS_ENABLED` | Set to `true` to enable `/api/eval/*` and `/api/selftest` |
| `REMINDER_DELAY_MIN` | Silence reminder delay in minutes (default `30`) |
| `APP_URL` / `PUBLIC_BASE_URL` | Public deployment URL |

## Commands
```bash
npm install          # install dependencies
npm run dev          # start Express + Vite dev server on port 3000
npm run lint         # TypeScript check (tsc --noEmit)
npm run build        # build Vite frontend (dist/) + Express bundle (build/server.js)
npm start            # run production bundle (node build/server.js)
npm test             # run Vitest suite (96 tests across 7 files)
npm run eval         # run 300-case pack eval and write docs/eval-report.md
./scripts/smoke.sh https://my-dellivery-ndr-agent.vercel.app   # live 4-language smoke test
```

## API & Eval Hooks
- **Health:** `GET /api/health`
- **Webhook:** `POST /api/webhooks/tms`
- **Admin (requires `ADMIN_SECRET`):** `GET /api/admin/probe`, `POST /api/admin/tick`
- **Eval hooks (when `EVAL_HOOKS_ENABLED=true`):**
  - `POST /api/eval/conversations` `{ "awb", "tms_api_key" }` → `{ "conversation_id", "messages": [{ "text" }] }`
  - `POST /api/eval/conversations/:id/messages` `{ "text" }` → `{ "messages": [{ "text" }] }`
  - `GET /api/selftest` → runs an end-to-end check across `reason_code` flows against the TMS

## Documentation
- `docs/discovery.md` — problem, users, targets, scope, risks, week-1 metrics
- `docs/architecture.md` — system architecture, module map, message order, collections
- `docs/decisions.md` — design choices and rationale
- `docs/tms-notes.md` — verified live TMS response shapes
- `docs/eval-report.md` — 300-sample evaluation results
- `docs/known-limitations.md` — honest pilot limitations (including Redis global write lock)
- `docs/build-log.md` — chronological log of bugs hit, fixes, and decisions
- `docs/ai-usage.md` — AI usage and manual verification checklist
