import { describe, expect, it } from 'vitest';
import { calculatePilotEconomics } from '../src/lib/cost-estimator.js';
import { getQuickReplies } from '../src/lib/quick-replies.js';
import { getSlaStatus, sortConversations } from '../src/lib/sla.js';
import { detectIntent, detectSlot, detectYesNo, extractDateSignal } from '../server/agent/parsers.js';
import { isOptOutMessage } from '../server/safety/opt-out.js';
import type { ConsoleConversation } from '../src/types.js';

function makeConv(overrides: Partial<ConsoleConversation> = {}): ConsoleConversation {
  return {
    id: 'c1',
    awb: 'DLV100',
    ndr_id: 'N1',
    brand: 'boAt',
    reason_code: 'CUSTOMER_NOT_REACHABLE',
    courier_remark: 'Not reachable',
    attempt_no: 1,
    attempted_at: '2026-12-22T04:00:00.000Z',
    payment_mode: 'COD',
    cod_amount: 799,
    city: 'Mumbai',
    pincode: '400001',
    address_line1: '10 Main St',
    items_summary: 'Earbuds x1',
    state: 'OPEN',
    language: 'en',
    customer_name: 'Aarav',
    phone_masked: '98****3210',
    needs_human: false,
    takeover: false,
    reminder_sent: false,
    reminder_due_at: null,
    resolved_action: null,
    last_payment_link: null,
    created_at: '2026-12-22T04:00:00.000Z',
    updated_at: '2026-12-22T04:00:00.000Z',
    resolved_at: null,
    ...overrides,
  };
}

describe('SLA status & priority queue sorting', () => {
  const baseMs = Date.parse('2026-12-22T04:00:00.000Z');

  it('classifies on_track, at_risk, breached, and resolved accurately', () => {
    const conv = makeConv({ created_at: '2026-12-22T04:00:00.000Z' });
    expect(getSlaStatus(conv, baseMs + 20 * 60_000).tier).toBe('on_track');
    expect(getSlaStatus(conv, baseMs + 95 * 60_000).tier).toBe('at_risk');
    expect(getSlaStatus(conv, baseMs + 135 * 60_000).tier).toBe('breached');
    expect(getSlaStatus(conv, baseMs + 135 * 60_000).label).toBe('15m overdue');

    const resolved = makeConv({
      state: 'RESOLVED',
      created_at: '2026-12-22T04:00:00.000Z',
      resolved_at: '2026-12-22T04:06:00.000Z',
    });
    expect(getSlaStatus(resolved, baseMs + 180 * 60_000)).toMatchObject({
      tier: 'resolved',
      remainingMin: null,
      label: 'Done in 6m',
    });
  });

  it('sorts priority queue with NEEDS_HUMAN first, breached next, active, then resolved', () => {
    const resolved = makeConv({ id: 'res', state: 'RESOLVED', resolved_at: '2026-12-22T04:10:00.000Z' });
    const active = makeConv({ id: 'act', state: 'OPEN', created_at: '2026-12-22T05:30:00.000Z' });
    const breached = makeConv({ id: 'brk', state: 'COLLECTING', created_at: '2026-12-22T03:00:00.000Z' });
    const human = makeConv({ id: 'hum', state: 'NEEDS_HUMAN', needs_human: true, created_at: '2026-12-22T05:45:00.000Z' });

    const sorted = sortConversations([resolved, active, breached, human], 'priority', baseMs + 120 * 60_000);
    expect(sorted.map((c) => c.id)).toEqual(['hum', 'brk', 'act', 'res']);
  });
});

describe('WhatsApp quick-reply chips', () => {
  // Saturday 2026-12-26 10:00 IST -> Sunday 2026-12-27 must be excluded!
  const saturdayIst = new Date('2026-12-26T04:30:00.000Z');

  it('never offers Sunday dates in IST window', () => {
    const chips = getQuickReplies(makeConv({ language: 'en' }), saturdayIst);
    const dateTexts = chips.filter((c) => c.kind === 'date').map((c) => c.text);
    expect(dateTexts).not.toContain('Deliver 2026-12-27');
    expect(dateTexts).not.toContain('Deliver tomorrow');
    expect(dateTexts.some((t) => t.includes('2026-12-28'))).toBe(true);
    expect(dateTexts.some((t) => t.includes('2026-12-29'))).toBe(true);
  });

  it('produces parser-compatible confirm, slot, date, action, and STOP chips across all 4 languages', () => {
    const tuesdayIst = new Date('2026-12-22T04:30:00.000Z');
    for (const lang of ['en', 'hi', 'hinglish', 'ta'] as const) {
      const confirm = getQuickReplies(makeConv({ language: lang, state: 'AWAITING_CONFIRM' }), tuesdayIst);
      expect(detectYesNo(confirm.find((c) => c.id === 'confirm-yes')!.text)).toBe('yes');
      expect(detectYesNo(confirm.find((c) => c.id === 'confirm-no')!.text)).toBe('no');
      expect(isOptOutMessage(confirm.find((c) => c.id === 'stop')!.text)).toBe(true);

      const sched = getQuickReplies(makeConv({ language: lang, state: 'COLLECTING' }), tuesdayIst);
      for (const chip of sched.filter((c) => c.kind === 'slot')) {
        expect(detectSlot(chip.text)).not.toBeNull();
      }
      for (const chip of sched.filter((c) => c.kind === 'date')) {
        expect(extractDateSignal(chip.text, tuesdayIst).isoDate).not.toBeNull();
      }

      const cod = getQuickReplies(makeConv({ language: lang, reason_code: 'COD_NOT_READY' }), tuesdayIst);
      expect(detectIntent(cod.find((c) => c.id === 'act-prepaid')!.text)).toBe('prepaid');
      expect(detectIntent(cod.find((c) => c.id === 'act-rto')!.text)).toBe('rto');
    }
  });

  it('hides chips on takeover, closed, opted-out, and needs-human states', () => {
    expect(getQuickReplies(makeConv({ takeover: true }))).toEqual([]);
    expect(getQuickReplies(makeConv({ state: 'OPTED_OUT' }))).toEqual([]);
    expect(getQuickReplies(makeConv({ state: 'RESOLVED' }))).toEqual([]);
    expect(getQuickReplies(makeConv({ state: 'NEEDS_HUMAN' }))).toEqual([]);
  });
});

describe('Pilot cost estimator', () => {
  it('computes savings and target flags accurately', () => {
    const out = calculatePilotEconomics({
      monthlyNdrVolume: 10000,
      baselineRtoPct: 31,
      rtoCostInr: 175,
      aiReachPct: 92,
      rescueRatePct: 72,
      geminiFallbackPct: 8,
      avgCostPerLlmCallInr: 0.04,
      whatsappMsgCostInr: 0.85,
      messagesPerConversation: 4,
    });
    expect(out.contactedCount).toBe(9200);
    expect(out.aiRescuedShipments).toBe(6624);
    expect(out.costPerRescuedInr).toBeLessThan(10);
    expect(out.meetsTargetCost).toBe(true);
    expect(out.meetsTargetRto).toBe(true);
    expect(out.netMonthlySavingsInr).toBeGreaterThan(0);
  });
});
