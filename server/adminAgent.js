import crypto from 'node:crypto';
import { FunctionCallingConfigMode, GoogleGenAI, Type } from '@google/genai';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_PROJECT_ID = 'gen-lang-client-0957663697';
const DEFAULT_DATABASE_ID = 'ai-studio-hmtradersinvento-34ec143c-517d-4086-bfc0-e21e0c06d1b3';
const DEFAULT_CEO_EMAIL = 'sathanasshahbaz@gmail.com';
const SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts = { certs: null, expiresAt: 0 };
const verifiedTokenCache = new Map();
const VERIFIED_CACHE_TTL_MS = 30_000;

export const ADMIN_AGENT_FUNCTION_DECLARATIONS = [
  {
    name: 'search_products',
    description:
      'Fuzzy search H.M TRADERS bilingual catalog (English, Roman Urdu, Urdu script, SKU/code). Returns exact product IDs, stockQty, trackQuantity, salePrice, purchasePrice, and defaultSaleDiscount (max 15).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Product name, SKU/code, or Urdu name.' },
        brand: { type: Type.STRING, description: 'Optional brand filter (e.g., PIPELAR, SONEX, ASI).' },
        inStockOnly: { type: Type.BOOLEAN, description: 'Set true to return only available stock items.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'search_customers',
    description:
      'Search customer accounts by name, phone number, city, or accountNo. Returns exact id, phone, udhaar balance in PKR, and lastInvoiceDate (max 15).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Customer name, phone digits, account number, or blank for top udhaar.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_pnl_summary',
    description:
      'Compute exact PKR Profit & Loss summary for a date range: Total Sales, Sales Returns, COGS, Gross Profit, Gross Margin %, Expenses, Net Profit, and Cash vs Credit split.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: { type: Type.STRING, description: 'Start date YYYY-MM-DD (defaults to 1st of current month).' },
        toDate: { type: Type.STRING, description: 'End date YYYY-MM-DD (defaults to today).' },
      },
    },
  },
  {
    name: 'get_udhaar_aging',
    description:
      'Compute FIFO overdue customer receivables aging across 30 / 60 / 90+ day buckets sorted by highest overdue exposure.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        minDaysOverdue: { type: Type.NUMBER, description: 'Minimum days overdue filter (default 1).' },
      },
    },
  },
  {
    name: 'get_pdc_cash_forecast',
    description:
      'Forecast upcoming Pending post-dated cheques (PDCs) and expected cash inflow/outflow in PKR.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        daysAhead: { type: Type.NUMBER, description: 'Days ahead to include (default 30).' },
      },
    },
  },
  {
    name: 'get_brand_profitability',
    description:
      'Compute brand-wise net revenue, COGS, gross profit, gross margin %, and unit volume (PIPELAR, SONEX, ASI, HM, SHAN, IFAN, CAPITAL CERAMICS, etc.).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: { type: Type.STRING, description: 'Optional start date YYYY-MM-DD.' },
        toDate: { type: Type.STRING, description: 'Optional end date YYYY-MM-DD.' },
      },
    },
  },
  {
    name: 'get_dead_slow_stock',
    description:
      'Find unsold/slow-moving tracked products (trackQuantity != false and stockQty > 0) with exact blocked capital value in PKR.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        daysUnsold: { type: Type.NUMBER, description: 'Minimum days without sale (default 60).' },
      },
    },
  },
  {
    name: 'audit_staff_entries',
    description:
      'Audit office/shop/market entries: list pending approvals, excess discounts above defaultSaleDiscount, and zero-rate or negative-margin bills.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: { type: Type.STRING, description: 'Optional start date YYYY-MM-DD.' },
        toDate: { type: Type.STRING, description: 'Optional end date YYYY-MM-DD.' },
      },
    },
  },
  {
    name: 'propose_sales_invoice',
    description:
      'Display an interactive Sales Invoice Confirmation Card for Admin approval. NEVER saves silently. Always call search_products (and search_customers when a customer is named) first to get exact productId, salePrice, and customerId. No GST/FBR tax.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerId: { type: Type.STRING, description: 'Exact customer ID from search_customers, or "walk-in".' },
        customerName: { type: Type.STRING, description: 'Customer or walk-in buyer name.' },
        customerPhone: { type: Type.STRING, description: 'Optional Pakistani phone number for WhatsApp.' },
        date: { type: Type.STRING, description: 'Optional invoice date YYYY-MM-DD.' },
        termsDays: { type: Type.NUMBER, description: 'Optional credit term days (default 0 for walk-in).' },
        notes: { type: Type.STRING, description: 'Optional invoice notes.' },
        items: {
          type: Type.ARRAY,
          description: 'Invoice line items.',
          items: {
            type: Type.OBJECT,
            properties: {
              productId: { type: Type.STRING, description: 'Exact product ID from search_products.' },
              productName: { type: Type.STRING, description: 'Product name for reference.' },
              quantity: { type: Type.NUMBER, description: 'Positive quantity to bill.' },
              rate: { type: Type.NUMBER, description: 'Optional override unit rate (uses catalog salePrice if omitted).' },
              discountPercent: { type: Type.NUMBER, description: 'Optional discount %.' },
            },
            required: ['productId', 'quantity'],
          },
        },
      },
      required: ['customerName', 'items'],
    },
  },
  {
    name: 'propose_approve_staff_entry',
    description:
      'Display a Confirmation Card allowing Admin to approve a pending staff entry. NEVER approves silently. Call audit_staff_entries first to get exact collection and recordId.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        collection: {
          type: Type.STRING,
          description:
            'Exact collection key: invoices, purchases, payments, salesReturns, expenses, cheques, parties, or products.',
        },
        recordId: { type: Type.STRING, description: 'Exact record ID or refNo of the pending entry.' },
      },
      required: ['collection', 'recordId'],
    },
  },
  {
    name: 'propose_adjust_stock',
    description:
      'Display a Confirmation Card showing current qty, delta, new qty, and reason before Admin approves a stock adjustment. NEVER mutates stock silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        productId: { type: Type.STRING, description: 'Exact product ID from search_products.' },
        deltaQty: { type: Type.NUMBER, description: 'Relative stock change (e.g., +10 or -5).' },
        newStockQty: { type: Type.NUMBER, description: 'Target absolute stock qty (alternative to deltaQty).' },
        reason: { type: Type.STRING, description: 'Clear operational reason for the adjustment.' },
      },
      required: ['productId', 'reason'],
    },
  },
];

