import type { AppState } from '../types/models';
import { parseAndValidateBackup } from './exportBackup';

export const FIRESTORE_BACKUP_FORMAT = 'hm-traders-firestore-backup';
export const FIRESTORE_BACKUP_SCHEMA_VERSION = 2;
export const MAX_FIRESTORE_BATCH_OPS = 350;

export const OPERATIONAL_SUBCOLLECTIONS = [
  'products',
  'parties',
  'invoices',
  'salesReturns',
  'purchases',
  'payments',
  'expenses',
  'cheques',
] as const;

export type OperationalSubcollection = (typeof OPERATIONAL_SUBCOLLECTIONS)[number];

export interface SerializedTimestamp {
  __firestoreTimestamp: string;
}

export interface SerializedFirestoreDoc {
  id: string;
  data: Record<string, unknown>;
}

export interface FirestoreBackupEnvelope {
  format: typeof FIRESTORE_BACKUP_FORMAT;
  schemaVersion: number;
  exportedAt: string;
  projectId: string;
  databaseId: string;
  workspaceId: string | null;
  workspace: Record<string, unknown> | null;
  collections: Record<OperationalSubcollection, SerializedFirestoreDoc[]>;
  legacyAppState?: AppState;
}

export interface BackupCollectionCounts {
  products: number;
  parties: number;
  invoices: number;
  salesReturns: number;
  purchases: number;
  payments: number;
  expenses: number;
  cheques: number;
}

export type ValidatedBackupResult =
  | {
      ok: true;
      kind: 'firestore';
      exportedAt: string;
      counts: BackupCollectionCounts;
      totalDocs: number;
      envelope: FirestoreBackupEnvelope;
    }
  | {
      ok: true;
      kind: 'legacy';
      exportedAt: string;
      counts: BackupCollectionCounts;
      totalDocs: number;
      appState: AppState;
    }
  | {
      ok: false;
      error: string;
    };

function isTimestampLike(val: unknown): val is { toDate: () => Date } {
  return (
    typeof val === 'object' &&
    val !== null &&
    'toDate' in val &&
    typeof (val as { toDate?: unknown }).toDate === 'function'
  );
}

function isPlainSecondsTimestamp(val: unknown): val is { seconds: number; nanoseconds: number } {
  if (typeof val !== 'object' || val === null) return false;
  const keys = Object.keys(val);
  if (keys.length !== 2) return false;
  return (
    'seconds' in val &&
    'nanoseconds' in val &&
    typeof (val as { seconds: unknown }).seconds === 'number' &&
    typeof (val as { nanoseconds: unknown }).nanoseconds === 'number'
  );
}

export function isSerializedTimestamp(val: unknown): val is SerializedTimestamp {
  if (typeof val !== 'object' || val === null) return false;
  const keys = Object.keys(val);
  return (
    keys.length === 1 &&
    keys[0] === '__firestoreTimestamp' &&
    typeof (val as { __firestoreTimestamp: unknown }).__firestoreTimestamp === 'string'
  );
}

/**
 * Recursively converts Firestore Timestamp instances (and Date objects) into
 * JSON-safe `{ __firestoreTimestamp: ISO_STRING }` markers so restore is lossless.
 */
export function serializeFirestoreValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (isTimestampLike(value)) {
    const dt = value.toDate();
    return { __firestoreTimestamp: Number.isNaN(dt.getTime()) ? new Date().toISOString() : dt.toISOString() };
  }
  if (isPlainSecondsTimestamp(value)) {
    const ms = value.seconds * 1000 + Math.floor(value.nanoseconds / 1_000_000);
    return { __firestoreTimestamp: new Date(ms).toISOString() };
  }
  if (value instanceof Date) {
    return { __firestoreTimestamp: value.toISOString() };
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeFirestoreValue(item));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = serializeFirestoreValue(v);
      }
    }
    return out;
  }
  return value;
}

/**
 * Recursively converts `{ __firestoreTimestamp: ISO_STRING }` markers back into
 * Firestore Timestamp objects using the supplied constructor.
 */
export function deserializeFirestoreValue(
  value: unknown,
  makeTimestamp: (date: Date) => unknown,
): unknown {
  if (value === null || value === undefined) return value;
  if (isSerializedTimestamp(value)) {
    const parsed = new Date(value.__firestoreTimestamp);
    return makeTimestamp(Number.isNaN(parsed.getTime()) ? new Date() : parsed);
  }
  if (Array.isArray(value)) {
    return value.map((item) => deserializeFirestoreValue(item, makeTimestamp));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = deserializeFirestoreValue(v, makeTimestamp);
    }
    return out;
  }
  return value;
}

