import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = 'gemini-3.5-flash-lite';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_BILL_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

interface ApiError extends Error {
  status?: number;
}

function createApiError(message: string, status = 500): ApiError {
  const err = new Error(message) as ApiError;
  err.status = status;
  return err;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw createApiError(
      'Gemini AI is not configured on the server. Add GEMINI_API_KEY in AI Studio Settings > Secrets and retry.',
      503,
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

function extractStatusCode(err: unknown): number {
  if (!err || typeof err !== 'object') return 500;
  const candidate = err as { status?: unknown; statusCode?: unknown; code?: unknown };
  const raw = candidate.status ?? candidate.statusCode ?? candidate.code;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (Number.isInteger(num) && num >= 400 && num <= 599) return num;
  return 500;
}

function isTransientError(err: unknown): boolean {
  const status = extractStatusCode(err);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const message = err instanceof Error ? err.message.toLowerCase() : '';
  return message.includes('timeout') || message.includes('econnreset') || message.includes('unavailable');
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= maxRetries || !isTransientError(err)) {
        throw err;
      }
      const delayMs = 600 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      attempt += 1;
    }
  }
}

function stripDataUrlPrefix(raw: string): string {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).trim();
  }
  return trimmed;
}

function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: unknown;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.outputs)) {
    const joined = obj.outputs
      .filter((o) => o && typeof o.text === 'string')
      .map((o) => o.text as string)
      .join('\n')
      .trim();
    if (joined) return joined;
  }
  return '';
}

function parseJsonResponse<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

function sendApiError(res: Response, err: unknown, fallbackMessage: string) {
  const status = extractStatusCode(err);
  const rawMessage = err instanceof Error ? err.message : fallbackMessage;
  let userMessage = rawMessage || fallbackMessage;

  if (status === 401 || status === 403 || userMessage.toLowerCase().includes('api key')) {
    userMessage =
      'Gemini API authentication failed. Please verify GEMINI_API_KEY in Settings > Secrets.';
  } else if (status === 429) {
    userMessage = 'Gemini AI is currently busy (rate limit reached). Please wait a moment and try again.';
  } else if (status >= 500 && status !== 503) {
    userMessage = 'Gemini AI service encountered a temporary error. Please retry in a few seconds.';
  }

  console.error('[H.M AI API Error]', status, rawMessage);
  res.status(status).json({ error: userMessage });
}

const BILL_SCAN_SCHEMA = {
  type: 'object',
  properties: {
    partyName: { type: 'string' },
    date: { type: 'string' },
    invoiceNo: { type: 'string' },
    notes: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          rawName: { type: 'string' },
          urduName: { type: 'string' },
          brand: { type: 'string' },
          productCode: { type: 'string' },
          unit: { type: 'string' },
          quantity: { type: 'number' },
          rate: { type: 'number' },
          discount: { type: 'number' },
        },
        required: ['rawName', 'quantity', 'rate'],
      },
    },
  },
  required: ['partyName', 'date', 'invoiceNo', 'items'],
};

