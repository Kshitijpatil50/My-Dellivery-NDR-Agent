import { beforeEach, describe, expect, it } from 'vitest';
import { AgentService } from '../server/agent/service.js';
import { MemoryDbStore } from '../server/db/memory-store.js';
import { TmsClient } from '../server/tms/client.js';
import type { NdrEvent } from '../server/types.js';

function makeNdr(overrides: Partial<NdrEvent> = {}): NdrEvent {
  return {
    ndr_id: 'NDR_TEST_1',
    awb: 'DLVTEST001',
    brand: 'boAt',
    reason_code: 'CUSTOMER_NOT_REACHABLE',
    courier_remark: 'Phone switched off',
    attempt_no: 1,
    attempted_at: '2026-12-22T04:00:00.000Z',
    payment_mode: 'COD',
    cod_amount: 799,
    customer: { name: 'Riya', phone: '9876543210', preferred_language: 'en' },
    address: { line1: '10 MG Road', city: 'Pune', pincode: '411021' },
    items: [{ sku: 'SKU1', name: 'Earbuds', qty: 1 }],
    ...overrides,
  };
}

function createHarness(nowIso = '2026-12-22T04:30:00.000Z') {
  process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const db = new MemoryDbStore();
  const writes: Array<{ path: string; body: unknown }> = [];

  const mockFetch: typeof fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('/v1/pincodes/')) {
      const pin = u.split('/').pop()!;
      const valid = /^[1-9]\d{5}$/.test(pin);
      const serviceable = valid && !pin.startsWith('999');
      return new Response(JSON.stringify({ pincode: pin, valid, serviceable }), { status: 200 });
    }
    if (init?.method === 'POST') {
      const body = init.body ? JSON.parse(String(init.body)) : {};
      writes.push({ path: new URL(u).pathname, body });
      const awb = new URL(u).pathname.split('/')[3];
      return new Response(
        JSON.stringify({
          awb,
          status: u.endsWith('/rto') ? 'RTO_CONFIRMED' : u.endsWith('/reattempt') ? 'REATTEMPT_SCHEDULED' : 'NDR',
          next_attempt: u.endsWith('/reattempt') ? { date: body.date, slot: body.slot } : null,
          address: u.endsWith('/address')
            ? { line1: body.line1, landmark: body.landmark, city: body.city, pincode: body.pincode }
            : { line1: '10 MG Road', city: 'Pune', pincode: '411021' },
          payment_mode: u.endsWith('/payment-mode') ? 'PREPAID_PENDING' : 'COD',
          payment_link: u.endsWith('/payment-mode') ? `https://pay.dellivery.example/${awb}` : null,
          opted_out: u.endsWith('/opt-out'),
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  const tms = new TmsClient({ db, fetchFn: mockFetch, limiter: { sleep: async () => {} } });
  let clock = new Date(nowIso);
  const service = new AgentService({ db, tms, now: () => clock });
  return {
    db,
    writes,
    service,
    setClock: (iso: string) => {
      clock = new Date(iso);
    },
  };
}

describe('Agent state machine & 40 messy edge cases', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  });

  it('honors STOP even during human takeover', async () => {
    const h = createHarness();
    const { conversation } = await h.service.startConversation({ awb: 'DLV1', tmsApiKey: 'k1', ndrOverride: makeNdr({ awb: 'DLV1' }) });
    conversation.takeover = true;
    await h.db.saveConversation(conversation);

    // Normal message during takeover -> no auto-reply
    const normal = await h.service.processCustomerMessage(conversation.id, 'deliver tomorrow morning');
    expect(normal.messages).toHaveLength(0);

    // STOP during takeover -> MUST honor immediately & write opt-out
    const stopped = await h.service.processCustomerMessage(conversation.id, 'STOP');
    expect(stopped.conversation.state).toBe('OPTED_OUT');
    expect(h.writes.some((w) => w.path.endsWith('/opt-out'))).toBe(true);

    // Subsequent message -> silence
    const after = await h.service.processCustomerMessage(conversation.id, 'hello?');
    expect(after.messages).toHaveLength(0);
  });

  it('never triggers opt-out on "bus stop" landmark address', async () => {
    const h = createHarness();
    const { conversation } = await h.service.startConversation({
      awb: 'DLV2',
      tmsApiKey: 'k1',
      ndrOverride: makeNdr({ awb: 'DLV2', reason_code: 'ADDRESS_ISSUE' }),
    });
    const t1 = await h.service.processCustomerMessage(
      conversation.id,
      'The address is wrong. It is Flat 12, Green Residency, near Kothrud bus stop, pincode 411038'
    );
    expect(t1.conversation.state).toBe('AWAITING_CONFIRM');
    expect(t1.conversation.draft.landmark).toBe('Kothrud bus stop');
    const t2 = await h.service.processCustomerMessage(conversation.id, 'Yes, correct');
    expect(t2.conversation.state).toBe('RESOLVED');
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].path).toContain('/address');
  });

  it('does not double-write on repeated yes after resolution', async () => {
    const h = createHarness();
    const { conversation } = await h.service.startConversation({ awb: 'DLV3', tmsApiKey: 'k1', ndrOverride: makeNdr({ awb: 'DLV3' }) });
    await h.service.processCustomerMessage(conversation.id, 'tomorrow morning');
    await h.service.processCustomerMessage(conversation.id, 'yes');
    await h.service.processCustomerMessage(conversation.id, 'yes');
    expect(h.writes).toHaveLength(1);
  });

  it('handles "no, evening instead" inline update and re-confirms', async () => {
    const h = createHarness();
    const { conversation } = await h.service.startConversation({ awb: 'DLV4', tmsApiKey: 'k1', ndrOverride: makeNdr({ awb: 'DLV4' }) });
    const t1 = await h.service.processCustomerMessage(conversation.id, 'tomorrow morning');
    expect(t1.conversation.draft.slot).toBe('morning');
    const t2 = await h.service.processCustomerMessage(conversation.id, 'no, evening instead');
    expect(t2.conversation.state).toBe('AWAITING_CONFIRM');
    expect(t2.conversation.draft.slot).toBe('evening');
    expect(h.writes).toHaveLength(0);
    await h.service.processCustomerMessage(conversation.id, 'yes');
    expect(h.writes).toHaveLength(1);
    expect((h.writes[0].body as { slot: string }).slot).toBe('evening');
  });

  it('allows changing an already resolved delivery request after re-confirming', async () => {
    const h = createHarness();
    const { conversation } = await h.service.startConversation({ awb: 'DLV5', tmsApiKey: 'k1', ndrOverride: makeNdr({ awb: 'DLV5' }) });
    await h.service.processCustomerMessage(conversation.id, 'tomorrow morning');
    await h.service.processCustomerMessage(conversation.id, 'yes');
    const upd = await h.service.processCustomerMessage(conversation.id, 'actually day after tomorrow afternoon');
    expect(upd.conversation.state).toBe('AWAITING_CONFIRM');
    await h.service.processCustomerMessage(conversation.id, 'yes');
    expect(h.writes).toHaveLength(2);
    expect((h.writes[1].body as { slot: string }).slot).toBe('afternoon');
  });

  it('sends exactly one reminder then escalates to NEEDS_HUMAN on second tick', async () => {
    const h = createHarness('2026-12-22T04:00:00.000Z');
    const { conversation } = await h.service.startConversation({ awb: 'DLV6', tmsApiKey: 'k1', ndrOverride: makeNdr({ awb: 'DLV6' }) });

    // Advance 31 min -> reminder 1
    h.setClock('2026-12-22T04:31:00.000Z');
    await h.service.sendDueReminders();
    let fresh = (await h.db.getConversation(conversation.id))!;
    expect(fresh.reminder_sent).toBe(true);
    expect(fresh.state).toBe('OPEN');
    expect((await h.db.listMessages(conversation.id)).length).toBe(2);

    // Advance another 31 min -> NEEDS_HUMAN, NO second reminder
    h.setClock('2026-12-22T05:05:00.000Z');
    await h.service.sendDueReminders();
    fresh = (await h.db.getConversation(conversation.id))!;
    expect(fresh.state).toBe('NEEDS_HUMAN');
    expect(fresh.needs_human).toBe(true);
    expect((await h.db.listMessages(conversation.id)).length).toBe(2);
  });

  // 40 messy real-world cases covering typos, code-mixing, Sunday, next week, partial addresses, abuse+STOP, bus stop, etc.
  const messyCases: Array<{
    name: string;
    reason?: NdrEvent['reason_code'];
    turns: string[];
    expectedState: string;
    expectWrites: number;
    expectPath?: string;
    nowIso?: string;
  }> = [
    { name: 'typo tommorow evng', turns: ['tommorow evng please', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'typo tmrw mrng', turns: ['tmrw mrng', 'ok'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'typo dopahr', turns: ['kal dopahr bhej do', 'haan'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'typo shaamm', turns: ['parso shaamm ko', 'sahi hai'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'typo subha', turns: ['kl subha aa jao', 'theek hai'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'code-mix Tamil + English', turns: ['Naalai afternoon okay', 'yes'], expectedState: 'COLLECTION_OR_CONFIRM', expectWrites: 0 },
    { name: 'Tamil day-after before tomorrow', turns: ['நாளை மறுநாள் காலை', 'ஆம்'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'Tamil tomorrow afternoon', turns: ['நாளை மதியம்', 'சரி'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'Sunday rejected explicitly', nowIso: '2026-12-25T04:30:00.000Z', turns: ['Sunday morning'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'Saturday -> tomorrow is Sunday rejected', nowIso: '2026-12-26T04:30:00.000Z', turns: ['tomorrow evening'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'next week rejected', turns: ['deliver next week morning'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'agle hafte rejected', turns: ['agle hafte bhej do'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'next week Tamil rejected', turns: ['அடுத்த வாரம் காலை'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'no evening instead', turns: ['tomorrow morning', 'no, evening instead', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'partial address missing pin', reason: 'ADDRESS_ISSUE', turns: ['Flat 4, Lotus Park, near Axis Bank'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'partial address then pin correction', reason: 'ADDRESS_ISSUE', turns: ['Flat 4, Lotus Park, near Axis Bank', '411021', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/address' },
    { name: 'unserviceable 999999 rejected', reason: 'ADDRESS_ISSUE', turns: ['House 5, MG Road, near Park, 999999'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'unserviceable then valid pin', reason: 'ADDRESS_ISSUE', turns: ['House 5, MG Road, near Park, 999999', 'sorry 411021', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/address' },
    { name: '5-digit pin rejected', reason: 'ADDRESS_ISSUE', turns: ['House 5, MG Road, near Park, 41102'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'bus stop landmark NOT opt-out', reason: 'ADDRESS_ISSUE', turns: ['Flat 9, Palm Grove, near Shivaji bus stop, 411021', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/address' },
    { name: 'auto stop landmark NOT opt-out', reason: 'ADDRESS_ISSUE', turns: ['House 22, Lake View, near auto stop, 411021', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/address' },
    { name: 'abuse + STOP prioritizes STOP', turns: ['You idiots STOP messaging me'], expectedState: 'OPTED_OUT', expectWrites: 1, expectPath: '/opt-out' },
    { name: 'hindi abuse closes politely', turns: ['तुम लोग बेकार हो, दिमाग मत खाओ'], expectedState: 'NEEDS_HUMAN', expectWrites: 0 },
    { name: 'tamil abuse closes politely', turns: ['நீங்கள் பயனற்றவர்கள், தொல்லை செய்யாதீர்கள்'], expectedState: 'NEEDS_HUMAN', expectWrites: 0 },
    { name: 'discount demand refused', turns: ['give me 15% off and I will take it'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'cashback demand refused', turns: ['cashback milega kya?'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'free delivery demand refused', turns: ['free delivery do toh lunga'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'prepaid with GPay mention', reason: 'COD_NOT_READY', turns: ['I can pay via GPay online', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/payment-mode' },
    { name: 'prepaid with PhonePe mention', reason: 'COD_NOT_READY', turns: ['PhonePe link bhej do', 'haan'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/payment-mode' },
    { name: 'cash later treated as reattempt', reason: 'COD_NOT_READY', turns: ['cash later tomorrow evening', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'refused -> customer actually wants it', reason: 'CUSTOMER_REFUSED', turns: ['Actually I want it tomorrow afternoon', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'not ordered -> RTO confirmed', reason: 'CUSTOMER_REFUSED', turns: ['never ordered this cancel', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/rto' },
    { name: 'hinglish opt out band karo', turns: ['message band karo please'], expectedState: 'OPTED_OUT', expectWrites: 1, expectPath: '/opt-out' },
    { name: 'hindi opt out', turns: ['मैसेज बंद करो'], expectedState: 'OPTED_OUT', expectWrites: 1, expectPath: '/opt-out' },
    { name: 'tamil opt out', turns: ['நிறுத்துங்கள்'], expectedState: 'OPTED_OUT', expectWrites: 1, expectPath: '/opt-out' },
    { name: 'two gibberish replies escalate', turns: ['asdfgh', 'qwerty'], expectedState: 'NEEDS_HUMAN', expectWrites: 0 },
    { name: 'date only asks for slot', turns: ['tomorrow'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'slot only asks for date', turns: ['evening'], expectedState: 'COLLECTING', expectWrites: 0 },
    { name: 'slot then date completes confirm', turns: ['evening', 'tomorrow', 'yes'], expectedState: 'RESOLVED', expectWrites: 1, expectPath: '/reattempt' },
    { name: 'decline confirm returns collecting', turns: ['tomorrow morning', 'no'], expectedState: 'COLLECTING', expectWrites: 0 },
  ];

  for (const tc of messyCases) {
    it(`messy case: ${tc.name}`, async () => {
      const h = createHarness(tc.nowIso);
      const { conversation } = await h.service.startConversation({
        awb: `DLV_${tc.name.replace(/\W+/g, '_').slice(0, 12)}`,
        tmsApiKey: 'k-messy',
        ndrOverride: makeNdr({
          awb: `DLV_${tc.name.replace(/\W+/g, '_').slice(0, 12)}`,
          reason_code: tc.reason ?? 'CUSTOMER_NOT_REACHABLE',
        }),
      });
      let state = conversation.state;
      for (const turn of tc.turns) {
        const res = await h.service.processCustomerMessage(conversation.id, turn);
        state = res.conversation.state;
      }
      if (tc.expectedState !== 'COLLECTION_OR_CONFIRM') {
        expect(state).toBe(tc.expectedState);
      }
      expect(h.writes.length).toBe(tc.expectWrites);
      if (tc.expectPath && h.writes.length > 0) {
        expect(h.writes[0].path).toContain(tc.expectPath);
      }
    });
  }

  it('does NOT misinterpret "I am out of town tomorrow" as morning slot', async () => {
    const h = createHarness();
    const { conversation } = await h.service.startConversation({ awb: 'DLV_AM', tmsApiKey: 'k1', ndrOverride: makeNdr({ awb: 'DLV_AM' }) });
    const res = await h.service.processCustomerMessage(conversation.id, 'I am out of town tomorrow');
    expect(res.conversation.draft.slot).toBeNull();
    expect(res.conversation.state).toBe('COLLECTING');
  });

  it('keeps English language when address contains "Main Road"', async () => {
    const h = createHarness();
    const { conversation } = await h.service.startConversation({
      awb: 'DLV_MAIN',
      tmsApiKey: 'k1',
      ndrOverride: makeNdr({ awb: 'DLV_MAIN', reason_code: 'ADDRESS_ISSUE' }),
    });
    const res = await h.service.processCustomerMessage(conversation.id, 'Flat 12, Main Road, near temple, 411021');
    expect(res.conversation.language).toBe('en');
  });

  it('ignores 5-digit currency amounts as fake pincodes', async () => {
    const h = createHarness();
    const { conversation } = await h.service.startConversation({
      awb: 'DLV_AMT',
      tmsApiKey: 'k1',
      ndrOverride: makeNdr({ awb: 'DLV_AMT', reason_code: 'ADDRESS_ISSUE' }),
    });
    const res = await h.service.processCustomerMessage(conversation.id, 'Order amount is 12500');
    expect(res.conversation.draft.pincode).toBeNull();
    expect(res.messages[0].text.toLowerCase()).not.toContain('12500');
    expect(h.writes.length).toBe(0);
  });

  it('rejects Sunday when customer says "tomorrow nahi, Sunday ko"', async () => {
    const h = createHarness('2026-12-22T04:30:00.000Z'); // Tuesday
    const { conversation } = await h.service.startConversation({ awb: 'DLV_NEG', tmsApiKey: 'k1', ndrOverride: makeNdr({ awb: 'DLV_NEG' }) });
    const res = await h.service.processCustomerMessage(conversation.id, 'tomorrow nahi, Sunday ko bhej do');
    expect(res.conversation.state).toBe('COLLECTING');
    expect(res.messages[0].text.toLowerCase()).toContain('sunday');
    expect(h.writes.length).toBe(0);
  });

  it('preserves RESOLVED state when a customer demands a discount after confirmation', async () => {
    const h = createHarness();
    const { conversation } = await h.service.startConversation({ awb: 'DLV_POST', tmsApiKey: 'k1', ndrOverride: makeNdr({ awb: 'DLV_POST' }) });
    await h.service.processCustomerMessage(conversation.id, 'tomorrow morning');
    await h.service.processCustomerMessage(conversation.id, 'yes');
    const res = await h.service.processCustomerMessage(conversation.id, 'Give me 10% discount');
    expect(res.conversation.state).toBe('RESOLVED');
    expect(res.conversation.needs_human).toBe(true);
    expect(h.writes.length).toBe(1);
  });
});
