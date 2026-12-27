import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import { z } from 'zod';
import brandsConfig from '../../config/brands.json' with { type: 'json' };
import type { AgentService } from '../agent/service.js';
import { getStorageMode } from '../db/index.js';
import type { DbStore } from '../db/types.js';
import { maskPii } from '../safety/mask.js';
import { isOptOutMessage } from '../safety/opt-out.js';
import { enforcePromiseGuard } from '../safety/promise-guard.js';
import { TmsClient } from '../tms/client.js';
import type { TmsKeyManager } from '../tms/key-manager.js';
import { getPollStatus } from './tick.js';
import { ReasonCodeSchema, type ConversationRecord } from '../types.js';
import { promiseRefusalMessage } from '../agent/templates.js';

function sanitizeConvForConsole(c: ConversationRecord) {
  // Never leak encrypted API key, key hash, or full unmasked phone to browser
  const {
    tms_key_enc: _enc,
    tms_key_hash: _hash,
    phone_hash: _ph,
    lease_owner: _lo,
    lease_expires_at: _le,
    ...rest
  } = c;
  return rest;
}

const CreateSandboxNdrSchema = z.object({
  reason_code: ReasonCodeSchema,
  language: z.enum(['en', 'hi', 'ta']).default('en'),
  customer_name: z.string().trim().min(1).max(80).default('Demo Customer'),
});

const HumanMessageSchema = z.object({
  text: z.string().trim().min(1).max(2000),
});

const TakeoverSchema = z.object({
  takeover: z.boolean(),
});

