import type { DbStore } from '../db/types.js';
import { hashApiKey } from '../safety/crypto.js';
import { safeLog } from '../safety/mask.js';
import {
  NdrEventSchema,
  NdrListResponseSchema,
  PincodeResponseSchema,
  ShipmentSchema,
  ShipmentWriteResponseSchema,
  type DeliverySlot,
  type NdrEvent,
  type NdrListResponse,
  type PincodeResponse,
  type ReasonCode,
  type Shipment,
  type ShipmentWriteResponse,
} from '../types.js';
import { computeIdempotencyKey } from './idempotency.js';
import { acquireRateToken, type LimiterOptions } from './limiter.js';
import { computeBackoffMs, isRetryableStatus, parseRetryAfterMs } from './retry.js';

export class TmsError extends Error {
  status: number;
  code: string;
  ambiguous: boolean;

  constructor(message: string, opts: { status: number; code?: string; ambiguous?: boolean }) {
    super(message);
    this.name = 'TmsError';
    this.status = opts.status;
    this.code = opts.code || `HTTP_${opts.status}`;
    this.ambiguous = opts.ambiguous ?? false;
  }
}

export interface TmsClientOptions {
  baseUrl?: string;
  db: DbStore;
  fetchFn?: typeof fetch;
  limiter?: LimiterOptions;
  maxRetries?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  baseBackoffMs?: number;
}

