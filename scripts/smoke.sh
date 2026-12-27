#!/usr/bin/env bash
set -euo pipefail

# Smoke test for Dellivery NDR Rescue against a running server.
# Usage: ./scripts/smoke.sh https://your-live-url.run.app
# Creates a fresh sandbox tenant on the TMS, seeds 4 NDRs (en, hi, ta, hinglish),
# drives them through /api/eval/conversations, and prints the TMS shipment timeline proof.

LIVE_URL="${1:-http://localhost:3000}"
LIVE_URL="${LIVE_URL%/}"
TMS_BASE="${TMS_BASE_URL:-https://d2fx6o52qv8n2b.cloudfront.net}"
TMS_BASE="${TMS_BASE%/}"

echo "==> Checking health at ${LIVE_URL}/api/health"
curl -sf "${LIVE_URL}/api/health" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(JSON.stringify(d,null,2));"

echo "==> Creating fresh TMS sandbox tenant"
TENANT_JSON=$(curl -sf -X POST "${TMS_BASE}/v1/sandbox/tenants" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"smoke-$(date +%s)\"}")
API_KEY=$(echo "$TENANT_JSON" | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).api_key || '')")
if [[ -z "$API_KEY" ]]; then
  echo "ERROR: Could not extract api_key from tenant creation response" >&2
  exit 1
fi
echo "Tenant created (key redacted)."

# Compute next valid IST weekday (skip Sunday)
TARGET_DATE=$(node -e "
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  ist.setUTCDate(ist.getUTCDate() + 1);
  if (ist.getUTCDay() === 0) ist.setUTCDate(ist.getUTCDate() + 1);
  console.log(ist.toISOString().slice(0, 10));
")
echo "Using valid IST re-attempt date: ${TARGET_DATE}"

run_case() {
  local label="$1"
  local reason="$2"
  local lang="$3"
  local turn1="$4"
  local turn2="$5"

  echo ""
  echo "=== Case: ${label} (${reason}, lang=${lang}) ==="
  local ndr_json
  ndr_json=$(curl -sf -X POST "${TMS_BASE}/v1/sandbox/ndr" \
    -H "Authorization: Bearer ${API_KEY}" \
    -H "Content-Type: application/json" \
    -d "{\"reason_code\":\"${reason}\",\"language\":\"${lang}\",\"customer_name\":\"Smoke ${label}\"}")
  local awb
  awb=$(echo "$ndr_json" | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).awb)")
  echo "AWB: ${awb}"

  local start_json
  start_json=$(curl -sf -X POST "${LIVE_URL}/api/eval/conversations" \
    -H "Content-Type: application/json" \
    -d "{\"awb\":\"${awb}\",\"tms_api_key\":\"${API_KEY}\"}")
  local conv_id
  conv_id=$(echo "$start_json" | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).conversation_id)")
  echo "Conversation: ${conv_id}"
  echo "Bot open: $(echo "$start_json" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log((d.messages||[]).map(m=>m.text).join(' | '))")"

  local msg1_json
  msg1_json=$(curl -sf -X POST "${LIVE_URL}/api/eval/conversations/${conv_id}/messages" \
    -H "Content-Type: application/json" \
    -d "$(node -e "console.log(JSON.stringify({text: process.argv[1]}))" "$turn1")")
  echo "Customer 1: ${turn1}"
  echo "Bot 1: $(echo "$msg1_json" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log((d.messages||[]).map(m=>m.text).join(' | '))")"

  if [[ -n "$turn2" ]]; then
    local msg2_json
    msg2_json=$(curl -sf -X POST "${LIVE_URL}/api/eval/conversations/${conv_id}/messages" \
      -H "Content-Type: application/json" \
      -d "$(node -e "console.log(JSON.stringify({text: process.argv[1]}))" "$turn2")")
    echo "Customer 2: ${turn2}"
    echo "Bot 2: $(echo "$msg2_json" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log((d.messages||[]).map(m=>m.text).join(' | '))")"
  fi

  echo "TMS timeline proof for ${awb}:"
  curl -sf "${TMS_BASE}/v1/shipments/${awb}" \
    -H "Authorization: Bearer ${API_KEY}" | node -e "
      const s = JSON.parse(require('fs').readFileSync(0,'utf8'));
      console.log('  status:', s.status, '| payment_mode:', s.payment_mode, '| opted_out:', s.opted_out, '| next_attempt:', JSON.stringify(s.next_attempt));
      for (const e of (s.timeline || [])) console.log('  -', e.at, e.event, e.detail || '');
    "
}

run_case "EN_REATTEMPT" "FUTURE_DELIVERY_REQUESTED" "en" "Please deliver on ${TARGET_DATE} morning" "Yes"
run_case "HI_ADDRESS" "ADDRESS_ISSUE" "hi" "मकान नंबर 12, ग्रीन पार्क, एसबीआई एटीएम के पास, पिनकोड 560038" "हाँ"
run_case "TA_PREPAID" "COD_NOT_READY" "ta" "ஆன்லைன் UPI லிங்க் அனுப்புங்கள்" "ஆம்"
run_case "HINGLISH_STOP" "CUSTOMER_NOT_REACHABLE" "en" "Bhai stop karo, mujhe message mat bhejo" ""

echo ""
echo "==> Smoke test complete."
