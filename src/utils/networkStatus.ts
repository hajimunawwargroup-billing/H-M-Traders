export type ConnectivityTone = 'green' | 'amber' | 'blue';

export type CloudSyncState = 'offline' | 'syncing' | 'synced' | 'error';

export interface ConnectivityStatusInput {
  isOnline: boolean;
  cloudSignedIn: boolean;
  cloudSyncState: CloudSyncState;
  hasPendingOfflineWrites?: boolean;
}

export interface ConnectivityStatusInfo {
  tone: ConnectivityTone;
  label: string;
  detail: string;
  isOffline: boolean;
}

export function resolveConnectivityStatus({
  isOnline,
  cloudSignedIn,
  cloudSyncState,
  hasPendingOfflineWrites = false,
}: ConnectivityStatusInput): ConnectivityStatusInfo {
  if (!isOnline) {
    return {
      tone: 'amber',
      label: 'Offline · Saved Locally',
      detail: cloudSignedIn
        ? 'All bills, stock, ledger, PDF, and Excel exports work offline. Changes will auto-sync to cloud when internet returns.'
        : 'All bills, stock, ledger, PDF, and Excel exports work offline and are saved locally on this device.',
      isOffline: true,
    };
  }

  if (cloudSyncState === 'syncing' || (cloudSignedIn && hasPendingOfflineWrites)) {
    return {
      tone: 'blue',
      label: 'Syncing...',
      detail: 'Synchronizing queued offline changes with H.M TRADERS cloud backup.',
      isOffline: false,
    };
  }

  if (cloudSignedIn && cloudSyncState === 'error') {
    return {
      tone: 'amber',
      label: 'Offline · Saved Locally',
      detail: 'Cloud connection paused. Your records are safely saved locally and will retry automatically.',
      isOffline: false,
    };
  }

  return {
    tone: 'green',
    label: 'Online · Synced',
    detail: cloudSignedIn
      ? 'Connected to internet and synced with Firebase Cloud.'
      : 'Connected to internet. All data is saved locally — sign in to Google Cloud Sync anytime for multi-device backup.',
    isOffline: false,
  };
}

export type AiFeatureKind = 'scanner' | 'assistant' | 'autofill';

export function getAiOfflineMessage(kind: AiFeatureKind): { badge: string; description: string } {
  if (kind === 'scanner') {
    return {
      badge: 'Internet required for AI',
      description:
        'AI Bill Photo Scanning requires an active internet connection. Manual billing, inventory, PDF, and Excel exports work 100% offline.',
    };
  }
  if (kind === 'autofill') {
    return {
      badge: 'Internet required for AI',
      description:
        'Connect to the internet for AI Auto-Fill. You can still attach and save product photos offline.',
    };
  }
  return {
    badge: 'Internet required for AI',
    description:
      'H.M AI Business Assistant requires an internet connection. All billing, stock, accounts ledger, A4 PDF, and Excel features remain 100% available offline.',
  };
}

export interface ParsedSyncError {
  message: string;
  path: string | null;
  operation: string;
}

const MAX_SYNC_ERROR_LENGTH = 220;

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function cleanErrorText(raw: string): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (compact.length <= MAX_SYNC_ERROR_LENGTH) {
    return compact;
  }
  return `${compact.slice(0, MAX_SYNC_ERROR_LENGTH - 1).trimEnd()}…`;
}

function tryParseFirestoreErrorJson(input: string): {
  error?: string;
  operationType?: string;
  path?: string | null;
} | null {
  const trimmed = input.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      if (
        typeof record.error === 'string' ||
        typeof record.operationType === 'string' ||
        'path' in record
      ) {
        return {
          error: typeof record.error === 'string' ? record.error : undefined,
          operationType:
            typeof record.operationType === 'string' ? record.operationType : undefined,
          path: typeof record.path === 'string' ? record.path : null,
        };
      }
    }
  } catch {
    // Not valid JSON; fall through to raw error handling
  }
  return null;
}

export function parseSyncErrorMessage(
  err: unknown,
  fallbackOperation = 'sync',
): ParsedSyncError {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string'
      ? (err as { message: string }).message
      : String(err ?? 'Unknown sync error');

  const parsed = tryParseFirestoreErrorJson(rawMessage);
  const path = parsed?.path?.trim() ? parsed.path.trim() : null;
  const operation = parsed?.operationType?.trim()
    ? parsed.operationType.trim()
    : fallbackOperation;
  const detail = (parsed?.error ?? rawMessage).trim();
  const lower = detail.toLowerCase();

  if (
    lower.includes('permission-denied') ||
    lower.includes('permission denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('insufficient permissions')
  ) {
    return {
      message: `Permission denied by Firestore Security Rules${path ? ` on ${path}` : ''}`,
      path,
      operation,
    };
  }

  if (
    lower.includes('offline') ||
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('err_internet_disconnected')
  ) {
    return {
      message: 'Network unavailable — changes safely queued offline.',
      path,
      operation,
    };
  }

  return {
    message: cleanErrorText(detail || 'Unexpected synchronization error.'),
    path,
    operation,
  };
}

function formatClock12Hour(date: Date): string {
  const hours24 = date.getHours();
  const meridiem = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  const hh = String(hours12).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm} ${meridiem}`;
}

export function formatLastSyncedLabel(isoTimestamp: string | null): string {
  if (!isoTimestamp || typeof isoTimestamp !== 'string') {
    return 'Not synced yet';
  }
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return 'Not synced yet';
  }

  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const timeStr = formatClock12Hour(date);
  if (sameDay) {
    return `Synced at ${timeStr}`;
  }

  const monthStr = SHORT_MONTHS[date.getMonth()] ?? '';
  const day = date.getDate();
  if (date.getFullYear() === now.getFullYear()) {
    return `Synced ${monthStr} ${day}, ${timeStr}`;
  }
  return `Synced ${monthStr} ${day}, ${date.getFullYear()} ${timeStr}`;
}
