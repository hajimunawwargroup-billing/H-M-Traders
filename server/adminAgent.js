import crypto from 'node:crypto';
import { FunctionCallingConfigMode, GoogleGenAI } from '@google/genai';
import {
  ALL_ADMIN_AGENT_FUNCTION_DECLARATIONS,
  SUB_AGENT_PROFILES,
  getDeclarationsForSubAgents,
  routeAdminPromptToSubAgents,
} from './adminSubAgents.js';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_PROJECT_ID = 'gen-lang-client-0957663697';
const DEFAULT_DATABASE_ID = 'ai-studio-hmtradersinvento-34ec143c-517d-4086-bfc0-e21e0c06d1b3';
const DEFAULT_CEO_EMAIL = 'sathanasshahbaz@gmail.com';
const SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts = { certs: null, expiresAt: 0 };
const verifiedTokenCache = new Map();
const VERIFIED_CACHE_TTL_MS = 30_000;

// Re-export full union of declarations for backwards compatibility with existing tests
export const ADMIN_AGENT_FUNCTION_DECLARATIONS = ALL_ADMIN_AGENT_FUNCTION_DECLARATIONS;
export { routeAdminPromptToSubAgents, getDeclarationsForSubAgents, SUB_AGENT_PROFILES };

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
 * in Firestore `/users/{uid}` on the exact named database ID.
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
  activeSubAgents = ['accounts_cfo_agent', 'field_team_ops_agent'],
} = {}) {
  const activeLabels = (Array.isArray(activeSubAgents) ? activeSubAgents : [])
    .map((id) => SUB_AGENT_PROFILES[id]?.label || id)
    .join(' + ');

  return [
    `You are the Multi-Agent Orchestrator for ${companyName} (Deals In Asli Shahbaz Industry), a wholesale sanitary, pipes, conduits & fittings distributor in Gujranwala, Pakistan.`,
    `Active specialist sub-agent(s) for this turn: ${activeLabels || 'Accounts & CFO'}.`,
    `Today's date (PKT): ${todayIso}.`,
    'SECURITY & SCOPE:',
    '- Strictly Admin-only. Full read coverage across inventory, billing, purchases, accounts, Roznamcha cash book, PDC cheques, field visits, team chat, bill photos, order slips, and staff audits.',
    '- HARD PROHIBITION: You have NO delete/remove/wipe tools and cannot delete, clear, or wipe any record. Refuse deletion requests politely and explain deletion must be done manually by Admin in the UI.',
    'LANGUAGE RULE:',
    '- Automatically match the Admin’s latest message language/script: Urdu script (اردو), Roman Urdu, or concise business English.',
    'DETERMINISTIC MATH RULE (0% HALLUCINATION):',
    '- NEVER mentally sum bills, estimate margins, invent customer balances, or guess product prices/stock.',
    '- ALWAYS call the deterministic read/accounting tools and quote exact PKR figures returned (e.g., Rs. 125,000).',
    'APPROVAL-GATED WRITE PROTOCOL & ZERO FAKE-SAVE GUARDRAIL:',
    '- For mutations, use ONLY the propose_* tools. Before propose_sales_invoice / propose_purchase_stock_in / propose_update_product / propose_adjust_stock, fetch exact IDs first via search_products / search_customers.',
    '- Invoices and returns NEVER include GST/FBR sales tax fields.',
    '- CRITICAL ZERO FAKE-SAVE RULE: NEVER claim an invoice, return, purchase, product, bulk price update, expense, payment, cheque, team chat message, stock adjustment, or staff approval was saved/sent/approved unless a write tool explicitly executed after Admin confirmation and returned { ok: true, id }. Calling propose_* ONLY displays a confirmation card in the UI — explicitly tell the Admin to review the confirmation card and click "Approve & Save".',
    'RESPONSE STYLE:',
    '- Concise, scannable, executive-ready bullets with exact PKR figures.',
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

  const activeSubAgents = routeAdminPromptToSubAgents(contents);
  const focusedDeclarations = getDeclarationsForSubAgents(activeSubAgents);

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const systemInstruction = buildAdminAgentSystemInstruction({
    todayIso: typeof meta?.todayIso === 'string' ? meta.todayIso.slice(0, 10) : undefined,
    companyName: typeof meta?.companyName === 'string' ? meta.companyName.slice(0, 80) : undefined,
    activeSubAgents,
  });

  const config = {
    systemInstruction,
    temperature: 0.15,
    tools: [{ functionDeclarations: focusedDeclarations }],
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
    activeSubAgents,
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
