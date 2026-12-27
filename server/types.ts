import { z } from 'zod';

export const ReasonCodeSchema = z.enum([
  'CUSTOMER_NOT_REACHABLE',
  'FUTURE_DELIVERY_REQUESTED',
  'ADDRESS_ISSUE',
  'COD_NOT_READY',
  'CUSTOMER_REFUSED',
]);
export type ReasonCode = z.infer<typeof ReasonCodeSchema>;

export const LanguageSchema = z.enum(['en', 'hi', 'hinglish', 'ta']);
export type Language = z.infer<typeof LanguageSchema>;

export const SlotSchema = z.enum(['morning', 'afternoon', 'evening']);
export type DeliverySlot = z.infer<typeof SlotSchema>;

export const ConversationStateSchema = z.enum([
  'OPEN',
  'COLLECTING',
  'AWAITING_CONFIRM',
  'WRITING',
  'RESOLVED',
  'CLOSED',
  'OPTED_OUT',
  'NEEDS_HUMAN',
]);
export type ConversationState = z.infer<typeof ConversationStateSchema>;

export const PendingActionSchema = z.enum([
  'reattempt',
  'address_update',
  'prepaid',
  'rto',
]);
export type PendingAction = z.infer<typeof PendingActionSchema>;

// Verified against live Phase 0 TMS probe (docs/tms-notes.md)
export const NdrEventSchema = z.object({
  ndr_id: z.string(),
  awb: z.string(),
  brand: z.string(),
  reason_code: ReasonCodeSchema,
  courier_remark: z.string(),
  attempt_no: z.union([z.literal(1), z.literal(2)]).or(z.number().int().min(1)),
  attempted_at: z.string(),
  payment_mode: z.string(),
  cod_amount: z.number(),
  customer: z.object({
    name: z.string(),
    phone: z.string(),
    preferred_language: z.enum(['hi', 'ta', 'en']).nullable(),
  }),
  address: z.object({
    line1: z.string(),
    landmark: z.string().optional(),
    city: z.string(),
    pincode: z.string(),
  }),
  items: z.array(
    z.object({
      sku: z.string(),
      name: z.string(),
      qty: z.number(),
    })
  ),
  status: z.enum(['open', 'closed']).optional(),
});
export type NdrEvent = z.infer<typeof NdrEventSchema>;

export const NdrListResponseSchema = z.object({
  data: z.array(NdrEventSchema),
  page: z.number(),
  per_page: z.number(),
  total: z.number(),
  next_page: z.number().nullable(),
});
export type NdrListResponse = z.infer<typeof NdrListResponseSchema>;

export const ShipmentTimelineItemSchema = z.object({
  at: z.string(),
  event: z.string(),
  detail: z.string(),
});
export type ShipmentTimelineItem = z.infer<typeof ShipmentTimelineItemSchema>;

export const ShipmentSchema = z.object({
  awb: z.string(),
  brand: z.string(),
  status: z.string(),
  payment_mode: z.string(),
  cod_amount: z.number(),
  address: z.object({
    line1: z.string(),
    landmark: z.string().optional(),
    city: z.string(),
    pincode: z.string(),
  }),
  next_attempt: z
    .object({
      date: z.string(),
      slot: SlotSchema,
    })
    .nullable(),
  opted_out: z.boolean(),
  timeline: z.array(ShipmentTimelineItemSchema),
});
export type Shipment = z.infer<typeof ShipmentSchema>;

export const ShipmentWriteResponseSchema = z.object({
  awb: z.string(),
  status: z.string(),
  next_attempt: z
    .object({
      date: z.string(),
      slot: SlotSchema,
    })
    .nullable(),
  address: z.object({
    line1: z.string(),
    landmark: z.string().optional(),
    city: z.string(),
    pincode: z.string(),
  }),
  payment_mode: z.string(),
  payment_link: z.string().nullable().optional(),
  opted_out: z.boolean(),
});
export type ShipmentWriteResponse = z.infer<typeof ShipmentWriteResponseSchema>;

export const PincodeResponseSchema = z.object({
  pincode: z.string(),
  valid: z.boolean(),
  serviceable: z.boolean(),
});
export type PincodeResponse = z.infer<typeof PincodeResponseSchema>;

export interface DraftData {
  action: PendingAction | null;
  // reattempt
  date?: string | null;
  slot?: DeliverySlot | null;
  note?: string | null;
  // address_update
  line1?: string | null;
  landmark?: string | null;
  city?: string | null;
  pincode?: string | null;
  // rto
  reason?: string | null;
}

export interface ConversationRecord {
  id: string;
  awb: string;
  ndr_id: string;
  brand: string;
  reason_code: ReasonCode;
  courier_remark: string;
  attempt_no: number;
  attempted_at: string;
  payment_mode: string;
  cod_amount: number;
  city: string;
  pincode: string;
  address_line1: string;
  items_summary: string;
  state: ConversationState;
  language: Language;
  customer_name: string;
  phone_hash: string;
  phone_masked: string;
  tms_key_hash: string;
  tms_key_enc: string;
  draft: DraftData;
  failure_count: number;
  needs_human: boolean;
  takeover: boolean;
  reminder_sent: boolean;
  reminder_due_at: string | null;
  lease_owner: string | null;
  lease_expires_at: string | null;
  resolved_action: string | null;
  resolved_payload: Record<string, unknown> | null;
  last_payment_link: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface MessageRecord {
  id: string;
  conversation_id: string;
  role: 'agent' | 'customer' | 'human' | 'system';
  text: string;
  created_at: string;
}

export interface TimelineEventRecord {
  id: string;
  conversation_id: string;
  awb: string;
  type: string;
  summary: string;
  meta?: Record<string, unknown>;
  created_at: string;
}

export interface ShipmentRecord {
  awb: string;
  brand: string;
  status: string;
  payment_mode: string;
  cod_amount: number;
  city: string;
  pincode: string;
  address_line1_masked: string;
  landmark?: string;
  next_attempt: { date: string; slot: DeliverySlot } | null;
  opted_out: boolean;
  timeline: ShipmentTimelineItem[];
  updated_at: string;
}

export interface IdempotencyEntry {
  id: string;
  key_hash: string;
  awb: string;
  action: string;
  payload_canonical: string;
  status: 'pending' | 'succeeded' | 'failed_4xx';
  response_json?: string;
  error_code?: string;
  created_at: string;
  updated_at: string;
}

export interface RateBucketRecord {
  key_hash: string;
  tokens: number;
  last_refill_ms: number;
}

export interface SuppressionRecord {
  phone_hash: string;
  awb: string;
  reason: string;
  created_at: string;
}

export interface WebhookEventRecord {
  id: string;
  event: string;
  awb: string;
  payload_summary: string;
  processed: boolean;
  received_at: string;
}

export interface LlmUsageRecord {
  id: string;
  conversation_id: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_inr: number;
  latency_ms: number;
  used_fallback: boolean;
  created_at: string;
}
