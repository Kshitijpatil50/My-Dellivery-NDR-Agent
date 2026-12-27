import { timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

const DEFAULT_TMS_BASE = 'https://d2fx6o52qv8n2b.cloudfront.net';

function getTmsBaseUrl(): string {
  const raw = (process.env.TMS_BASE_URL || DEFAULT_TMS_BASE).replace(/\/+$/, '');
  const parsed = new URL(raw);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('TMS_BASE_URL must use http or https protocol');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function verifyAdminSecret(req: Request): { ok: boolean; status: number; message: string } {
  const expected = process.env.ADMIN_SECRET?.trim();
  if (!expected) {
    return {
      ok: false,
      status: 503,
      message: 'ADMIN_SECRET is not configured on the server.',
    };
  }
  const headerVal =
    req.header('x-admin-secret') ||
    (req.header('authorization')?.startsWith('Bearer ')
      ? req.header('authorization')!.slice(7)
      : '');
  const provided = headerVal.trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, status: 401, message: 'Unauthorized.' };
  }
  return { ok: true, status: 200, message: 'ok' };
}

interface ProbeCallResult {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

async function probeFetch(
  baseUrl: string,
  method: string,
  path: string,
  opts: { key?: string; body?: unknown; idempotencyKey?: string } = {}
): Promise<ProbeCallResult> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.key) headers['Authorization'] = `Bearer ${opts.key}`;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Keep plain text body when response is not JSON
    }
    if (res.status >= 500 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      continue;
    }
    return {
      status: res.status,
      headers: {
        'content-type': res.headers.get('content-type') || '',
        'retry-after': res.headers.get('retry-after') || '',
        'idempotent-replay': res.headers.get('idempotent-replay') || '',
      },
      body: parsed,
    };
  }
  throw new Error(`Probe exhausted retries for ${method} ${path}`);
}

function redactKey(value: unknown, secretKey: string): unknown {
  if (!secretKey) return value;
  const escaped = JSON.stringify(secretKey).slice(1, -1);
  const serialized = JSON.stringify(value)
    .split(escaped)
    .join('<REDACTED>')
    .split(secretKey)
    .join('<REDACTED>');
  return JSON.parse(serialized);
}

function getValidReattemptDateIst(): { validDate: string; sundayDate: string } {
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const d1 = new Date(istNow);
  d1.setUTCDate(d1.getUTCDate() + 1);
  if (d1.getUTCDay() === 0) {
    d1.setUTCDate(d1.getUTCDate() + 1);
  }
  const sun = new Date(istNow);
  while (sun.getUTCDay() !== 0) {
    sun.setUTCDate(sun.getUTCDate() + 1);
  }
  return {
    validDate: d1.toISOString().slice(0, 10),
    sundayDate: sun.toISOString().slice(0, 10),
  };
}

