import { describe, expect, it } from 'vitest';
import {
  addDaysToIst,
  getValidDeliveryOptions,
  toIstParts,
  validateDeliveryDate,
} from '../server/agent/dates.js';

describe('IST Date Rules (Asia/Kolkata)', () => {
  it('handles midnight IST boundary correctly', () => {
    // 2026-12-24 18:45 UTC = 2026-12-25 00:15 IST (Friday)
    const afterMidnightIst = new Date('2026-12-24T18:45:00.000Z');
    const parts = toIstParts(afterMidnightIst);
    expect(parts.iso).toBe('2026-12-25');
    expect(parts.weekdayName).toBe('Friday');

    // 2026-12-24 18:20 UTC = 2026-12-24 23:50 IST (Thursday)
    const beforeMidnightIst = new Date('2026-12-24T18:20:00.000Z');
    expect(toIstParts(beforeMidnightIst).iso).toBe('2026-12-24');
    expect(toIstParts(beforeMidnightIst).weekdayName).toBe('Thursday');
  });

  it('rejects Sunday when starting on Friday', () => {
    // Friday 2026-12-25 10:00 IST
    const fri = new Date('2026-12-25T04:30:00.000Z');
    const options = getValidDeliveryOptions(fri);
    expect(options.map((o) => o.iso)).toEqual(['2026-12-25', '2026-12-26', '2026-12-28']);

    const sundayRes = validateDeliveryDate('2026-12-27', fri);
    expect(sundayRes.ok).toBe(false);
    if (!sundayRes.ok) {
      expect(sundayRes.reason).toBe('sunday');
    }

    expect(validateDeliveryDate('2026-12-28', fri).ok).toBe(true);
  });

  it('rejects Sunday when starting on Saturday (tomorrow is Sunday)', () => {
    // Saturday 2026-12-26 10:00 IST
    const sat = new Date('2026-12-26T04:30:00.000Z');
    const tomorrow = addDaysToIst(sat, 1);
    expect(tomorrow.weekdayName).toBe('Sunday');

    const res = validateDeliveryDate(tomorrow.iso, sat);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('sunday');
    }

    const valid = getValidDeliveryOptions(sat);
    expect(valid.every((o) => o.weekday !== 0)).toBe(true);
    expect(valid.map((o) => o.iso)).toEqual(['2026-12-26', '2026-12-28', '2026-12-29']);
  });

  it('excludes today when today is Sunday', () => {
    // Sunday 2026-12-27 10:00 IST
    const sun = new Date('2026-12-27T04:30:00.000Z');
    expect(validateDeliveryDate('2026-12-27', sun).ok).toBe(false);
    const valid = getValidDeliveryOptions(sun);
    expect(valid.map((o) => o.iso)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
  });

  it('rejects dates beyond today+3 and past dates', () => {
    const tue = new Date('2026-12-22T04:30:00.000Z'); // Tue 10:00 IST
    expect(validateDeliveryDate('2026-12-21', tue).ok).toBe(false);
    expect(validateDeliveryDate('2026-12-26', tue).ok).toBe(false);
    expect(validateDeliveryDate('2026-12-25', tue).ok).toBe(true);
  });
});
