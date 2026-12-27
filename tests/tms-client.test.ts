import { describe, expect, it } from 'vitest';
import { MemoryDbStore } from '../server/db/memory-store.js';
import { TmsClient } from '../server/tms/client.js';
import { acquireRateToken } from '../server/tms/limiter.js';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('TMS Client reliability & idempotency', () => {
  it('retries 5xx and honors Retry-After on 429', async () => {
    const db = new MemoryDbStore();
    const sleeps: number[] = [];
    let calls = 0;

    const mockFetch: typeof fetch = async () => {
      calls++;
      if (calls === 1) return jsonResponse({ error: { code: 'ERR', message: 'boom' } }, 503);
      if (calls === 2) return jsonResponse({ error: { code: 'RATE', message: 'slow' } }, 429, { 'Retry-After': '1' });
      return jsonResponse({ pincode: '560038', valid: true, serviceable: true }, 200);
    };

    const client = new TmsClient({
      db,
      fetchFn: mockFetch,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      baseBackoffMs: 10,
      limiter: { sleep: async () => {} },
    });

    const pin = await client.checkPincode('key-a', '560038');
    expect(pin.serviceable).toBe(true);
    expect(calls).toBe(3);
    expect(sleeps[1]).toBe(1000);
  });

  it('iterates through paginated NDRs until next_page is null', async () => {
    const db = new MemoryDbStore();
    const sampleNdr = (id: string) => ({
      ndr_id: id,
      awb: `AWB_${id}`,
      brand: 'boAt',
      reason_code: 'CUSTOMER_NOT_REACHABLE',
      courier_remark: 'Switched off',
      attempt_no: 1,
      attempted_at: '2026-12-22T04:00:00Z',
      payment_mode: 'COD',
      cod_amount: 500,
      customer: { name: 'A', phone: '9876543210', preferred_language: 'en' },
      address: { line1: '1 Main', city: 'Pune', pincode: '411001' },
      items: [{ sku: 'S1', name: 'Item', qty: 1 }],
    });

    const mockFetch: typeof fetch = async (url) => {
      const u = new URL(String(url));
      const p = Number(u.searchParams.get('page'));
      if (p === 1) {
        return jsonResponse({ data: [sampleNdr('1')], page: 1, per_page: 1, total: 2, next_page: 2 });
      }
      return jsonResponse({ data: [sampleNdr('2')], page: 2, per_page: 1, total: 2, next_page: null });
    };

    const client = new TmsClient({ db, fetchFn: mockFetch, limiter: { sleep: async () => {} } });
    const collected: string[] = [];
    for await (const batch of client.iterateOpenNdrs('key-p', 1, 1)) {
      collected.push(...batch.map((n) => n.ndr_id));
    }
    expect(collected).toEqual(['1', '2']);
  });

  it('recovers from lost write response by checking shipment timeline', async () => {
    const db = new MemoryDbStore();
    let postCount = 0;
    const seenKeys = new Set<string>();

    const mockFetch: typeof fetch = async (url, init) => {
      const u = String(url);
      if (init?.method === 'POST' && u.endsWith('/reattempt')) {
        postCount++;
        const hdrs = init.headers as Record<string, string>;
        if (hdrs['Idempotency-Key']) seenKeys.add(hdrs['Idempotency-Key']);
        // Simulate lost response after server actually applied the write
        throw new Error('socket hang up');
      }
      if (u.includes('/v1/shipments/AWB1')) {
        return jsonResponse({
          awb: 'AWB1',
          brand: 'boAt',
          status: 'REATTEMPT_SCHEDULED',
          payment_mode: 'COD',
          cod_amount: 500,
          address: { line1: '1 Main', city: 'Pune', pincode: '411001' },
          next_attempt: { date: '2026-12-23', slot: 'morning' },
          opted_out: false,
          timeline: [{ at: '2026-12-22T05:00:00Z', event: 'REATTEMPT_SCHEDULED', detail: '2026-12-23 morning' }],
        });
      }
      return jsonResponse({}, 404);
    };

    const client = new TmsClient({
      db,
      fetchFn: mockFetch,
      maxRetries: 2,
      baseBackoffMs: 1,
      sleep: async () => {},
      limiter: { sleep: async () => {} },
    });

    const out = await client.reattempt('key-lost', 'AWB1', {
      date: '2026-12-23',
      slot: 'morning',
      note: 'test',
    });
    expect(out.result.status).toBe('REATTEMPT_SCHEDULED');
    expect(seenKeys.size).toBe(1); // Every retry used the SAME Idempotency-Key
    expect(postCount).toBe(3); // Initial + 2 retries, then verified on timeline
  });

  it('deduplicates parallel identical writes into ONE upstream POST', async () => {
    const db = new MemoryDbStore();
    let postCount = 0;

    const mockFetch: typeof fetch = async () => {
      postCount++;
      await new Promise((r) => setTimeout(r, 30));
      return jsonResponse({
        awb: 'AWB_PAR',
        status: 'REATTEMPT_SCHEDULED',
        next_attempt: { date: '2026-12-23', slot: 'evening' },
        address: { line1: '1 Main', city: 'Pune', pincode: '411001' },
        payment_mode: 'COD',
        payment_link: null,
        opted_out: false,
      });
    };

    const client = new TmsClient({ db, fetchFn: mockFetch, limiter: { sleep: async () => {} } });
    const payload = { date: '2026-12-23', slot: 'evening' as const, note: 'parallel' };
    const [a, b, c] = await Promise.all([
      client.reattempt('key-par', 'AWB_PAR', payload),
      client.reattempt('key-par', 'AWB_PAR', payload),
      client.reattempt('key-par', 'AWB_PAR', payload),
    ]);

    expect(postCount).toBe(1);
    expect(a.result.status).toBe('REATTEMPT_SCHEDULED');
    expect(b.result.status).toBe('REATTEMPT_SCHEDULED');
    expect(c.result.status).toBe('REATTEMPT_SCHEDULED');
  });

  it('throttles using distributed token bucket without exceeding capacity', async () => {
    const db = new MemoryDbStore();
    let nowMs = 1_000_000;
    const waits: number[] = [];

    // Exhaust 2-token bucket, 3rd call must sleep until refill
    await acquireRateToken(db, 'bucket1', {
      capacity: 2,
      refillPerMinute: 60, // 1 token/sec
      now: () => nowMs,
      sleep: async (ms) => {
        waits.push(ms);
        nowMs += ms;
      },
    });
    await acquireRateToken(db, 'bucket1', {
      capacity: 2,
      refillPerMinute: 60,
      now: () => nowMs,
      sleep: async (ms) => {
        waits.push(ms);
        nowMs += ms;
      },
    });
    await acquireRateToken(db, 'bucket1', {
      capacity: 2,
      refillPerMinute: 60,
      now: () => nowMs,
      sleep: async (ms) => {
        waits.push(ms);
        nowMs += ms;
      },
    });

    expect(waits.length).toBeGreaterThanOrEqual(1);
    expect(waits[0]).toBeGreaterThanOrEqual(900);
  });

  it('stops safely when TMS pagination repeats next_page in a cycle', async () => {
    const db = new MemoryDbStore();
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls++;
      return jsonResponse({
        data: [
          {
            ndr_id: `N${calls}`,
            awb: `AWB_${calls}`,
            brand: 'boAt',
            reason_code: 'CUSTOMER_NOT_REACHABLE',
            courier_remark: 'Switched off',
            attempt_no: 1,
            attempted_at: '2026-12-22T04:00:00Z',
            payment_mode: 'COD',
            cod_amount: 500,
            customer: { name: 'A', phone: '9876543210', preferred_language: 'en' },
            address: { line1: '1 Main', city: 'Pune', pincode: '411001' },
            items: [{ sku: 'S1', name: 'Item', qty: 1 }],
          },
        ],
        page: 1,
        per_page: 1,
        total: 10,
        next_page: 1, // buggy cycle back to page 1
      });
    };

    const client = new TmsClient({ db, fetchFn: mockFetch, limiter: { sleep: async () => {} } });
    const batches: number[] = [];
    for await (const b of client.iterateOpenNdrs('key-cycle', 1, 1)) {
      batches.push(b.length);
    }
    expect(calls).toBe(1);
    expect(batches).toEqual([1]);
  });

  it('does not falsely mark address_update succeeded if landmark differs on lost response', async () => {
    const db = new MemoryDbStore();
    const mockFetch: typeof fetch = async (url, init) => {
      if (init?.method === 'POST') throw new Error('connection reset');
      if (String(url).includes('/v1/shipments/AWB_ADDR')) {
        return jsonResponse({
          awb: 'AWB_ADDR',
          brand: 'boAt',
          status: 'NDR',
          payment_mode: 'COD',
          cod_amount: 500,
          address: { line1: '12 Main St', landmark: 'Old Gate', city: 'Pune', pincode: '411001' },
          next_attempt: null,
          opted_out: false,
          timeline: [],
        });
      }
      return jsonResponse({}, 404);
    };

    const client = new TmsClient({
      db,
      fetchFn: mockFetch,
      maxRetries: 0,
      sleep: async () => {},
      limiter: { sleep: async () => {} },
    });

    await expect(
      client.updateAddress('key-addr', 'AWB_ADDR', {
        line1: '12 Main St',
        landmark: 'New SBI ATM',
        city: 'Pune',
        pincode: '411001',
      })
    ).rejects.toThrow();
  });
});
