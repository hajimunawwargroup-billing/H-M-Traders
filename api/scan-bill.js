import { GoogleGenAI } from '@google/genai';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
// ~2.4 MB decoded binary; safely below Vercel's 4.5 MB serverless body limit
const MAX_BASE64_LENGTH = 3_200_000;

const MANUAL_BILL_SCHEMA = {
  type: 'object',
  properties: {
    customerName: { type: 'string' },
    customerPhone: { type: 'string' },
    city: { type: 'string' },
    invoiceDate: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          qty: { type: 'number' },
          unitPrice: { type: 'number' },
          total: { type: 'number' },
        },
        required: ['name', 'qty', 'unitPrice', 'total'],
      },
    },
    grandTotal: { type: 'number' },
    notes: { type: 'string' },
  },
  required: ['customerName', 'customerPhone', 'city', 'invoiceDate', 'items', 'grandTotal', 'notes'],
};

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

function getErrorStatus(error) {
  if (!error || typeof error !== 'object') return 500;
  const status = Number(error.status ?? error.statusCode ?? error.code);
  return Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
}

function isTransientError(error) {
  const status = getErrorStatus(error);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return msg.includes('timeout') || msg.includes('econnreset') || msg.includes('unavailable');
}

async function withRetry(operation, maxRetries = 2) {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxRetries || !isTransientError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 600 * 2 ** attempt));
      attempt += 1;
    }
  }
}

function roundMoney(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
}

function normalizeScanOutput(parsed) {
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const items = rawItems
    .map((item) => {
      const name = String(item?.name ?? '').trim().slice(0, 160);
      const qtyRaw = Number(item?.qty);
      const qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? Math.round(qtyRaw * 1000) / 1000 : 1;
      const unitRaw = roundMoney(item?.unitPrice);
      const totalRaw = roundMoney(item?.total);
      const unitPrice = unitRaw > 0 ? unitRaw : totalRaw > 0 ? roundMoney(totalRaw / qty) : 0;
      const total = totalRaw > 0 ? totalRaw : roundMoney(qty * unitPrice);
      return { name, qty, unitPrice, total };
    })
    .filter((item) => item.name.length > 0);

  const computedTotal = roundMoney(items.reduce((sum, i) => sum + i.total, 0));
  const rawGrand = roundMoney(parsed?.grandTotal);

  return {
    customerName: String(parsed?.customerName ?? '').trim().slice(0, 160),
    customerPhone: String(parsed?.customerPhone ?? '').trim().slice(0, 40),
    city: String(parsed?.city ?? '').trim().slice(0, 80),
    invoiceDate: String(parsed?.invoiceDate ?? '').trim().slice(0, 20),
    items,
    grandTotal: rawGrand > 0 ? rawGrand : computedTotal,
    notes: String(parsed?.notes ?? '').trim().slice(0, 300),
  };
}

export default async function scanBillHandler(request, response) {
  if (request.method !== 'POST') {
    response.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const body = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    response.status(400).json({ error: 'Invalid request payload.' });
    return;
  }

  const rawImage = typeof body.imageBase64 === 'string'
    ? body.imageBase64
    : typeof body.base64Data === 'string'
      ? body.base64Data
      : '';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'image/jpeg';

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    response.status(400).json({ error: 'Unsupported image format. Upload a JPEG, PNG, or WebP photo.' });
    return;
  }

  if (rawImage.trim().length < 16) {
    response.status(400).json({ error: 'No bill photo data received.' });
    return;
  }

  const cleanBase64 = stripDataUrlPrefix(rawImage);
  if (cleanBase64.length > MAX_BASE64_LENGTH) {
    response.status(413).json({
      error: 'Bill photo is too large. Please compress the image below 2.4 MB and retry.',
    });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    response.status(503).json({
      error: 'Bill scan AI is not configured on the server. Add GEMINI_API_KEY and retry.',
    });
    return;
  }

  const prompt = [
    'Extract structured JSON from this handwritten or manual Pakistani sanitary, pipes, conduits, and building materials bill/parchi.',
    'Text may be in English, Roman Urdu, or Urdu script/numerals.',
    'Rules:',
    '- customerName: Buyer / shop / party name if visible, otherwise "".',
    '- customerPhone: Pakistani phone/mobile number if written, otherwise "".',
    '- city: City or town name if written (e.g. Gujranwala, Lahore, Sialkot, Wazirabad, Hafizabad), otherwise "".',
    '- invoiceDate: Normalize to YYYY-MM-DD if visible (Pakistani bills often use DD/MM/YYYY or DD-MM-YYYY), otherwise "".',
    '- items: Every line item written on the bill:',
    '  - name: Clean item description including size/diameter/brand (transliterate Urdu-only items clearly into English/Roman Urdu).',
    '  - qty: Positive numeric quantity (default 1 if unclear).',
    '  - unitPrice: Unit rate in PKR as number (0 if unclear; if only total & qty exist, compute total / qty).',
    '  - total: Line total in PKR as number (0 if unclear; if unitPrice & qty exist, compute qty * unitPrice).',
    '- grandTotal: Total bill amount in PKR as number (0 if unclear).',
    '- notes: Any extra remarks, bilti/transport note, or payment terms (max 200 chars), otherwise "".',
    'Never invent items not present in the photo. Return ONLY valid JSON matching the schema.',
  ].join('\n');

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: GEMINI_MODEL,
        store: false,
        system_instruction:
          'You are a precise Pakistani wholesale sanitary & building materials OCR assistant. Handle English, Roman Urdu, and Urdu numerals accurately without hallucinating.',
        input: [
          { type: 'image', mime_type: mimeType, data: cleanBase64 },
          { type: 'text', text: prompt },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: MANUAL_BILL_SCHEMA,
        },
      }),
    );

    const rawText = extractInteractionText(interaction);
    if (!rawText) {
      response.status(502).json({
        error: 'Could not read text from this bill photo. Please take a clearer, well-lit photo.',
      });
      return;
    }

    const parsed = parseJsonResponse(rawText);
    response.status(200).json(normalizeScanOutput(parsed));
  } catch (error) {
    const status = getErrorStatus(error);
    if (status === 429) {
      response.status(429).json({ error: 'AI scan is busy right now. Please wait a few seconds and retry.' });
      return;
    }
    if (status === 401 || status === 403) {
      response.status(502).json({ error: 'Bill scan AI credentials need attention. Contact Admin.' });
      return;
    }
    console.error('[H.M Scan Bill Error]', status);
    response.status(502).json({ error: 'Could not scan bill photo right now. Please try again.' });
  }
}