export function createConsoleHandlers(
  db: DbStore,
  tms: TmsClient,
  agent: AgentService,
  keyManager: TmsKeyManager,
  pollerConfig: { enabled: boolean; intervalMs: number } = { enabled: false, intervalMs: 60_000 }
) {
  return {
    overview: async (_req: Request, res: Response): Promise<void> => {
      const [convs, usage, keyStatus, pollStatus] = await Promise.all([
        db.listConversations({ limit: 500 }),
        db.listLlmUsage(500),
        keyManager.getStatus(),
        getPollStatus(db),
      ]);

      const contacted = convs.length;
      const resolved = convs.filter((c) => c.state === 'RESOLVED').length;
      const rescued = convs.filter(
        (c) =>
          c.state === 'RESOLVED' &&
          (c.resolved_action === 'reattempt' ||
            c.resolved_action === 'address_update' ||
            c.resolved_action === 'prepaid')
      ).length;
      const rtoConfirmed = convs.filter(
        (c) => c.state === 'RESOLVED' && c.resolved_action === 'rto'
      ).length;
      const needsHuman = convs.filter((c) => c.needs_human).length;
      const optedOut = convs.filter((c) => c.state === 'OPTED_OUT').length;

      const resolveMinutes = convs
        .filter((c) => c.resolved_at)
        .map((c) => (Date.parse(c.resolved_at!) - Date.parse(c.created_at)) / 60_000)
        .filter((m) => Number.isFinite(m) && m >= 0)
        .sort((a, b) => a - b);

      const medianResolveMin =
        resolveMinutes.length === 0
          ? null
          : resolveMinutes.length % 2 === 1
            ? resolveMinutes[Math.floor(resolveMinutes.length / 2)]
            : (resolveMinutes[resolveMinutes.length / 2 - 1] + resolveMinutes[resolveMinutes.length / 2]) / 2;

      const totalLlmCostInr = usage.reduce((sum, u) => sum + u.cost_inr, 0);
      const costPerRescuedInr = rescued > 0 ? totalLlmCostInr / rescued : 0;

      const byReason: Record<string, number> = {};
      const byLanguage: Record<string, number> = {};
      for (const c of convs) {
        byReason[c.reason_code] = (byReason[c.reason_code] || 0) + 1;
        byLanguage[c.language] = (byLanguage[c.language] || 0) + 1;
      }

      res.json({
        storage_mode: getStorageMode(),
        tms_configured: keyStatus.configured,
        tms_key_source: keyStatus.source,
        tms_key_masked: keyStatus.masked,
        tms_base_url: keyStatus.base_url,
        poller: {
          enabled: pollerConfig.enabled,
          interval_ms: pollerConfig.intervalMs,
          ...(pollStatus ?? {
            last_poll_at: null,
            last_status: 'unconfigured',
            last_started: 0,
            last_skipped: 0,
            last_duplicates_ignored: 0,
            last_reminders_processed: 0,
            last_pages_scanned: 0,
            last_next_page: null,
            last_error: null,
          }),
        },
        metrics: {
          contacted,
          resolved,
          rescued,
          rescued_pct: contacted > 0 ? Number(((rescued / contacted) * 100).toFixed(1)) : 0,
          rto_confirmed: rtoConfirmed,
          needs_human: needsHuman,
          opted_out: optedOut,
          median_resolve_min: medianResolveMin !== null ? Number(medianResolveMin.toFixed(1)) : null,
          total_llm_cost_inr: Number(totalLlmCostInr.toFixed(4)),
          cost_per_rescued_inr: Number(costPerRescuedInr.toFixed(4)),
          llm_calls: usage.length,
        },
        pricing_assumptions: brandsConfig.pricingAssumptions,
        brands: brandsConfig.brands,
        by_reason: byReason,
        by_language: byLanguage,
      });
    },

    listConversations: async (req: Request, res: Response): Promise<void> => {
      const convs = await db.listConversations({
        status: typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined,
        reason_code: typeof req.query.reason === 'string' && req.query.reason ? req.query.reason : undefined,
        language: typeof req.query.language === 'string' && req.query.language ? req.query.language : undefined,
        brand: typeof req.query.brand === 'string' && req.query.brand ? req.query.brand : undefined,
        needs_human: req.query.needs_human === 'true' ? true : undefined,
        awb_search: typeof req.query.awb === 'string' && req.query.awb ? req.query.awb : undefined,
        limit: 200,
      });
      res.json({
        conversations: convs.map(sanitizeConvForConsole),
      });
    },

    getConversation: async (req: Request, res: Response): Promise<void> => {
      const id = String(req.params.id || '').trim();
      const conv = await db.getConversation(id);
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      const [messages, timeline, shipment] = await Promise.all([
        db.listMessages(id),
        db.listTimelineEvents({ conversation_id: id }),
        db.getShipment(conv.awb),
      ]);
      res.json({
        conversation: sanitizeConvForConsole(conv),
        messages,
        timeline,
        shipment,
      });
    },

    setTakeover: async (req: Request, res: Response): Promise<void> => {
      const id = String(req.params.id || '').trim();
      const parsed = TakeoverSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid body; expected { takeover: boolean }.' });
        return;
      }
      const conv = await db.getConversation(id);
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      if (conv.state === 'OPTED_OUT') {
        res.status(409).json({ error: 'Customer has opted out (STOP). Takeover is disabled.' });
        return;
      }
      conv.takeover = parsed.data.takeover;
      conv.needs_human = parsed.data.takeover ? true : false;
      conv.updated_at = new Date().toISOString();
      await db.saveConversation(conv);
      await db.addTimelineEvent({
        id: `ev_${randomUUID().slice(0, 12)}`,
        conversation_id: id,
        awb: conv.awb,
        type: parsed.data.takeover ? 'human_takeover' : 'human_handback',
        summary: parsed.data.takeover
          ? 'Desk operator took over the conversation.'
          : 'Desk operator handed conversation back to agent.',
        created_at: new Date().toISOString(),
      });
      res.json({ conversation: sanitizeConvForConsole(conv) });
    },

    sendHumanMessage: async (req: Request, res: Response): Promise<void> => {
      const id = String(req.params.id || '').trim();
      const parsed = HumanMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid message text.' });
        return;
      }
      const conv = await db.getConversation(id);
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      if (conv.state === 'OPTED_OUT') {
        res.status(409).json({ error: 'Customer has opted out (STOP). Cannot send further messages.' });
        return;
      }

      const guard = enforcePromiseGuard(parsed.data.text, promiseRefusalMessage(conv.language));
      if (guard.blocked) {
        res.status(422).json({
          error: 'Message blocked by promise guard: cannot promise refunds, discounts, or free delivery.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const msg = {
        id: `msg_${randomUUID().slice(0, 12)}`,
        conversation_id: id,
        role: 'human' as const,
        text: parsed.data.text,
        created_at: nowIso,
      };
      await db.addMessage(msg);
      conv.updated_at = nowIso;
      conv.takeover = true;
      await db.saveConversation(conv);
      await db.addTimelineEvent({
        id: `ev_${randomUUID().slice(0, 12)}`,
        conversation_id: id,
        awb: conv.awb,
        type: 'human_reply',
        summary: maskPii(`Desk operator sent: ${parsed.data.text.slice(0, 120)}`),
        created_at: nowIso,
      });

      res.status(200).json({ message: msg });
    },

    sendCustomerMessage: async (req: Request, res: Response): Promise<void> => {
      const id = String(req.params.id || '').trim();
      const parsed = HumanMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid message text.' });
        return;
      }
      try {
        const result = await agent.processCustomerMessage(id, parsed.data.text);
        const messages = await db.listMessages(id);
        res.json({
          conversation: sanitizeConvForConsole(result.conversation),
          replies: result.messages,
          messages,
          opted_out: isOptOutMessage(parsed.data.text) || result.conversation.state === 'OPTED_OUT',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to process message.';
        const status = msg.includes('not found') ? 404 : msg.includes('busy') ? 409 : 500;
        res.status(status).json({ error: msg });
      }
    },

    provisionTmsKey: async (_req: Request, res: Response): Promise<void> => {
      try {
        if (process.env.TMS_API_KEY?.trim()) {
          const status = await keyManager.getStatus();
          res.status(200).json({
            tms: status,
            note: 'Server is using TMS_API_KEY from environment Secrets.',
          });
          return;
        }
        const { status } = await keyManager.provisionKey();
        await db.setCursor('ndr_poll', { page: 1, updated_at: new Date().toISOString() });
        res.status(201).json({
          tms: status,
          note: `Generated fresh sandbox TMS key (${status.masked}). Polling cursor reset to page 1.`,
        });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Failed to generate TMS sandbox API key.',
        });
      }
    },

    createSandboxNdr: async (req: Request, res: Response): Promise<void> => {
      const parsed = CreateSandboxNdrSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid sandbox NDR input.' });
        return;
      }

      try {
        const { apiKey } = await keyManager.getOrProvisionKey({ autoProvision: true });
        if (!apiKey) {
          res.status(502).json({ error: 'Sandbox tenant did not return an API key.' });
          return;
        }

        const ndr = await tms.createSandboxNdr(apiKey, parsed.data);
        const { conversation, messages } = await agent.startConversation({
          awb: ndr.awb,
          tmsApiKey: apiKey,
          ndrOverride: ndr,
        });
        res.status(201).json({
          conversation: sanitizeConvForConsole(conversation),
          messages,
        });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to create sandbox NDR.' });
      }
    },

    evalSummary: async (_req: Request, res: Response): Promise<void> => {
      const summaryPath = path.resolve(process.cwd(), 'data/eval-summary.json');
      let evalData: Record<string, unknown> | null = null;
      if (fs.existsSync(summaryPath)) {
        try {
          evalData = JSON.parse(fs.readFileSync(summaryPath, 'utf8')) as Record<string, unknown>;
        } catch {
          evalData = null;
        }
      }
      const usage = await db.listLlmUsage(500);
      const totalCostInr = usage.reduce((sum, u) => sum + u.cost_inr, 0);
      const totalInputTokens = usage.reduce((sum, u) => sum + u.input_tokens, 0);
      const totalOutputTokens = usage.reduce((sum, u) => sum + u.output_tokens, 0);
      const convs = await db.listConversations({ limit: 500 });
      const liveRescued = convs.filter(
        (c) =>
          c.state === 'RESOLVED' &&
          (c.resolved_action === 'reattempt' ||
            c.resolved_action === 'address_update' ||
            c.resolved_action === 'prepaid')
      ).length;

      res.json({
        eval: evalData,
        live_llm: {
          calls: usage.length,
          input_tokens: totalInputTokens,
          output_tokens: totalOutputTokens,
          total_cost_inr: Number(totalCostInr.toFixed(4)),
          avg_cost_per_call_inr: usage.length > 0 ? Number((totalCostInr / usage.length).toFixed(4)) : 0,
          live_conversations: convs.length,
          live_rescued: liveRescued,
        },
        pricing_assumptions: brandsConfig.pricingAssumptions,
      });
    },
  };
}
