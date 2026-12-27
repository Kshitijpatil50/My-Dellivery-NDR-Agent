# Known Limitations

1. **Single Redis Snapshot with Global Write Lock:** On Vercel, application state is stored as a single JSON snapshot (`ndr:state`) in Upstash Redis with a global write lock (`ndr:lock`, 60s TTL, 25s wait). This is fine for a pilot, but it serialises writes (and falls back to ephemeral in-memory storage when Redis env vars are unset).
2. **Simulated Chat Transport:** Messages run through `/chat/:id` and `/api/eval/*` hooks rather than a live WhatsApp Business BSP webhook.
3. **Regex-Based Abuse & Promise Heuristics:** English, Hinglish, Hindi, and Tamil abuse/promise/opt-out detection relies on curated keyword and regex lists; creative slang or heavily misspelled phrases may slip through to `NEEDS_HUMAN` or require periodic dictionary expansion from week-1 logs.
4. **No Desk Login / RBAC:** Per pilot scope, `/console` has no login screen. Before broader rollout beyond an internal network, add operator auth (IAP or Firebase Auth) and audit actor IDs on takeover replies.
5. **No Voice Calling:** Outbound/inbound telephony is explicitly out of scope for this chat-first pilot.
6. **Production `start` Script:** `package.json` uses `"start": "node server.ts"` (matching platform convention). Because server TypeScript files use `.js` relative import specifiers for ESM resolution, deploying outside `tsx` requires either compiling server code with `esbuild`/`tsc` or running `"start": "tsx server.ts"` in the Cloud Run container.
7. **Token Estimation Fallback:** If `@google/genai` omits `usage.input_tokens` / `output_tokens` on an interaction response, `llm_usage` logs a conservative character-based estimate (`chars / 4`).
8. **Eval Uses Mock TMS Clock:** `npm run eval` freezes time at Tuesday `2026-12-22T04:30:00.000Z` (10:00 IST) against an in-process mock TMS to evaluate all 300 pack conversations deterministically; real network flakiness is tested separately via `tests/tms-client.test.ts` and `scripts/smoke.sh`.