const DEFAULT_BASE_URL = 'https://d2fx6o52qv8n2b.cloudfront.net';
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class TmsClient {
  private readonly baseUrl: string;
  private readonly db: DbStore;
  private readonly fetchFn: typeof fetch;
  private readonly limiter?: LimiterOptions;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly baseBackoffMs: number;
  // Per-process in-flight dedupe for concurrent writes with identical idempotency keys
  private readonly inFlightWrites = new Map<string, Promise<ShipmentWriteResponse>>();

  constructor(opts: TmsClientOptions) {
    this.baseUrl = (opts.baseUrl || process.env.TMS_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.db = opts.db;
    this.fetchFn = opts.fetchFn ?? fetch;
    this.limiter = opts.limiter;
    this.maxRetries = opts.maxRetries ?? 3;
    this.timeoutMs = opts.timeoutMs ?? 8_000;
    this.sleep = opts.sleep ?? defaultSleep;
    this.baseBackoffMs = opts.baseBackoffMs ?? 250;
  }

  private async requestJson(
    apiKey: string,
    method: 'GET' | 'POST',
    path: string,
    opts: { body?: unknown; idempotencyKey?: string } = {}
  ): Promise<{ status: number; data: unknown; replayed: boolean }> {
    const keyHash = hashApiKey(apiKey);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    };
    if (opts.idempotencyKey) {
      headers['Idempotency-Key'] = opts.idempotencyKey;
    }

    let lastError: TmsError | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      await acquireRateToken(this.db, keyHash, this.limiter);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const res = await this.fetchFn(`${this.baseUrl}${path}`, {
          method,
          headers,
          body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
          signal: controller.signal,
        });
        clearTimeout(timer);

        const text = await res.text();
        let parsed: unknown = null;
        try {
          parsed = text ? JSON.parse(text) : {};
        } catch {
          parsed = { raw: text };
        }

        if (res.ok) {
          return {
            status: res.status,
            data: parsed,
            replayed: res.headers.get('idempotent-replay') === 'true',
          };
        }

        const errBody = parsed as { error?: { code?: string; message?: string } };
        const code = errBody?.error?.code || `HTTP_${res.status}`;
        const message = errBody?.error?.message || `TMS returned HTTP ${res.status}`;

        if (isRetryableStatus(res.status) && attempt < this.maxRetries) {
          const retryAfter = parseRetryAfterMs(res.headers.get('retry-after'));
          const waitMs = retryAfter ?? computeBackoffMs(attempt, this.baseBackoffMs);
          safeLog('warn', 'tms_retry', { method, path, status: res.status, attempt, waitMs });
          await this.sleep(waitMs);
          continue;
        }

        throw new TmsError(message, {
          status: res.status,
          code,
          ambiguous: res.status >= 500,
        });
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof TmsError) {
          lastError = err;
          throw err;
        }
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const message = isAbort ? 'TMS request timed out' : err instanceof Error ? err.message : 'Network error';
        lastError = new TmsError(message, { status: 0, code: isAbort ? 'TIMEOUT' : 'NETWORK', ambiguous: true });

        if (attempt < this.maxRetries) {
          const waitMs = computeBackoffMs(attempt, this.baseBackoffMs);
          safeLog('warn', 'tms_network_retry', { method, path, code: lastError.code, attempt, waitMs });
          await this.sleep(waitMs);
          continue;
        }
        throw lastError;
      }
    }

    throw lastError ?? new TmsError('TMS request failed', { status: 0, ambiguous: true });
  }

  async getNdrByAwb(apiKey: string, awb: string): Promise<NdrEvent | null> {
    const res = await this.requestJson(apiKey, 'GET', `/v1/ndr?awb=${encodeURIComponent(awb)}`);
    const parsed = NdrListResponseSchema.parse(res.data);
    return parsed.data[0] ?? null;
  }

  async listNdrs(
    apiKey: string,
    opts: { status?: 'open' | 'closed'; page?: number; perPage?: number } = {}
  ): Promise<NdrListResponse> {
    const params = new URLSearchParams({
      status: opts.status ?? 'open',
      page: String(opts.page ?? 1),
      per_page: String(opts.perPage ?? 50),
    });
    const res = await this.requestJson(apiKey, 'GET', `/v1/ndr?${params.toString()}`);
    return NdrListResponseSchema.parse(res.data);
  }

  async *iterateOpenNdrs(apiKey: string, startPage = 1, perPage = 50): AsyncGenerator<NdrEvent[], void, unknown> {
    let page: number | null = startPage;
    const visited = new Set<number>();
    while (page !== null) {
      if (visited.has(page)) {
        safeLog('warn', 'tms_pagination_cycle_stopped', { page });
        break;
      }
      visited.add(page);
      const resp = await this.listNdrs(apiKey, { status: 'open', page, perPage });
      if (resp.data.length === 0) break;
      yield resp.data;
      page = resp.next_page;
    }
  }

  async getShipment(apiKey: string, awb: string): Promise<Shipment> {
    const res = await this.requestJson(apiKey, 'GET', `/v1/shipments/${encodeURIComponent(awb)}`);
    return ShipmentSchema.parse(res.data);
  }

  async checkPincode(apiKey: string, pincode: string): Promise<PincodeResponse> {
    const clean = pincode.trim();
    const res = await this.requestJson(apiKey, 'GET', `/v1/pincodes/${encodeURIComponent(clean)}`);
    return PincodeResponseSchema.parse(res.data);
  }

  async createSandboxNdr(
    apiKey: string,
    input: { reason_code: ReasonCode; language: 'en' | 'hi' | 'ta'; customer_name: string }
  ): Promise<NdrEvent> {
    const res = await this.requestJson(apiKey, 'POST', '/v1/sandbox/ndr', { body: input });
    return NdrEventSchema.parse(res.data);
  }

  async registerWebhook(apiKey: string, url: string): Promise<{ url: string }> {
    const res = await this.requestJson(apiKey, 'POST', '/v1/webhooks', { body: { url } });
    return res.data as { url: string };
  }

  private async verifyWriteOnTimeline(
    apiKey: string,
    awb: string,
    action: 'reattempt' | 'address_update' | 'prepaid' | 'rto' | 'opt_out',
    payload: Record<string, unknown>
  ): Promise<ShipmentWriteResponse | null> {
    try {
      const s = await this.getShipment(apiKey, awb);
      let matched = false;
      if (action === 'reattempt') {
        matched =
          s.status === 'REATTEMPT_SCHEDULED' &&
          s.next_attempt?.date === payload.date &&
          s.next_attempt?.slot === payload.slot;
      } else if (action === 'address_update') {
        const landmarkMatches =
          !payload.landmark ||
          (s.address.landmark || '').trim().toLowerCase() === String(payload.landmark).trim().toLowerCase();
        matched =
          s.address.pincode === payload.pincode &&
          s.address.line1.trim().toLowerCase() === String(payload.line1 || '').trim().toLowerCase() &&
          landmarkMatches;
      } else if (action === 'prepaid') {
        matched = s.payment_mode === 'PREPAID_PENDING' || s.payment_mode === 'PREPAID';
      } else if (action === 'rto') {
        matched = s.status === 'RTO_CONFIRMED';
      } else if (action === 'opt_out') {
        matched = s.opted_out === true;
      }

      if (!matched) return null;
      return {
        awb: s.awb,
        status: s.status,
        next_attempt: s.next_attempt,
        address: s.address,
        payment_mode: s.payment_mode,
        payment_link: null,
        opted_out: s.opted_out,
      };
    } catch {
      return null;
    }
  }

  private async executeIdempotentWrite(
    apiKey: string,
    awb: string,
    action: 'reattempt' | 'address_update' | 'prepaid' | 'rto' | 'opt_out',
    path: string,
    payload: Record<string, unknown>
  ): Promise<{ result: ShipmentWriteResponse; deduplicated: boolean }> {
    const keyHash = hashApiKey(apiKey);
    const { key: idemKey, canonical } = computeIdempotencyKey(keyHash, awb, action, payload);

    // Register in-flight promise BEFORE any await so concurrent identical calls share ONE write
    const existingInFlight = this.inFlightWrites.get(idemKey);
    if (existingInFlight) {
      const result = await existingInFlight;
      return { result, deduplicated: true };
    }

    let wasDeduplicated = false;
    const promise = (async (): Promise<ShipmentWriteResponse> => {
      try {
        const now = new Date().toISOString();
        const { created, existing } = await this.db.createIdempotencyIfAbsent({
          id: idemKey,
          key_hash: keyHash,
          awb,
          action,
          payload_canonical: canonical,
          status: 'pending',
          created_at: now,
          updated_at: now,
        });

        if (!created) {
          wasDeduplicated = true;
          if (existing.status === 'succeeded' && existing.response_json) {
            return ShipmentWriteResponseSchema.parse(JSON.parse(existing.response_json));
          }
          if (existing.status === 'failed_4xx') {
            throw new TmsError(`Previous write rejected (${existing.error_code || '4XX'})`, {
              status: 422,
              code: existing.error_code || 'REJECTED',
            });
          }
        }

        const res = await this.requestJson(apiKey, 'POST', path, {
          body: payload,
          idempotencyKey: idemKey,
        });
        const validated = ShipmentWriteResponseSchema.parse(res.data);
        await this.db.updateIdempotencyEntry(idemKey, {
          status: 'succeeded',
          response_json: JSON.stringify(validated),
          updated_at: new Date().toISOString(),
        });
        return validated;
      } catch (err) {
        if (err instanceof TmsError) {
          if (err.ambiguous) {
            const verified = await this.verifyWriteOnTimeline(apiKey, awb, action, payload);
            if (verified) {
              safeLog('info', 'tms_write_confirmed_via_timeline', { awb, action });
              await this.db.updateIdempotencyEntry(idemKey, {
                status: 'succeeded',
                response_json: JSON.stringify(verified),
                updated_at: new Date().toISOString(),
              });
              return verified;
            }
          } else if ([400, 404, 409, 422].includes(err.status)) {
            await this.db.updateIdempotencyEntry(idemKey, {
              status: 'failed_4xx',
              error_code: err.code,
              updated_at: new Date().toISOString(),
            });
          }
        }
        throw err;
      } finally {
        this.inFlightWrites.delete(idemKey);
      }
    })();

    this.inFlightWrites.set(idemKey, promise);
    const result = await promise;
    return { result, deduplicated: wasDeduplicated };
  }

  async reattempt(
    apiKey: string,
    awb: string,
    payload: { date: string; slot: DeliverySlot; note: string }
  ): Promise<{ result: ShipmentWriteResponse; deduplicated: boolean }> {
    return this.executeIdempotentWrite(
      apiKey,
      awb,
      'reattempt',
      `/v1/shipments/${encodeURIComponent(awb)}/reattempt`,
      payload
    );
  }

  async updateAddress(
    apiKey: string,
    awb: string,
    payload: { line1: string; landmark: string; city: string; pincode: string }
  ): Promise<{ result: ShipmentWriteResponse; deduplicated: boolean }> {
    return this.executeIdempotentWrite(
      apiKey,
      awb,
      'address_update',
      `/v1/shipments/${encodeURIComponent(awb)}/address`,
      payload
    );
  }

  async setPrepaid(
    apiKey: string,
    awb: string
  ): Promise<{ result: ShipmentWriteResponse; deduplicated: boolean }> {
    return this.executeIdempotentWrite(
      apiKey,
      awb,
      'prepaid',
      `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`,
      { mode: 'prepaid' }
    );
  }

  async confirmRto(
    apiKey: string,
    awb: string,
    reason: string
  ): Promise<{ result: ShipmentWriteResponse; deduplicated: boolean }> {
    return this.executeIdempotentWrite(
      apiKey,
      awb,
      'rto',
      `/v1/shipments/${encodeURIComponent(awb)}/rto`,
      { reason }
    );
  }

  async optOut(
    apiKey: string,
    awb: string
  ): Promise<{ result: ShipmentWriteResponse; deduplicated: boolean }> {
    return this.executeIdempotentWrite(
      apiKey,
      awb,
      'opt_out',
      `/v1/shipments/${encodeURIComponent(awb)}/opt-out`,
      {}
    );
  }
}
