# Build Log — Dellivery NDR Rescue

## Phase 0 (2026-12-27)
- Copied all 5 pilot pack files to `data/pack/`:
  - `sample_conversations.jsonl` (300 lines confirmed)
  - `ndr_sample.jsonl` (32 lines)
  - `client_brief.md` (22 lines)
  - `kickoff_transcript.md` (31 lines)
  - `README.md` (8 lines)
- Probed the live TMS sandbox (`https://d2fx6o52qv8n2b.cloudfront.net`) directly and captured all response shapes, error codes, and idempotency replay header (`idempotent-replay: true`).
- Saved verified shapes to `docs/tms-notes.md`.
- Added `GET /api/admin/probe` (protected by `ADMIN_SECRET`) and Express + Vite middleware server skeleton (`server.ts`).
- Bugs hit / fixes: none yet.
- Suggestions rejected / changed: none yet.

## Phases 1–5 (2026-12-27)
- **Datastore & Starter Tier status:** Provisioned Firebase project `strange-outcome-l6rpq` (database `ai-studio-delliveryndrresc-fe6ac0cb-bf87-40eb-b1a2-4c33a638dedc`) and wrote `firebase-blueprint.json` for all 9 collections. Because Starter Tier blocks server-side `firebase-admin` Firestore access with `PERMISSION_DENIED`, kept a clean `DbStore` interface and wired `MemoryDbStore` labeled `storage_mode: "ephemeral-preview"` until the user upgrades the project. No `firestore.rules` weakened and no service account keys created.
- **Core modules implemented:**
  - `server/types.ts`, `config/brands.json`
  - `server/safety/`: `crypto.ts`, `mask.ts`, `opt-out.ts`, `promise-guard.ts`
  - `server/tms/`: `idempotency.ts`, `limiter.ts`, `retry.ts`, `client.ts`
  - `server/agent/`: `dates.ts`, `parsers.ts`, `templates.ts`, `llm.ts`, `state-machine.ts`, `service.ts`
  - `server/routes/`: `eval.ts`, `tick.ts`, `webhook.ts`, `console.ts`
  - UI: `src/pages/LandingPage.tsx`, `src/pages/ConsolePage.tsx`, `src/pages/CustomerChatPage.tsx`, `src/App.tsx`
- **Model config change:** Switched `server/agent/llm.ts` from legacy `temperature` to `generation_config: { thinking_level: "low" }` with `store: false` on `gemini-helium` (fallback `gemini-3.5-flash-lite`) per `@google/genai` Interactions API requirements.
- **Bugs caught & fixed:**
  1. `server/safety/promise-guard.ts`: `"Your refund is confirmed"` bypassed `is\s+approved|confirmed` due to missing optional verb alternation group and precedence. Fixed regex to `(?:is|are|was|will\s+be|has\s+been)?\s*(?:approved|confirmed|...)`. Verified via `npm test`.
  2. `server/tms/client.ts`: Parallel identical writes sent 3 upstream POSTs instead of 1 because `inFlightWrites.set()` ran after `await db.createIdempotencyIfAbsent()`. Wrapped ledger reservation + HTTP write inside one promise stored synchronously before any `await`. Verified via `npm test`.
  3. `server/agent/state-machine.ts`: `tsc --noEmit` flagged `cmd.action` including `'opt_out'` when passed to `resolvedMessage()`. Narrowed `buildWriteCommandFromDraft` return type to `Exclude<WriteCommand, { action: 'opt_out' }> | null`. Verified via `lint_applet`.
  4. `src/pages/ConsolePage.tsx`: Headless browser screenshot showed newly sent human operator messages rendered below the scrollable thread fold. Added thread-scoped auto-scroll via `messagesPaneRef` when switching threads or receiving new messages.
