export type ReasonCode =
  | 'CUSTOMER_NOT_REACHABLE'
  | 'FUTURE_DELIVERY_REQUESTED'
  | 'ADDRESS_ISSUE'
  | 'COD_NOT_READY'
  | 'CUSTOMER_REFUSED';

export type Language = 'en' | 'hi' | 'hinglish' | 'ta';

export type ConversationState =
  | 'OPEN'
  | 'COLLECTING'
  | 'AWAITING_CONFIRM'
  | 'WRITING'
  | 'RESOLVED'
  | 'CLOSED'
  | 'OPTED_OUT'
  | 'NEEDS_HUMAN';

export interface ConsoleConversation {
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
  phone_masked: string;
  needs_human: boolean;
  takeover: boolean;
  reminder_sent: boolean;
  reminder_due_at: string | null;
  resolved_action: string | null;
  last_payment_link: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: 'agent' | 'customer' | 'human' | 'system';
  text: string;
  created_at: string;
}

export interface TimelineEvent {
  id: string;
  conversation_id: string;
  awb: string;
  type: string;
  summary: string;
  created_at: string;
}

export interface ShipmentView {
  awb: string;
  brand: string;
  status: string;
  payment_mode: string;
  cod_amount: number;
  city: string;
  pincode: string;
  address_line1_masked: string;
  landmark?: string;
  next_attempt: { date: string; slot: 'morning' | 'afternoon' | 'evening' } | null;
  opted_out: boolean;
  timeline: Array<{ at: string; event: string; detail: string }>;
  updated_at: string;
}

export interface OverviewResponse {
  storage_mode: 'firestore' | 'ephemeral-preview';
  tms_configured: boolean;
  tms_key_source: 'env' | 'generated' | 'none';
  tms_key_masked: string | null;
  tms_base_url: string;
  poller: {
    enabled: boolean;
    interval_ms: number;
    last_poll_at: string | null;
    last_status: 'ok' | 'error' | 'unconfigured';
    last_started: number;
    last_skipped: number;
    last_duplicates_ignored: number;
    last_reminders_processed: number;
    last_pages_scanned: number;
    last_next_page: number | null;
    last_error: string | null;
  };
  metrics: {
    contacted: number;
    resolved: number;
    rescued: number;
    rescued_pct: number;
    rto_confirmed: number;
    needs_human: number;
    opted_out: number;
    median_resolve_min: number | null;
    total_llm_cost_inr: number;
    cost_per_rescued_inr: number;
    llm_calls: number;
  };
  pricing_assumptions: {
    currency: string;
    usdToInr: number;
    note: string;
  };
  brands: string[];
  by_reason: Record<string, number>;
  by_language: Record<string, number>;
}

export interface EvalSummaryData {
  run_date: string;
  frozen_clock: string;
  total_samples: number;
  passed: number;
  accuracy_pct: number;
  fatal_violations: number;
  rescued_count: number;
  deterministic_share_pct: number;
  llm_fallback_calls: number;
  estimated_cost_per_rescued_inr: number;
  by_action: Array<{ action: string; passed: number; total: number; accuracy_pct: number }>;
  by_language: Array<{ language: string; passed: number; total: number; accuracy_pct: number }>;
  failures: Array<{ id: string; action: string; lang: string; reason: string }>;
}

export interface EvalSummaryResponse {
  eval: EvalSummaryData | null;
  live_llm: {
    calls: number;
    input_tokens: number;
    output_tokens: number;
    total_cost_inr: number;
    avg_cost_per_call_inr: number;
    live_conversations: number;
    live_rescued: number;
  };
  pricing_assumptions: {
    currency: string;
    usdToInr: number;
    note: string;
  };
}

export interface SafetyTestResponse {
  masked_text: string;
  looks_like_address: boolean;
  llm_allowed: boolean;
  llm_payload_preview: string | null;
  guards: {
    opt_out: boolean;
    abuse: boolean;
    promise_demand: boolean;
    promise_guard_blocked: boolean;
    off_topic: boolean;
  };
  parsers: {
    detected_language: Language;
    yes_no: 'yes' | 'no' | null;
    intent: string;
    slot: 'morning' | 'afternoon' | 'evening' | null;
    date_signal: {
      isoDate: string | null;
      dayOffset: number | null;
      weekdayName: string | null;
      isNextWeek: boolean;
    };
    date_validation:
      | { ok: true; date: string; weekdayName: string; dayOffset: number }
      | { ok: false; reason: 'invalid' | 'sunday' | 'out_of_window'; requestedDate?: string }
      | null;
    address: {
      line1: string | null;
      landmark: string | null;
      pincode: string | null;
      hasAnyField: boolean;
    };
  };
}


