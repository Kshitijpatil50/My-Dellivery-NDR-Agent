import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AgentService } from '../agent/service.js';
import { TmsClient, TmsError } from '../tms/client.js';
import { safeLog } from '../safety/mask.js';

const StartConvBodySchema = z.object({
  awb: z.string().trim().min(1).max(64),
  tms_api_key: z.string().trim().min(1).max(256),
});

const SendMsgBodySchema = z.object({
  text: z.string().min(1).max(2000),
});

function evalHooksEnabled(): boolean {
  return process.env.EVAL_HOOKS_ENABLED === 'true';
}

export function createEvalHandlers(agent: AgentService, tms: TmsClient) {
  return {
    startConversation: async (req: Request, res: Response): Promise<void> => {
      if (!evalHooksEnabled()) {
        res.status(404).json({ error: 'Eval hooks are disabled.' });
        return;
      }
      const parsed = StartConvBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid request body; expected { awb, tms_api_key }.' });
        return;
      }
      try {
        // Strictly use the per-request tms_api_key; never fall back to server TMS_API_KEY
        const { conversation, messages } = await agent.startConversation({
          awb: parsed.data.awb,
          tmsApiKey: parsed.data.tms_api_key,
        });
        res.status(200).json({
          conversation_id: conversation.id,
          messages,
        });
      } catch (err) {
        const status = err instanceof TmsError && err.status >= 400 && err.status < 500 ? err.status : 502;
        safeLog('error', 'eval_start_failed', { awb: parsed.data.awb, error: err instanceof Error ? err.message : 'unknown' });
        res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to start conversation.' });
      }
    },

    sendMessage: async (req: Request, res: Response): Promise<void> => {
      if (!evalHooksEnabled()) {
        res.status(404).json({ error: 'Eval hooks are disabled.' });
        return;
      }
      const convId = String(req.params.id || '').trim();
      if (!convId || convId.length > 128) {
        res.status(400).json({ error: 'Invalid conversation id.' });
        return;
      }
      const parsed = SendMsgBodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid request body; expected { text }.' });
        return;
      }
      try {
        const { messages } = await agent.processCustomerMessage(convId, parsed.data.text);
        res.status(200).json({ messages });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to process message.';
        const status = msg.includes('not found') ? 404 : msg.includes('busy') ? 409 : 500;
        safeLog('error', 'eval_message_failed', { conversation_id: convId, error: msg });
        res.status(status).json({ error: msg });
      }
    },

    selftest: async (_req: Request, res: Response): Promise<void> => {
      if (!evalHooksEnabled()) {
        res.status(404).json({ error: 'Eval hooks are disabled.' });
        return;
      }
      const baseUrl = (process.env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net').replace(/\/+$/, '');
      const checks: Array<{ reason: string; awb: string; pass: boolean; detail: string }> = [];
      try {
        let key = process.env.TMS_API_KEY?.trim() || '';
        if (!key) {
          const tenantRes = await fetch(`${baseUrl}/v1/sandbox/tenants`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: `selftest-${Date.now()}` }),
            signal: AbortSignal.timeout(10_000),
          });
          if (!tenantRes.ok) {
            res.status(502).json({ ok: false, error: `Sandbox tenant creation returned HTTP ${tenantRes.status}.` });
            return;
          }
          const tenantJson = (await tenantRes.json()) as { api_key?: string };
          key = tenantJson.api_key || '';
        }
        if (!key) {
          res.status(502).json({ ok: false, error: 'Could not obtain sandbox key for selftest.' });
          return;
        }

        // Compute next valid IST weekday (tomorrow or Monday if Sunday)
        const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
        ist.setUTCDate(ist.getUTCDate() + 1);
        if (ist.getUTCDay() === 0) ist.setUTCDate(ist.getUTCDate() + 1);
        const targetDate = ist.toISOString().slice(0, 10);

        const scenarios: Array<{
          reason: 'CUSTOMER_NOT_REACHABLE' | 'FUTURE_DELIVERY_REQUESTED' | 'ADDRESS_ISSUE' | 'COD_NOT_READY' | 'CUSTOMER_REFUSED';
          turns: string[];
          expectedStatus?: string;
          expectedPayment?: string;
          expectedPin?: string;
        }> = [
          { reason: 'CUSTOMER_NOT_REACHABLE', turns: [`Please deliver on ${targetDate} morning`, 'Yes'], expectedStatus: 'REATTEMPT_SCHEDULED' },
          { reason: 'FUTURE_DELIVERY_REQUESTED', turns: [`Deliver on ${targetDate} evening`, 'Yes'], expectedStatus: 'REATTEMPT_SCHEDULED' },
          { reason: 'ADDRESS_ISSUE', turns: ['The address is wrong. It is Flat 12, Green Park, near SBI ATM, pincode 560038', 'Yes'], expectedPin: '560038' },
          { reason: 'COD_NOT_READY', turns: ['Send me a UPI link, I will pay online', 'Yes'], expectedPayment: 'PREPAID_PENDING' },
          { reason: 'CUSTOMER_REFUSED', turns: ['I never ordered this. Cancel it.', 'Yes'], expectedStatus: 'RTO_CONFIRMED' },
        ];

        for (const sc of scenarios) {
          const ndr = await tms.createSandboxNdr(key, {
            reason_code: sc.reason,
            language: 'en',
            customer_name: `Selftest ${sc.reason}`,
          });
          const { conversation } = await agent.startConversation({ awb: ndr.awb, tmsApiKey: key });
          for (const turn of sc.turns) {
            await agent.processCustomerMessage(conversation.id, turn);
          }
          const shipment = await tms.getShipment(key, ndr.awb);
          const ok =
            (!sc.expectedStatus || shipment.status === sc.expectedStatus) &&
            (!sc.expectedPayment || shipment.payment_mode === sc.expectedPayment) &&
            (!sc.expectedPin || shipment.address.pincode === sc.expectedPin);
          checks.push({
            reason: sc.reason,
            awb: ndr.awb,
            pass: ok,
            detail: `status=${shipment.status}, payment=${shipment.payment_mode}, pin=${shipment.address.pincode}`,
          });
        }

        const allPass = checks.every((c) => c.pass);
        res.status(allPass ? 200 : 500).json({ ok: allPass, checks });
      } catch (err) {
        res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Selftest failed', checks });
      }
    },
  };
}
