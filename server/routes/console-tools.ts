import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { addDaysToIst, validateDeliveryDate } from '../agent/dates.js';
import {
  detectIntent,
  detectMessageLanguage,
  detectSlot,
  detectYesNo,
  extractDateSignal,
  isAbusiveMessage,
  isOffTopicMessage,
  isPromiseDemand,
  parseAddress,
} from '../agent/parsers.js';
import { promiseRefusalMessage } from '../agent/templates.js';
import type { DbStore } from '../db/types.js';
import { encryptSecret, hashApiKey, sha256Hex } from '../safety/crypto.js';
import { looksLikeAddress, maskPii, maskPhone, sanitizeForLlm } from '../safety/mask.js';
import { isOptOutMessage } from '../safety/opt-out.js';
import { enforcePromiseGuard } from '../safety/promise-guard.js';
import type { ConversationRecord, Language, ReasonCode } from '../types.js';

const NoteSchema = z.object({
  text: z.string().trim().min(1).max(1000),
});

const SafetyTestSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  language: z.enum(['en', 'hi', 'hinglish', 'ta']).default('en'),
});

export const DEMO_SEED_API_KEY = 'demo-seed-preview-only';

interface DemoSeedSpec {
  id: string;
  awb: string;
  brand: string;
  reason_code: ReasonCode;
  language: Language;
  customer_name: string;
  city: string;
  pincode: string;
  cod_amount: number;
  attempt_no: number;
  state: ConversationRecord['state'];
  needs_human: boolean;
  takeover: boolean;
  reminder_sent: boolean;
  ageMinutes: number;
  resolvedAfterMin?: number;
  resolved_action?: string;
  courier_remark: string;
  items_summary: string;
  draft?: ConversationRecord['draft'];
  messages: Array<{ role: 'agent' | 'customer' | 'human'; text: string; offsetMin: number }>;
  timeline: Array<{ type: string; summary: string; offsetMin: number }>;
}