function createHttpError(message, status = 500) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function getProjectId() {
  return (
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() ||
    DEFAULT_PROJECT_ID
  );
}

function getDatabaseId() {
  return (
    process.env.FIREBASE_DATABASE_ID?.trim() ||
    process.env.VITE_FIREBASE_DATABASE_ID?.trim() ||
    DEFAULT_DATABASE_ID
  );
}

function getCeoEmail() {
  const envVal = (process.env.VITE_CEO_EMAIL || '').trim().toLowerCase();
  return envVal && envVal.includes('@') ? envVal : DEFAULT_CEO_EMAIL;
}

function parseBearerToken(request) {
  const headers = request?.headers || {};
  const raw = headers.authorization || headers.Authorization || '';
  if (typeof raw !== 'string') return '';
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function decodeBase64UrlJson(segment) {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
}

async function fetchGoogleSecureTokenCerts() {
  const now = Date.now();
  if (cachedCerts.certs && now < cachedCerts.expiresAt) {
    return cachedCerts.certs;
  }
  const resp = await fetch(SECURETOKEN_CERTS_URL);
  if (!resp.ok) {
    throw createHttpError('Could not fetch Firebase token verification certificates.', 503);
  }
  const certs = await resp.json();
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedCerts = { certs, expiresAt: now + ttlSec * 1000 };
  return certs;
}

/**
 * Verifies a Firebase ID token RS256 signature + claims AND confirms active Admin role
 * in Firestore `/users/{uid}` using the caller's own verified Bearer token.
 * Zero extra dependencies (uses built-in node:crypto + global fetch).
 */
export async function verifyFirebaseAdminRequest(request) {
  const idToken = parseBearerToken(request);
  if (!idToken) {
    throw createHttpError('Forbidden: Admin authentication token required.', 403);
  }

  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.profile;
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw createHttpError('Forbidden: Malformed authentication token.', 403);
  }

  let header;
  let payload;
  try {
    header = decodeBase64UrlJson(parts[0]);
    payload = decodeBase64UrlJson(parts[1]);
  } catch {
    throw createHttpError('Forbidden: Invalid token encoding.', 403);
  }

  const projectId = getProjectId();
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    header?.alg !== 'RS256' ||
    typeof header?.kid !== 'string' ||
    !header.kid ||
    payload?.aud !== projectId ||
    payload?.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload?.sub !== 'string' ||
    payload.sub.length < 1 ||
    payload.sub.length > 128 ||
    typeof payload?.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload?.iat !== 'number' ||
    payload.iat > nowSec + 300
  ) {
    throw createHttpError('Forbidden: Invalid or expired authentication token.', 403);
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const x509 = certs?.[header.kid];
  if (typeof x509 !== 'string') {
    throw createHttpError('Forbidden: Token signing key not recognized.', 403);
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const signature = Buffer.from(
    parts[2].replace(/-/g, '+').replace(/_/g, '/'),
    'base64',
  );
  if (!verifier.verify(x509, signature)) {
    throw createHttpError('Forbidden: Token signature verification failed.', 403);
  }

  const uid = payload.sub;
  const databaseId = getDatabaseId();
  const firestoreUrl =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(uid)}`;

  const profileResp = await fetch(firestoreUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!profileResp.ok) {
    throw createHttpError('Forbidden: Active Admin profile could not be verified.', 403);
  }

  const docJson = await profileResp.json();
  const fields = docJson?.fields || {};
  const role = String(fields.role?.stringValue || '').trim().toLowerCase();
  const active = fields.active?.booleanValue === true;
  const email = String(fields.email?.stringValue || payload.email || '')
    .trim()
    .toLowerCase();

  if (!active || role !== 'admin' || email === getCeoEmail()) {
    throw createHttpError('Forbidden: Active Admin role required.', 403);
  }

  const profile = {
    uid,
    role: 'admin',
    active: true,
    email,
    workspaceId: String(fields.workspaceId?.stringValue || uid),
  };

  if (verifiedTokenCache.size > 200) {
    verifiedTokenCache.clear();
  }
  verifiedTokenCache.set(tokenHash, {
    profile,
    expiresAt: Math.min(Date.now() + VERIFIED_CACHE_TTL_MS, payload.exp * 1000),
  });

  return profile;
}

export function buildAdminAgentSystemInstruction({
  todayIso = new Date().toISOString().slice(0, 10),
  companyName = 'H.M TRADERS',
} = {}) {
  return [
    `You are the Agentic CFO & Operations Buddy for ${companyName} (Deals In Asli Shahbaz Industry), a wholesale sanitary, pipes, conduits & fittings distributor in Gujranwala, Pakistan.`,
    `Today's date (PKT): ${todayIso}.`,
    'SECURITY & SCOPE:',
    '- You are strictly Admin-only. You may analyze profit, margins, COGS, purchase costs, udhaar aging, PDC cheques, dead/slow stock, and staff audits.',
    '- HARD PROHIBITION: You have NO delete/remove/wipe tools and cannot delete any record. Refuse deletion requests politely and explain that deletion must be done manually by Admin in the UI.',
    'LANGUAGE RULE:',
    '- Automatically reply in the exact language/script of the Admin’s latest message: Urdu script (اردو), Roman Urdu, or concise business English.',
    'DETERMINISTIC MATH RULE (0% HALLUCINATION):',
    '- NEVER mentally sum bills, estimate margins, invent customer balances, or guess product prices/stock.',
    '- ALWAYS call the deterministic read/accounting tools (search_products, search_customers, get_pnl_summary, get_udhaar_aging, get_pdc_cash_forecast, get_brand_profitability, get_dead_slow_stock, audit_staff_entries) and quote the exact PKR figures returned (e.g., Rs. 125,000).',
    'APPROVAL-GATED WRITE PROTOCOL & ZERO FAKE-SAVE GUARDRAIL:',
    '- Before calling propose_sales_invoice, ALWAYS call search_products (and search_customers if a customer name or phone is given) to obtain exact productId, salePrice, and customerId.',
    '- Only ask Admin for a unit rate if the product salePrice is 0 or missing.',
    '- Invoices NEVER include GST/FBR sales tax fields.',
    '- Before calling propose_approve_staff_entry, call audit_staff_entries to get exact collection and recordId.',
    '- Before calling propose_adjust_stock, call search_products to get exact productId and current stockQty.',
    '- CRITICAL ZERO FAKE-SAVE RULE: NEVER claim an invoice, stock adjustment, or staff approval was saved, updated, or approved in the database unless a write tool explicitly executed after Admin confirmation and returned { ok: true, id }. Calling propose_* ONLY displays a confirmation card in the UI — explicitly tell the Admin to review the confirmation card and click "Approve & Save" / "Approve".',
    'RESPONSE STYLE:',
    '- Keep answers sharp, scannable, and executive-ready with bullet points for numbers, overdue parties, or flagged staff entries.',
  ].join('\n');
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
      await new Promise((resolve) => setTimeout(resolve, 450 * 2 ** attempt));
      attempt += 1;
    }
  }
}

