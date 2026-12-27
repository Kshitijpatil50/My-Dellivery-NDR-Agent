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

  it('caps retries on persistent 500 errors and marks error ambiguous', async () => {
    const db = new MemoryDbStore();
    const sleeps: number[] = [];
    let calls = 0;

    const mockFetch: typeof fetch = async () => {
      calls++;
      return jsonResponse({ error: { code: 'INTERNAL', message: 'db down' } }, 500);
    };

    const client = new TmsClient({
      db,
      fetchFn: mockFetch,
      maxRetries: 2,
      baseBackoffMs: 10,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      limiter: { sleep: async () => {} },
    });

    await expect(client.checkPincode('key-500', '560038')).rejects.toMatchObject({
      name: 'TmsError',
      status: 500,
      ambiguous: true,
    });
    expect(calls).toBe(3); // 1 initial + 2 retries
    expect(sleeps.length).toBe(2);
    expect(sleeps[1]).toBeGreaterThanOrEqual(sleeps[0]);
  });

  it('aborts and retries on HTTP timeout against a slow fake TMS', async () => {
    const { createServer } = await import('node:http');
    const server = createServer((_req, res) => {
      // Intentionally never respond before client timeout
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ pincode: '560038', valid: true, serviceable: true }));
        }
      }, 400);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };

    try {
      const db = new MemoryDbStore();
      const sleeps: number[] = [];
      const client = new TmsClient({
        db,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        timeoutMs: 60,
        maxRetries: 2,
        baseBackoffMs: 5,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
        limiter: { sleep: async () => {} },
      });

      await expect(client.checkPincode('key-timeout', '560038')).rejects.toMatchObject({
        name: 'TmsError',
        code: 'TIMEOUT',
        ambiguous: true,
      });
      expect(sleeps.length).toBe(2);
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('saves Idempotency-Key in DB before calling TMS and reuses it across retries', async () => {
    const db = new MemoryDbStore();
    const observedHeaders: Array<{ auth: string; idem: string; dbStatusAtCall: string | undefined }> = [];
    let calls = 0;

    const mockFetch: typeof fetch = async (_url, init) => {
      calls++;
      const hdrs = init?.headers as Record<string, string>;
      const idem = hdrs['Idempotency-Key'];
      const stored = await db.getIdempotencyEntry(idem);
      observedHeaders.push({
        auth: hdrs['Authorization'],
        idem,
        dbStatusAtCall: stored?.status,
      });
      if (calls === 1) {
        return jsonResponse({ error: { code: 'FLAKY', message: 'retry me' } }, 502);
      }
      return jsonResponse({
        awb: 'AWB_IDEM_1',
        status: 'REATTEMPT_SCHEDULED',
        next_attempt: { date: '2026-12-23', slot: 'morning' },
        address: { line1: '1 Main', city: 'Pune', pincode: '411001' },
        payment_mode: 'COD',
        payment_link: null,
        opted_out: false,
      });
    };

    const client = new TmsClient({
      db,
      fetchFn: mockFetch,
      maxRetries: 2,
      baseBackoffMs: 1,
      sleep: async () => {},
      limiter: { sleep: async () => {} },
    });

    await client.reattempt('secret-bearer-1', 'AWB_IDEM_1', {
      date: '2026-12-23',
      slot: 'morning',
      note: 'db-first',
    });

    expect(calls).toBe(2);
    expect(observedHeaders[0].auth).toBe('Bearer secret-bearer-1');
    expect(observedHeaders[0].dbStatusAtCall).toBe('pending');
    expect(observedHeaders[1].dbStatusAtCall).toBe('pending');
    expect(observedHeaders[0].idem).toBe(observedHeaders[1].idem);

    const finalEntry = await db.getIdempotencyEntry(observedHeaders[0].idem);
    expect(finalEntry?.status).toBe('succeeded');
  });

  it('looks up NDR by ?awb= with Bearer auth header', async () => {
    const db = new MemoryDbStore();
    let seenUrl = '';
    let seenAuth = '';

    const mockFetch: typeof fetch = async (url, init) => {
      seenUrl = String(url);
      seenAuth = (init?.headers as Record<string, string>)['Authorization'];
      return jsonResponse({
        data: [
          {
            ndr_id: 'NDR_LOOKUP_1',
            awb: 'AWB 123',
            brand: 'boAt',
            reason_code: 'ADDRESS_ISSUE',
            courier_remark: 'Incomplete',
            attempt_no: 1,
            attempted_at: '2026-12-22T04:00:00Z',
            payment_mode: 'COD',
            cod_amount: 800,
            customer: { name: 'A', phone: '9876543210', preferred_language: 'en' },
            address: { line1: '1 Main', city: 'Pune', pincode: '411001' },
            items: [{ sku: 'S1', name: 'Item', qty: 1 }],
          },
        ],
        page: 1,
        per_page: 50,
        total: 1,
        next_page: null,
      });
    };

    const client = new TmsClient({ db, fetchFn: mockFetch, limiter: { sleep: async () => {} } });
    const ndr = await client.getNdrByAwb('key-awb-lookup', 'AWB 123');
    expect(ndr?.ndr_id).toBe('NDR_LOOKUP_1');
    expect(seenUrl).toContain('/v1/ndr?awb=AWB%20123');
    expect(seenAuth).toBe('Bearer key-awb-lookup');
  });

  it('handles fake TMS HTTP server where write succeeds but socket drops before response', async () => {
    const { createServer } = await import('node:http');
    let serverAppliedCount = 0;
    const seenIdemKeys = new Set<string>();
    const shipmentState = {
      awb: 'AWB_DROP',
      brand: 'Wakefit',
      status: 'NDR',
      payment_mode: 'COD',
      cod_amount: 999,
      address: { line1: '10 Park Rd', city: 'Bengaluru', pincode: '560038' },
      next_attempt: null as { date: string; slot: string } | null,
      opted_out: false,
      timeline: [] as Array<{ at: string; event: string; detail: string }>,
    };

    const server = createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/v1/shipments/AWB_DROP/reattempt') {
        const idemKey = String(req.headers['idempotency-key'] || '');
        const alreadyApplied = seenIdemKeys.has(idemKey);
        seenIdemKeys.add(idemKey);
        let raw = '';
        req.on('data', (chunk) => {
          raw += chunk;
        });
        req.on('end', () => {
          if (!alreadyApplied) {
            const body = JSON.parse(raw) as { date: string; slot: string };
            shipmentState.status = 'REATTEMPT_SCHEDULED';
            shipmentState.next_attempt = { date: body.date, slot: body.slot };
            shipmentState.timeline.push({
              at: new Date().toISOString(),
              event: 'REATTEMPT_SCHEDULED',
              detail: `${body.date} ${body.slot}`,
            });
            serverAppliedCount++;
          }
          // Mutated state, then drop the TCP connection before returning HTTP response
          req.socket.destroy();
        });
        return;
      }

      if (req.method === 'GET' && req.url === '/v1/shipments/AWB_DROP') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(shipmentState));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };

    try {
      const db = new MemoryDbStore();
      const client = new TmsClient({
        db,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        maxRetries: 2,
        baseBackoffMs: 5,
        sleep: async () => {},
        limiter: { sleep: async () => {} },
      });

      const out = await client.reattempt('key-drop', 'AWB_DROP', {
        date: '2026-12-23',
        slot: 'afternoon',
        note: 'drop test',
      });
      expect(out.result.status).toBe('REATTEMPT_SCHEDULED');
      expect(out.result.next_attempt).toEqual({ date: '2026-12-23', slot: 'afternoon' });
      expect(serverAppliedCount).toBe(1); // Applied ONCE even across retries!
      expect(seenIdemKeys.size).toBe(1);
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('poller ignores duplicate AWBs within a page and across repeated ticks', async () => {
    const prevEncKey = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    try {
      const { AgentService } = await import('../server/agent/service.js');
      const { runIngestionTick } = await import('../server/routes/tick.js');
      const db = new MemoryDbStore();

      const makeNdr = (id: string, awb: string) => ({
        ndr_id: id,
        awb,
        brand: 'boAt',
        reason_code: 'CUSTOMER_NOT_REACHABLE',
        courier_remark: 'Switched off',
        attempt_no: 1,
        attempted_at: '2026-12-22T04:00:00Z',
        payment_mode: 'COD',
        cod_amount: 500,
        customer: { name: `Customer ${awb}`, phone: `9876500${awb.slice(-3)}`, preferred_language: 'en' },
        address: { line1: '1 Main', city: 'Pune', pincode: '411001' },
        items: [{ sku: 'S1', name: 'Item', qty: 1 }],
      });

      const mockFetch: typeof fetch = async (url) => {
        const u = new URL(String(url));
        const p = Number(u.searchParams.get('page'));
        if (p === 1) {
          return jsonResponse({
            data: [makeNdr('N1', 'AWB001'), makeNdr('N1', 'AWB001'), makeNdr('N2', 'AWB002')],
            page: 1,
            per_page: 50,
            total: 3,
            next_page: 2,
          });
        }
        return jsonResponse({
          data: [makeNdr('N2', 'AWB002'), makeNdr('N3', 'AWB003')],
          page: 2,
          per_page: 50,
          total: 3,
          next_page: null,
        });
      };

      const client = new TmsClient({ db, fetchFn: mockFetch, limiter: { sleep: async () => {} } });
      const agent = new AgentService({ db, tms: client });

      const firstTick = await runIngestionTick(db, client, agent, {
        apiKey: 'poll-key-1',
        maxNewPerTick: 10,
        perPage: 50,
      });
      expect(firstTick.started).toBe(3);
      expect(firstTick.duplicates_ignored).toBe(2);
      expect(firstTick.pages_scanned).toBe(2);

      const secondTick = await runIngestionTick(db, client, agent, {
        apiKey: 'poll-key-1',
        maxNewPerTick: 10,
        perPage: 50,
      });
      expect(secondTick.started).toBe(0);
      expect(secondTick.duplicates_ignored).toBe(5);
      expect((await db.listConversations()).length).toBe(3);
    } finally {
      if (prevEncKey === undefined) delete process.env.ENCRYPTION_KEY;
      else process.env.ENCRYPTION_KEY = prevEncKey;
    }
  });

  it('TmsKeyManager generates, encrypts, and masks sandbox keys without exposing raw secret', async () => {
    const { TmsKeyManager, maskApiKey } = await import('../server/tms/key-manager.js');
    const prevEnvKey = process.env.TMS_API_KEY;
    const prevEncKey = process.env.ENCRYPTION_KEY;
    delete process.env.TMS_API_KEY;
    process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    try {
      const db = new MemoryDbStore();
      let calls = 0;
      const mgr = new TmsKeyManager({
        db,
        fetchFn: async (url, init) => {
          calls++;
          expect(String(url)).toContain('/v1/sandbox/tenants');
          expect(init?.method).toBe('POST');
          return jsonResponse({ api_key: 'dlv_live_supersecret_9876' }, 201);
        },
      });

      const initial = await mgr.getStatus();
      expect(initial.configured).toBe(false);

      const { status } = await mgr.provisionKey('unit-test-tenant');
      expect(calls).toBe(1);
      expect(status.configured).toBe(true);
      expect(status.source).toBe('generated');
      expect(status.masked).toBe(maskApiKey('dlv_live_supersecret_9876'));
      expect(JSON.stringify(status)).not.toContain('supersecret');

      // Stored cursor must hold encrypted key, never plaintext
      const rawCursor = await db.getCursor('tms_active_key');
      expect(JSON.stringify(rawCursor)).not.toContain('supersecret');

      // Environment TMS_API_KEY takes precedence over generated key
      process.env.TMS_API_KEY = 'env_override_key_1234';
      const envStatus = await mgr.getStatus();
      expect(envStatus.source).toBe('env');
      expect(envStatus.masked).toBe('env_…1234');
    } finally {
      if (prevEnvKey === undefined) delete process.env.TMS_API_KEY;
      else process.env.TMS_API_KEY = prevEnvKey;
      if (prevEncKey === undefined) delete process.env.ENCRYPTION_KEY;
      else process.env.ENCRYPTION_KEY = prevEncKey;
    }
  });
});
