import { GoogleGenAI } from '@google/genai';
import { verifyFirebaseAdminRequest } from './adminAgent.js';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 3_200_000;

const ORDER_SLIP_SCHEMA = {
  type: 'object',
  properties: {
    partyName: { type: 'string' },
    phone: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          rawText: { type: 'string' },
          matchedQuery: { type: 'string' },
          qty: { type: 'number' },
          unit: { type: 'string' },
          rate: { type: 'number' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          ambiguityQuestion: { type: 'string' },
        },
        required: ['rawText', 'matchedQuery', 'qty', 'unit', 'rate', 'confidence'],
      },
    },
    overallQuestions: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['partyName', 'phone', 'items', 'overallQuestions'],
};

function createHttpError(message, status = 500) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function stripDataUrlPrefix(raw) {
  const trimmed = raw.trim();
  const commaIndex = trimmed.indexOf(',');
  return trimmed.startsWith('data:') && commaIndex !== -1
    ? trimmed.slice(commaIndex + 1).trim()
    : trimmed;
}

function extractInteractionText(interaction) {
  if (!interaction || typeof interaction !== 'object') return '';
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  if (Array.isArray(interaction.outputs)) {
    return interaction.outputs
      .filter((output) => output && typeof output.text === 'string')
      .map((output) => output.text)
      .join('\n')
      .trim();
  }
  return '';
}

function parseJsonResponse(rawText) {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function extractErrorStatus(err) {
  if (!err || typeof err !== 'object') return 500;
  const raw = Number(err.status ?? err.statusCode ?? err.code);
  return Number.isInteger(raw) && raw >= 400 && raw <= 599 ? raw : 500;
}

function isTransientError(err) {
  const status = extractErrorStatus(err);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return msg.includes('timeout') || msg.includes('econnreset') || msg.includes('unavailable');
}

async function withRetry(operation, maxRetries = 1) {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      if (attempt >= maxRetries || !isTransientError(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      attempt += 1;
    }
  }
}

function normalizeExtractionOutput(parsed) {
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const items = rawItems
    .map((item) => {
      const rawText = String(item?.rawText ?? '').trim().slice(0, 200);
      const matchedQuery = String(item?.matchedQuery ?? rawText).trim().slice(0, 180);
      const qtyNum = Number(item?.qty);
      const qty = Number.isFinite(qtyNum) && qtyNum > 0 ? Math.round(qtyNum * 100) / 100 : 0;
      const rateNum = Number(item?.rate);
      const rate = Number.isFinite(rateNum) && rateNum >= 0 ? Math.round(rateNum * 100) / 100 : 0;
      const rawConf = String(item?.confidence ?? 'low').trim().toLowerCase();
      const confidence =
        rawConf === 'high' || rawConf === 'medium' || rawConf === 'low' ? rawConf : 'low';
      const ambiguityQuestion = String(item?.ambiguityQuestion ?? '').trim().slice(0, 240);
      const unit = String(item?.unit ?? 'Pcs').trim().slice(0, 32) || 'Pcs';

      const out = {
        rawText: rawText || matchedQuery,
        matchedQuery: matchedQuery || rawText,
        qty,
        unit,
        rate,
        confidence,
      };
      if (ambiguityQuestion) out.ambiguityQuestion = ambiguityQuestion;
      return out;
    })
    .filter((i) => i.rawText.length > 0 || i.matchedQuery.length > 0);

  const overallQuestions = Array.isArray(parsed?.overallQuestions)
    ? parsed.overallQuestions
        .map((q) => String(q ?? '').trim().slice(0, 240))
        .filter((q) => q.length > 0)
        .slice(0, 10)
    : [];

  return {
    partyName: String(parsed?.partyName ?? '').trim().slice(0, 160),
    phone: String(parsed?.phone ?? '').trim().slice(0, 40),
    items,
    overallQuestions,
  };
}

export async function runScanOrderSlip(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError('Invalid request payload.', 400);
  }

  const rawImage =
    typeof body.imageDataUrl === 'string'
      ? body.imageDataUrl
      : typeof body.imageBase64 === 'string'
        ? body.imageBase64
        : '';

  let mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'image/jpeg';
  if (rawImage.startsWith('data:')) {
    const mimeMatch = rawImage.match(/^data:([^;]+);base64,/i);
    if (mimeMatch) mimeType = mimeMatch[1].toLowerCase();
  }

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    throw createHttpError('Unsupported image format. Upload JPEG, PNG, or WebP.', 400);
  }
  if (rawImage.trim().length < 16) {
    throw createHttpError('No order slip image data received.', 400);
  }

  const cleanBase64 = stripDataUrlPrefix(rawImage);
  if (cleanBase64.length > MAX_BASE64_LENGTH) {
    throw createHttpError('Order slip image is too large. Please compress below 2.4 MB.', 413);
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw createHttpError(
      'Order slip AI is not configured on the server. Add GEMINI_API_KEY and retry.',
      503,
    );
  }

  const partyHint = typeof body.partyHint === 'string' ? body.partyHint.trim().slice(0, 120) : '';
  const noteHint = typeof body.noteHint === 'string' ? body.noteHint.trim().slice(0, 200) : '';
  const knownBrands = Array.isArray(body.knownBrands)
    ? body.knownBrands.slice(0, 20).map(String).join(', ')
    : 'PIPELAR, SONEX, ASI, HM, SHAN, IFAN, DURA, MASTER PLAST, PIPE PLAST, KP, PP';

  const prompt = [
    'Read this handwritten Pakistani wholesale sanitary, pipes, conduits, and fittings ORDER SLIP carefully.',
    'Text may be in Urdu script, Roman Urdu, English, or mixed shorthand with Urdu numerals.',
    partyHint ? `Market staff party hint: "${partyHint}".` : '',
    noteHint ? `Market staff note: "${noteHint}".` : '',
    `Known catalog brands: ${knownBrands}.`,
    'Pakistani market shorthand hints for matchedQuery:',
    '- "پونی" / "poni" => 3/4" or 25mm',
    '- "آدھی" / "aadhi" => 1/2" or 20mm',
    '- "سوا" / "sawa" => 1-1/4" or 40mm',
    '- "ڈیرھ" / "derh" => 1-1/2" or 50mm',
    '- "الپو / البو" => Elbow, "ٹی" => Tee, "ساکٹ" => Socket, "وال" => Valve',
    'STRICT HUMAN-IN-THE-LOOP RULES:',
    '- NEVER guess silently when handwriting is unclear, brand is missing, pipe size is ambiguous, or quantity/rate is smudged.',
    '- Set confidence = "high" ONLY if item name, brand/size, and quantity are unmistakably clear.',
    '- Set confidence = "medium" or "low" whenever ANY detail is uncertain, and write a short, direct ambiguityQuestion in Roman Urdu or English asking the Admin to clarify (e.g., "Brand missing: PIPELAR ya DURA?", "Qty 10 ya 18?").',
    '- Preserve original handwriting in rawText, and write the cleanest catalog search text in matchedQuery.',
    '- Return qty = 0 if unreadable; rate = 0 if not written on slip.',
    '- Put slip-wide questions (e.g., unreadable party name, missing phone, crossed-out total) in overallQuestions.',
    '- Never invent lines not present in the photo. Return ONLY valid JSON matching the schema.',
  ]
    .filter(Boolean)
    .join('\n');

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      store: false,
      system_instruction:
        'You are a careful Pakistani sanitary & pipes handwritten order-slip verifier. Accuracy and flagging ambiguity matter far more than guessing.',
      input: [
        { type: 'image', mime_type: mimeType, data: cleanBase64 },
        { type: 'text', text: prompt },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ORDER_SLIP_SCHEMA,
      },
    }),
  );

  const rawText = extractInteractionText(interaction);
  if (!rawText) {
    throw createHttpError(
      'Could not extract text from this order slip. Try rotating or zooming/retaking a clearer photo.',
      502,
    );
  }

  const parsed = parseJsonResponse(rawText);
  return {
    ok: true,
    extraction: normalizeExtractionOutput(parsed),
  };
}

