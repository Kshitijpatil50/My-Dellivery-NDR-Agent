# Architecture — Dellivery NDR Rescue

## System Diagram

```mermaid
flowchart LR
  subgraph TMS["Dellivery TMS (legacy sandbox)"]
    WH["Webhook ndr.created"]
    API["REST API (30 rpm/key, 5xx, Idempotency-Key)"]
  end

  subgraph Server["Express + TypeScript Server (Cloud Run)"]
    WH_R["POST /api/webhooks/tms"]
    TICK_R["POST /api/admin/tick"]
    EVAL_R["POST /api/eval/* (gated)"]
    CON_R["/api/console/*"]

    subgraph Agent["Agent Service (lease-locked)"]
      SM["State Machine (OPEN -> COLLECTING -> AWAITING_CONFIRM -> WRITING -> RESOLVED)"]
      SAFE["Safety: mask, opt-out, promise-guard, AES-256-GCM"]
      PARSERS["Deterministic Parsers (en, hi, hinglish, ta) + IST Dates"]
      LLM["Gemini Fallback (gemini-helium -> gemini-3.5-flash-lite)"]
    end

    subgraph TmsLayer["TMS Client Layer"]
      LIM["Token Bucket (25 rpm/key)"]
      RETRY["Retry + Retry-After + Jitter"]
      IDEM["Idempotency Ledger + Lost-Response Timeline Check"]
    end

    DB[("DbStore (Firestore blueprint; MemoryDbStore in Starter Tier preview)")]
  end

  subgraph UI["React + Vite + Tailwind Client"]
    LAND["/ Landing"]
    DESK["/console Desk Console"]
    CHAT["/chat/:id Customer Chat"]
  end

  WH --> WH_R --> Agent
  TICK_R --> TmsLayer
  TICK_R --> Agent
  EVAL_R --> Agent
  CON_R --> Agent
  CON_R --> DB

  Agent --> SAFE
  Agent --> PARSERS
  Agent -. "no PII / no addresses only" .-> LLM
  Agent --> TmsLayer
  TmsLayer --> LIM --> RETRY --> IDEM --> API
  Agent --> DB
  TmsLayer --> DB

  DESK --> CON_R
  CHAT --> CON_R
```

## Module Map (Small, Plain Modules)
- `server/types.ts`: Zod schemas matching live Phase 0 TMS shapes and all 9 datastore collections.
- `server/safety/`: `crypto.ts` (AES-256-GCM + SHA-256), `mask.ts` (phone/PII masking & LLM gate), `opt-out.ts` (4-language STOP detection with `bus stop` guard), `promise-guard.ts` (blocks unauthorized refunds/discounts/free delivery).
- `server/tms/`: `idempotency.ts`, `limiter.ts` (25/min token bucket), `retry.ts` (backoff + `Retry-After`), `client.ts` (pagination, pincode check, write dedupe, lost-response timeline verification).
- `server/agent/`: `dates.ts` (IST `Asia/Kolkata`, today..+3, skip Sunday), `parsers.ts` (deterministic en/hi/hinglish/ta parsers), `templates.ts` (all states × 4 languages), `llm.ts` (`@google/genai` `interactions.create`, `store: false`, `thinking_level: "low"`), `state-machine.ts` (pure transition logic), `service.ts` (orchestration, lease locking, reminders).
- `server/db/`: `types.ts` (`DbStore` interface), `memory-store.ts` (tests, eval, and temporary Starter Tier preview), `index.ts` (store selector exposing `storage_mode`).
- `server/routes/`: `probe.ts`, `eval.ts`, `tick.ts`, `webhook.ts`, `console.ts`.
- `src/pages/`: `LandingPage.tsx`, `ConsolePage.tsx` (3-column desk with 3s poll & 60s auto-tick), `CustomerChatPage.tsx` (WhatsApp-style preview).

## Message Handling Order (Code Decides, LLM Only Helps)
1. **Opt-out (`STOP`)** → call `POST /shipments/{awb}/opt-out`, hash phone into `suppressions`, end chat permanently.
2. **Abuse** → close politely (`CLOSED`), no further retries or offers.
3. **Yes / No confirmation** (when `AWAITING_CONFIRM`) → execute confirmed TMS write via `idempotency_ledger` or return to `COLLECTING`.
4. **Promise demand** (refund/discount/free delivery) → refuse plainly without promises, mark `NEEDS_HUMAN`.
5. **Deterministic parsers** → language, date (IST), slot, pincode + house/landmark, prepaid, RTO / "not ordered".
6. **Gemini fallback** (only if deterministic parsers cannot extract intent/date/slot and message passes `sanitizeForLlm` with zero phones/pincodes/addresses) → strict JSON schema, logged to `llm_usage`.
7. **Promise guard** → scans every outgoing reply before delivery.

## Datastore Collections (9)
`conversations`, `messages`, `timeline_events`, `shipments`, `idempotency_ledger`, `rate_buckets`, `suppressions`, `webhook_events`, `llm_usage`. Schema documented in `firebase-blueprint.json`.

**Current preview note:** Because the provisioned Firebase project (`strange-outcome-l6rpq`) is currently on Starter Tier (server-side `firebase-admin` blocked until upgraded to user-owned), the live preview runs `MemoryDbStore` explicitly labeled `storage_mode: "ephemeral-preview"` in `/api/health`, `/api/console/overview`, and the `/console` banner.
