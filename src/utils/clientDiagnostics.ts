import type { SyncErrorEntry } from '../types/models';

export const MAX_DIAGNOSTIC_ENTRIES = 50;
const MAX_DIAGNOSTIC_TEXT_LENGTH = 400;

export type ClientDiagnosticSource = 'error-boundary' | 'sync' | 'runtime';

export interface ClientDiagnosticEntry {
  id: string;
  timestamp: string;
  source: ClientDiagnosticSource;
  operation: string;
  message: string;
  code?: string;
  context?: Record<string, string | number | boolean>;
}

export interface RecordClientDiagnosticInput {
  source: ClientDiagnosticSource;
  operation: string;
  message: string;
  code?: string;
  context?: Record<string, unknown>;
  timestamp?: string;
}

export interface DiagnosticReportOptions {
  syncErrors?: SyncErrorEntry[];
  persistenceMode?: string;
  isOnline?: boolean;
  pendingWriteCount?: number;
  appVersion?: string;
}

const API_KEY_RE = /AIza[0-9A-Za-z_-]{20,}/g;
const BEARER_TOKEN_RE = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const JWT_TOKEN_RE = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const COST_KV_RE =
  /["']?\b(costPrice|defaultPurchaseDiscount|purchasePrice|netProfit|grossProfit)\b["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|(?:(?:Rs\.?|PKR)\s*)?-?\d[\d.,]*|(?!(?:\[REDACTED_[A-Z]+\]))[^\s,;}]+)/gi;
const SECRET_KV_RE =
  /["']?\b(GEMINI_API_KEY|apiKey|api_key|token|access_token|refresh_token|idToken|password|ownerPin|pin|secret)\b["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|(?!(?:\[REDACTED_[A-Z]+\]))[^\s,;}]+)/gi;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PK_MOBILE_RE = /(?:\+92[\s.-]?|0092[\s.-]?)3\d{2}[\s.-]?\d{7}\b/g;
const PK_LANDLINE_RE = /(?:\+92[\s.-]?|0092[\s.-]?)\d{2,3}[\s.-]?\d{6,8}\b/g;
const LOCAL_PK_MOBILE_RE = /\b03\d{2}[\s.-]?\d{7}\b/g;
const INTL_PHONE_RE = /(?<!\w)\+\d{1,3}(?:[\s.-]?\d{2,4}){2,4}\b/g;

const FORBIDDEN_CONTEXT_KEY_RE =
  /cost|profit|discount|password|pin|secret|token|api[_-]?key|email|phone|authorization/i;

const diagnosticBuffer: ClientDiagnosticEntry[] = [];
let diagnosticSequence = 0;

export function sanitizeDiagnosticText(input: string): string {
  if (typeof input !== 'string') {
    return '';
  }

  let text = input
    .replace(API_KEY_RE, '[REDACTED_KEY]')
    .replace(BEARER_TOKEN_RE, '[REDACTED_TOKEN]')
    .replace(JWT_TOKEN_RE, '[REDACTED_TOKEN]')
    .replace(COST_KV_RE, '$1=[REDACTED_COST]')
    .replace(SECRET_KV_RE, '$1=[REDACTED_SECRET]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(PK_MOBILE_RE, '[REDACTED_PHONE]')
    .replace(PK_LANDLINE_RE, '[REDACTED_PHONE]')
    .replace(LOCAL_PK_MOBILE_RE, '[REDACTED_PHONE]')
    .replace(INTL_PHONE_RE, '[REDACTED_PHONE]')
    .trim();

  if (text.length > MAX_DIAGNOSTIC_TEXT_LENGTH) {
    text = `${text.slice(0, MAX_DIAGNOSTIC_TEXT_LENGTH - 3)}...`;
  }

  return text;
}

export function sanitizeDiagnosticContext(
  ctx?: Record<string, unknown>,
): Record<string, string | number | boolean> | undefined {
  if (!ctx || typeof ctx !== 'object' || Array.isArray(ctx)) {
    return undefined;
  }

  const sanitized: Record<string, string | number | boolean> = {};

  for (const [key, value] of Object.entries(ctx)) {
    if (FORBIDDEN_CONTEXT_KEY_RE.test(key)) {
      continue;
    }

    if (typeof value === 'boolean') {
      sanitized[key] = value;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      sanitized[key] = value;
    } else if (typeof value === 'string') {
      sanitized[key] = sanitizeDiagnosticText(value);
    }
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

export function recordClientDiagnostic(
  input: RecordClientDiagnosticInput,
): ClientDiagnosticEntry {
  diagnosticSequence += 1;

  const entry: ClientDiagnosticEntry = {
    id: `diag-${Date.now()}-${diagnosticSequence}`,
    timestamp:
      typeof input.timestamp === 'string' && input.timestamp.trim()
        ? input.timestamp
        : new Date().toISOString(),
    source: input.source,
    operation: sanitizeDiagnosticText(input.operation || 'unknown'),
    message: sanitizeDiagnosticText(input.message || 'Unknown diagnostic event'),
  };

  if (typeof input.code === 'string' && input.code.trim()) {
    entry.code = sanitizeDiagnosticText(input.code);
  }

  const sanitizedContext = sanitizeDiagnosticContext(input.context);
  if (sanitizedContext) {
    entry.context = sanitizedContext;
  }

  diagnosticBuffer.unshift(entry);
  if (diagnosticBuffer.length > MAX_DIAGNOSTIC_ENTRIES) {
    diagnosticBuffer.length = MAX_DIAGNOSTIC_ENTRIES;
  }

  return {
    ...entry,
    ...(entry.context ? { context: { ...entry.context } } : {}),
  };
}

export function getClientDiagnostics(): ClientDiagnosticEntry[] {
  return diagnosticBuffer.map((entry) => ({
    ...entry,
    ...(entry.context ? { context: { ...entry.context } } : {}),
  }));
}

export function clearClientDiagnostics(): void {
  diagnosticBuffer.length = 0;
}

export function buildDiagnosticReportText(
  options: DiagnosticReportOptions = {},
): string {
  const sanitizedSyncErrors = (options.syncErrors ?? []).map((entry) => ({
    id: sanitizeDiagnosticText(entry.id),
    timestamp: entry.timestamp,
    operation: sanitizeDiagnosticText(entry.operation),
    path: entry.path ? sanitizeDiagnosticText(entry.path) : null,
    message: sanitizeDiagnosticText(entry.message),
  }));

  const clientDiagnostics = getClientDiagnostics();

  const report = {
    app: 'H.M TRADERS',
    generatedAt: new Date().toISOString(),
    appVersion: options.appVersion
      ? sanitizeDiagnosticText(options.appVersion)
      : undefined,
    isOnline:
      typeof options.isOnline === 'boolean' ? options.isOnline : undefined,
    persistenceMode: options.persistenceMode
      ? sanitizeDiagnosticText(options.persistenceMode)
      : undefined,
    pendingWriteCount:
      typeof options.pendingWriteCount === 'number' &&
      Number.isFinite(options.pendingWriteCount)
        ? options.pendingWriteCount
        : undefined,
    counts: {
      syncErrors: sanitizedSyncErrors.length,
      clientDiagnostics: clientDiagnostics.length,
    },
    syncErrors: sanitizedSyncErrors,
    clientDiagnostics,
  };

  return JSON.stringify(report, null, 2);
}
