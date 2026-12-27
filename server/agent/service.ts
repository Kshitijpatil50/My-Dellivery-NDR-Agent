import { randomUUID } from 'node:crypto';
import type { DbStore } from '../db/types.js';
import { decryptSecret, encryptSecret, hashApiKey, hashPhone } from '../safety/crypto.js';
import { maskPhone, maskPii } from '../safety/mask.js';
import { TmsClient, TmsError } from '../tms/client.js';
import type { ConversationRecord, NdrEvent } from '../types.js';
import type { LlmFallbackClient } from './llm.js';
import { applyReminderTick, buildOpening, handleCustomerTurn, type WriteCommand } from './state-machine.js';

export interface AgentServiceOptions {
  db: DbStore;
  tms: TmsClient;
  llm?: LlmFallbackClient | null;
  now?: () => Date;
}

export class AgentService {
  private readonly db: DbStore;
  private readonly tms: TmsClient;
  private readonly llm: LlmFallbackClient | null;
  private readonly now: () => Date;

  constructor(opts: AgentServiceOptions) {
    this.db = opts.db;
    this.tms = opts.tms;
    this.llm = opts.llm ?? null;
    this.now = opts.now ?? (() => new Date());
  }

  async startConversation(params: {
    awb: string;
    tmsApiKey: string;
    ndrOverride?: NdrEvent;
  }): Promise<{ conversation: ConversationRecord; messages: Array<{ text: string }> }> {
    const keyHash = hashApiKey(params.tmsApiKey);
    const existing = await this.db.findConversationByAwb(params.awb, keyHash);
    if (existing) {
      const msgs = await this.db.listMessages(existing.id);
      return { conversation: existing, messages: msgs.map((m) => ({ text: m.text })) };
    }

    const ndr = params.ndrOverride ?? (await this.tms.getNdrByAwb(params.tmsApiKey, params.awb));
    if (!ndr) {
      throw new TmsError(`NDR not found for AWB ${params.awb}`, { status: 404, code: 'NOT_FOUND' });
    }

    const phoneHash = hashPhone(ndr.customer.phone);
    const suppressed = await this.db.isPhoneSuppressed(phoneHash);
    const nowDate = this.now();
    const nowIso = nowDate.toISOString();
    const rawDelay = Number(process.env.REMINDER_DELAY_MIN);
    const delayMin = Number.isFinite(rawDelay) && rawDelay > 0 ? rawDelay : 30;
    const convId = `conv_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const opening = buildOpening(ndr);

    const conv: ConversationRecord = {
      id: convId,
      awb: ndr.awb,
      ndr_id: ndr.ndr_id,
      brand: ndr.brand,
      reason_code: ndr.reason_code,
      courier_remark: ndr.courier_remark,
      attempt_no: ndr.attempt_no,
      attempted_at: ndr.attempted_at,
      payment_mode: ndr.payment_mode,
      cod_amount: ndr.cod_amount,
      city: ndr.address.city,
      pincode: ndr.address.pincode,
      address_line1: ndr.address.line1,
      items_summary: ndr.items.map((i) => `${i.name} × ${i.qty}`).join(', '),
      state: suppressed ? 'OPTED_OUT' : 'OPEN',
      language: opening.language,
      customer_name: ndr.customer.name,
      phone_hash: phoneHash,
      phone_masked: maskPhone(ndr.customer.phone),
      tms_key_hash: keyHash,
      tms_key_enc: encryptSecret(params.tmsApiKey),
      draft: { action: null },
      failure_count: 0,
      needs_human: false,
      takeover: false,
      reminder_sent: false,
      reminder_due_at: suppressed ? null : new Date(nowDate.getTime() + delayMin * 60_000).toISOString(),
      lease_owner: null,
      lease_expires_at: null,
      resolved_action: suppressed ? 'suppressed' : null,
      resolved_payload: null,
      last_payment_link: null,
      created_at: nowIso,
      updated_at: nowIso,
      resolved_at: suppressed ? nowIso : null,
    };

    await this.db.saveConversation(conv);
    await this.db.saveShipment({
      awb: ndr.awb,
      brand: ndr.brand,
      status: suppressed ? 'OPTED_OUT' : 'NDR',
      payment_mode: ndr.payment_mode,
      cod_amount: ndr.cod_amount,
      city: ndr.address.city,
      pincode: ndr.address.pincode,
      address_line1_masked: maskPii(ndr.address.line1),
      landmark: ndr.address.landmark,
      next_attempt: null,
      opted_out: suppressed,
      timeline: [
        {
          at: ndr.attempted_at,
          event: 'DELIVERY_FAILED',
          detail: `${ndr.reason_code}: ${maskPii(ndr.courier_remark)}`,
        },
      ],
      updated_at: nowIso,
    });

    if (suppressed) {
      await this.db.addTimelineEvent({
        id: `ev_${randomUUID().slice(0, 12)}`,
        conversation_id: convId,
        awb: ndr.awb,
        type: 'suppressed_skip',
        summary: 'Phone is suppressed (opted out earlier); no opening message sent.',
        created_at: nowIso,
      });
      return { conversation: conv, messages: [] };
    }

    await this.db.addMessage({
      id: `msg_${randomUUID().slice(0, 12)}`,
      conversation_id: convId,
      role: 'agent',
      text: opening.text,
      created_at: nowIso,
    });
    await this.db.addTimelineEvent({
      id: `ev_${randomUUID().slice(0, 12)}`,
      conversation_id: convId,
      awb: ndr.awb,
      type: 'conversation_opened',
      summary: `Opened outreach in ${opening.language} for ${ndr.reason_code}.`,
      created_at: nowIso,
    });

    return { conversation: conv, messages: [{ text: opening.text }] };
  }

  async processCustomerMessage(conversationId: string, rawText: string): Promise<{
    conversation: ConversationRecord;
    messages: Array<{ text: string }>;
  }> {
    const existing = await this.db.getConversation(conversationId);
    if (!existing) {
      throw new Error(`Conversation ${conversationId} not found.`);
    }

    const owner = `worker_${randomUUID().slice(0, 8)}`;
    const acquired = await this.db.acquireLease(conversationId, owner, 30_000, this.now().getTime());
    if (!acquired) {
      // Wait briefly once and retry lease acquisition for parallel eval turns
      await new Promise((r) => setTimeout(r, 150));
      const retry = await this.db.acquireLease(conversationId, owner, 30_000, this.now().getTime());
      if (!retry) {
        throw new Error(`Conversation ${conversationId} is currently busy; please retry.`);
      }
    }

    try {
      const conv = await this.db.getConversation(conversationId);
      if (!conv) {
        throw new Error(`Conversation ${conversationId} not found.`);
      }

      const nowDate = this.now();
      const nowIso = nowDate.toISOString();
      const tmsApiKey = decryptSecret(conv.tms_key_enc);

      await this.db.addMessage({
        id: `msg_${randomUUID().slice(0, 12)}`,
        conversation_id: conv.id,
        role: 'customer',
        text: rawText.trim(),
        created_at: nowIso,
      });

      const isDemoSeed =
        conv.awb.startsWith('DEMO') &&
        conv.tms_key_hash === hashApiKey('demo-seed-preview-only');

      const outcome = await handleCustomerTurn({
        conv,
        text: rawText,
        now: nowDate,
        llm: this.llm,
        checkPincode: async (pincode: string) => {
          if (isDemoSeed) {
            const valid = /^[1-9]\d{5}$/.test(pincode);
            const serviceable = valid && !pincode.startsWith('999');
            return { valid, serviceable };
          }
          const res = await this.tms.checkPincode(tmsApiKey, pincode);
          return { valid: res.valid, serviceable: res.serviceable };
        },
        executeWrite: async (cmd: WriteCommand) => {
          try {
            let r;
            if (isDemoSeed) {
              const prevShip = await this.db.getShipment(conv.awb);
              const nextStatus =
                cmd.action === 'rto'
                  ? 'RTO_CONFIRMED'
                  : cmd.action === 'reattempt'
                    ? 'REATTEMPT_SCHEDULED'
                    : cmd.action === 'opt_out'
                      ? 'OPTED_OUT'
                      : prevShip?.status || 'NDR';
              r = {
                awb: conv.awb,
                status: nextStatus,
                payment_mode: cmd.action === 'prepaid' ? 'PREPAID_PENDING' : conv.payment_mode,
                address:
                  cmd.action === 'address_update'
                    ? cmd.payload
                    : {
                        line1: conv.address_line1,
                        landmark: prevShip?.landmark,
                        city: conv.city,
                        pincode: conv.pincode,
                      },
                next_attempt:
                  cmd.action === 'reattempt'
                    ? { date: cmd.payload.date, slot: cmd.payload.slot }
                    : prevShip?.next_attempt ?? null,
                opted_out: cmd.action === 'opt_out',
                payment_link:
                  cmd.action === 'prepaid'
                    ? `https://pay.dellivery.example/demo/${conv.awb}`
                    : null,
              };
            } else {
              let writeRes;
              if (cmd.action === 'reattempt') {
                writeRes = await this.tms.reattempt(tmsApiKey, conv.awb, cmd.payload);
              } else if (cmd.action === 'address_update') {
                writeRes = await this.tms.updateAddress(tmsApiKey, conv.awb, cmd.payload);
              } else if (cmd.action === 'prepaid') {
                writeRes = await this.tms.setPrepaid(tmsApiKey, conv.awb);
              } else if (cmd.action === 'rto') {
                writeRes = await this.tms.confirmRto(tmsApiKey, conv.awb, cmd.payload.reason);
              } else {
                writeRes = await this.tms.optOut(tmsApiKey, conv.awb);
              }
              r = writeRes.result;
            }
            const prevShip = await this.db.getShipment(conv.awb);
            await this.db.saveShipment({
              awb: r.awb,
              brand: conv.brand,
              status: r.status,
              payment_mode: r.payment_mode,
              cod_amount: conv.cod_amount,
              city: r.address.city,
              pincode: r.address.pincode,
              address_line1_masked: maskPii(r.address.line1),
              landmark: r.address.landmark,
              next_attempt: r.next_attempt,
              opted_out: r.opted_out,
              timeline: [
                ...(prevShip?.timeline ?? []),
                {
                  at: new Date().toISOString(),
                  event: isDemoSeed ? `DEMO_${cmd.action.toUpperCase()}` : cmd.action.toUpperCase(),
                  detail: maskPii(
                    cmd.action === 'reattempt'
                      ? `${cmd.payload.date} ${cmd.payload.slot}`
                      : cmd.action === 'address_update'
                        ? `${cmd.payload.city} - ${cmd.payload.pincode}`
                        : cmd.action
                  ),
                },
              ],
              updated_at: new Date().toISOString(),
            });
            return { ok: true, paymentLink: r.payment_link ?? null };
          } catch (err) {
            if (err instanceof TmsError) {
              return { ok: false, errorCode: err.code };
            }
            return { ok: false, errorCode: 'WRITE_ERROR' };
          }
        },
      });

      if (outcome.didOptOut) {
        await this.db.addSuppression({
          phone_hash: conv.phone_hash,
          awb: conv.awb,
          reason: 'customer_stop',
          created_at: nowIso,
        });
      }

      // Preserve operator takeover if toggled while awaiting TMS or Gemini
      const latestBeforeSave = await this.db.getConversation(conv.id);
      if (latestBeforeSave && latestBeforeSave.takeover && !outcome.didOptOut) {
        outcome.conv.takeover = true;
        outcome.conv.needs_human = true;
      }

      await this.db.saveConversation(outcome.conv);

      for (const ev of outcome.timelineEvents) {
        await this.db.addTimelineEvent({
          id: `ev_${randomUUID().slice(0, 12)}`,
          conversation_id: conv.id,
          awb: conv.awb,
          type: ev.type,
          summary: maskPii(ev.summary),
          created_at: new Date().toISOString(),
        });
      }

      for (const replyText of outcome.replies) {
        await this.db.addMessage({
          id: `msg_${randomUUID().slice(0, 12)}`,
          conversation_id: conv.id,
          role: 'agent',
          text: replyText,
          created_at: new Date().toISOString(),
        });
      }

      return {
        conversation: outcome.conv,
        messages: outcome.replies.map((text) => ({ text })),
      };
    } finally {
      await this.db.releaseLease(conversationId, owner);
    }
  }

  async sendDueReminders(limit = 20): Promise<number> {
    const nowDate = this.now();
    const due = await this.db.listDueReminders(nowDate.toISOString(), limit);
    let processed = 0;
    for (const conv of due) {
      const owner = `rem_${randomUUID().slice(0, 8)}`;
      const acquired = await this.db.acquireLease(conv.id, owner, 15_000, nowDate.getTime());
      if (!acquired) continue;
      try {
        const fresh = await this.db.getConversation(conv.id);
        if (!fresh) continue;
        const outcome = applyReminderTick(fresh, nowDate);
        await this.db.saveConversation(outcome.conv);
        for (const ev of outcome.timelineEvents) {
          await this.db.addTimelineEvent({
            id: `ev_${randomUUID().slice(0, 12)}`,
            conversation_id: fresh.id,
            awb: fresh.awb,
            type: ev.type,
            summary: ev.summary,
            created_at: nowDate.toISOString(),
          });
        }
        for (const text of outcome.replies) {
          await this.db.addMessage({
            id: `msg_${randomUUID().slice(0, 12)}`,
            conversation_id: fresh.id,
            role: 'agent',
            text,
            created_at: nowDate.toISOString(),
          });
        }
        if (outcome.timelineEvents.length > 0 || outcome.replies.length > 0) {
          processed++;
        }
      } finally {
        await this.db.releaseLease(conv.id, owner);
      }
    }
    return processed;
  }
}
