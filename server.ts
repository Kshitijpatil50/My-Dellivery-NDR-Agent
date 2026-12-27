import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GeminiFallbackClient } from './server/agent/llm.js';
import { AgentService } from './server/agent/service.js';
import { getDbStore, getStorageMode } from './server/db/index.js';
import { createConsoleHandlers } from './server/routes/console.js';
import { createConsoleToolsHandlers } from './server/routes/console-tools.js';
import { createEvalHandlers } from './server/routes/eval.js';
import { handleAdminProbe } from './server/routes/probe.js';
import { createTickHandlers } from './server/routes/tick.js';
import { createWebhookHandler } from './server/routes/webhook.js';
import { TmsClient } from './server/tms/client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Require ENCRYPTION_KEY from env, deriving ephemeral process-local fallback only in non-production preview
if (!process.env.ENCRYPTION_KEY?.trim()) {
  if (isProduction) {
    throw new Error('ENCRYPTION_KEY must be set in production.');
  }
  const { randomBytes } = await import('node:crypto');
  process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
  console.warn('[boot] ENCRYPTION_KEY unset; generated ephemeral preview-only key (set in Secrets for persistence).');
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const db = getDbStore();
  const tms = new TmsClient({ db });
  const llm = new GeminiFallbackClient(db);
  const agent = new AgentService({ db, tms, llm });

  const evalHandlers = createEvalHandlers(agent, tms);
  const tickHandlers = createTickHandlers(db, tms, agent);
  const consoleHandlers = createConsoleHandlers(db, tms, agent);
  const consoleTools = createConsoleToolsHandlers(db);
  const webhookHandler = createWebhookHandler(db, agent);

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'dellivery-ndr-rescue',
      storage_mode: getStorageMode(),
      eval_hooks_enabled: process.env.EVAL_HOOKS_ENABLED === 'true',
      time: new Date().toISOString(),
    });
  });

  // Phase 0 probe & ingestion tick (admin secret required)
  app.get('/api/admin/probe', handleAdminProbe);
  app.post('/api/admin/tick', tickHandlers.adminTick);

  // Eval hooks (exact spec; gated by EVAL_HOOKS_ENABLED=true)
  app.post('/api/eval/conversations', evalHandlers.startConversation);
  app.post('/api/eval/conversations/:id/messages', evalHandlers.sendMessage);
  app.get('/api/selftest', evalHandlers.selftest);

  // Webhook (validates, dedupes, processes before returning 200)
  app.post('/api/webhooks/tms', webhookHandler);

  // Console & customer chat APIs (no admin secret exposed to browser)
  app.post('/api/console/tick', tickHandlers.consoleTick);
  app.get('/api/console/overview', consoleHandlers.overview);
  app.get('/api/console/eval-summary', consoleHandlers.evalSummary);
  app.get('/api/console/conversations', consoleHandlers.listConversations);
  app.get('/api/console/conversations/:id', consoleHandlers.getConversation);
  app.post('/api/console/conversations/:id/takeover', consoleHandlers.setTakeover);
  app.post('/api/console/conversations/:id/messages', consoleHandlers.sendHumanMessage);
  app.post('/api/console/conversations/:id/notes', consoleTools.addInternalNote);
  app.post('/api/console/chat/:id/messages', consoleHandlers.sendCustomerMessage);
  app.post('/api/console/sandbox/ndr', consoleHandlers.createSandboxNdr);
  app.post('/api/console/sandbox/seed-demo', consoleTools.seedDemoBatch);
  app.post('/api/console/safety-test', consoleTools.testSafetyAndParsers);

  // Unknown API routes return JSON 404 instead of SPA HTML
  app.all(/^\/api(?:\/|$)/, (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Clean JSON responses for malformed bodies and unexpected API errors
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    if (err instanceof SyntaxError && status === 400 && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: 'Unexpected server error.' });
      return;
    }
    next(err);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const rootDist = path.resolve(process.cwd(), 'dist');
    const siblingDist = path.resolve(__dirname, 'dist');
    const parentDist = path.resolve(__dirname, '../dist');
    const distDir = fs.existsSync(path.join(rootDist, 'index.html'))
      ? rootDist
      : fs.existsSync(path.join(siblingDist, 'index.html'))
        ? siblingDist
        : parentDist;
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dellivery NDR Rescue server listening on http://localhost:${PORT} (storage=${getStorageMode()})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
