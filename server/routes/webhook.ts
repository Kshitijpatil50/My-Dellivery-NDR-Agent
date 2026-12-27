import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AgentService } from '../agent/service.js';
import type { DbStore } from '../db/types.js';
import { sha256Hex } from '../safety/crypto.js';
import { safeLog } from '../safety/mask.js';
import type { TmsKeyManager } from '../tms/key-manager.js';
import { NdrEventSchema } from '../types.js';

const WebhookPayloadSchema = z.object({
  event: z.string().min(1).max(64).default('ndr.created'),
  id: z.string().optional(),
  data: NdrEventSchema.optional(),
  awb: z.string().optional(),
});

export function createWebhookHandler(db: DbStore, agent: AgentService, keyManager?: TmsKeyManager) {
  return async (req: Request, res: Response): Promise<void> => {
    const parsed = WebhookPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid webhook payload.' });
      return;
    }

    const awb = parsed.data.data?.awb || parsed.data.awb || '';
    if (parsed.data.event !== 'ndr.created' || !awb) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }

    const apiKey =
      process.env.TMS_API_KEY?.trim() ||
      (keyManager ? (await keyManager.resolveActiveKey()).apiKey : null);
    if (!apiKey) {
      res.status(200).json({ ok: true, deferred: true, reason: 'TMS_API_KEY not configured' });
      return;
    }

    const eventId =
      parsed.data.id ||
      sha256Hex(`${parsed.data.event}|${awb}|${parsed.data.data?.ndr_id || ''}`).slice(0, 32);

    const isNew = await db.createWebhookEventIfAbsent({
      id: eventId,
      event: parsed.data.event,
      awb,
      payload_summary: `${parsed.data.event} (${awb})`,
      processed: false,
      received_at: new Date().toISOString(),
    });

    if (!isNew) {
      res.status(200).json({ ok: true, deduplicated: true });
      return;
    }

    // Finish processing BEFORE responding (never rely on background work after 200 on Cloud Run)
    try {
      await agent.startConversation({
        awb,
        tmsApiKey: apiKey,
        ndrOverride: parsed.data.data,
      });
      await db.markWebhookProcessed(eventId);
    } catch (err) {
      // Leave processed=false so next polling tick picks it up
      safeLog('warn', 'webhook_deferred_to_tick', {
        event_id: eventId,
        awb,
        error: err instanceof Error ? err.message : 'unknown',
      });
    }

    res.status(200).json({ ok: true, deduplicated: false });
  };
}
