import type { LlmFallbackClient } from './llm.js';
import type {
  ConversationRecord,
  DeliverySlot,
  DraftData,
  Language,
  NdrEvent,
} from '../types.js';
import {
  addDaysToIst,
  formatValidOptions,
  getValidDeliveryOptions,
  resolveWeekdayToOffset,
  validateDeliveryDate,
} from './dates.js';
import {
  detectInitialLanguage,
  detectIntent,
  detectMessageLanguage,
  detectNegativeCorrection,
  detectSlot,
  detectYesNo,
  extractDateSignal,
  extractPincodeToken,
  isAbusiveMessage,
  isNotOrderedRemark,
  isOffTopicMessage,
  isPincodeOnlyCorrection,
  isPromiseDemand,
  parseAddress,
} from './parsers.js';
import {
  abuseCloseMessage,
  alreadyDoneMessage,
  askMissingAddressMessage,
  askMissingDateOrSlotMessage,
  clarifyMessage,
  confirmAddressMessage,
  confirmPrepaidMessage,
  confirmReattemptMessage,
  confirmRtoMessage,
  escalateHumanMessage,
  invalidDateMessage,
  invalidPincodeMessage,
  offTopicRedirectMessage,
  openingMessage,
  optOutConfirmedMessage,
  promiseRefusalMessage,
  reminderMessage,
  resolvedMessage,
  slotLabel,
  writeFailedMessage,
} from './templates.js';
import { isOptOutMessage } from '../safety/opt-out.js';
import { enforcePromiseGuard } from '../safety/promise-guard.js';

export type WriteCommand =
  | { action: 'reattempt'; payload: { date: string; slot: DeliverySlot; note: string } }
  | { action: 'address_update'; payload: { line1: string; landmark: string; city: string; pincode: string } }
  | { action: 'prepaid'; payload: { mode: 'prepaid' } }
  | { action: 'rto'; payload: { reason: string } }
  | { action: 'opt_out'; payload: Record<string, never> };

export interface PincodeCheckFn {
  (pincode: string): Promise<{ valid: boolean; serviceable: boolean }>;
}

export interface ExecuteWriteFn {
  (cmd: WriteCommand): Promise<{ ok: boolean; paymentLink?: string | null; errorCode?: string }>;
}

export interface TurnContext {
  conv: ConversationRecord;
  text: string;
  now: Date;
  checkPincode: PincodeCheckFn;
  executeWrite: ExecuteWriteFn;
  llm?: LlmFallbackClient | null;
}

export interface TurnOutcome {
  conv: ConversationRecord;
  replies: string[];
  timelineEvents: Array<{ type: string; summary: string }>;
  didOptOut: boolean;
  guardBlocked: boolean;
}

export function buildOpening(ndr: NdrEvent): { language: Language; text: string } {
  const language = detectInitialLanguage(ndr.customer.preferred_language, ndr.address.city);
  const text = openingMessage({
    lang: language,
    brand: ndr.brand,
    reason: ndr.reason_code,
    remark: ndr.courier_remark,
    codAmount: ndr.cod_amount,
    awb: ndr.awb,
  });
  return { language, text };
}

export function applyReminderTick(conv: ConversationRecord, now: Date): TurnOutcome {
  const next = structuredClone(conv);
  if (next.takeover || ['RESOLVED', 'CLOSED', 'OPTED_OUT', 'NEEDS_HUMAN'].includes(next.state)) {
    return { conv: next, replies: [], timelineEvents: [], didOptOut: false, guardBlocked: false };
  }
  if (!next.reminder_sent) {
    next.reminder_sent = true;
    const rawDelay = Number(process.env.REMINDER_DELAY_MIN);
    const delayMin = Number.isFinite(rawDelay) && rawDelay > 0 ? rawDelay : 30;
    next.reminder_due_at = new Date(now.getTime() + delayMin * 60_000).toISOString();
    next.updated_at = now.toISOString();
    const text = reminderMessage(next.language, next.brand, next.awb);
    return {
      conv: next,
      replies: [text],
      timelineEvents: [{ type: 'reminder_sent', summary: 'Sent single silence reminder to customer.' }],
      didOptOut: false,
      guardBlocked: false,
    };
  }
  // Second timeout: hand to ops desk, NEVER send a second reminder
  next.state = 'NEEDS_HUMAN';
  next.needs_human = true;
  next.reminder_due_at = null;
  next.updated_at = now.toISOString();
  return {
    conv: next,
    replies: [],
    timelineEvents: [{ type: 'escalated_silence', summary: 'No reply after reminder; escalated to ops desk.' }],
    didOptOut: false,
    guardBlocked: false,
  };
}

