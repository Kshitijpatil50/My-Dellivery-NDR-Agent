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

export interface ConversationFilter {
  status?: string;
  reason_code?: string;
  language?: string;
  brand?: string;
  needs_human?: boolean;
  awb_search?: string;
  limit?: number;
}

export interface DbStore {
  // Conversations
  getConversation(id: string): Promise<ConversationRecord | null>;
  findConversationByAwb(awb: string, tmsKeyHash: string): Promise<ConversationRecord | null>;
  saveConversation(conv: ConversationRecord): Promise<void>;
  listConversations(filter?: ConversationFilter): Promise<ConversationRecord[]>;
  listDueReminders(nowIso: string, limit?: number): Promise<ConversationRecord[]>;
  acquireLease(id: string, owner: string, ttlMs: number, nowMs?: number): Promise<boolean>;
  releaseLease(id: string, owner: string): Promise<void>;

  // Messages
  addMessage(msg: MessageRecord): Promise<void>;
  listMessages(conversationId: string): Promise<MessageRecord[]>;

  // Timeline events
  addTimelineEvent(ev: TimelineEventRecord): Promise<void>;
  listTimelineEvents(conversationIdOrAwb: { conversation_id?: string; awb?: string }): Promise<TimelineEventRecord[]>;

  // Shipments cache
  getShipment(awb: string): Promise<ShipmentRecord | null>;
  saveShipment(shipment: ShipmentRecord): Promise<void>;

  // Idempotency ledger (atomic create-if-absent)
  getIdempotencyEntry(id: string): Promise<IdempotencyEntry | null>;
  createIdempotencyIfAbsent(entry: IdempotencyEntry): Promise<{ created: boolean; existing: IdempotencyEntry }>;
  updateIdempotencyEntry(id: string, patch: Partial<IdempotencyEntry>): Promise<void>;

  // Distributed per-key token bucket (transactional)
  consumeRateToken(
    keyHash: string,
    opts: { capacity: number; refillPerMinute: number; nowMs: number }
  ): Promise<{ allowed: boolean; waitMs: number }>;

  // Suppressions (hashed phone)
  isPhoneSuppressed(phoneHash: string): Promise<boolean>;
  addSuppression(record: SuppressionRecord): Promise<void>;

  // Webhook deduplication
  createWebhookEventIfAbsent(record: WebhookEventRecord): Promise<boolean>;
  markWebhookProcessed(id: string): Promise<void>;

  // LLM usage
  addLlmUsage(record: LlmUsageRecord): Promise<void>;
  listLlmUsage(limit?: number): Promise<LlmUsageRecord[]>;

  // Ingestion checkpoint
  getCursor(name: string): Promise<Record<string, unknown> | null>;
  setCursor(name: string, data: Record<string, unknown>): Promise<void>;

  // Unused in memory, helps tests inspect
  clear?(): void;
}