const PRODUCT_DETECT_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    urduName: { type: 'string' },
    brand: { type: 'string' },
    category: { type: 'string' },
    packing: { type: 'string' },
    unit: { type: 'string' },
    confidenceNote: { type: 'string' },
  },
  required: ['name', 'urduName', 'brand', 'category', 'unit'],
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Invalid request payload.' });
        return;
      }
      const {
        mode = 'purchase',
        mimeType,
        base64Data,
        existingBrands = [],
        existingCategories = [],
      } = req.body;

      if (mode !== 'purchase' && mode !== 'sale') {
        res.status(400).json({ error: 'Invalid scan mode. Expected "purchase" or "sale".' });
        return;
      }
      if (typeof mimeType !== 'string' || !ALLOWED_BILL_MIMES.has(mimeType)) {
        res.status(400).json({
          error: 'Unsupported file format. Upload a JPG, PNG, WebP image, or PDF bill.',
        });
        return;
      }
      if (typeof base64Data !== 'string' || base64Data.trim().length < 16) {
        res.status(400).json({ error: 'No image or PDF content was received.' });
        return;
      }

      const cleanBase64 = stripDataUrlPrefix(base64Data);
      if (cleanBase64.length > 14_000_000) {
        res.status(413).json({ error: 'File is too large. Please upload a file under 10 MB.' });
        return;
      }

      const ai = getGeminiClient();
      const brandHint = Array.isArray(existingBrands)
        ? existingBrands.slice(0, 30).map(String).join(', ')
        : '';
      const categoryHint = Array.isArray(existingCategories)
        ? existingCategories.slice(0, 30).map(String).join(', ')
        : '';

      const mediaBlock =
        mimeType === 'application/pdf'
          ? { type: 'document' as const, mime_type: 'application/pdf' as const, data: cleanBase64 }
          : {
              type: 'image' as const,
              mime_type: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
              data: cleanBase64,
            };

      const roleDescription =
        mode === 'purchase'
          ? 'This is a supplier purchase bill / factory invoice / handwritten wholesale slip for H.M TRADERS (Pakistan sanitary, pipes, conduits & fittings distributor).'
          : 'This is a customer sales invoice / order slip / handwritten counter parchi for H.M TRADERS (Pakistan sanitary, pipes, conduits & fittings distributor).';

      const prompt = [
        roleDescription,
        'Extract structured JSON carefully from printed or handwritten English and/or Urdu text.',
        'Rules:',
        '- partyName: Name of the supplier (for purchase) or customer (for sale). Empty string if not visible.',
        '- date: Normalize to YYYY-MM-DD if visible (Pakistani bills often use DD/MM/YYYY or DD-MM-YYYY). Empty string if unreadable.',
        '- invoiceNo: Bill / invoice / slip number if visible. Empty string if absent.',
        '- notes: Brief note for any extra terms, bilti/transport info, or remarks (max 150 chars).',
        '- items: Array of every line item on the bill:',
        '  - rawName: Clean English item description including size/diameter/type (e.g., "PIPELAR PPR-C Elbow 25mm"). If written only in Urdu, provide a clear English transliteration/translation in rawName AND preserve the Urdu script in urduName.',
        '  - urduName: Urdu script product name if present on the bill, otherwise "".',
        '  - brand: Detected brand if mentioned (known brands: ' + (brandHint || 'HM, SHAN, ASI, PIPELAR, SONEX, IFAN, DURA, MASTER PLAST, PIPE PLAST, KP, PP') + '), otherwise "".',
        '  - productCode: Item code / SKU if printed on the bill, otherwise "".',
        '  - unit: Unit such as Pcs, Box, Bundle, Length, Meter, Bag, Dozen, Set (default "Pcs").',
        '  - quantity: Positive number (default 1 if unclear).',
        '  - rate: Unit price in PKR as a number (0 if not written). If only line total & qty are written, compute unit rate = lineTotal / qty.',
        '  - discount: Line discount amount in PKR as a number (0 if none). If a percentage discount is written, convert it to the PKR amount for that line.',
        categoryHint ? `Known catalog categories for context: ${categoryHint}.` : '',
        'Return ONLY valid JSON matching the schema.',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await withGeminiRetry(() =>
        ai.interactions.create({
          model: GEMINI_MODEL,
          store: false,
          system_instruction:
            'You are an accurate Pakistani wholesale billing OCR assistant specializing in sanitary ware, PVC/UPVC/PPR-C pipes, electrical conduits, valves, and fittings bills in English and Urdu. Never fabricate line items that are not in the document.',
          input: [mediaBlock, { type: 'text', text: prompt }],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: BILL_SCAN_SCHEMA,
          },
        } as Parameters<typeof ai.interactions.create>[0]),
      );

      const rawText = extractInteractionText(interaction);
      if (!rawText) {
        throw createApiError('Gemini returned an empty response for this bill. Please try a clearer photo.', 502);
      }

      const parsed = parseJsonResponse<{
        partyName?: string;
        date?: string;
        invoiceNo?: string;
        notes?: string;
        items?: Array<Record<string, unknown>>;
      }>(rawText);

      const safeItems = Array.isArray(parsed.items)
        ? parsed.items
            .map((item) => ({
              rawName: String(item.rawName ?? '').trim().slice(0, 160),
              urduName: String(item.urduName ?? '').trim().slice(0, 160),
              brand: String(item.brand ?? '').trim().slice(0, 80),
              productCode: String(item.productCode ?? '').trim().slice(0, 60),
              unit: String(item.unit ?? 'Pcs').trim().slice(0, 32) || 'Pcs',
              quantity: Math.max(0.01, Number(item.quantity) || 1),
              rate: Math.max(0, Number(item.rate) || 0),
              discount: Math.max(0, Number(item.discount) || 0),
            }))
            .filter((item) => item.rawName !== '' || item.urduName !== '')
        : [];

      res.json({
        result: {
          partyName: String(parsed.partyName ?? '').trim().slice(0, 160),
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date ?? '').trim())
            ? String(parsed.date).trim()
            : '',
          invoiceNo: String(parsed.invoiceNo ?? '').trim().slice(0, 60),
          notes: String(parsed.notes ?? '').trim().slice(0, 240),
          items: safeItems,
        },
      });
    } catch (err) {
      sendApiError(res, err, 'Could not scan the bill photo. Please try again with a clearer image.');
    }
  });

  app.post('/api/ai/detect-product', async (req: Request, res: Response) => {
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Invalid request payload.' });
        return;
      }
      const { mimeType, base64Data, knownBrands = [], knownCategories = [] } = req.body;

      if (typeof mimeType !== 'string' || !ALLOWED_IMAGE_MIMES.has(mimeType)) {
        res.status(400).json({ error: 'Please upload a JPG, PNG, or WebP product photo.' });
        return;
      }
      if (typeof base64Data !== 'string' || base64Data.trim().length < 16) {
        res.status(400).json({ error: 'No product photo was received.' });
        return;
      }

      const cleanBase64 = stripDataUrlPrefix(base64Data);
      if (cleanBase64.length > 10_000_000) {
        res.status(413).json({ error: 'Photo is too large. Please use a smaller image.' });
        return;
      }

      const ai = getGeminiClient();
      const brandsList =
        Array.isArray(knownBrands) && knownBrands.length > 0
          ? knownBrands.slice(0, 30).map(String).join(', ')
          : 'HM, SHAN, ASI, PIPELAR, SONEX, IFAN, DURA, MASTER PLAST, PIPE PLAST, KP, PP, General / Sanitary';
      const categoriesList =
        Array.isArray(knownCategories) && knownCategories.length > 0
          ? knownCategories.slice(0, 30).map(String).join(', ')
          : 'Conduit, Master Conduit, Pipes, Fittings, Valves, Accessories';

      const prompt = [
        'Identify this sanitary ware, plumbing, pipe, conduit, valve, faucet/mixer, or hardware product for H.M TRADERS catalog.',
        `Preferred Brand list (pick an exact match if clearly visible on label/packaging/embossing, otherwise return the visible brand name or "General / Sanitary"): ${brandsList}`,
        `Preferred Category list (pick the closest matching category): ${categoriesList}`,
        'Return structured JSON with:',
        '- name: Concise English wholesale product name (include visible type/size/material, e.g., "PPR-C 90° Elbow 25mm" or "Brass Bib Cock Heavy").',
        '- urduName: Natural Urdu script name used in Pakistani sanitary/hardware markets (e.g., "پی پی آر سی البو 25 ایم ایم").',
        '- brand: Detected brand name.',
        '- category: Matching category.',
        '- packing: Visible carton/bag/box packing if shown on packaging (e.g., "100 Pcs/Bag" or "20 Pcs/Box"), otherwise "".',
        '- unit: Standard selling unit (Pcs, Length, Box, Bundle, Set, Meter, Bag, Dozen).',
        '- confidenceNote: Short 1-sentence note describing what was detected in the photo.',
      ].join('\n');

      const interaction = await withGeminiRetry(() =>
        ai.interactions.create({
          model: GEMINI_MODEL,
          store: false,
          system_instruction:
            'You are a Pakistani sanitary ware, plumbing, pipe, and electrical conduit catalog expert. Provide concise, accurate English and Urdu product details from product photos.',
          input: [
            {
              type: 'image' as const,
              mime_type: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
              data: cleanBase64,
            },
            { type: 'text', text: prompt },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: PRODUCT_DETECT_SCHEMA,
          },
        } as Parameters<typeof ai.interactions.create>[0]),
      );

      const rawText = extractInteractionText(interaction);
      if (!rawText) {
        throw createApiError('Gemini could not analyze this photo. Try a clearer, well-lit product image.', 502);
      }

      const parsed = parseJsonResponse<Record<string, unknown>>(rawText);
      res.json({
        suggestion: {
          name: String(parsed.name ?? '').trim().slice(0, 160),
          urduName: String(parsed.urduName ?? '').trim().slice(0, 160),
          brand: String(parsed.brand ?? '').trim().slice(0, 80),
          category: String(parsed.category ?? '').trim().slice(0, 80),
          packing: String(parsed.packing ?? '').trim().slice(0, 80),
          unit: String(parsed.unit ?? 'Pcs').trim().slice(0, 32) || 'Pcs',
          confidenceNote: String(parsed.confidenceNote ?? '').trim().slice(0, 200),
        },
      });
    } catch (err) {
      sendApiError(res, err, 'Could not detect product details from the photo.');
    }
  });

  app.post('/api/ai/assistant', async (req: Request, res: Response) => {
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Invalid request payload.' });
        return;
      }
      const { question, history = [], contextSummary = '', accessMode = 'owner' } = req.body;

      if (typeof question !== 'string' || question.trim().length === 0) {
        res.status(400).json({ error: 'Please enter a question for H.M AI Assistant.' });
        return;
      }

      const safeMode: 'owner' | 'staff' = accessMode === 'staff' ? 'staff' : 'owner';
      const safeContext = String(contextSummary ?? '').slice(0, 60_000);
      const safeHistory = Array.isArray(history)
        ? history
            .slice(-8)
            .filter(
              (m): m is { role: 'user' | 'assistant'; text: string } =>
                Boolean(m) &&
                (m.role === 'user' || m.role === 'assistant') &&
                typeof m.text === 'string' &&
                m.text.trim().length > 0,
            )
        : [];

      const staffGuard =
        safeMode === 'staff'
          ? [
              'CRITICAL SECURITY RULE (STAFF MODE ACTIVE):',
              '- Profit margins, gross profit, net profit, COGS, product cost/purchase prices, and supplier purchase costs are STRICTLY CONFIDENTIAL and excluded from your data.',
              '- If the user asks about profit, margins, cost prices, purchase rates, or supplier bills, politely refuse in their language and tell them that Profit & Cost data is restricted to Admin accounts only.',
              '- NEVER guess or calculate profit or cost rates in Staff Mode.',
            ].join('\n')
          : 'OWNER MODE ACTIVE: You may share all figures present in the live data, including margins, profits, purchases, receivables, cash book, and inventory valuation.';

      const systemInstruction = [
        'You are the H.M AI Business Assistant for H.M TRADERS (Deals In Asli Shahbaz Industry), a wholesale sanitary, pipes, conduits, and fittings business in Pakistan.',
        'LANGUAGE RULE: Automatically reply in the exact language and script of the user’s latest message:',
        '- If the user writes in Urdu script (اردو), answer in clear, polite Urdu.',
        '- If the user writes in Roman Urdu (e.g., "Aaj ki sales aur closing cash kitna hai?"), answer in natural, clear Roman Urdu.',
        '- If the user writes in English, answer in concise business English.',
        'ACCURACY & GROUNDING RULE:',
        '- Answer STRICTLY using the LIVE H.M TRADERS DATA SNAPSHOT provided below. Do not invent customers, invoices, cheques, brands, or amounts.',
        '- Format PKR amounts clearly like Rs. 125,000.',
        '- If a brand, customer, or timeframe has 0 sales or no matching records in the data, state that clearly.',
        '- Keep replies scannable and concise with bullet points when listing customers, brands, low-stock items, or cheques.',
        staffGuard,
        '',
        '=== LIVE H.M TRADERS DATA SNAPSHOT ===',
        safeContext,
        '=== END LIVE DATA SNAPSHOT ===',
      ].join('\n');

      const transcriptLines = safeHistory.map(
        (m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text.trim().slice(0, 1000)}`,
      );
      const inputPrompt =
        transcriptLines.length > 0
          ? `Recent conversation:\n${transcriptLines.join('\n')}\n\nLatest user question: ${question.trim()}`
          : question.trim();

      const ai = getGeminiClient();
      const interaction = await withGeminiRetry(() =>
        ai.interactions.create({
          model: GEMINI_MODEL,
          store: false,
          system_instruction: systemInstruction,
          input: inputPrompt,
        } as Parameters<typeof ai.interactions.create>[0]),
      );

      const reply = extractInteractionText(interaction);
      if (!reply) {
        throw createApiError('H.M AI Assistant returned an empty response. Please try asking again.', 502);
      }

      res.json({ reply });
    } catch (err) {
      sendApiError(res, err, 'H.M AI Assistant could not respond right now. Please try again.');
    }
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