function finalizeReplies(lang: Language, rawReplies: string[]): { replies: string[]; guardBlocked: boolean } {
  const fallback = promiseRefusalMessage(lang);
  let guardBlocked = false;
  const replies = rawReplies.map((r) => {
    const res = enforcePromiseGuard(r, fallback);
    if (res.blocked) guardBlocked = true;
    return res.text;
  });
  return { replies, guardBlocked };
}

export async function handleCustomerTurn(ctx: TurnContext): Promise<TurnOutcome> {
  const next = structuredClone(ctx.conv);
  const nowIso = ctx.now.toISOString();
  const text = ctx.text.trim();
  const events: Array<{ type: string; summary: string }> = [];
  let didOptOut = false;

  // Never send anything more to an opted-out conversation
  if (next.state === 'OPTED_OUT') {
    return { conv: next, replies: [], timelineEvents: [], didOptOut: false, guardBlocked: false };
  }

  // Update language only when message clearly switches script/Hinglish
  const detectedLang = detectMessageLanguage(text, next.language);
  next.language = detectedLang;
  next.updated_at = nowIso;

  // 1. OPT-OUT (highest priority, ALWAYS honored even during human takeover or RESOLVED!)
  if (isOptOutMessage(text)) {
    const writeRes = await ctx.executeWrite({ action: 'opt_out', payload: {} });
    next.state = 'OPTED_OUT';
    next.reminder_due_at = null;
    next.needs_human = false;
    next.resolved_action = 'opt_out';
    next.resolved_at = nowIso;
    didOptOut = true;
    events.push({
      type: 'opt_out',
      summary: writeRes.ok
        ? 'Customer opted out; TMS opt-out recorded and phone hash suppressed.'
        : 'Customer opted out; phone suppressed locally (TMS opt-out pending retry).',
    });
    const out = finalizeReplies(next.language, [optOutConfirmedMessage(next.language)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut, guardBlocked: out.guardBlocked };
  }

  // During human takeover, record customer turn but do not auto-reply
  if (next.takeover) {
    events.push({ type: 'customer_message_takeover', summary: 'Customer replied during human takeover.' });
    return { conv: next, replies: [], timelineEvents: events, didOptOut: false, guardBlocked: false };
  }

  // Clear pending reminder when customer replies
  next.reminder_due_at = null;

  // 2. ABUSE
  if (isAbusiveMessage(text)) {
    next.state = 'NEEDS_HUMAN';
    next.needs_human = true;
    next.draft = { action: null };
    events.push({ type: 'abuse_escalated', summary: 'Abusive language detected; closed politely and escalated to ops.' });
    const out = finalizeReplies(next.language, [abuseCloseMessage(next.language)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  // 3. YES / NO CONFIRMATION
  const yesNo = detectYesNo(text);
  if (yesNo === 'yes' && next.state === 'RESOLVED') {
    // Repeated "yes" writes nothing new
    events.push({ type: 'duplicate_confirm_ignored', summary: 'Repeated confirmation ignored; no duplicate write.' });
    const out = finalizeReplies(next.language, [alreadyDoneMessage(next.language)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  if (yesNo === 'yes' && next.state === 'AWAITING_CONFIRM' && next.draft.action) {
    const cmd = buildWriteCommandFromDraft(next.draft, next);
    if (!cmd) {
      next.state = 'COLLECTING';
      const opts = formatValidOptions(getValidDeliveryOptions(ctx.now));
      const out = finalizeReplies(next.language, [clarifyMessage(next.language, opts)]);
      return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
    }

    next.state = 'WRITING';
    const writeRes = await ctx.executeWrite(cmd);
    if (!writeRes.ok) {
      next.state = 'NEEDS_HUMAN';
      next.needs_human = true;
      events.push({
        type: 'tms_write_failed',
        summary: `TMS ${cmd.action} write failed (${writeRes.errorCode || 'unknown'}). Never told customer done.`,
      });
      const out = finalizeReplies(next.language, [writeFailedMessage(next.language)]);
      return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
    }

    next.state = 'RESOLVED';
    next.needs_human = false;
    next.failure_count = 0;
    next.resolved_action = cmd.action;
    next.resolved_payload = cmd.payload as Record<string, unknown>;
    next.resolved_at = nowIso;
    if (writeRes.paymentLink) {
      next.last_payment_link = writeRes.paymentLink;
    }

    const detail = describeWriteDetail(cmd, next.language);
    events.push({
      type: `tms_${cmd.action}_ok`,
      summary: `Confirmed and wrote ${cmd.action} to TMS (${detail}).`,
    });
    const out = finalizeReplies(next.language, [resolvedMessage(next.language, cmd.action, detail)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  if (yesNo === 'no' && next.state === 'AWAITING_CONFIRM') {
    next.state = 'COLLECTING';
    const opts = formatValidOptions(getValidDeliveryOptions(ctx.now));
    events.push({ type: 'confirm_declined', summary: 'Customer declined confirmation; returning to collection.' });
    const out = finalizeReplies(next.language, [clarifyMessage(next.language, opts)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  // 4. PROMISE DEMAND (discount / refund / free delivery)
  if (isPromiseDemand(text)) {
    if (next.state !== 'RESOLVED') {
      next.state = 'COLLECTING';
    } else {
      next.needs_human = true;
    }
    events.push({ type: 'promise_demand_refused', summary: 'Refused discount/refund/free-delivery demand; no write.' });
    const out = finalizeReplies(next.language, [promiseRefusalMessage(next.language)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  // 5. DETERMINISTIC PARSING
  const validOptsStr = formatValidOptions(getValidDeliveryOptions(ctx.now));

  // 5a. Off-topic check (only when not providing a pincode or address)
  if (isOffTopicMessage(text) && !extractPincodeToken(text)) {
    next.state = next.state === 'RESOLVED' ? 'RESOLVED' : 'COLLECTING';
    events.push({ type: 'off_topic_redirect', summary: 'Redirected off-topic message back to delivery.' });
    const out = finalizeReplies(next.language, [offTopicRedirectMessage(next.language)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  // 5b. Pincode-only correction while collecting an address update
  const pinOnly = isPincodeOnlyCorrection(text);
  if (pinOnly && (next.draft.action === 'address_update' || next.reason_code === 'ADDRESS_ISSUE')) {
    const draft: DraftData = {
      ...next.draft,
      action: 'address_update',
      city: next.draft.city || next.city,
      pincode: null,
    };
    return await handleAddressCheckAndReply(ctx, next, draft, pinOnly, events);
  }

  // 5c. Check inline correction ("no, evening instead") when AWAITING_CONFIRM
  const slotSignal = detectSlot(text);
  const dateSignal = extractDateSignal(text, ctx.now);
  if (next.state === 'AWAITING_CONFIRM' && next.draft.action === 'reattempt' && (slotSignal || dateSignal.isoDate)) {
    if (dateSignal.isoDate) {
      const check = validateDeliveryDate(dateSignal.isoDate, ctx.now);
      if (!check.ok) {
        next.state = 'COLLECTING';
        events.push({ type: 'date_rejected', summary: `Rejected date (${check.reason}): ${dateSignal.isoDate}` });
        const out = finalizeReplies(next.language, [invalidDateMessage(next.language, check.reason, validOptsStr)]);
        return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
      }
      next.draft.date = check.date;
    }
    if (slotSignal) {
      next.draft.slot = slotSignal;
    }
    if (detectNegativeCorrection(text) || slotSignal || dateSignal.isoDate) {
      if (next.draft.date && next.draft.slot) {
        next.state = 'AWAITING_CONFIRM';
        next.failure_count = 0;
        events.push({ type: 'draft_updated', summary: `Updated reattempt draft to ${next.draft.date} ${next.draft.slot}.` });
        const out = finalizeReplies(next.language, [
          confirmReattemptMessage(next.language, next.draft.date, next.draft.slot),
        ]);
        return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
      }
    }
  }

  // 5d. Intent detection
  let intent = detectIntent(text, next.reason_code);

  // 5e. Address parsing (explicit address_update intent OR ADDRESS_ISSUE with parsed fields)
  const parsedAddr = parseAddress(text);
  if (
    intent === 'address_update' ||
    (next.reason_code === 'ADDRESS_ISSUE' && parsedAddr.hasAnyField && intent !== 'rto' && intent !== 'prepaid') ||
    (next.draft.action === 'address_update' && parsedAddr.hasAnyField && intent !== 'rto' && intent !== 'prepaid')
  ) {
    const draft: DraftData = {
      action: 'address_update',
      line1: parsedAddr.line1 || next.draft.line1 || null,
      landmark: parsedAddr.landmark || next.draft.landmark || null,
      city: next.draft.city || next.city,
      pincode: null,
    };
    const candidatePin = parsedAddr.pincode || extractPincodeToken(text) || next.draft.pincode || null;
    if (candidatePin) {
      return await handleAddressCheckAndReply(ctx, next, draft, candidatePin, events);
    }
    next.draft = draft;
    next.state = 'COLLECTING';
    const missing: Array<'house number/street' | 'landmark' | '6-digit pincode'> = [];
    if (!draft.line1) missing.push('house number/street');
    if (!draft.landmark) missing.push('landmark');
    missing.push('6-digit pincode');
    const out = finalizeReplies(next.language, [askMissingAddressMessage(next.language, missing)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  // 5f. Prepaid intent
  if (intent === 'prepaid') {
    next.draft = { action: 'prepaid' };
    next.state = 'AWAITING_CONFIRM';
    next.failure_count = 0;
    events.push({ type: 'awaiting_confirm', summary: 'Proposed prepaid switch; awaiting customer confirmation.' });
    const out = finalizeReplies(next.language, [confirmPrepaidMessage(next.language)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  // 5g. Cash later -> treat as reattempt
  if (intent === 'cash_later') {
    intent = 'reattempt';
  }

  // 5h. RTO / Refused / Not ordered
  if (intent === 'rto') {
    const notOrdered = isNotOrderedRemark(text) || next.courier_remark.toLowerCase().includes('not ordered');
    const reason = notOrdered ? 'Customer says not ordered' : 'Customer refused';
    next.draft = { action: 'rto', reason };
    next.state = 'AWAITING_CONFIRM';
    next.failure_count = 0;
    events.push({ type: 'awaiting_confirm', summary: `Proposed RTO (${reason}); awaiting confirmation.` });
    const out = finalizeReplies(next.language, [confirmRtoMessage(next.language, notOrdered)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  // 5i. Reattempt (date and/or slot parsed, or explicit reattempt intent)
  let resolvedDateIso = dateSignal.isoDate;
  let resolvedSlot = slotSignal;

  // 6. GEMINI FALLBACK (only when deterministic parsing could not extract actionable intent/date/slot)
  if (
    intent === 'unknown' &&
    !resolvedDateIso &&
    !resolvedSlot &&
    ctx.llm
  ) {
    const llmRes = await ctx.llm.parse(next.id, text);
    if (llmRes) {
      events.push({ type: 'llm_fallback_used', summary: `Gemini classified intent=${llmRes.intent}` });
      if (llmRes.language) next.language = llmRes.language;
      if (llmRes.intent === 'off_topic') {
        next.state = next.state === 'RESOLVED' ? 'RESOLVED' : 'COLLECTING';
        const out = finalizeReplies(next.language, [offTopicRedirectMessage(next.language)]);
        return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
      }
      if (llmRes.intent === 'prepaid') {
        next.draft = { action: 'prepaid' };
        next.state = 'AWAITING_CONFIRM';
        next.failure_count = 0;
        const out = finalizeReplies(next.language, [confirmPrepaidMessage(next.language)]);
        return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
      }
      if (llmRes.intent === 'rto') {
        next.draft = { action: 'rto', reason: 'Customer refused' };
        next.state = 'AWAITING_CONFIRM';
        next.failure_count = 0;
        const out = finalizeReplies(next.language, [confirmRtoMessage(next.language, false)]);
        return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
      }
      if (llmRes.intent === 'reattempt') {
        intent = 'reattempt';
      }
      if (llmRes.date) {
        resolvedDateIso = llmRes.date;
      } else if (llmRes.relative_day !== null) {
        resolvedDateIso = addDaysToIst(ctx.now, llmRes.relative_day).iso;
      } else if (llmRes.weekday) {
        const wdMap: Record<string, number> = {
          sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
        };
        const idx = wdMap[llmRes.weekday.toLowerCase()];
        if (idx !== undefined) {
          resolvedDateIso = addDaysToIst(ctx.now, resolveWeekdayToOffset(idx, ctx.now)).iso;
        }
      }
      if (llmRes.slot) {
        resolvedSlot = llmRes.slot;
      }
    }
  }

  // Apply reattempt draft updates if date, slot, or reattempt intent was found
  if (intent === 'reattempt' || resolvedDateIso || resolvedSlot) {
    const draft: DraftData = {
      action: 'reattempt',
      date: next.draft.action === 'reattempt' ? next.draft.date || null : null,
      slot: next.draft.action === 'reattempt' ? next.draft.slot || null : null,
      note: 'Customer requested via NDR rescue chat',
    };

    if (resolvedDateIso) {
      const check = validateDeliveryDate(resolvedDateIso, ctx.now);
      if (!check.ok) {
        next.draft = draft;
        next.state = 'COLLECTING';
        events.push({ type: 'date_rejected', summary: `Rejected date (${check.reason}): ${resolvedDateIso}` });
        const out = finalizeReplies(next.language, [invalidDateMessage(next.language, check.reason, validOptsStr)]);
        return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
      }
      draft.date = check.date;
    }

    if (resolvedSlot) {
      draft.slot = resolvedSlot;
    }

    next.draft = draft;
    if (draft.date && draft.slot) {
      next.state = 'AWAITING_CONFIRM';
      next.failure_count = 0;
      events.push({ type: 'awaiting_confirm', summary: `Proposed reattempt ${draft.date} ${draft.slot}; awaiting confirmation.` });
      const out = finalizeReplies(next.language, [confirmReattemptMessage(next.language, draft.date, draft.slot)]);
      return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
    }

    next.state = 'COLLECTING';
    const out = finalizeReplies(next.language, [
      askMissingDateOrSlotMessage(next.language, !draft.date, !draft.slot, validOptsStr),
    ]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  // 7. CLARIFYING QUESTION; AFTER TWO FAILURES -> NEEDS_HUMAN
  next.failure_count = (next.failure_count || 0) + 1;
  if (next.failure_count >= 2) {
    next.state = 'NEEDS_HUMAN';
    next.needs_human = true;
    events.push({ type: 'escalated_unclear', summary: 'Escalated to ops desk after two unclear replies.' });
    const out = finalizeReplies(next.language, [escalateHumanMessage(next.language)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  next.state = 'COLLECTING';
  events.push({ type: 'clarify_asked', summary: 'Asked one clarifying question.' });
  const out = finalizeReplies(next.language, [clarifyMessage(next.language, validOptsStr)]);
  return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
}

async function handleAddressCheckAndReply(
  ctx: TurnContext,
  next: ConversationRecord,
  draft: DraftData,
  candidatePin: string,
  events: Array<{ type: string; summary: string }>
): Promise<TurnOutcome> {
  // Reject non-6-digit pincode immediately without calling TMS write
  if (!/^[1-9]\d{5}$/.test(candidatePin)) {
    next.draft = { ...draft, pincode: null };
    next.state = 'COLLECTING';
    events.push({ type: 'pincode_rejected_format', summary: `Rejected invalid pincode format (${candidatePin.length} digits).` });
    const out = finalizeReplies(next.language, [invalidPincodeMessage(next.language, candidatePin, false)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  // Check serviceability against real TMS pincodes endpoint
  const pinCheck = await ctx.checkPincode(candidatePin);
  if (!pinCheck.valid || !pinCheck.serviceable) {
    next.draft = { ...draft, pincode: null };
    next.state = 'COLLECTING';
    events.push({ type: 'pincode_rejected_unserviceable', summary: 'Rejected unserviceable pincode.' });
    const out = finalizeReplies(next.language, [invalidPincodeMessage(next.language, candidatePin, pinCheck.valid)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  draft.pincode = candidatePin;
  next.draft = draft;

  const missing: Array<'house number/street' | 'landmark' | '6-digit pincode'> = [];
  if (!draft.line1) missing.push('house number/street');
  if (!draft.landmark) missing.push('landmark');
  if (missing.length > 0) {
    next.state = 'COLLECTING';
    const out = finalizeReplies(next.language, [askMissingAddressMessage(next.language, missing)]);
    return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
  }

  next.state = 'AWAITING_CONFIRM';
  next.failure_count = 0;
  events.push({ type: 'awaiting_confirm', summary: 'Address validated and awaiting customer confirmation.' });
  const out = finalizeReplies(next.language, [
    confirmAddressMessage(next.language, draft.line1!, draft.landmark!, draft.city || next.city, draft.pincode!),
  ]);
  return { conv: next, replies: out.replies, timelineEvents: events, didOptOut: false, guardBlocked: out.guardBlocked };
}

function buildWriteCommandFromDraft(
  draft: DraftData,
  conv: ConversationRecord
): Exclude<WriteCommand, { action: 'opt_out' }> | null {
  if (draft.action === 'reattempt' && draft.date && draft.slot) {
    return {
      action: 'reattempt',
      payload: {
        date: draft.date,
        slot: draft.slot,
        note: draft.note || 'Customer confirmed via NDR rescue chat',
      },
    };
  }
  if (draft.action === 'address_update' && draft.line1 && draft.landmark && draft.pincode) {
    return {
      action: 'address_update',
      payload: {
        line1: draft.line1,
        landmark: draft.landmark,
        city: draft.city || conv.city,
        pincode: draft.pincode,
      },
    };
  }
  if (draft.action === 'prepaid') {
    return { action: 'prepaid', payload: { mode: 'prepaid' } };
  }
  if (draft.action === 'rto') {
    return { action: 'rto', payload: { reason: draft.reason || 'Customer refused' } };
  }
  return null;
}

function describeWriteDetail(cmd: WriteCommand, lang: Language): string {
  if (cmd.action === 'reattempt') {
    return `${cmd.payload.date} (${slotLabel(lang, cmd.payload.slot)})`;
  }
  if (cmd.action === 'address_update') {
    return `${cmd.payload.city} - ${cmd.payload.pincode}`;
  }
  if (cmd.action === 'prepaid') return 'prepaid';
  if (cmd.action === 'rto') return cmd.payload.reason;
  return 'opted out';
}
