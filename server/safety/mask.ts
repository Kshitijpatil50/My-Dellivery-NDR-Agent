/**
 * Single masking module for ALL LLM input, logs, and timeline records.
 * No phone numbers, pincodes, or street addresses may leave the server
 * unmasked to logs or any third-party AI model.
 */

const PHONE_REGEX = /(?:\+?91[\s-]?)?[6-9](?:[\s-]?\d){9}\b/g;
const GENERIC_LONG_NUMBER_REGEX = /\b\d{10,12}\b/g;
const PINCODE_REGEX = /\b[1-9]\d{5}\b/g;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

const ADDRESS_KEYWORDS = [
  'address',
  'pata',
  'flat',
  'house no',
  'house ',
  'h.no',
  'plot ',
  'sector ',
  'apartment',
  'apartments',
  'nagar',
  'colony',
  'extension',
  'cross',
  'lane ',
  'road',
  'street',
  'marg',
  'gali',
  'landmark',
  'pincode',
  'pin code',
  'near ',
  'ke paas',
  'opposite',
  'opp ',
  'behind ',
  'पता',
  'पिनकोड',
  'के पास',
  'मकान',
  'गली',
  'முகவரி',
  'அருகில்',
  'பின்கோடு',
];

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `******${digits.slice(-4)}`;
}

export function maskPii(text: string): string {
  if (!text) return '';
  return text
    .replace(EMAIL_REGEX, '[EMAIL]')
    .replace(PHONE_REGEX, '[PHONE]')
    .replace(GENERIC_LONG_NUMBER_REGEX, '[PHONE]')
    .replace(PINCODE_REGEX, '[PINCODE]');
}

function matchesAddressKeyword(lower: string, kw: string): boolean {
  const trimmed = kw.trim();
  // Use word boundaries for short ASCII words to avoid matching "abroad", "across", etc.
  if (/^[a-z. ]+$/.test(trimmed)) {
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(lower);
  }
  return lower.includes(kw);
}

export function looksLikeAddress(text: string): boolean {
  const lower = text.toLowerCase();
  const hasAddressKeyword = ADDRESS_KEYWORDS.some((kw) => matchesAddressKeyword(lower, kw));
  const hasPincode = /\b\d{5,6}\b/.test(text);
  const commaCount = (text.match(/,/g) || []).length;
  // Treat as address if explicit keyword appears, or pincode + comma-separated segments
  return hasAddressKeyword || (hasPincode && commaCount >= 1);
}

/**
 * Returns null if the message looks like an address (must NOT be sent to Gemini).
 * Otherwise strips phones, emails, and pincodes.
 */
export function sanitizeForLlm(text: string): string | null {
  if (looksLikeAddress(text)) {
    return null;
  }
  return maskPii(text).trim();
}

export function maskObjectForLog(value: unknown): unknown {
  if (typeof value === 'string') return maskPii(value);
  if (Array.isArray(value)) return value.map(maskObjectForLog);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const lower = k.toLowerCase();
      if (
        lower.includes('api_key') ||
        lower.includes('apikey') ||
        lower.includes('authorization') ||
        lower.includes('tms_key') ||
        lower.includes('secret') ||
        lower.includes('encryption_key') ||
        lower.includes('password') ||
        lower === 'token' ||
        lower.includes('auth_token') ||
        lower.includes('access_token') ||
        lower.includes('id_token') ||
        lower.includes('refresh_token')
      ) {
        out[k] = '[REDACTED]';
      } else if (lower === 'phone') {
        out[k] = typeof v === 'string' ? maskPhone(v) : '[PHONE]';
      } else if (lower === 'line1' || lower === 'landmark' || lower === 'address') {
        out[k] = '[ADDRESS]';
      } else if (lower === 'pincode') {
        out[k] = '[PINCODE]';
      } else {
        out[k] = maskObjectForLog(v);
      }
    }
    return out;
  }
  return value;
}

export function safeLog(level: 'info' | 'warn' | 'error', event: string, meta?: Record<string, unknown>): void {
  const payload = {
    level,
    event,
    at: new Date().toISOString(),
    ...(meta ? (maskObjectForLog(meta) as Record<string, unknown>) : {}),
  };
  const line = JSON.stringify(payload);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}
