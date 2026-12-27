import type {
  ConversationRecord,
  IdempotencyEntry,
  LlmUsageRecord,
  MessageRecord,
  RateBucketRecord,
  ShipmentRecord,
  SuppressionRecord,
  TimelineEventRecord,
  WebhookEventRecord,
} from '../types.js';
import type { ConversationFilter, DbStore } from './types.js';

/**
 * In-memory DbStore strictly for Vitest unit tests and `npm run eval`.
 * Production server routes must use the Firestore-backed store.
 */
export class MemoryDbStore implements DbStore {
  conversations = new Map<string, ConversationRecord>();
  messages = new Map<string, MessageRecord[]>();
  timeline = new Map<string, TimelineEventRecord[]>();
  shipments = new Map<string, ShipmentRecord>();
  idempotency = new Map<string, IdempotencyEntry>();
  rateBuckets = new Map<string, RateBucketRecord>();
  suppressions = new Map<string, SuppressionRecord>();
  webhooks = new Map<string, WebhookEventRecord>();
  llmUsage: LlmUsageRecord[] = [];
  cursors = new Map<string, Record<string, unknown>>();

  async getConversation(id: string): Promise<ConversationRecord | null> {
    const c = this.conversations.get(id);
    return c ? structuredClone(c) : null;
  }

  async findConversationByAwb(awb: string, tmsKeyHash: string): Promise<ConversationRecord | null> {
    for (const c of this.conversations.values()) {
      if (c.awb === awb && c.tms_key_hash === tmsKeyHash) {
        return structuredClone(c);
      }
    }
    return null;
  }

  async saveConversation(conv: ConversationRecord): Promise<void> {
    this.conversations.set(conv.id, structuredClone(conv));
  }

  async listConversations(filter: ConversationFilter = {}): Promise<ConversationRecord[]> {
    let items = Array.from(this.conversations.values());
    if (filter.status) items = items.filter((c) => c.state === filter.status);
    if (filter.reason_code) items = items.filter((c) => c.reason_code === filter.reason_code);
    if (filter.language) items = items.filter((c) => c.language === filter.language);
    if (filter.brand) items = items.filter((c) => c.brand === filter.brand);
    if (filter.needs_human !== undefined) items = items.filter((c) => c.needs_human === filter.needs_human);
    if (filter.awb_search) {
      const q = filter.awb_search.trim().toUpperCase();
      items = items.filter((c) => c.awb.toUpperCase().includes(q));
    }
    items.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    if (filter.limit) items = items.slice(0, filter.limit);
    return items.map((c) => structuredClone(c));
  }

  async listDueReminders(nowIso: string, limit = 25): Promise<ConversationRecord[]> {
    return Array.from(this.conversations.values())
      .filter(
        (c) =>
          c.reminder_due_at !== null &&
          c.reminder_due_at <= nowIso &&
          !c.takeover &&
          c.state !== 'RESOLVED' &&
          c.state !== 'CLOSED' &&
          c.state !== 'OPTED_OUT' &&
          c.state !== 'NEEDS_HUMAN'
      )
      .slice(0, limit)
      .map((c) => structuredClone(c));
  }

  async acquireLease(id: string, owner: string, ttlMs: number, nowMs = Date.now()): Promise<boolean> {
    const conv = this.conversations.get(id);
    if (!conv) return false;
    const expiresMs = conv.lease_expires_at ? Date.parse(conv.lease_expires_at) : 0;
    if (conv.lease_owner && conv.lease_owner !== owner && expiresMs > nowMs) {
      return false;
    }
    conv.lease_owner = owner;
    conv.lease_expires_at = new Date(nowMs + ttlMs).toISOString();
    return true;
  }

  async releaseLease(id: string, owner: string): Promise<void> {
    const conv = this.conversations.get(id);
    if (!conv) return;
    if (conv.lease_owner === owner) {
      conv.lease_owner = null;
      conv.lease_expires_at = null;
    }
  }

  async addMessage(msg: MessageRecord): Promise<void> {
    const list = this.messages.get(msg.conversation_id) || [];
    list.push(structuredClone(msg));
    this.messages.set(msg.conversation_id, list);
  }

  async listMessages(conversationId: string): Promise<MessageRecord[]> {
    const list = this.messages.get(conversationId) || [];
    return list.slice().sort((a, b) => a.created_at.localeCompare(b.created_at)).map((m) => structuredClone(m));
  }

