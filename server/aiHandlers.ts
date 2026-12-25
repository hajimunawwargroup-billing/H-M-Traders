import { GoogleGenAI } from '@google/genai';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_BILL_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

type JsonRecord = Record<string, unknown>;

interface AiApiError extends Error {
  status?: number;
}

function createAiApiError(message: string, status = 500): AiApiError {
  const error = new Error(message) as AiApiError;
  error.status = status;
  return error;
}

function isPlainObject(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw createAiApiError(
      'Gemini AI is not configured on the server. Add GEMINI_API_KEY to your hosting environment variables and retry.',
      503,
    );
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getErrorStatus(error: unknown): number {
  if (!error || typeof error !== 'object') return 500;
  const value = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  const status = Number(value.status ?? value.statusCode ?? value.code);
  return Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
}

function isTransientError(error: unknown): boolean {
  const status = getErrorStatus(error);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    message.includes('timeout') ||
    message.includes('econnreset') ||
    message.includes('unavailable')
  );
}

async function withGeminiRetry<T>(operation: () => Promise<T>, maxRetries = 2): Promise<T> {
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

function stripDataUrlPrefix(raw: string): string {
  const trimmed = raw.trim();
  const commaIndex = trimmed.indexOf(',');
  return trimmed.startsWith('data:') && commaIndex !== -1
    ? trimmed.slice(commaIndex + 1).trim()
    : trimmed;
}

function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const value = interaction as {
    output_text?: unknown;
    outputs?: Array<{ text?: unknown }>;
  };
  if (typeof value.output_text === 'string' && value.output_text.trim()) {
    return value.output_text.trim();
  }
  if (Array.isArray(value.outputs)) {
    return value.outputs
      .filter((output) => output && typeof output.text === 'string')
      .map((output) => output.text as string)
      .join('\n')
      .trim();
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

export async function scanBillWithAi(value: unknown): Promise<JsonRecord> {
  if (!isPlainObject(value)) {
    throw createAiApiError('Invalid request payload.', 400);
  }

  const {
    mode = 'purchase',
    mimeType,
    base64Data,
    existingBrands = [],
    existingCategories = [],
  } = value;
  if (mode !== 'purchase' && mode !== 'sale') {
    throw createAiApiError('Invalid scan mode. Expected "purchase" or "sale".', 400);
  }
  if (typeof mimeType !== 'string' || !ALLOWED_BILL_MIMES.has(mimeType)) {
    throw createAiApiError(
      'Unsupported file format. Upload a JPG, PNG, WebP image, or PDF bill.',
      400,
    );
  }
  if (typeof base64Data !== 'string' || base64Data.trim().length < 16) {
    throw createAiApiError('No image or PDF content was received.', 400);
  }

  const cleanBase64 = stripDataUrlPrefix(base64Data);
  if (cleanBase64.length > 14_000_000) {
    throw createAiApiError('File is too large. Please upload a file under 10 MB.', 413);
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
    `  - brand: Detected brand if mentioned (known brands: ${brandHint || 'HM, SHAN, ASI, PIPELAR, SONEX, IFAN, DURA, MASTER PLAST, PIPE PLAST, KP, PP'}), otherwise "".`,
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
    throw createAiApiError(
      'Gemini returned an empty response for this bill. Please try a clearer photo.',
      502,
    );
  }

  const parsed = parseJsonResponse<{
    partyName?: string;
    date?: string;
    invoiceNo?: string;
    notes?: string;
    items?: Array<Record<string, unknown>>;
  }>(rawText);
  const items = Array.isArray(parsed.items)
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

  return {
    result: {
      partyName: String(parsed.partyName ?? '').trim().slice(0, 160),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date ?? '').trim())
        ? String(parsed.date).trim()
        : '',
      invoiceNo: String(parsed.invoiceNo ?? '').trim().slice(0, 60),
      notes: String(parsed.notes ?? '').trim().slice(0, 240),
      items,
    },
  };
}

export async function detectProductWithAi(value: unknown): Promise<JsonRecord> {
  if (!isPlainObject(value)) {
    throw createAiApiError('Invalid request payload.', 400);
  }

  const { mimeType, base64Data, knownBrands = [], knownCategories = [] } = value;
  if (typeof mimeType !== 'string' || !ALLOWED_IMAGE_MIMES.has(mimeType)) {
    throw createAiApiError('Please upload a JPG, PNG, or WebP product photo.', 400);
  }
  if (typeof base64Data !== 'string' || base64Data.trim().length < 16) {
    throw createAiApiError('No product photo was received.', 400);
  }

  const cleanBase64 = stripDataUrlPrefix(base64Data);
  if (cleanBase64.length > 10_000_000) {
    throw createAiApiError('Photo is too large. Please use a smaller image.', 413);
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
    throw createAiApiError(
      'Gemini could not analyze this photo. Try a clearer, well-lit product image.',
      502,
    );
  }

  const parsed = parseJsonResponse<JsonRecord>(rawText);
  return {
    suggestion: {
      name: String(parsed.name ?? '').trim().slice(0, 160),
      urduName: String(parsed.urduName ?? '').trim().slice(0, 160),
      brand: String(parsed.brand ?? '').trim().slice(0, 80),
      category: String(parsed.category ?? '').trim().slice(0, 80),
      packing: String(parsed.packing ?? '').trim().slice(0, 80),
      unit: String(parsed.unit ?? 'Pcs').trim().slice(0, 32) || 'Pcs',
      confidenceNote: String(parsed.confidenceNote ?? '').trim().slice(0, 200),
    },
  };
}

export function formatAiApiError(
  error: unknown,
  fallbackMessage: string,
): { status: number; message: string } {
  const status = getErrorStatus(error);
  const rawMessage = error instanceof Error ? error.message : fallbackMessage;
  let message = rawMessage || fallbackMessage;

  if (status === 401 || status === 403 || message.toLowerCase().includes('api key')) {
    message = 'Gemini API authentication failed. Please verify GEMINI_API_KEY in your hosting settings.';
  } else if (status === 429) {
    message = 'Gemini AI is currently busy (rate limit reached). Please wait a moment and try again.';
  } else if (status >= 500 && status !== 503) {
    message = 'Gemini AI service encountered a temporary error. Please retry in a few seconds.';
  }

  return { status, message };
}
