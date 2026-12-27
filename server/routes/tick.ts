import { timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import type { AgentService } from '../agent/service.js';
import type { DbStore } from '../db/types.js';
import { hashApiKey } from '../safety/crypto.js';
import { safeLog } from '../safety/mask.js';
import type { TmsClient } from '../tms/client.js';

export interface TickResult {
  started: number;
  skipped: number;
  reminders_processed: number;
  pages_scanned: number;
  next_page: number | null;
  note?: string;
}

let activeTickPromise: Promise<TickResult> | null = null;

export async function runIngestionTick(
  db: DbStore,
  tms: TmsClient,
  agent: AgentService,
  maxNewPerTick = 10
): Promise<TickResult> {
  if (activeTickPromise) {
    return activeTickPromise;
  }

  activeTickPromise = (async (): Promise<TickResult> => {
    const apiKey = process.env.TMS_API_KEY?.trim();
    const remindersProcessed = await agent.sendDueReminders(20);

    if (!apiKey) {
      return {
        started: 0,
        skipped: 0,
        reminders_processed: remindersProcessed,
        pages_scanned: 0,
        next_page: null,
        note: 'TMS_API_KEY is not configured; skipped open-NDR polling.',
      };
    }

    const keyHash = hashApiKey(apiKey);
    const cursor = (await db.getCursor('ndr_poll')) ?? { page: 1 };
    let currentPage = typeof cursor.page === 'number' && cursor.page >= 1 ? cursor.page : 1;

    let started = 0;
    let skipped = 0;
    let pagesScanned = 0;
    let nextPage: number | null = currentPage;
    const visitedPages = new Set<number>();

    // Bounded batch per tick so we respect 25/min token bucket and Cloud Run request timeouts
    while (pagesScanned < 2 && started < maxNewPerTick) {
      if (visitedPages.has(currentPage)) break;
      visitedPages.add(currentPage);

      const resp = await tms.listNdrs(apiKey, { status: 'open', page: currentPage, perPage: 20 });
      pagesScanned++;
      let completedPage = true;

      for (const ndr of resp.data) {
        if (started >= maxNewPerTick) {
          completedPage = false;
          break;
        }
        try {
          const existing = await db.findConversationByAwb(ndr.awb, keyHash);
          if (existing) {
            skipped++;
            continue;
          }
          await agent.startConversation({ awb: ndr.awb, tmsApiKey: apiKey, ndrOverride: ndr });
          started++;
        } catch (err) {
          skipped++;
          safeLog('warn', 'ingestion_item_skipped', {
            awb: ndr.awb,
            error: err instanceof Error ? err.message : 'unknown',
          });
        }
      }

      if (!completedPage) {
        // Re-scan currentPage next tick so skipped remainder is not lost (existing AWBs are deduped)
        nextPage = currentPage;
        break;
      }

      nextPage = resp.next_page ?? 1;
      if (resp.next_page === null) break;
      currentPage = resp.next_page;
    }

    await db.setCursor('ndr_poll', { page: nextPage ?? 1, updated_at: new Date().toISOString() });
    safeLog('info', 'ingestion_tick_complete', { started, skipped, remindersProcessed, pagesScanned, nextPage });

    return {
      started,
      skipped,
      reminders_processed: remindersProcessed,
      pages_scanned: pagesScanned,
      next_page: nextPage,
    };
  })();

  try {
    return await activeTickPromise;
  } finally {
    activeTickPromise = null;
  }
}

function checkAdminSecret(req: Request): boolean {
  const expected = process.env.ADMIN_SECRET?.trim();
  if (!expected) return false;
  const raw = req.header('x-admin-secret') || '';
  const a = Buffer.from(raw.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createTickHandlers(db: DbStore, tms: TmsClient, agent: AgentService) {
  return {
    adminTick: async (req: Request, res: Response): Promise<void> => {
      if (!process.env.ADMIN_SECRET?.trim()) {
        res.status(503).json({ error: 'ADMIN_SECRET is not configured.' });
        return;
      }
      if (!checkAdminSecret(req)) {
        res.status(401).json({ error: 'Unauthorized.' });
        return;
      }
      try {
        const result = await runIngestionTick(db, tms, agent);
        res.status(200).json(result);
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Tick failed.' });
      }
    },

    // Console invokes the same ingestion logic without exposing ADMIN_SECRET to the browser
    consoleTick: async (_req: Request, res: Response): Promise<void> => {
      try {
        const result = await runIngestionTick(db, tms, agent);
        res.status(200).json(result);
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Tick failed.' });
      }
    },
  };
}