  async addTimelineEvent(ev: TimelineEventRecord): Promise<void> {
    const list = this.timeline.get(ev.conversation_id) || [];
    list.push(structuredClone(ev));
    this.timeline.set(ev.conversation_id, list);
  }

  async listTimelineEvents(query: { conversation_id?: string; awb?: string }): Promise<TimelineEventRecord[]> {
    if (query.conversation_id) {
      return (this.timeline.get(query.conversation_id) || []).map((e) => structuredClone(e));
    }
    const all: TimelineEventRecord[] = [];
    for (const list of this.timeline.values()) {
      for (const e of list) {
        if (!query.awb || e.awb === query.awb) all.push(structuredClone(e));
      }
    }
    return all.sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  async getShipment(awb: string): Promise<ShipmentRecord | null> {
    const s = this.shipments.get(awb);
    return s ? structuredClone(s) : null;
  }

  async saveShipment(shipment: ShipmentRecord): Promise<void> {
    this.shipments.set(shipment.awb, structuredClone(shipment));
  }

  async getIdempotencyEntry(id: string): Promise<IdempotencyEntry | null> {
    const e = this.idempotency.get(id);
    return e ? structuredClone(e) : null;
  }

  async createIdempotencyIfAbsent(entry: IdempotencyEntry): Promise<{ created: boolean; existing: IdempotencyEntry }> {
    const existing = this.idempotency.get(entry.id);
    if (existing) {
      return { created: false, existing: structuredClone(existing) };
    }
    this.idempotency.set(entry.id, structuredClone(entry));
    return { created: true, existing: structuredClone(entry) };
  }

  async updateIdempotencyEntry(id: string, patch: Partial<IdempotencyEntry>): Promise<void> {
    const existing = this.idempotency.get(id);
    if (!existing) return;
    this.idempotency.set(id, { ...existing, ...patch });
  }

  async consumeRateToken(
    keyHash: string,
    opts: { capacity: number; refillPerMinute: number; nowMs: number }
  ): Promise<{ allowed: boolean; waitMs: number }> {
    const refillPerMs = opts.refillPerMinute / 60_000;
    const current = this.rateBuckets.get(keyHash) ?? {
      key_hash: keyHash,
      tokens: opts.capacity,
      last_refill_ms: opts.nowMs,
    };
    const elapsed = Math.max(0, opts.nowMs - current.last_refill_ms);
    const refilled = Math.min(opts.capacity, current.tokens + elapsed * refillPerMs);
    if (refilled >= 1) {
      this.rateBuckets.set(keyHash, {
        key_hash: keyHash,
        tokens: refilled - 1,
        last_refill_ms: opts.nowMs,
      });
      return { allowed: true, waitMs: 0 };
    }
    const waitMs = Math.ceil((1 - refilled) / refillPerMs);
    this.rateBuckets.set(keyHash, {
      key_hash: keyHash,
      tokens: refilled,
      last_refill_ms: opts.nowMs,
    });
    return { allowed: false, waitMs };
  }

  async isPhoneSuppressed(phoneHash: string): Promise<boolean> {
    return this.suppressions.has(phoneHash);
  }

  async addSuppression(record: SuppressionRecord): Promise<void> {
    this.suppressions.set(record.phone_hash, structuredClone(record));
  }

  async createWebhookEventIfAbsent(record: WebhookEventRecord): Promise<boolean> {
    if (this.webhooks.has(record.id)) return false;
    this.webhooks.set(record.id, structuredClone(record));
    return true;
  }

  async markWebhookProcessed(id: string): Promise<void> {
    const existing = this.webhooks.get(id);
    if (existing) existing.processed = true;
  }

  async addLlmUsage(record: LlmUsageRecord): Promise<void> {
    this.llmUsage.push(structuredClone(record));
  }

  async listLlmUsage(limit = 500): Promise<LlmUsageRecord[]> {
    return this.llmUsage.slice(-limit).map((u) => structuredClone(u));
  }

  async getCursor(name: string): Promise<Record<string, unknown> | null> {
    const c = this.cursors.get(name);
    return c ? structuredClone(c) : null;
  }

  async setCursor(name: string, data: Record<string, unknown>): Promise<void> {
    this.cursors.set(name, structuredClone(data));
  }

  clear(): void {
    this.conversations.clear();
    this.messages.clear();
    this.timeline.clear();
    this.shipments.clear();
    this.idempotency.clear();
    this.rateBuckets.clear();
    this.suppressions.clear();
    this.webhooks.clear();
    this.llmUsage = [];
    this.cursors.clear();
  }
}
