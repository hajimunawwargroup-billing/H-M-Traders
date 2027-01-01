import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectProductWithAi, scanBillWithAi } from './server/aiHandlers';
import { generateAssistantReply } from './server/assistant';
import { handleAdminAgentHttpRequest } from './server/adminAgent.js';
import { handleScanOrderSlipHttpRequest } from './server/orderSlipScanner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = 'gemini-3.5-flash-lite';

interface ApiError extends Error {
  status?: number;
}

function extractStatusCode(err: unknown): number {
  if (!err || typeof err !== 'object') return 500;
  const candidate = err as { status?: unknown; statusCode?: unknown; code?: unknown };
  const raw = candidate.status ?? candidate.statusCode ?? candidate.code;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (Number.isInteger(num) && num >= 400 && num <= 599) return num;
  return 500;
}

function sendApiError(res: Response, err: unknown, fallbackMessage: string) {
  const status = extractStatusCode(err);
  const rawMessage = err instanceof Error ? err.message : fallbackMessage;
  let userMessage = rawMessage || fallbackMessage;

  if (status === 401 || status === 403 || userMessage.toLowerCase().includes('api key')) {
    userMessage = 'Gemini API authentication failed. Please verify GEMINI_API_KEY in your hosting settings.';
  } else if (status === 429) {
    userMessage = 'Gemini AI is currently busy (rate limit reached). Please wait a moment and try again.';
  } else if (status >= 500 && status !== 503) {
    userMessage = 'Gemini AI service encountered a temporary error. Please retry in a few seconds.';
  }

  console.error('[H.M AI API Error]', status, rawMessage);
  res.status(status).json({ error: userMessage });
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  // Trust single reverse proxy hop (Cloud Run / hosted proxy) so rate limiting uses real client IPs
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Baseline security headers (omit X-Frame-Options so iframe preview embeds cleanly)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Generous rate limiters to satisfy security best practices without interrupting daily shop traffic
  const apiRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many API requests. Please wait a moment and try again.' },
  });

  const spaRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: 'Too many requests. Please refresh in a moment.',
  });

  app.use(express.json({ limit: '16mb' }));
  app.use('/api', apiRateLimiter);

  app.get('/api/health', (_req: Request, res: Response) => {
    const key = process.env.GEMINI_API_KEY?.trim();
    res.json({
      ok: true,
      aiConfigured: Boolean(key && key !== 'MY_GEMINI_API_KEY'),
      model: GEMINI_MODEL,
    });
  });

  app.post('/api/ai/scan-bill', async (req: Request, res: Response) => {
    try {
      res.json(await scanBillWithAi(req.body));
    } catch (err) {
      sendApiError(res, err, 'Could not scan the bill photo. Please try again with a clearer image.');
    }
  });

  app.post('/api/ai/detect-product', async (req: Request, res: Response) => {
    try {
      res.json(await detectProductWithAi(req.body));
    } catch (err) {
      sendApiError(res, err, 'Could not detect product details from the photo.');
    }
  });

  app.post('/api/ai/assistant', async (req: Request, res: Response) => {
    try {
      const reply = await generateAssistantReply(req.body);
      res.json({ reply });
    } catch (err) {
      sendApiError(res, err, 'H.M AI Assistant could not respond right now. Please try again.');
    }
  });

  app.post('/api/admin-agent', async (req: Request, res: Response) => {
    await handleAdminAgentHttpRequest(req, res);
  });

  app.post('/api/scan-order-slip', async (req: Request, res: Response) => {
    await handleScanOrderSlipHttpRequest(req, res);
  });

  const isProduction = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: !disableHmr,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.resolve(distDir, 'index.html');
    if (!indexHtmlPath.startsWith(distDir + path.sep)) {
      throw new Error('Resolved SPA entry path escapes dist directory.');
    }
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      }),
    );
    app.get(/^(?!\/api\/).*/, spaRateLimiter, (_req: Request, res: Response) => {
      res.sendFile(indexHtmlPath);
    });
  }

  // Global error handler for malformed JSON / oversized payloads (prevents stack trace leaks)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const candidate = err as { status?: number; type?: string; message?: string } | null;
    if (candidate?.type === 'entity.too.large' || candidate?.status === 413) {
      res.status(413).json({ error: 'Request payload is too large. Please upload a smaller file.' });
      return;
    }
    if (err instanceof SyntaxError && candidate?.status === 400) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    console.error('[H.M Server Error]', req.method, req.path, candidate?.message || 'Unexpected error');
    if (req.path.startsWith('/api/')) {
      res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
      return;
    }
    res.status(500).send('Internal Server Error');
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`H.M TRADERS server listening on http://0.0.0.0:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason);
  console.error('[H.M Server UnhandledRejection]', msg);
});

startServer().catch((err) => {
  console.error('Failed to start H.M TRADERS server:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
