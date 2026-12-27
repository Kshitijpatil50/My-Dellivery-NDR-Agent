# AI Usage Log — Dellivery NDR Rescue

## Where AI Helped
- Drafting modular TypeScript structure (`server/tms`, `server/agent`, `server/safety`, `server/routes`, `src/pages`).
- Expanding multilingual deterministic templates and parsers across English, Hinglish, Hindi (Devanagari), and Tamil.
- Generating initial Vitest unit tests, the 40 messy edge-case suite, and the 300-case eval runner (`eval/run-eval.ts`).
- Scaffolding documentation (`discovery.md`, `architecture.md`, `decisions.md`, `known-limitations.md`) and `scripts/smoke.sh`.
- Runtime fallback intent/date/slot extraction via Gemini (`gemini-helium` → `gemini-3.5-flash-lite`) when deterministic rules return unknown — strictly after PII stripping and address gating.

## What I Checked & Verified Myself
- [ ] Reviewed `docs/tms-notes.md` against raw Phase 0 probe responses.
- [ ] Audited `server/safety/mask.ts` and `server/agent/llm.ts` to confirm zero phone numbers, pincodes, or addresses leave the server to Gemini.
- [ ] Ran `npm test` (65/65 tests) and inspected the two real bugs caught and fixed (`promise-guard` regex and `inFlightWrites` race condition).
- [ ] Ran `npm run eval` (300/300 pass, 0 fatal violations) and reviewed `docs/eval-report.md`.
- [ ] Verified live `scripts/smoke.sh` output and TMS shipment timelines for `en`, `hi`, `ta`, and `hinglish`.
- [ ] Practiced explaining every module in `docs/architecture.md` ahead of the 20-minute walkthrough.

## What I Did Not Use AI For
- Sending customer phone numbers, addresses, pincodes, or TMS API keys to any LLM.
- Letting an LLM decide state transitions, bypass confirm-before-write, construct TMS write payloads, or emit customer-facing replies.
- Fabricating test results, eval scores, or production database persistence claims.
- Final business sign-off on brand promise policies, legal compliance, or Cloud Run secret management.