- **Verified runs:**
  - `npm test`: 4/4 files, 65/65 tests passed (including 40 messy edge cases).
  - `npm run eval`: 300/300 (100.00%), 0 fatal violations (`docs/eval-report.md`).
  - `compile_applet` + `lint_applet`: passed cleanly.
  - Headless Chromium (`playwright-cli`): verified `/`, `/console`, live TMS sandbox creation (`DLVSDF27485F`), customer `/chat/:id` reattempt + confirmation + TMS write (`REATTEMPT_SCHEDULED`), KPI update, takeover toggle, human send, and mobile `390x844` layout with 0 console errors/warnings.
- **Remaining user step:** Upgrade Firebase project `strange-outcome-l6rpq` from Starter Tier to user-owned and grant `roles/datastore.user` so `firebase-admin` Firestore adapter can replace the temporary `ephemeral-preview` `MemoryDbStore`.

## Bug Audit & Fixes Pass (2026-12-27)
- **Parser & agent fixes:**
  - `server/agent/parsers.ts`: Required digits before `am`/`pm` so English `"I am out of town tomorrow"` no longer triggers `morning` slot; added `12pm`/`4pm`/`8pm`. Removed bare `main` from Hinglish detection so `"Main Road"` stays English (and dropped duplicate `hoon`). Ignored 5-digit numbers preceded by currency/order/OTP labels so `"Order amount is 12500"` is not rejected as a fake pincode. Checked negated `tomorrow`/`kal` (`"tomorrow nahi, Sunday ko"`) so weekday validation catches Sunday.
  - `server/agent/state-machine.ts` & `server/agent/service.ts`: Safely parsed `REMINDER_DELAY_MIN` against `NaN` (`RangeError` crash); preserved concurrent `takeover` flag when saving after async TMS/LLM calls; counted `sendDueReminders` only when events/replies were emitted; preserved `RESOLVED` state on post-resolution promise demands while flagging `needs_human`.
- **Safety & TMS fixes:**
  - `server/safety/crypto.ts`: Added explicit 12-byte IV and 16-byte GCM auth-tag length checks before decryption.
  - `server/safety/mask.ts`: Expanded Indian phone regex for multi-separator formats; added word-boundary checks for ASCII address keywords so `"abroad"`/`"across"` are not misclassified as addresses; redacted `secret`/`encryption_key`/`password`/auth token keys without hiding `input_tokens`/`output_tokens`.
  - `server/safety/promise-guard.ts`: Generalized percentage discount regex (`\d{1,3}% off`), rupee-off offers, waivers, and free shipping.
  - `server/tms/client.ts`: Added pagination cycle guard (`visited` set) in `iterateOpenNdrs`; checked `landmark` during lost-response `address_update` recovery; restricted `failed_4xx` caching to payload/conflict codes (`400`, `404`, `409`, `422`).
- **Route & client fixes:**
  - `server/routes/tick.ts`: Added in-flight tick mutex, per-item `try/catch`, and only advanced pagination cursor when a full page finished (preventing skipped NDRs on mid-page caps).
  - `server/routes/webhook.ts`: Ignored non-`ndr.created` events and avoided poisoning dedupe store when `TMS_API_KEY` is unset.
  - `server/routes/console.ts`: Cached lazy demo sandbox tenant key with 10 s timeout; returned HTTP `409` on busy lease errors.
  - `server/routes/eval.ts` & `server/routes/probe.ts`: Added 10 s timeout + `res.ok` check on selftest tenant fetch; JSON-escaped secret key redaction in `probe.ts`.
  - `src/App.tsx`: Wrapped `decodeURIComponent` in `try/catch` for malformed `/chat/:id` URLs.
  - `src/pages/ConsolePage.tsx` & `src/pages/CustomerChatPage.tsx`: Separated poll/load errors from action/send errors so 3 s polling never wipes visible error banners; guarded `fetchDetail` against out-of-order responses; refreshed queue list after human send; paused poll overwrite while sending in chat.
- **Verified:** Added 9 regression tests (now 74 tests across 4 files), re-ran `npm run eval` (300/300, 0 fatal violations), `compile_applet`, and `lint_applet`.



