const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface IstDateParts {
  iso: string; // YYYY-MM-DD
  weekday: number; // 0 = Sunday ... 6 = Saturday
  weekdayName: string;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function toIstParts(date: Date): IstDateParts {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  const weekday = shifted.getUTCDay();
  return {
    iso: `${year}-${month}-${day}`,
    weekday,
    weekdayName: WEEKDAY_NAMES[weekday],
  };
}

export function addDaysToIst(now: Date, dayOffset: number): IstDateParts {
  const base = new Date(now.getTime() + IST_OFFSET_MS);
  base.setUTCDate(base.getUTCDate() + dayOffset);
  const year = base.getUTCFullYear();
  const month = String(base.getUTCMonth() + 1).padStart(2, '0');
  const day = String(base.getUTCDate()).padStart(2, '0');
  const weekday = base.getUTCDay();
  return {
    iso: `${year}-${month}-${day}`,
    weekday,
    weekdayName: WEEKDAY_NAMES[weekday],
  };
}

export function getValidDeliveryOptions(now: Date): IstDateParts[] {
  const options: IstDateParts[] = [];
  for (let offset = 0; offset <= 3; offset++) {
    const part = addDaysToIst(now, offset);
    if (part.weekday !== 0) {
      options.push(part);
    }
  }
  return options;
}

export function parseIsoDateWeekday(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt.getUTCDay();
}

export function dayDiffFromIstToday(iso: string, now: Date): number | null {
  const weekday = parseIsoDateWeekday(iso);
  if (weekday === null) return null;
  const todayIso = toIstParts(now).iso;
  const tMs = Date.parse(`${todayIso}T00:00:00Z`);
  const dMs = Date.parse(`${iso}T00:00:00Z`);
  return Math.round((dMs - tMs) / 86_400_000);
}

export type DateValidation =
  | { ok: true; date: string; weekdayName: string; dayOffset: number }
  | { ok: false; reason: 'invalid' | 'sunday' | 'out_of_window'; validOptions: IstDateParts[]; requestedDate?: string };

export function validateDeliveryDate(iso: string, now: Date): DateValidation {
  const validOptions = getValidDeliveryOptions(now);
  const weekday = parseIsoDateWeekday(iso);
  if (weekday === null) {
    return { ok: false, reason: 'invalid', validOptions };
  }
  if (weekday === 0) {
    return { ok: false, reason: 'sunday', validOptions, requestedDate: iso };
  }
  const diff = dayDiffFromIstToday(iso, now);
  if (diff === null || diff < 0 || diff > 3) {
    return { ok: false, reason: 'out_of_window', validOptions, requestedDate: iso };
  }
  return {
    ok: true,
    date: iso,
    weekdayName: WEEKDAY_NAMES[weekday],
    dayOffset: diff,
  };
}

export function resolveWeekdayToOffset(targetWeekday: number, now: Date): number {
  const todayWeekday = toIstParts(now).weekday;
  let diff = (targetWeekday - todayWeekday + 7) % 7;
  // If customer names today's weekday, assume same day (offset 0) if valid
  if (diff === 0 && targetWeekday === 0) {
    diff = 7;
  }
  return diff;
}

export function formatValidOptions(options: IstDateParts[]): string {
  return options.map((o) => `${o.iso} (${o.weekdayName.slice(0, 3)})`).join(', ');
}
