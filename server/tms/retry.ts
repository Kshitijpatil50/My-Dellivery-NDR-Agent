export function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), 10_000);
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.min(Math.max(0, dateMs - Date.now()), 10_000);
  }
  return null;
}

export function computeBackoffMs(
  attempt: number,
  baseMs = 250,
  capMs = 4_000,
  random: () => number = Math.random
): number {
  const exp = Math.min(capMs, baseMs * Math.pow(2, attempt));
  const jitter = exp * 0.25 * random();
  return Math.round(exp + jitter);
}

export function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}
