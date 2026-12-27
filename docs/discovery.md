# Discovery Summary — Dellivery NDR Rescue Pilot

## 1. Users & Stakeholders
- **Ritu Malhotra (Head of Last-Mile Operations):** Owns RTO rate, re-attempt success, SLA, and cost per rescued shipment (< Rs 10). Needs live visibility and finance-defensible unit economics.
- **Fatima & Gurugram NDR Desk (40 agents):** Currently calls customers from spreadsheets. Needs one queue showing every active chat, flagged exceptions, and instant human takeover.
- **Karan (TMS Engineer):** Owns legacy TMS (30 req/min/key, random 5xx, dropped webhooks, mandatory `Idempotency-Key` on writes, pincode validation).
- **End Customers:** COD shoppers replying in English, Hinglish (Roman Hindi), Hindi (Devanagari), or Tamil.
- **Legal & Partner Brands:** Zero phone numbers/addresses in third-party LLM logs; strict STOP opt-out enforcement; zero unauthorized promises (refunds, discounts, free delivery).

## 2. Current Process & Pain
- ~18% of COD shipments fail first delivery attempt (Non-Delivery Report / NDR).
- 40 agents phone customers manually from spreadsheets, reaching only ~35%, often after the courier marks RTO.
- Each RTO costs the brand Rs 150–200 in two-way freight; partner brands are churning over 31% RTO rates.

## 3. Pilot Targets (4 Weeks)
| Metric | Baseline | Target |
| :--- | :--- | :--- |
| RTO rate on pilot brands | 31% | < 24% |
| Re-attempt success rate | ~35% reached | > 70% |
| Median time to resolve | Hours / post-RTO | < 2 hours (first contact < 30 min) |
| Cost per rescued shipment | Manual calling | < Rs 10 |

## 4. In Scope (Pilot)
- Dual ingestion: TMS webhook (`POST /api/webhooks/tms`) + paginated polling (`POST /api/admin/tick`) since webhooks drop events.
- Multilingual chat agent (en, hi, hinglish, ta) covering all 5 `reason_code` values: `CUSTOMER_NOT_REACHABLE`, `FUTURE_DELIVERY_REQUESTED`, `ADDRESS_ISSUE`, `COD_NOT_READY`, `CUSTOMER_REFUSED` (including "not ordered" remarks).
- Deterministic state machine (`OPEN → COLLECTING → AWAITING_CONFIRM → WRITING → RESOLVED/CLOSED/OPTED_OUT/NEEDS_HUMAN`) with confirm-before-write.
- Pre-write pincode validation (`GET /v1/pincodes/{pin}`), IST date rules (today to +3 days, no Sundays), token-bucket rate limiter (25/min/key), idempotent retries with lost-response timeline verification.
- Safety controls: AES-256-GCM key encryption at rest, hashed phone suppression list, STOP opt-out, polite abuse closure, promise guard, PII stripping before Gemini fallback.
- Desk console (`/console`) with KPIs, takeover, manual reply, and customer chat preview (`/chat/:id`).

## 5. Explicit Non-Scope
- Outbound/inbound voice calling.
- End-user authentication/login middleware on the pilot desk UI (operator runs behind Cloud Run / IAM / internal network during pilot).
- Modifying partner brand pricing, issuing refunds, coupons, or waiving shipping charges.
- Real WhatsApp Business BSP integration (chat transport is simulated via `/chat/:id` and `/api/eval/*` hooks).

## 6. Key Risks & Mitigations
- **Double-booked re-attempts (courier penalty):** `idempotency_ledger` + `Idempotency-Key` header + in-flight dedupe + timeline check when a write response is lost.
- **PII leakage to AI vendor:** Strict gate (`sanitizeForLlm`) strips phones/pincodes and skips Gemini entirely whenever a message resembles an address.
- **Dropped webhooks / TMS 5xx / 429:** Polling tick supplements webhooks; `Retry-After` + jittered backoff + 25/min transactional token bucket.
- **Unauthorized brand promises:** Server-side `promise-guard` blocks refunds, discounts, and free-delivery phrasing across all 4 languages before any reply is sent.
- **Unresponsive customers:** Exactly one reminder (`reminder_due_at`), then escalate to `NEEDS_HUMAN` — no spamming.

## 7. Week-1 Measurements to Track
1. Percentage of open NDRs contacted within 30 minutes (webhook vs polling lag).
2. Deterministic resolution share vs Gemini fallback share and INR cost per rescued shipment.
3. Invalid/unserviceable pincode rejection rate on `ADDRESS_ISSUE` cases.
4. Takeover rate and top `NEEDS_HUMAN` escalation triggers (promise demand, no-reply, ambiguous turn).
5. Opt-out rate, abuse closure rate, and zero double-write audit count against TMS timelines.
