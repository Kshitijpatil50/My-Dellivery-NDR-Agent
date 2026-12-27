# Dellivery TMS API Notes (Phase 0 Probe)

Probed live against `https://d2fx6o52qv8n2b.cloudfront.net` on 2026-12-27.

## Rate limits & reliability
- 30 requests/minute per API key (`429` + `Retry-After`). Our limiter targets 25/min.
- Random `5xx` responses; retry with exponential backoff + jitter.
- Writes accept `Idempotency-Key` header. Replays return `200` with header `idempotent-replay: true` and the original response body.
- Re-attempt window: today to `today + 3` in `Asia/Kolkata` (IST), never Sunday.

## Verified response shapes

### `POST /v1/sandbox/tenants`
Request: `{ "name": "probe-shapes-2" }`
Response (`201`):
```json
{
  "tenant_id": "tf0c46ac9",
  "api_key": "<REDACTED>",
  "ndr_events": 2000
}
```

### `GET /v1/ndr?status=open&page=1&per_page=50`
Response (`200`):
```json
{
  "data": [
    {
      "ndr_id": "NDRF0C400001",
      "awb": "DLVF0C4100000",
      "brand": "Wakefit",
      "reason_code": "CUSTOMER_NOT_REACHABLE",
      "courier_remark": "Phone switched off, no answer at door",
      "attempt_no": 2,
      "attempted_at": "2026-12-24T04:12:05.571Z",
      "payment_mode": "COD",
      "cod_amount": 399,
      "customer": {
        "name": "Kavya Sharma",
        "phone": "9167021521",
        "preferred_language": null
      },
      "address": {
        "line1": "108, Civil Lines",
        "city": "Mumbai",
        "pincode": "400013"
      },
      "items": [{ "sku": "SKU8413", "name": "Kurta", "qty": 1 }]
    }
  ],
  "page": 1,
  "per_page": 2,
  "total": 2000,
  "next_page": 2
}
```
Note: `GET /v1/ndr?awb={awb}` returns the same paginated wrapper with `total: 1`, `next_page: null`, and includes `"status": "open" | "closed"` on the item.

### `GET /v1/shipments/{awb}`
Response (`200`):
```json
{
  "awb": "DLVF0C4100000",
  "brand": "Wakefit",
  "status": "NDR",
  "payment_mode": "COD",
  "cod_amount": 399,
  "address": {
    "line1": "108, Civil Lines",
    "landmark": "optional",
    "city": "Mumbai",
    "pincode": "400013"
  },
  "next_attempt": null,
  "opted_out": false,
  "timeline": [
    { "at": "2026-12-24T04:12:05.571Z", "event": "DELIVERY_FAILED", "detail": "CUSTOMER_NOT_REACHABLE" }
  ]
}
```
After reattempt write, `status` becomes `"REATTEMPT_SCHEDULED"`, `next_attempt` becomes `{ "date": "2026-12-28", "slot": "morning" }`, and timeline appends `{ "at": "...", "event": "REATTEMPT_SCHEDULED", "detail": "2026-12-28 morning: <note>" }`.

### `GET /v1/pincodes/{pincode}`
Always `200`:
- Valid & serviceable (`560038`): `{ "pincode": "560038", "valid": true, "serviceable": true }`
- Invalid format (`00000`): `{ "pincode": "00000", "valid": false, "serviceable": false }`
- Valid 6 digits, unserviceable (`999999`): `{ "pincode": "999999", "valid": true, "serviceable": false }`

### `POST /v1/shipments/{awb}/reattempt`
Request: `{ "date": "YYYY-MM-DD", "slot": "morning" | "afternoon" | "evening", "note": "..." }`
- Success (`200`): `{ awb, status: "REATTEMPT_SCHEDULED", next_attempt: { date, slot }, address, payment_mode, payment_link, opted_out }`
- Replay with same `Idempotency-Key` (`200`, header `idempotent-replay: true`): identical body.
- Sunday (`422`): `{ "error": { "code": "SUNDAY", "message": "No deliveries on Sunday" } }`
- Out-of-window date (`422`): `{ "error": { "code": "BAD_DATE", "message": "date must be between YYYY-MM-DD and YYYY-MM-DD" } }`

### `POST /v1/shipments/{awb}/address`
Request: `{ "line1": "...", "landmark": "...", "city": "...", "pincode": "560038" }`
- Success (`200`): shipment state with updated `address` (keeps `status: "NDR"`).
- Unserviceable pincode (`422`): `{ "error": { "code": "NOT_SERVICEABLE", "message": "We do not deliver to this pincode" } }`

### `POST /v1/shipments/{awb}/payment-mode`
Request: `{ "mode": "prepaid" }`
- Success (`200`): sets `payment_mode: "PREPAID_PENDING"` and `payment_link: "https://pay.dellivery.example/{awb}"`.

### `POST /v1/shipments/{awb}/rto`
Request: `{ "reason": "..." }`
- Success (`200`): sets `status: "RTO_CONFIRMED"`.

### `POST /v1/shipments/{awb}/opt-out`
Request: `{}`
- Success (`200`): sets `opted_out: true`.

### `POST /v1/webhooks`
Request: `{ "url": "https://.../api/webhooks/tms" }`
- Success (`200`): `{ "url": "https://.../api/webhooks/tms" }`

### `POST /v1/sandbox/ndr`
Request: `{ "reason_code": "...", "language": "en|hi|ta", "customer_name": "..." }`
- Success: returns an `NdrEvent` object directly (same shape as items in `GET /v1/ndr`).