function buildDemoSpecs(now: Date): DemoSeedSpec[] {
  const nextValid = (() => {
    for (let d = 1; d <= 3; d++) {
      const p = addDaysToIst(now, d);
      if (p.weekday !== 0) return p.iso;
    }
    return addDaysToIst(now, 1).iso;
  })();

  return [
    {
      id: 'demo_seed_01_human',
      awb: 'DEMO841001',
      brand: 'boAt',
      reason_code: 'CUSTOMER_REFUSED',
      language: 'en',
      customer_name: 'Neha Verma',
      city: 'Gurugram',
      pincode: '122001',
      cod_amount: 1499,
      attempt_no: 2,
      state: 'NEEDS_HUMAN',
      needs_human: true,
      takeover: false,
      reminder_sent: false,
      ageMinutes: 142,
      courier_remark: 'Customer demanding discount on COD',
      items_summary: 'Airdopes 141 × 1',
      messages: [
        {
          role: 'agent',
          text: 'Hi, this is Dellivery regarding your boAt order (DEMO841001). Our courier noted you refused delivery. Would you like us to re-attempt or confirm return? Reply STOP to opt out.',
          offsetMin: 0,
        },
        {
          role: 'customer',
          text: 'Give me 20% discount or I am cancelling this order.',
          offsetMin: 8,
        },
        {
          role: 'agent',
          text: 'I cannot offer discounts, refunds, or free delivery from this chat. I am flagging this for our desk team to assist you.',
          offsetMin: 8,
        },
      ],
      timeline: [
        { type: 'conversation_opened', summary: 'DEMO seed: opened outreach in en for CUSTOMER_REFUSED.', offsetMin: 0 },
        { type: 'promise_demand_escalated', summary: 'Customer requested discount; escalated to NEEDS_HUMAN with no TMS write.', offsetMin: 8 },
      ],
    },
    {
      id: 'demo_seed_02_confirm',
      awb: 'DEMO841002',
      brand: 'Wakefit',
      reason_code: 'FUTURE_DELIVERY_REQUESTED',
      language: 'hinglish',
      customer_name: 'Rohan Sharma',
      city: 'Delhi',
      pincode: '110017',
      cod_amount: 2199,
      attempt_no: 1,
      state: 'AWAITING_CONFIRM',
      needs_human: false,
      takeover: false,
      reminder_sent: true,
      ageMinutes: 102,
      courier_remark: 'Customer asked to deliver later',
      items_summary: 'Memory Foam Pillow × 2',
      draft: {
        action: 'reattempt',
        date: nextValid,
        slot: 'morning',
        note: 'Customer requested via NDR rescue chat',
      },
      messages: [
        {
          role: 'agent',
          text: 'Hi, Dellivery se message hai aapke Wakefit order (DEMO841002) ke liye. Aapne future delivery request ki thi. Please date (aaj se 3 din, Sunday nahi) aur slot (subah/dopahar/shaam) batayein.',
          offsetMin: 0,
        },
        {
          role: 'customer',
          text: `Deliver ${nextValid} morning please`,
          offsetMin: 12,
        },
        {
          role: 'agent',
          text: `Confirm karein: ${nextValid} ko morning slot mein re-attempt schedule kar dein? Reply Haan ya Nahi.`,
          offsetMin: 12,
        },
      ],
      timeline: [
        { type: 'conversation_opened', summary: 'DEMO seed: opened outreach in hinglish for FUTURE_DELIVERY_REQUESTED.', offsetMin: 0 },
        { type: 'awaiting_confirm', summary: `Proposed reattempt ${nextValid} morning; awaiting confirmation.`, offsetMin: 12 },
      ],
    },
    {
      id: 'demo_seed_03_address',
      awb: 'DEMO841003',
      brand: 'Mamaearth',
      reason_code: 'ADDRESS_ISSUE',
      language: 'hi',
      customer_name: 'Kavita Joshi',
      city: 'Jaipur',
      pincode: '302001',
      cod_amount: 649,
      attempt_no: 1,
      state: 'OPEN',
      needs_human: false,
      takeover: false,
      reminder_sent: false,
      ageMinutes: 18,
      courier_remark: 'House number missing / incomplete address',
      items_summary: 'Vitamin C Face Wash × 1',
      messages: [
        {
          role: 'agent',
          text: 'नमस्ते, मैं Dellivery से आपके Mamaearth ऑर्डर (DEMO841003) के बारे में लिख रहा हूँ। पता अधूरा था। कृपया पूरा पता, नज़दीकी लैंडमार्क और 6 अंकों का पिनकोड भेजें। रुकने के लिए STOP लिखें।',
          offsetMin: 0,
        },
      ],
      timeline: [
        { type: 'conversation_opened', summary: 'DEMO seed: opened outreach in hi for ADDRESS_ISSUE.', offsetMin: 0 },
      ],
    },
    {
      id: 'demo_seed_04_cod',
      awb: 'DEMO841004',
      brand: 'Snitch',
      reason_code: 'COD_NOT_READY',
      language: 'ta',
      customer_name: 'Arjun Subramanian',
      city: 'Chennai',
      pincode: '600001',
      cod_amount: 1299,
      attempt_no: 1,
      state: 'COLLECTING',
      needs_human: false,
      takeover: false,
      reminder_sent: false,
      ageMinutes: 35,
      courier_remark: 'Customer did not have cash ready',
      items_summary: 'Oversized Shirt × 1',
      messages: [
        {
          role: 'agent',
          text: 'வணக்கம், உங்கள் Snitch ஆர்டர் (DEMO841004) ₹1299 COD. பணம் தயாராக இல்லை எனப் பதிவாகியுள்ளது. ஆன்லைனில் செலுத்தலாமா அல்லது நாளை ரொக்கமாக தரலாமா?',
          offsetMin: 0,
        },
      ],
      timeline: [
        { type: 'conversation_opened', summary: 'DEMO seed: opened outreach in ta for COD_NOT_READY.', offsetMin: 0 },
      ],
    },
    {
      id: 'demo_seed_05_resolved',
      awb: 'DEMO841005',
      brand: 'Plum',
      reason_code: 'CUSTOMER_NOT_REACHABLE',
      language: 'en',
      customer_name: 'Priya Nair',
      city: 'Bengaluru',
      pincode: '560001',
      cod_amount: 549,
      attempt_no: 1,
      state: 'RESOLVED',
      needs_human: false,
      takeover: false,
      reminder_sent: false,
      ageMinutes: 55,
      resolvedAfterMin: 4,
      resolved_action: 'reattempt',
      courier_remark: 'Phone switched off',
      items_summary: 'Green Tea Toner × 1',
      messages: [
        {
          role: 'agent',
          text: 'Hi, this is Dellivery regarding your Plum order (DEMO841005). We missed you on the last attempt. Please share a preferred date and slot.',
          offsetMin: 0,
        },
        {
          role: 'customer',
          text: `Deliver ${nextValid} afternoon`,
          offsetMin: 2,
        },
        {
          role: 'agent',
          text: `Just to confirm: reschedule delivery for ${nextValid} in the afternoon? Reply Yes to confirm.`,
          offsetMin: 2,
        },
        {
          role: 'customer',
          text: 'Yes, confirm',
          offsetMin: 4,
        },
        {
          role: 'agent',
          text: `Done! Your re-attempt is scheduled for ${nextValid} (afternoon).`,
          offsetMin: 4,
        },
      ],
      timeline: [
        { type: 'conversation_opened', summary: 'DEMO seed: opened outreach in en for CUSTOMER_NOT_REACHABLE.', offsetMin: 0 },
        { type: 'awaiting_confirm', summary: `Proposed reattempt ${nextValid} afternoon.`, offsetMin: 2 },
        { type: 'demo_resolved', summary: `DEMO seed: resolved as reattempt (${nextValid} afternoon).`, offsetMin: 4 },
      ],
    },
    {
      id: 'demo_seed_06_optout',
      awb: 'DEMO841006',
      brand: 'Lenskart Lite',
      reason_code: 'CUSTOMER_NOT_REACHABLE',
      language: 'en',
      customer_name: 'Siddharth Rao',
      city: 'Mumbai',
      pincode: '400001',
      cod_amount: 899,
      attempt_no: 2,
      state: 'OPTED_OUT',
      needs_human: false,
      takeover: false,
      reminder_sent: false,
      ageMinutes: 48,
      resolvedAfterMin: 2,
      resolved_action: 'opt_out',
      courier_remark: 'Door locked',
      items_summary: 'Blue Cut Frames × 1',
      messages: [
        {
          role: 'agent',
          text: 'Hi, this is Dellivery regarding your Lenskart Lite order (DEMO841006). We missed you on the last attempt. Reply STOP to opt out.',
          offsetMin: 0,
        },
        {
          role: 'customer',
          text: 'STOP',
          offsetMin: 2,
        },
        {
          role: 'agent',
          text: 'You have been opted out from further messages regarding this delivery.',
          offsetMin: 2,
        },
      ],
      timeline: [
        { type: 'conversation_opened', summary: 'DEMO seed: opened outreach in en.', offsetMin: 0 },
        { type: 'opt_out', summary: 'DEMO seed: customer sent STOP; suppressed hashed phone.', offsetMin: 2 },
      ],
    },
  ];
}

