import { describe, expect, it } from 'vitest';
import { parseAddress } from '../server/agent/parsers.js';
import { AgentService } from '../server/agent/service.js';
import { MemoryDbStore } from '../server/db/memory-store.js';
import { createConsoleToolsHandlers } from '../server/routes/console-tools.js';
import { enforcePromiseGuard } from '../server/safety/promise-guard.js';
import { TmsClient } from '../server/tms/client.js';
import { buildQueueCsv } from '../src/lib/csv-export.js';
import { getOperatorMacros } from '../src/lib/operator-macros.js';
import type { ConsoleConversation } from '../src/types.js';

function makeConv(overrides: Partial<ConsoleConversation> = {}): ConsoleConversation {
  return {
    id: 'c1',
    awb: 'DEMO100',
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
    phone_masked: '******3210',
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

describe('Operator reply macros', () => {
  it('ensures every macro across all 4 languages passes the promise guard and interpolates {brand}/{awb}', () => {
    for (const lang of ['en', 'hi', 'hinglish', 'ta'] as const) {
      const macros = getOperatorMacros(lang, { brand: 'boAt', awb: 'DLV999' });
      expect(macros.length).toBe(8);
      for (const macro of macros) {
        expect(macro.text).not.toContain('{brand}');
        expect(macro.text).not.toContain('{awb}');
        const res = enforcePromiseGuard(macro.text, 'Blocked');
        expect(res.blocked, `Macro ${lang}/${macro.id} was blocked: ${macro.text}`).toBe(false);
      }
      expect(macros.find((m) => m.id === 'hub')!.text).toContain('boAt');
      expect(macros.find((m) => m.id === 'hub')!.text).toContain('DLV999');
    }
  });
});

describe('CSV queue export', () => {
  it('escapes commas/quotes, neutralizes formula injection, and omits phone numbers', () => {
    const csv = buildQueueCsv(
      [
        makeConv({
          brand: '=SUM(A1:A2)',
          city: 'Mumbai, MH',
          phone_masked: '9876543210',
        }),
      ],
      Date.parse('2026-12-22T04:30:00.000Z')
    );
    const lines = csv.split('\n');
    expect(lines[0]).not.toContain('phone');
    expect(lines[1]).toContain("'=SUM(A1:A2)");
    expect(lines[1]).toContain('"Mumbai, MH"');
    expect(lines[1]).not.toContain('9876543210');
  });
});

describe('Safety & demo seed regressions', () => {
  it('strips trailing phone notes before extracting line1, landmark, and pincode', () => {
    const parsed = parseAddress('Flat 12B MG Road, near metro, 400001. Call 9876543210');
    expect(parsed.line1).toBe('Flat 12B MG Road');
    expect(parsed.landmark).toBe('metro');
    expect(parsed.pincode).toBe('400001');
    expect(parsed.line1).not.toContain('9876543210');
  });

  it('confirms demo_seed_02_confirm and validates demo_seed_03_address locally without calling external TMS', async () => {
    process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const db = new MemoryDbStore();
    const handlers = createConsoleToolsHandlers(db);
    await handlers.seedDemoBatch(
      {} as never,
      {
        status() {
          return this;
        },
        json() {
          return this;
        },
      } as never
    );

    const failFetch: typeof fetch = async () => {
      throw new Error('Should not call external TMS for DEMO* seed rows');
    };
    const tms = new TmsClient({ db, fetchFn: failFetch, limiter: { sleep: async () => {} } });
    const service = new AgentService({ db, tms });

    const confirmRes = await service.processCustomerMessage('demo_seed_02_confirm', 'Haan sahi hai');
    expect(confirmRes.conversation.state).toBe('RESOLVED');
    expect(confirmRes.conversation.resolved_action).toBe('reattempt');

    const addrRes = await service.processCustomerMessage(
      'demo_seed_03_address',
      '42 MG Road, near metro, 302001'
    );
    expect(addrRes.conversation.state).toBe('AWAITING_CONFIRM');
    expect(addrRes.conversation.draft.pincode).toBe('302001');

    await expect(service.processCustomerMessage('does_not_exist', 'Hello')).rejects.toThrow(/not found/i);
  });

  it('recognizes natural multilingual confirmation phrases like "Haan confirm" deterministically', async () => {
    const { detectYesNo } = await import('../server/agent/parsers.js');
    for (const phrase of [
      'Haan confirm',
      'Haan, confirm',
      'Haan kar do',
      'Yes, confirm please',
      'हाँ, कन्फर्म',
      'ஆம், உறுதி',
    ]) {
      expect(detectYesNo(phrase), `Failed for "${phrase}"`).toBe('yes');
    }
  });
});
