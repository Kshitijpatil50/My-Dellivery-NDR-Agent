# Dellivery NDR Rescue

Multilingual chat rescue agent and desk console for Dellivery's COD Non-Delivery Reports (NDRs). Built with Express + TypeScript, React + Vite + Tailwind CSS, Zod, Vitest, and Gemini (`@google/genai`) fallback, backed by a unified `DbStore` designed for Firestore on Cloud Run.

## Key Capabilities
- **Dual ingestion:** TMS webhook (`POST /api/webhooks/tms`) plus paginated polling (`POST /api/admin/tick` / console proxy `POST /api/console/tick`).
- **Deterministic state machine:** `OPEN → COLLECTING → AWAITING_CONFIRM → WRITING → RESOLVED/CLOSED/OPTED_OUT/NEEDS_HUMAN`. Code decides every write; confirm-before-write prevents wrong reschedules.
- **Multilingual support:** English, Hinglish, Hindi (Devanagari), and Tamil.
- **Safety & privacy:** AES-256-GCM encryption for per-request TMS API keys, SHA-256 hashed phone suppression list, STOP opt-out, polite abuse closure, unauthorized promise guard, and strict PII/address gate before any Gemini call.
- **Resilient TMS client:** 25 req/min per-key token bucket, `Retry-After` + jittered backoff, persistent `idempotency_ledger`, synchronous in-flight dedupe, and lost-response timeline verification.
- **Operator UI:** Landing (`/`), 3-column desk console (`/console`), and customer WhatsApp-style preview (`/chat/:id`).

## Environment Variables
Copy `.env.example` to `.env` (or configure in **Settings → Secrets**):

| Variable | Purpose |
| :--- | :--- |
| `GEMINI_API_KEY` | Server-side Gemini API key (never exposed to client) |
| `GEMINI_MODEL` | Optional override (default `gemini-helium`) |
| `GEMINI_FALLBACK_MODEL` | Optional override (default `gemini-3.5-flash-lite`) |
| `TMS_BASE_URL` | Default `https://d2fx6o52qv8n2b.cloudfront.net` |
| `TMS_API_KEY` | Server-side sandbox/pilot TMS key (never used as fallback for `/api/eval/*`) |
| `ADMIN_SECRET` | Protects `GET /api/admin/probe` and `POST /api/admin/tick` |
| `ENCRYPTION_KEY` | 32-byte hex/string key for AES-256-GCM encryption of stored TMS keys (required in production) |
| `EVAL_HOOKS_ENABLED` | Set to `true` to enable `/api/eval/*` and `/api/selftest` |
| `APP_URL` | Deployed Cloud Run URL |

## Commands
```bash
npm install          # install dependencies
npm run dev          # start Express + Vite dev server on port 3000
npm run lint         # TypeScript check (tsc --noEmit)
npm run build        # build Vite frontend into dist/
npm test             # run Vitest suite (65 tests across 4 files)
npm run eval         # run 300-case pack eval and write docs/eval-report.md
./scripts/smoke.sh https://your-live-url.run.app   # live 4-language smoke test + TMS proof
```

## Eval Hooks (when `EVAL_HOOKS_ENABLED=true`)
- `POST /api/eval/conversations` `{ "awb", "tms_api_key" }` → `{ "conversation_id", "messages": [{ "text" }] }`
- `POST /api/eval/conversations/:id/messages` `{ "text" }` → `{ "messages": [{ "text" }] }`
- `GET /api/selftest` → creates one sandbox NDR per `reason_code`, runs end-to-end, checks TMS shipment state.

## Storage Note
`firebase-blueprint.json` defines all 9 Firestore collections. The provisioned project (`strange-outcome-l6rpq`) is currently on Starter Tier (server-side `firebase-admin` blocked until upgraded to user-owned), so the server currently runs `MemoryDbStore` and reports `"storage_mode": "ephemeral-preview"` in `/api/health`, `/api/console/overview`, and the `/console` UI banner.

## Documentation
- `docs/discovery.md` — problem, users, targets, scope, risks, week-1 metrics
- `docs/architecture.md` — Mermaid diagram, module map, message order, collections
- `docs/decisions.md` — design choices and rationale
- `docs/tms-notes.md` — verified Phase 0 live TMS response shapes
- `docs/eval-report.md` — latest 300-sample evaluation output
- `docs/known-limitations.md` — honest pilot limitations
- `docs/build-log.md` — chronological log of bugs hit, fixes, and decisions
- `docs/ai-usage.md` — AI usage and manual verification checklist
