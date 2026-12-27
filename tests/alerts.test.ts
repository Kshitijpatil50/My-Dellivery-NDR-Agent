import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALERT_PREFS,
  classifyPriority,
  detectNewAlertCandidates,
  loadAlertPrefs,
  normalizeAlertPrefs,
  saveAlertPrefs,
  type ConvSnapshot,
} from '../src/lib/alert-prefs.js';
import type { ConsoleConversation } from '../src/types.js';

function makeConv(overrides: Partial<ConsoleConversation> = {}): ConsoleConversation {
  const now = new Date('2026-12-27T12:00:00.000Z').toISOString();
  return {
    id: overrides.id ?? 'c1',
    awb: overrides.awb ?? 'DLV10001',
    ndr_id: overrides.ndr_id ?? 'N1',
    brand: overrides.brand ?? 'boAt',
    reason_code: overrides.reason_code ?? 'CUSTOMER_NOT_REACHABLE',
    courier_remark: 'Switched off',
    attempt_no: overrides.attempt_no ?? 1,
    attempted_at: overrides.attempted_at ?? now,
    payment_mode: 'COD',
    cod_amount: overrides.cod_amount ?? 499,
    city: 'Bengaluru',
    pincode: '560038',
    address_line1: '1 Main Rd',
    items_summary: 'Earbuds × 1',
    state: overrides.state ?? 'OPEN',
    language: 'en',
    customer_name: 'Aarav',
    phone_masked: '******1234',
    needs_human: overrides.needs_human ?? false,
    takeover: false,
    reminder_sent: false,
    reminder_due_at: null,
    resolved_action: null,
    last_payment_link: null,
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
    resolved_at: null,
  };
}

describe('Alert preferences & high-priority detection', () => {
  it('normalizes invalid preferences and clamps volume to [0, 1]', () => {
    const clean = normalizeAlertPrefs({
      audioEnabled: 'yes',
      desktopEnabled: true,
      volume: 2.5,
      chimeStyle: 'invalid_sound',
      triggerMode: 'needs_human_only',
    });
    expect(clean).toEqual({
      audioEnabled: DEFAULT_ALERT_PREFS.audioEnabled,
      desktopEnabled: true,
      volume: 1,
      chimeStyle: 'bell',
      triggerMode: 'needs_human_only',
    });

    expect(normalizeAlertPrefs({ volume: -0.4 }).volume).toBe(0);
  });

  it('persists and loads preferences via storage adapter', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
    const next = {
      audioEnabled: false,
      desktopEnabled: true,
      volume: 0.4,
      chimeStyle: 'urgent' as const,
      triggerMode: 'all_new' as const,
    };
    saveAlertPrefs(next, storage);
    expect(loadAlertPrefs(storage)).toEqual(next);
  });

  it('classifies high-priority NDR chats accurately', () => {
    const nowMs = Date.parse('2026-12-27T12:00:00.000Z');
    expect(classifyPriority(makeConv(), nowMs).isHighPriority).toBe(false);

    const needsHuman = classifyPriority(makeConv({ state: 'NEEDS_HUMAN', needs_human: true }), nowMs);
    expect(needsHuman.isHighPriority).toBe(true);
    expect(needsHuman.reasons).toContain('Needs human');

    const highCod = classifyPriority(makeConv({ cod_amount: 2499 }), nowMs);
    expect(highCod.isHighPriority).toBe(true);
    expect(highCod.reasons).toContain('COD ₹2499');

    const retry2 = classifyPriority(makeConv({ attempt_no: 2 }), nowMs);
    expect(retry2.isHighPriority).toBe(true);
    expect(retry2.reasons).toContain('Attempt #2');

    const breached = classifyPriority(
      makeConv({ created_at: '2026-12-27T09:00:00.000Z' }),
      nowMs
    );
    expect(breached.isHighPriority).toBe(true);
    expect(breached.reasons).toContain('SLA breached');

    // Resolved chats are never high-priority alerts
    expect(
      classifyPriority(makeConv({ state: 'RESOLVED', cod_amount: 5000, needs_human: true }), nowMs).isHighPriority
    ).toBe(false);
  });

  it('never fires alerts on initial load, detects new high-priority chats and escalations', () => {
    const nowMs = Date.parse('2026-12-27T12:00:00.000Z');
    const cNormal = makeConv({ id: 'c_norm', awb: 'AWB_NORM', cod_amount: 400 });
    const cHigh = makeConv({ id: 'c_high', awb: 'AWB_HIGH', cod_amount: 2200 });

    const initial = detectNewAlertCandidates({
      prevSnapshots: new Map<string, ConvSnapshot>(),
      nextList: [cNormal, cHigh],
      triggerMode: 'high_priority',
      nowMs,
      isInitialLoad: true,
    });
    expect(initial.candidates).toEqual([]);
    expect(initial.nextSnapshots.size).toBe(2);

    // Same snapshot -> no alerts
    const steady = detectNewAlertCandidates({
      prevSnapshots: initial.nextSnapshots,
      nextList: [cNormal, cHigh],
      triggerMode: 'high_priority',
      nowMs,
      isInitialLoad: false,
    });
    expect(steady.candidates).toEqual([]);

    // Escalate cNormal to NEEDS_HUMAN + add brand new high-COD chat + brand new normal chat
    const cEscalated = makeConv({ id: 'c_norm', awb: 'AWB_NORM', state: 'NEEDS_HUMAN', needs_human: true });
    const cNewLow = makeConv({ id: 'c_low2', awb: 'AWB_LOW2', cod_amount: 399 });
    const cNewHigh = makeConv({ id: 'c_high2', awb: 'AWB_HIGH2', attempt_no: 2 });

    const updated = detectNewAlertCandidates({
      prevSnapshots: steady.nextSnapshots,
      nextList: [cEscalated, cHigh, cNewLow, cNewHigh],
      triggerMode: 'high_priority',
      nowMs,
      isInitialLoad: false,
    });
    expect(updated.candidates.map((c) => `${c.conv.id}:${c.kind}`)).toEqual([
      'c_norm:escalated',
      'c_high2:incoming',
    ]);

    // Subsequent poll with needs_human_only ignores low-priority new chat
    const onlyHuman = detectNewAlertCandidates({
      prevSnapshots: updated.nextSnapshots,
      nextList: [cEscalated, cHigh, cNewLow, cNewHigh, makeConv({ id: 'c_cod3', cod_amount: 3000 })],
      triggerMode: 'needs_human_only',
      nowMs,
      isInitialLoad: false,
    });
    expect(onlyHuman.candidates).toEqual([]);
  });
});
