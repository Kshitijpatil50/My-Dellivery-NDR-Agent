import type { DbStore } from '../db/types.js';
import { decryptSecret, encryptSecret, hashApiKey } from '../safety/crypto.js';
import { safeLog } from '../safety/mask.js';

const DEFAULT_TMS_BASE_URL = 'https://d2fx6o52qv8n2b.cloudfront.net';
const ACTIVE_KEY_CURSOR = 'tms_active_key';

export type TmsKeySource = 'env' | 'generated' | 'none';

export interface TmsKeyStatus {
  configured: boolean;
  source: TmsKeySource;
  masked: string | null;
  key_hash_prefix: string | null;
  created_at: string | null;
  tenant_name: string | null;
  base_url: string;
}

export interface TmsKeyManagerOptions {
  db: DbStore;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export function getValidatedTmsBaseUrl(rawOverride?: string): string {
  const raw = (rawOverride || process.env.TMS_BASE_URL || DEFAULT_TMS_BASE_URL).trim().replace(/\/+$/, '');
  const parsed = new URL(raw);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('TMS_BASE_URL must use http or https protocol.');
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
}

export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return '';
  if (clean.length <= 10) {
    return `${'*'.repeat(Math.max(4, clean.length - 2))}${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}

/**
 * Manages the active TMS sandbox API key strictly on the server:
 * 1) Prefers process.env.TMS_API_KEY when set.
 * 2) Otherwise uses a generated sandbox tenant key stored encrypted in DbStore.
 * Never returns or logs the raw API key to clients.
 */
export class TmsKeyManager {
  private readonly db: DbStore;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;
  private provisioningPromise: Promise<string> | null = null;

  constructor(opts: TmsKeyManagerOptions) {
    this.db = opts.db;
    this.baseUrl = getValidatedTmsBaseUrl(opts.baseUrl);
    this.fetchFn = opts.fetchFn ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 10_000;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  async resolveActiveKey(): Promise<{ apiKey: string | null; source: TmsKeySource; createdAt: string | null; tenantName: string | null }> {
    const envKey = process.env.TMS_API_KEY?.trim();
    if (envKey) {
      return { apiKey: envKey, source: 'env', createdAt: null, tenantName: null };
    }

    const saved = await this.db.getCursor(ACTIVE_KEY_CURSOR);
    if (saved && typeof saved.api_key_enc === 'string' && saved.api_key_enc.length > 0) {
      try {
        const decrypted = decryptSecret(saved.api_key_enc).trim();
        if (decrypted) {
          return {
            apiKey: decrypted,
            source: 'generated',
            createdAt: typeof saved.created_at === 'string' ? saved.created_at : null,
            tenantName: typeof saved.tenant_name === 'string' ? saved.tenant_name : null,
          };
        }
      } catch {
        safeLog('warn', 'tms_saved_key_decrypt_failed', { reason: 'encryption_key_changed' });
      }
    }

    return { apiKey: null, source: 'none', createdAt: null, tenantName: null };
  }

  async getStatus(): Promise<TmsKeyStatus> {
    const active = await this.resolveActiveKey();
    if (!active.apiKey) {
      return {
        configured: false,
        source: 'none',
        masked: null,
        key_hash_prefix: null,
        created_at: null,
        tenant_name: null,
        base_url: this.baseUrl,
      };
    }
    return {
      configured: true,
      source: active.source,
      masked: maskApiKey(active.apiKey),
      key_hash_prefix: hashApiKey(active.apiKey).slice(0, 12),
      created_at: active.createdAt,
      tenant_name: active.tenantName,
      base_url: this.baseUrl,
    };
  }

  async getOrProvisionKey(opts: { autoProvision?: boolean } = {}): Promise<{ apiKey: string | null; source: TmsKeySource }> {
    const existing = await this.resolveActiveKey();
    if (existing.apiKey) {
      return { apiKey: existing.apiKey, source: existing.source };
    }
    if (!opts.autoProvision) {
      return { apiKey: null, source: 'none' };
    }
    const provisioned = await this.provisionKey();
    return { apiKey: provisioned.apiKey, source: 'generated' };
  }

  async provisionKey(tenantName?: string): Promise<{ apiKey: string; status: TmsKeyStatus }> {
    if (this.provisioningPromise) {
      const apiKey = await this.provisioningPromise;
      const status = await this.getStatus();
      return { apiKey, status };
    }

    const name = (tenantName || `dellivery-ndr-${Date.now()}`).trim().slice(0, 64);

    this.provisioningPromise = (async (): Promise<string> => {
      let lastErr: Error | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await this.fetchFn(`${this.baseUrl}/v1/sandbox/tenants`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name }),
            signal: AbortSignal.timeout(this.timeoutMs),
          });
          const text = await res.text();
          let body: Record<string, unknown> = {};
          try {
            body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
          } catch {
            body = {};
          }

          if (res.status >= 500 && attempt < 2) {
            await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
            continue;
          }
          if (!res.ok) {
            throw new Error(`TMS tenant creation failed with HTTP ${res.status}`);
          }
          const apiKey = typeof body.api_key === 'string' ? body.api_key.trim() : '';
          if (!apiKey) {
            throw new Error('TMS tenant creation response did not include api_key.');
          }

          const createdAt = new Date().toISOString();
          await this.db.setCursor(ACTIVE_KEY_CURSOR, {
            api_key_enc: encryptSecret(apiKey),
            key_hash_prefix: hashApiKey(apiKey).slice(0, 12),
            masked: maskApiKey(apiKey),
            tenant_name: name,
            created_at: createdAt,
          });
          safeLog('info', 'tms_sandbox_key_generated', {
            tenant_name: name,
            masked: maskApiKey(apiKey),
            key_hash_prefix: hashApiKey(apiKey).slice(0, 12),
          });
          return apiKey;
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error('Failed to generate TMS sandbox key.');
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          }
        }
      }
      throw lastErr ?? new Error('Failed to generate TMS sandbox key.');
    })();

    try {
      const apiKey = await this.provisioningPromise;
      const status = await this.getStatus();
      return { apiKey, status };
    } finally {
      this.provisioningPromise = null;
    }
  }
}