export async function handleScanOrderSlipHttpRequest(request, response, options = {}) {
  if (request.method !== 'POST') {
    response.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const verifyFn =
    typeof options.verifyAdminFn === 'function'
      ? options.verifyAdminFn
      : verifyFirebaseAdminRequest;

  try {
    const adminProfile = await verifyFn(request);
    if (!adminProfile || adminProfile.role !== 'admin' || adminProfile.active !== true) {
      response.status(403).json({ error: 'Forbidden: Active Admin role required to scan order slips.' });
      return;
    }

    const scanFn = typeof options.scanFn === 'function' ? options.scanFn : runScanOrderSlip;
    const result = await scanFn(request.body);
    response.status(200).json(result);
  } catch (err) {
    const status = extractErrorStatus(err);
    const rawMsg = err instanceof Error ? err.message : 'Order slip scan failed.';
    if (status === 401 || status === 403) {
      response.status(403).json({ error: rawMsg || 'Forbidden: Active Admin role required.' });
      return;
    }
    if (status === 400 || status === 413 || status === 503) {
      response.status(status).json({ error: rawMsg });
      return;
    }
    if (status === 429) {
      response.status(429).json({
        error: 'Gemini Vision is busy right now. Please wait a moment and retry.',
      });
      return;
    }
    console.error('[H.M Scan Order Slip Error]', status, rawMsg);
    response.status(502).json({
      error: 'Could not extract items from this order slip right now. Please try again.',
    });
  }
}
