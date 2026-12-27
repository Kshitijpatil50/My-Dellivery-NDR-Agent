import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import brandsConfig from '../../config/brands.json' with { type: 'json' };
import type { DbStore } from '../db/types.js';
import { safeLog, sanitizeForLlm } from '../safety/mask.js';

export const LlmParseResultSchema = z.object({
  language: z.enum(['en', 'hi', 'hinglish', 'ta']),
  intent: z.enum(['reattempt', 'address_update', 'prepaid', 'rto', 'off_topic', 'unknown']),
  relative_day: z.number().int().min(0).max(14).nullable(),
  weekday: z.string().nullable(),
  date: z.string().nullable(),
  slot: z.enum(['morning', 'afternoon', 'evening']).nullable(),
});
export type LlmParseResult = z.infer<typeof LlmParseResultSchema>;

export interface LlmFallbackClient {
  parse(conversationId: string, text: string): Promise<LlmParseResult | null>;
}

const JSON_SCHEMA = {
  type: 'object',
  properties: {
    language: { type: 'string', enum: ['en', 'hi', 'hinglish', 'ta'] },
    intent: { type: 'string', enum: ['reattempt', 'address_update', 'prepaid', 'rto', 'off_topic', 'unknown'] },
    relative_day: { type: ['integer', 'null'] },
    weekday: { type: ['string', 'null'] },
    date: { type: ['string', 'null'] },
    slot: { type: ['string', 'null'], enum: ['morning', 'afternoon', 'evening', null] },
  },
  required: ['language', 'intent', 'relative_day', 'weekday', 'date', 'slot'],
};

const SYSTEM_INSTRUCTION =
  'You are an intent and delivery-slot classifier for an Indian e-commerce courier NDR chat. ' +
  'Never write customer replies, never extract street addresses, and return strict JSON only matching the schema. ' +
  'relative_day: 0=today, 1=tomorrow/kal, 2=day after tomorrow/parso, null if unspecified. ' +
  'slot: morning/subah, afternoon/dopahar, evening/shaam, or null.';

function estimateCostInr(model: string, inputTokens: number, outputTokens: number): number {
  const pricing = brandsConfig.pricingAssumptions;
  const entry =
    (pricing.models as Record<string, { inputUsdPerMillion: number; outputUsdPerMillion: number }>)[model] ??
    pricing.models['gemini-helium'];
  const usd =
    (inputTokens / 1_000_000) * entry.inputUsdPerMillion +
    (outputTokens / 1_000_000) * entry.outputUsdPerMillion;
  return Number((usd * pricing.usdToInr).toFixed(6));
}

export class GeminiFallbackClient implements LlmFallbackClient {
  private readonly ai: GoogleGenAI | null;
  private readonly db: DbStore;
  private readonly primaryModel: string;
  private readonly fallbackModel: string;

  constructor(db: DbStore) {
    this.db = db;
    this.primaryModel = process.env.GEMINI_MODEL || 'gemini-helium';
    this.fallbackModel = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite';
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    this.ai = apiKey
      ? new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        })
      : null;
  }

  private async callModel(
    model: string,
    sanitized: string,
    conversationId: string,
    usedFallback: boolean
  ): Promise<LlmParseResult> {
    const start = Date.now();
    // Per @google/genai gemini-helium guidance, use thinking_level: "low" instead of deprecated temperature
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const interaction = await Promise.race([
      this.ai!.interactions.create({
        model,
        input: sanitized,
        system_instruction: SYSTEM_INSTRUCTION,
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: JSON_SCHEMA,
        },
      }),
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => reject(new Error(`Gemini ${model} timed out after 12s`)), 12_000);
      }),
    ]).finally(() => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    });
    const latencyMs = Date.now() - start;
    const raw = (interaction.output_text || '').trim();
    const parsed = LlmParseResultSchema.parse(JSON.parse(raw));

    // Estimate tokens conservatively if SDK usage object is omitted
    const usageAny = interaction as unknown as {
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const inputTokens = usageAny.usage?.input_tokens ?? Math.max(80, Math.ceil((SYSTEM_INSTRUCTION.length + sanitized.length) / 4));
    const outputTokens = usageAny.usage?.output_tokens ?? Math.max(20, Math.ceil(raw.length / 4));

    await this.db.addLlmUsage({
      id: `llm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      conversation_id: conversationId,
      model,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      cost_inr: estimateCostInr(model, inputTokens, outputTokens),
      latency_ms: latencyMs,
      used_fallback: usedFallback,
      created_at: new Date().toISOString(),
    });

    return parsed;
  }

  async parse(conversationId: string, text: string): Promise<LlmParseResult | null> {
    if (!this.ai) return null;

    // Strict privacy gate: NEVER send addresses, phone numbers, or pincodes to Gemini
    const sanitized = sanitizeForLlm(text);
    if (sanitized === null || !sanitized) {
      safeLog('info', 'llm_skipped_address_or_empty', { conversation_id: conversationId });
      return null;
    }

    try {
      return await this.callModel(this.primaryModel, sanitized, conversationId, false);
    } catch (err) {
      safeLog('warn', 'llm_primary_failed_trying_fallback', {
        conversation_id: conversationId,
        model: this.primaryModel,
        error: err instanceof Error ? err.message : 'unknown',
      });
      try {
        return await this.callModel(this.fallbackModel, sanitized, conversationId, true);
      } catch (err2) {
        safeLog('error', 'llm_fallback_failed', {
          conversation_id: conversationId,
          model: this.fallbackModel,
          error: err2 instanceof Error ? err2.message : 'unknown',
        });
        return null;
      }
    }
  }
}
