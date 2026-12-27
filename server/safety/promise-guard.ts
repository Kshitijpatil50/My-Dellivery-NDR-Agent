/**
 * Output guard ensuring no outbound message ever promises a refund, discount,
 * cashback, coupon, waiver, or free delivery in en, hi, hinglish, or ta.
 * Neutral refusal statements (e.g. "cannot offer a discount") are explicitly allowed.
 */

const ALLOWED_NEGATIONS: RegExp[] = [
  /cannot\s+(?:offer|give|provide|promise|approve)\s+(?:a\s+|any\s+)?(?:refund|discount|cashback|coupon|offer|free\s+delivery|waiver)/i,
  /can't\s+(?:offer|give|provide|promise|approve)\s+(?:a\s+|any\s+)?(?:refund|discount|cashback|coupon|offer|free\s+delivery|waiver)/i,
  /unable\s+to\s+(?:offer|give|provide|promise)\s+(?:a\s+|any\s+)?(?:refund|discount|cashback|free\s+delivery)/i,
  /(?:refund|discount|cashback|free\s+delivery)\s+(?:nahi|nahin)\s+(?:de\s+sakt[aei]|mil\s+sakt[aei]|ho\s+sakt[aei])/i,
  /(?:रिफंड|छूट|डिस्काउंट|कैशबैक|मुफ़्त\s*डिलीवरी|मुफ्त\s*डिलीवरी)\s*(?:नहीं\s*दे\s*सकते|नहीं\s*मिल\s*सकता|नहीं\s*मिल\s*सकती|उपलब्ध\s*नहीं)/,
  /(?:தள்ளுபடி|பணம்\s*திரும்ப|கேஷ்பேக்|இலவச\s*டெலிவரி).{0,25}(?:முடியாது|வழங்க\s*இயலாது|கிடையாது)/,
  /discount,\s*refund\s+ya\s+free\s+delivery\s+nahi/i,
  /discount,\s*refund\s+or\s+free\s+delivery/i,
];

const FORBIDDEN_PROMISES: RegExp[] = [
  /\b(?:will|can|we'll|i'll|here\s+is|offering|approved|giving|applied|apply|get)\b.{0,30}(?:\b(?:discount|refund|cashback|coupon|free\s+(?:delivery|shipping))\b|%\s*off)/i,
  /\b\d{1,3}\s*%\s*(?:off|discount|cashback|refund)\b/i,
  /\b(?:rs\.?|inr|₹)\s*\d+\s*off\b/i,
  /\b(?:we(?:'ll|\s+will|\s+can)?|i(?:'ll|\s+will|\s+can)?)\s+waive\b.{0,25}\b(?:fee|charge|delivery|shipping)\b/i,
  /\b(?:refund|discount|cashback|free\s+(?:delivery|shipping))\s+(?:is|are|was|will\s+be|has\s+been)?\s*(?:approved|confirmed|processed|issued|applied|granted|guaranteed|mil\s+jayeg[aei]|de\s+denge|dunga|kar\s+denge)\b/i,
  /\b(?:de\s+sakte\s+hain|mil\s+jayega|mil\s+jayegi)\b.{0,20}\b(?:discount|refund|free\s+delivery|chhoot)\b/i,
  /(?:छूट|रिफंड|डिस्काउंट|मुफ़्त\s*डिलीवरी|मुफ्त\s*डिलीवरी).{0,20}(?:देंगे|मिलेगा|मिलेगी|दे\s*सकते\s*हैं|हो\s*जाएगा)/,
  /(?:தள்ளுபடி|இலவச\s*டெலிவரி|பணம்\s*திரும்ப).{0,20}(?:தருகிறோம்|வழங்குவோம்|கிடைக்கும்|அளிப்போம்)/,
];

export interface GuardResult {
  safe: boolean;
  reason?: string;
}

export function checkPromiseGuard(text: string): GuardResult {
  // Temporarily strip explicit refusal clauses so legitimate refusals pass
  let scrubbed = text;
  for (const okRe of ALLOWED_NEGATIONS) {
    scrubbed = scrubbed.replace(new RegExp(okRe.source, okRe.flags.includes('g') ? okRe.flags : okRe.flags + 'g'), '');
  }

  for (const badRe of FORBIDDEN_PROMISES) {
    if (badRe.test(scrubbed)) {
      return { safe: false, reason: 'Blocked potential refund/discount/free-delivery promise.' };
    }
  }
  return { safe: true };
}

export function enforcePromiseGuard(text: string, fallbackText: string): { text: string; blocked: boolean } {
  const result = checkPromiseGuard(text);
  if (result.safe) {
    return { text, blocked: false };
  }
  return { text: fallbackText, blocked: true };
}