export function createConsoleToolsHandlers(db: DbStore) {
  return {
    addInternalNote: async (req: Request, res: Response): Promise<void> => {
      const id = String(req.params.id || '').trim();
      const parsed = NoteSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid note text.' });
        return;
      }
      const conv = await db.getConversation(id);
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const event = {
        id: `ev_${randomUUID().slice(0, 12)}`,
        conversation_id: id,
        awb: conv.awb,
        type: 'internal_note',
        summary: maskPii(parsed.data.text),
        created_at: nowIso,
      };
      await db.addTimelineEvent(event);
      conv.updated_at = nowIso;
      await db.saveConversation(conv);
      res.status(201).json({ event });
    },

    seedDemoBatch: async (_req: Request, res: Response): Promise<void> => {
      const now = new Date();
      const specs = buildDemoSpecs(now);
      const demoKeyHash = hashApiKey(DEMO_SEED_API_KEY);
      const demoKeyEnc = encryptSecret(DEMO_SEED_API_KEY);

      let created = 0;
      let skipped = 0;

      const demoNextValid = (() => {
        for (let d = 1; d <= 3; d++) {
          const p = addDaysToIst(now, d);
          if (p.weekday !== 0) return p.iso;
        }
        return addDaysToIst(now, 1).iso;
      })();

      for (const spec of specs) {
        const existing = await db.getConversation(spec.id);
        if (existing) {
          skipped++;
          continue;
        }
        const createdMs = now.getTime() - spec.ageMinutes * 60_000;
        const createdIso = new Date(createdMs).toISOString();
        const lastMsgOffset = spec.messages[spec.messages.length - 1]?.offsetMin ?? 0;
        const updatedIso = new Date(createdMs + lastMsgOffset * 60_000).toISOString();
        const resolvedIso =
          spec.resolvedAfterMin !== undefined
            ? new Date(createdMs + spec.resolvedAfterMin * 60_000).toISOString()
            : null;
        const fakePhone = `980000${spec.awb.slice(-4)}`;

        const conv: ConversationRecord = {
          id: spec.id,
          awb: spec.awb,
          ndr_id: `NDR_${spec.awb}`,
          brand: spec.brand,
          reason_code: spec.reason_code,
          courier_remark: spec.courier_remark,
          attempt_no: spec.attempt_no,
          attempted_at: createdIso,
          payment_mode: 'COD',
          cod_amount: spec.cod_amount,
          city: spec.city,
          pincode: spec.pincode,
          address_line1: '10 Demo Street',
          items_summary: spec.items_summary,
          state: spec.state,
          language: spec.language,
          customer_name: spec.customer_name,
          phone_hash: sha256Hex(fakePhone),
          phone_masked: maskPhone(fakePhone),
          tms_key_hash: demoKeyHash,
          tms_key_enc: demoKeyEnc,
          draft: spec.draft ?? { action: null },
          failure_count: 0,
          needs_human: spec.needs_human,
          takeover: spec.takeover,
          reminder_sent: spec.reminder_sent,
          reminder_due_at: null,
          lease_owner: null,
          lease_expires_at: null,
          resolved_action: spec.resolved_action ?? null,
          resolved_payload:
            spec.state === 'RESOLVED' && spec.resolved_action === 'reattempt'
              ? { date: demoNextValid, slot: 'afternoon', note: 'DEMO seed' }
              : null,
          last_payment_link: null,
          created_at: createdIso,
          updated_at: updatedIso,
          resolved_at: resolvedIso,
        };

        await db.saveConversation(conv);
        await db.saveShipment({
          awb: spec.awb,
          brand: spec.brand,
          status:
            spec.state === 'RESOLVED'
              ? 'REATTEMPT_SCHEDULED'
              : spec.state === 'OPTED_OUT'
                ? 'OPTED_OUT'
                : 'NDR',
          payment_mode: 'COD',
          cod_amount: spec.cod_amount,
          city: spec.city,
          pincode: spec.pincode,
          address_line1_masked: '10 Demo Street',
          next_attempt:
            spec.state === 'RESOLVED'
              ? { date: demoNextValid, slot: 'afternoon' }
              : null,
          opted_out: spec.state === 'OPTED_OUT',
          timeline: [],
          updated_at: updatedIso,
        });

        for (let i = 0; i < spec.messages.length; i++) {
          const m = spec.messages[i];
          await db.addMessage({
            id: `${spec.id}_msg_${i + 1}`,
            conversation_id: spec.id,
            role: m.role,
            text: m.text,
            created_at: new Date(createdMs + m.offsetMin * 60_000).toISOString(),
          });
        }
        for (let i = 0; i < spec.timeline.length; i++) {
          const ev = spec.timeline[i];
          await db.addTimelineEvent({
            id: `${spec.id}_ev_${i + 1}`,
            conversation_id: spec.id,
            awb: spec.awb,
            type: ev.type,
            summary: ev.summary,
            created_at: new Date(createdMs + ev.offsetMin * 60_000).toISOString(),
          });
        }
        created++;
      }

      res.status(201).json({ created, skipped, total_demo: specs.length });
    },

    testSafetyAndParsers: async (req: Request, res: Response): Promise<void> => {
      const parsed = SafetyTestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Enter a message (1–1000 characters) to inspect.' });
        return;
      }
      const { text, language } = parsed.data;
      const now = new Date();
      const masked = maskPii(text);
      const isAddress = looksLikeAddress(text);
      const llmSanitized = sanitizeForLlm(text);
      const promiseGuard = enforcePromiseGuard(text, promiseRefusalMessage(language));
      const dateSig = extractDateSignal(text, now);
      const dateCheck = dateSig.isoDate ? validateDeliveryDate(dateSig.isoDate, now) : null;
      const addr = parseAddress(text);

      res.json({
        masked_text: masked,
        looks_like_address: isAddress,
        llm_allowed: llmSanitized !== null,
        llm_payload_preview: llmSanitized,
        guards: {
          opt_out: isOptOutMessage(text),
          abuse: isAbusiveMessage(text),
          promise_demand: isPromiseDemand(text),
          promise_guard_blocked: promiseGuard.blocked,
          off_topic: isOffTopicMessage(text),
        },
        parsers: {
          detected_language: detectMessageLanguage(text, language),
          yes_no: detectYesNo(text),
          intent: detectIntent(text),
          slot: detectSlot(text),
          date_signal: dateSig,
          date_validation: dateCheck,
          address: addr,
        },
      });
    },
  };
}