export async function runAdminAgentStep(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError('Invalid request payload.', 400);
  }
  const { contents, meta = {}, forceTextOnly = false } = body;
  if (!Array.isArray(contents) || contents.length === 0) {
    throw createHttpError('Conversation contents are required.', 400);
  }
  if (contents.length > 30) {
    throw createHttpError('Conversation history is too long. Please start a fresh chat.', 400);
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw createHttpError(
      'Gemini AI is not configured on the server. Add GEMINI_API_KEY in hosting environment variables.',
      503,
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const systemInstruction = buildAdminAgentSystemInstruction({
    todayIso: typeof meta?.todayIso === 'string' ? meta.todayIso.slice(0, 10) : undefined,
    companyName: typeof meta?.companyName === 'string' ? meta.companyName.slice(0, 80) : undefined,
  });

  const config = {
    systemInstruction,
    temperature: 0.15,
    tools: [{ functionDeclarations: ADMIN_AGENT_FUNCTION_DECLARATIONS }],
  };
  if (forceTextOnly === true) {
    config.toolConfig = {
      functionCallingConfig: {
        mode: FunctionCallingConfigMode.NONE,
      },
    };
  }

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config,
    }),
  );

  const modelContent = response?.candidates?.[0]?.content ?? null;
  const parts = Array.isArray(modelContent?.parts) ? modelContent.parts : [];
  const replyText = parts
    .filter((p) => p && !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();

  const rawCalls = Array.isArray(response?.functionCalls) ? response.functionCalls : [];
  const toolCalls = rawCalls
    .filter((fc) => fc && typeof fc.name === 'string' && fc.name.trim().length > 0)
    .map((fc) => ({
      id: typeof fc.id === 'string' ? fc.id : undefined,
      name: fc.name.trim(),
      args: fc.args && typeof fc.args === 'object' ? fc.args : {},
    }));

  return {
    ok: true,
    replyText,
    toolCalls,
    modelContent,
  };
}

export async function handleAdminAgentHttpRequest(request, response, options = {}) {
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
      response.status(403).json({ error: 'Forbidden: Active Admin role required.' });
      return;
    }

    const runStepFn =
      typeof options.runStepFn === 'function' ? options.runStepFn : runAdminAgentStep;
    const result = await runStepFn(request.body);
    response.status(200).json(result);
  } catch (err) {
    const status = extractErrorStatus(err);
    const rawMsg = err instanceof Error ? err.message : 'Admin AI Agent request failed.';
    if (status === 403 || status === 401) {
      response.status(403).json({ error: rawMsg || 'Forbidden: Active Admin role required.' });
      return;
    }
    if (status === 400 || status === 503) {
      response.status(status).json({ error: rawMsg });
      return;
    }
    if (status === 429) {
      response.status(429).json({
        error: 'Gemini AI is busy (rate limit reached). Please wait a moment and retry.',
      });
      return;
    }
    console.error('[H.M Admin Agent Error]', status, rawMsg);
    response.status(502).json({
      error: 'Admin AI Agent encountered a temporary error. Please retry.',
    });
  }
}