export function chunkArray<T>(items: T[], chunkSize: number = MAX_FIRESTORE_BATCH_OPS): T[][] {
  const safeSize = Math.max(1, Math.min(450, Math.floor(chunkSize)));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

function isSafeDocId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

/**
 * Validates an uploaded JSON backup file before touching Firestore or local state.
 * Supports both full Firestore backup envelopes and legacy local AppState JSON exports.
 */
export function validateFirestoreBackupJson(rawText: string): ValidatedBackupResult {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: 'The selected backup file is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Invalid JSON file. Please choose a valid H.M TRADERS backup (.json).' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Backup file format is unrecognized.' };
  }

  const obj = parsed as Record<string, unknown>;

  if (obj.format === FIRESTORE_BACKUP_FORMAT) {
    const collectionsObj = obj.collections;
    if (!collectionsObj || typeof collectionsObj !== 'object') {
      return { ok: false, error: 'Firestore backup is missing its collections payload.' };
    }

    const cols = collectionsObj as Record<string, unknown>;
    const normalizedCols = {} as Record<OperationalSubcollection, SerializedFirestoreDoc[]>;
    const counts = {} as BackupCollectionCounts;
    let totalDocs = 0;

    for (const colName of OPERATIONAL_SUBCOLLECTIONS) {
      const rawList = cols[colName];
      if (!Array.isArray(rawList)) {
        return {
          ok: false,
          error: `Firestore backup is missing or has invalid "${colName}" collection data.`,
        };
      }

      const validatedDocs: SerializedFirestoreDoc[] = [];
      for (const entry of rawList) {
        if (!entry || typeof entry !== 'object') {
          return { ok: false, error: `Invalid document entry inside "${colName}".` };
        }
        const rec = entry as { id?: unknown; data?: unknown };
        if (!isSafeDocId(rec.id) || !rec.data || typeof rec.data !== 'object' || Array.isArray(rec.data)) {
          return {
            ok: false,
            error: `Backup contains an invalid document ID or payload in "${colName}".`,
          };
        }
        validatedDocs.push({
          id: rec.id,
          data: rec.data as Record<string, unknown>,
        });
      }

      normalizedCols[colName] = validatedDocs;
      counts[colName] = validatedDocs.length;
      totalDocs += validatedDocs.length;
    }

    const envelope: FirestoreBackupEnvelope = {
      format: FIRESTORE_BACKUP_FORMAT,
      schemaVersion: Number(obj.schemaVersion ?? FIRESTORE_BACKUP_SCHEMA_VERSION),
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      projectId: typeof obj.projectId === 'string' ? obj.projectId : '',
      databaseId: typeof obj.databaseId === 'string' ? obj.databaseId : '',
      workspaceId: typeof obj.workspaceId === 'string' ? obj.workspaceId : null,
      workspace:
        obj.workspace && typeof obj.workspace === 'object' && !Array.isArray(obj.workspace)
          ? (obj.workspace as Record<string, unknown>)
          : null,
      collections: normalizedCols,
      legacyAppState:
        obj.legacyAppState && typeof obj.legacyAppState === 'object'
          ? (obj.legacyAppState as AppState)
          : undefined,
    };

    return {
      ok: true,
      kind: 'firestore',
      exportedAt: envelope.exportedAt,
      counts,
      totalDocs,
      envelope,
    };
  }

  // Fallback: validate legacy AppState JSON backup
  const legacy = parseAndValidateBackup(rawText);
  if (!legacy.ok) {
    return { ok: false, error: legacy.error };
  }

  const s = legacy.state;
  const counts: BackupCollectionCounts = {
    products: s.products.length,
    parties: s.parties.length,
    invoices: s.invoices.length,
    salesReturns: s.salesReturns.length,
    purchases: s.purchases.length,
    payments: s.payments.length,
    expenses: s.expenses.length,
    cheques: (s.cheques ?? []).length,
  };
  const totalDocs = Object.values(counts).reduce((a, b) => a + b, 0);

  return {
    ok: true,
    kind: 'legacy',
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    counts,
    totalDocs,
    appState: s,
  };
}
