import { timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import type { AgentService } from '../agent/service.js';
import type { DbStore } from '../db/types.js';
import { hashApiKey } from '../safety/crypto.js';
import { safeLog } from '../safety/mask.js';
import type { TmsClient } from '../tms/client.js';
import type { TmsKeyManager } from '../tms/key-manager.js';

export const POLL_STATUS_CURSOR = 'ndr_poll_status';

export interface PollStatusRecord {
  last_poll_at: string;
  last_status: 'ok' | 'error' | 'unconfigured';
  last_started: number;
  last_skipped: number;
  last_duplicates_ignored: number;
  last_reminders_processed: number;
  last_pages_scanned: number;
  last_next_page: number | null;
  last_error: string | null;
}

export interface TickResult {
  started: number;
  skipped: number;
  duplicates_ignored: number;
  reminders_processed: number;
  pages_scanned: number;
  next_page: number | null;
  note?: string;
}

export interface RunTickOptions {
  maxNewPerTick?: number;
  perPage?: number;
  maxPagesPerTick?: number;
  keyManager?: TmsKeyManager;
  apiKey?: string;
}

let activeTickPromise: Promise<TickResult> | null = null;

export async function runIngestionTick(
  db: DbStore,
  tms: TmsClient,
  agent: AgentService,
  maxNewPerTickOrOpts: number | RunTickOptions = 10
): Promise<TickResult> {
  if (activeTickPromise) {
    return activeTickPromise;
  }

  const opts: RunTickOptions =
    typeof maxNewPerTickOrOpts === 'number'
      ? { maxNewPerTick: maxNewPerTickOrOpts }
      : maxNewPerTickOrOpts;
  const maxNewPerTick = opts.maxNewPerTick ?? 10;
  const perPage = opts.perPage ?? 50;
  const maxPagesPerTick = opts.maxPagesPerTick ?? 2;

  activeTickPromise = (async (): Promise<TickResult> => {
    const remindersProcessed = await agent.sendDueReminders(20);
    let apiKey: string | null = opts.apiKey?.trim() || process.env.TMS_API_KEY?.trim() || null;

    if (!apiKey && opts.keyManager) {
      const resolved = await opts.keyManager.resolveActiveKey();
      apiKey = resolved.apiKey;
    }

    const nowIso = new Date().toISOString();

    if (!apiKey) {
      const note = 'TMS API key is not configured; skipped open-NDR polling.';
      await db.setCursor(POLL_STATUS_CURSOR, {
        last_poll_at: nowIso,
        last_status: 'unconfigured',
        last_started: 0,
        last_skipped: 0,
        last_duplicates_ignored: 0,
        last_reminders_processed: remindersProcessed,
        last_pages_scanned: 0,
        last_next_page: null,
        last_error: null,
      });
      return {
        started: 0,
        skipped: 0,
        duplicates_ignored: 0,
        reminders_processed: remindersProcessed,
        pages_scanned: 0,
        next_page: null,
        note,
      };
    }

    try {
      const keyHash = hashApiKey(apiKey);
      const cursor = (await db.getCursor('ndr_poll')) ?? { page: 1 };
      let currentPage = typeof cursor.page === 'number' && cursor.page >= 1 ? cursor.page : 1;

      let started = 0;
      let skipped = 0;
      let duplicatesIgnored = 0;
      let pagesScanned = 0;
      let nextPage: number | null = currentPage;
      const visitedPages = new Set<number>();
      const seenAwbs = new Set<string>();
      const seenNdrIds = new Set<string>();

      // Bounded batch per tick so we respect the 30/min per-key limit (25/min token bucket) and request timeouts
      while (pagesScanned < maxPagesPerTick && started < maxNewPerTick) {
        if (visitedPages.has(currentPage)) break;
        visitedPages.add(currentPage);

        const resp = await tms.listNdrs(apiKey, { status: 'open', page: currentPage, perPage });
        pagesScanned++;
        let completedPage = true;

        for (const ndr of resp.data) {
          if (started >= maxNewPerTick) {
            completedPage = false;
            break;
          }
          if (seenAwbs.has(ndr.awb) || seenNdrIds.has(ndr.ndr_id)) {
            duplicatesIgnored++;
            skipped++;
            continue;
          }
          seenAwbs.add(ndr.awb);
          seenNdrIds.add(ndr.ndr_id);

          try {
            const existing = await db.findConversationByAwb(ndr.awb, keyHash);
            if (existing) {
              duplicatesIgnored++;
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

      const completedIso = new Date().toISOString();
      await db.setCursor('ndr_poll', { page: nextPage ?? 1, updated_at: completedIso });
      await db.setCursor(POLL_STATUS_CURSOR, {
        last_poll_at: completedIso,
        last_status: 'ok',
        last_started: started,
        last_skipped: skipped,
        last_duplicates_ignored: duplicatesIgnored,
        last_reminders_processed: remindersProcessed,
        last_pages_scanned: pagesScanned,
        last_next_page: nextPage,
        last_error: null,
      });
      safeLog('info', 'ingestion_tick_complete', {
        started,
        skipped,
        duplicatesIgnored,
        remindersProcessed,
        pagesScanned,
        nextPage,
      });

      return {
        started,
        skipped,
        duplicates_ignored: duplicatesIgnored,
        reminders_processed: remindersProcessed,
        pages_scanned: pagesScanned,
        next_page: nextPage,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Polling tick failed.';
      await db.setCursor(POLL_STATUS_CURSOR, {
        last_poll_at: new Date().toISOString(),
        last_status: 'error',
        last_started: 0,
        last_skipped: 0,
        last_duplicates_ignored: 0,
        last_reminders_processed: remindersProcessed,
        last_pages_scanned: 0,
        last_next_page: null,
        last_error: message,
      });
      throw err;
    }
  })();

  try {
    return await activeTickPromise;
  } finally {
    activeTickPromise = null;
  }
}

export async function getPollStatus(db: DbStore): Promise<PollStatusRecord | null> {
  const raw = await db.getCursor(POLL_STATUS_CURSOR);
  if (!raw) return null;
  return {
    last_poll_at: typeof raw.last_poll_at === 'string' ? raw.last_poll_at : '',
    last_status:
      raw.last_status === 'ok' || raw.last_status === 'error' || raw.last_status === 'unconfigured'
        ? raw.last_status
        : 'unconfigured',
    last_started: typeof raw.last_started === 'number' ? raw.last_started : 0,
    last_skipped: typeof raw.last_skipped === 'number' ? raw.last_skipped : 0,
    last_duplicates_ignored: typeof raw.last_duplicates_ignored === 'number' ? raw.last_duplicates_ignored : 0,
    last_reminders_processed: typeof raw.last_reminders_processed === 'number' ? raw.last_reminders_processed : 0,
    last_pages_scanned: typeof raw.last_pages_scanned === 'number' ? raw.last_pages_scanned : 0,
    last_next_page: typeof raw.last_next_page === 'number' ? raw.last_next_page : null,
    last_error: typeof raw.last_error === 'string' ? raw.last_error : null,
  };
}

export function startBackgroundPoller(params: {
  db: DbStore;
  tms: TmsClient;
  agent: AgentService;
  keyManager: TmsKeyManager;
  intervalMs: number;
  maxNewPerTick?: number;
}): { stop: () => void } {
  const { db, tms, agent, keyManager, intervalMs, maxNewPerTick = 5 } = params;
  const runOnce = () => {
    void runIngestionTick(db, tms, agent, { keyManager, maxNewPerTick, perPage: 50 }).catch((err) => {
      safeLog('warn', 'background_poll_error', {
        error: err instanceof Error ? err.message : 'unknown',
      });
    });
  };
  const timer = setInterval(runOnce, Math.max(15_000, intervalMs));
  timer.unref?.();
  return {
    stop: () => clearInterval(timer),
  };
}

function checkAdminSecret(req: Request): boolean {
  const expected = process.env.ADMIN_SECRET?.trim();
  if (!expected) return false;
  const raw = req.header('x-admin-secret') || '';
  const a = Buffer.from(raw.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createTickHandlers(
  db: DbStore,
  tms: TmsClient,
  agent: AgentService,
  keyManager?: TmsKeyManager
) {
  const invokeTick = async (): Promise<TickResult> => {
    if (keyManager) {
      await keyManager.getOrProvisionKey({ autoProvision: true });
    }
    return runIngestionTick(db, tms, agent, { keyManager, maxNewPerTick: 10, perPage: 50 });
  };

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
        const result = await invokeTick();
        res.status(200).json(result);
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Tick failed.' });
      }
    },

    // Console invokes the same ingestion logic without exposing ADMIN_SECRET to the browser
    consoleTick: async (_req: Request, res: Response): Promise<void> => {
      try {
        const result = await invokeTick();
        res.status(200).json(result);
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Tick failed.' });
      }
    },
  };
}
