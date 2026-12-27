import { sha256Hex } from '../safety/crypto.js';

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

export function computeIdempotencyKey(
  keyHash: string,
  awb: string,
  action: string,
  payload: unknown
): { key: string; canonical: string } {
  const canonical = canonicalJson(payload);
  const key = sha256Hex(`${keyHash}|${awb}|${action}|${canonical}`);
  return { key, canonical };
}
