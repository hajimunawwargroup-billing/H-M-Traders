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