export async function handleAdminProbe(req: Request, res: Response): Promise<void> {
  const auth = verifyAdminSecret(req);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.message });
    return;
  }

  try {
    const baseUrl = getTmsBaseUrl();
    const results: Record<string, ProbeCallResult> = {};

    const tenant = await probeFetch(baseUrl, 'POST', '/v1/sandbox/tenants', {
      body: { name: `probe-${Date.now()}` },
    });
    results.create_tenant = tenant;

    const tenantBody = (tenant.body && typeof tenant.body === 'object'
      ? tenant.body
      : {}) as Record<string, unknown>;
    const key = typeof tenantBody.api_key === 'string' ? tenantBody.api_key : '';

    if (!key) {
      res.status(502).json({ error: 'Tenant creation did not return api_key', results });
      return;
    }

    results.list_ndr = await probeFetch(
      baseUrl,
      'GET',
      '/v1/ndr?status=open&page=1&per_page=2',
      { key }
    );
    const listBody = results.list_ndr.body as { data?: Array<{ awb?: string }> };
    const sampleAwb = listBody?.data?.[0]?.awb;

    if (sampleAwb) {
      results.ndr_by_awb = await probeFetch(
        baseUrl,
        'GET',
        `/v1/ndr?awb=${encodeURIComponent(sampleAwb)}`,
        { key }
      );
      results.get_shipment = await probeFetch(
        baseUrl,
        'GET',
        `/v1/shipments/${encodeURIComponent(sampleAwb)}`,
        { key }
      );
    }

    results.pincode_valid = await probeFetch(baseUrl, 'GET', '/v1/pincodes/560038', { key });
    results.pincode_bad_format = await probeFetch(baseUrl, 'GET', '/v1/pincodes/00000', { key });
    results.pincode_unserviceable = await probeFetch(baseUrl, 'GET', '/v1/pincodes/999999', { key });

    const { validDate, sundayDate } = getValidReattemptDateIst();

    const ndrReattempt = await probeFetch(baseUrl, 'POST', '/v1/sandbox/ndr', {
      key,
      body: { reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'en', customer_name: 'Probe Reattempt' },
    });
    results.create_sandbox_ndr = ndrReattempt;
    const reattemptAwb = (ndrReattempt.body as { awb?: string })?.awb;

    if (reattemptAwb) {
      results.reattempt_sunday = await probeFetch(
        baseUrl,
        'POST',
        `/v1/shipments/${encodeURIComponent(reattemptAwb)}/reattempt`,
        {
          key,
          body: { date: sundayDate, slot: 'morning', note: 'probe sunday' },
          idempotencyKey: `probe-sun-${Date.now()}`,
        }
      );
      results.reattempt_past_date = await probeFetch(
        baseUrl,
        'POST',
        `/v1/shipments/${encodeURIComponent(reattemptAwb)}/reattempt`,
        {
          key,
          body: { date: '2020-01-01', slot: 'morning', note: 'probe past' },
          idempotencyKey: `probe-past-${Date.now()}`,
        }
      );
      const idemKey = `probe-idem-${Date.now()}`;
      results.reattempt_ok_first = await probeFetch(
        baseUrl,
        'POST',
        `/v1/shipments/${encodeURIComponent(reattemptAwb)}/reattempt`,
        {
          key,
          body: { date: validDate, slot: 'morning', note: 'probe ok' },
          idempotencyKey: idemKey,
        }
      );
      results.reattempt_ok_replay = await probeFetch(
        baseUrl,
        'POST',
        `/v1/shipments/${encodeURIComponent(reattemptAwb)}/reattempt`,
        {
          key,
          body: { date: validDate, slot: 'morning', note: 'probe ok' },
          idempotencyKey: idemKey,
        }
      );
      results.shipment_after_reattempt = await probeFetch(
        baseUrl,
        'GET',
        `/v1/shipments/${encodeURIComponent(reattemptAwb)}`,
        { key }
      );
    }

    const ndrAddr = await probeFetch(baseUrl, 'POST', '/v1/sandbox/ndr', {
      key,
      body: { reason_code: 'ADDRESS_ISSUE', language: 'en', customer_name: 'Probe Address' },
    });
    const addrAwb = (ndrAddr.body as { awb?: string })?.awb;
    if (addrAwb) {
      results.address_unserviceable = await probeFetch(
        baseUrl,
        'POST',
        `/v1/shipments/${encodeURIComponent(addrAwb)}/address`,
        {
          key,
          body: { line1: '12 Main Rd', landmark: 'Bus Gate', city: 'Bengaluru', pincode: '999999' },
          idempotencyKey: `probe-addr-bad-${Date.now()}`,
        }
      );
      results.address_ok = await probeFetch(
        baseUrl,
        'POST',
        `/v1/shipments/${encodeURIComponent(addrAwb)}/address`,
        {
          key,
          body: {
            line1: 'Flat 302, Shanti Apartments',
            landmark: 'SBI ATM',
            city: 'Bengaluru',
            pincode: '560038',
          },
          idempotencyKey: `probe-addr-ok-${Date.now()}`,
        }
      );
    }

    const ndrCod = await probeFetch(baseUrl, 'POST', '/v1/sandbox/ndr', {
      key,
      body: { reason_code: 'COD_NOT_READY', language: 'en', customer_name: 'Probe COD' },
    });
    const codAwb = (ndrCod.body as { awb?: string })?.awb;
    if (codAwb) {
      results.payment_mode_prepaid = await probeFetch(
        baseUrl,
        'POST',
        `/v1/shipments/${encodeURIComponent(codAwb)}/payment-mode`,
        {
          key,
          body: { mode: 'prepaid' },
          idempotencyKey: `probe-pay-${Date.now()}`,
        }
      );
    }

    const ndrRto = await probeFetch(baseUrl, 'POST', '/v1/sandbox/ndr', {
      key,
      body: { reason_code: 'CUSTOMER_REFUSED', language: 'en', customer_name: 'Probe RTO' },
    });
    const rtoAwb = (ndrRto.body as { awb?: string })?.awb;
    if (rtoAwb) {
      results.rto_ok = await probeFetch(
        baseUrl,
        'POST',
        `/v1/shipments/${encodeURIComponent(rtoAwb)}/rto`,
        {
          key,
          body: { reason: 'Customer refused' },
          idempotencyKey: `probe-rto-${Date.now()}`,
        }
      );
    }

    const ndrOpt = await probeFetch(baseUrl, 'POST', '/v1/sandbox/ndr', {
      key,
      body: { reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'en', customer_name: 'Probe OptOut' },
    });
    const optAwb = (ndrOpt.body as { awb?: string })?.awb;
    if (optAwb) {
      results.opt_out_ok = await probeFetch(
        baseUrl,
        'POST',
        `/v1/shipments/${encodeURIComponent(optAwb)}/opt-out`,
        {
          key,
          body: {},
          idempotencyKey: `probe-opt-${Date.now()}`,
        }
      );
    }

    results.register_webhook = await probeFetch(baseUrl, 'POST', '/v1/webhooks', {
      key,
      body: { url: `${process.env.PUBLIC_BASE_URL || 'https://example.com'}/api/webhooks/tms` },
    });

    res.status(200).json({
      probed_at: new Date().toISOString(),
      tms_base_url: baseUrl,
      results: redactKey(results, key),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Probe failed';
    res.status(502).json({ error: message });
  }
}
