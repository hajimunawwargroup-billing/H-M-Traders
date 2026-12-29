import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  Database,
  Download,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { SyncErrorEntry } from '../types/models';
import {
  buildDiagnosticReportText,
  getClientDiagnostics,
} from '../utils/clientDiagnostics';
import {
  formatLastSyncedLabel,
  type CloudSyncState,
} from '../utils/networkStatus';

export interface SyncControlPanelProps {
  open: boolean;
  isOnline: boolean;
  cloudSignedIn: boolean;
  cloudSyncState: CloudSyncState;
  pendingWriteCount: number;
  lastSyncedAt: string | null;
  firestorePersistenceMode?: string;
  syncErrors: SyncErrorEntry[];
  syncBusy?: boolean;
  isAdmin?: boolean;
  onClose: () => void;
  onManualSyncNow: () => Promise<void>;
  onClearSyncErrors: () => void;
  onResetOfflineCache?: () => Promise<void>;
}

function formatPersistenceMode(mode?: string): string {
  if (!mode) return 'Memory';
  const normalized = mode.toLowerCase();
  if (normalized === 'multi-tab' || normalized.includes('multi')) {
    return 'Multi-Tab IndexedDB';
  }
  if (normalized === 'single-tab' || normalized.includes('single')) {
    return 'Single-Tab';
  }
  if (normalized === 'memory') {
    return 'Memory';
  }
  return mode;
}

function formatErrorTimestamp(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return isoTimestamp;
  }
  const hours24 = date.getHours();
  const meridiem = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  const hh = String(hours12).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} ${meridiem}`;
}

export function SyncControlPanel({
  open,
  isOnline,
  cloudSignedIn,
  cloudSyncState,
  pendingWriteCount,
  lastSyncedAt,
  firestorePersistenceMode,
  syncErrors,
  syncBusy = false,
  isAdmin = false,
  onClose,
  onManualSyncNow,
  onClearSyncErrors,
  onResetOfflineCache,
}: SyncControlPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [diagnosticsCopied, setDiagnosticsCopied] = useState(false);

  // Reset inline confirmation whenever panel closes
  useEffect(() => {
    if (!open) {
      setConfirmReset(false);
      setResetBusy(false);
      setDiagnosticsCopied(false);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  // Close on Escape key and outside click (ignoring toggle pill button itself)
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (target.closest?.('[data-testid="connectivity-status-pill"]')) return;
      onClose();
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const connectionStatus = (() => {
    if (!isOnline) {
      return {
        label: 'Offline Queue Active',
        badgeClass:
          'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
        dotClass: 'bg-amber-500',
        icon: CloudOff,
      };
    }
    if (cloudSyncState === 'error') {
      return {
        label: 'Sync Error',
        badgeClass:
          'border-red-200 bg-red-50 text-red-800 dark:border-red-800/70 dark:bg-red-950/60 dark:text-red-300',
        dotClass: 'bg-red-500',
        icon: AlertTriangle,
      };
    }
    if (cloudSyncState === 'syncing' || (cloudSignedIn && pendingWriteCount > 0)) {
      return {
        label: 'Syncing...',
        badgeClass:
          'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800/70 dark:bg-blue-950/60 dark:text-blue-300',
        dotClass: 'bg-blue-500',
        icon: Loader2,
      };
    }
    if (cloudSignedIn && cloudSyncState === 'synced') {
      return {
        label: 'Connected & Synced',
        badgeClass:
          'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300',
        dotClass: 'bg-emerald-500',
        icon: Cloud,
      };
    }
    return {
      label: 'Offline Queue Active',
      badgeClass:
        'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
      dotClass: 'bg-amber-500',
      icon: CloudOff,
    };
  })();

  const ConnectionIcon = connectionStatus.icon;
  const syncDisabled = !isOnline || syncBusy || !cloudSignedIn;
  const persistenceLabel = formatPersistenceMode(firestorePersistenceMode);

  const handleManualSync = () => {
    if (syncDisabled) return;
    void onManualSyncNow();
  };

  const handleResetClick = async () => {
    if (!onResetOfflineCache || resetBusy) return;
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setResetBusy(true);
    try {
      await onResetOfflineCache();
    } finally {
      setResetBusy(false);
      setConfirmReset(false);
    }
  };

  const clientDiagnosticCount = isAdmin ? getClientDiagnostics().length : 0;

  const getDiagnosticReport = () =>
    buildDiagnosticReportText({
      syncErrors,
      isOnline,
      persistenceMode: firestorePersistenceMode,
      pendingWriteCount,
    });

  const handleCopyDiagnostics = async () => {
    const reportText = getDiagnosticReport();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(reportText);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = reportText;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setDiagnosticsCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setDiagnosticsCopied(false);
        copiedTimerRef.current = null;
      }, 2000);
    } catch {
      setDiagnosticsCopied(false);
    }
  };

  const handleDownloadDiagnostics = () => {
    const reportText = getDiagnosticReport();
    const dateStamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([reportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hm-traders-diagnostics-${dateStamp}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Firebase Sync Control Panel"
      data-testid="sync-control-panel"
      className="fixed inset-x-3 top-16 z-50 flex max-h-[calc(100vh-5rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5 dark:border-slate-700/80 dark:bg-slate-900 dark:ring-white/10 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[390px] sm:max-h-[calc(100vh-5.5rem)]"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Firebase Sync Control
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                isOnline
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {isOnline ? (
                <Wifi className="h-2.5 w-2.5" aria-hidden="true" />
              ) : (
                <WifiOff className="h-2.5 w-2.5" aria-hidden="true" />
              )}
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Real-time cloud backup &amp; offline write queue monitor
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Firebase Sync Control Panel"
          className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-700 dark:hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5">
        {/* Connection & Persistence Row */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Firestore Status
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${connectionStatus.badgeClass}`}
            >
              <ConnectionIcon
                className={`h-3 w-3 shrink-0 ${
                  connectionStatus.label === 'Syncing...' ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              {connectionStatus.label}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200/80 pt-2 text-xs dark:border-slate-700/70">
            <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Persistence Mode
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {persistenceLabel}
            </span>
          </div>
        </div>

        {/* Stat Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Pending Writes
            </div>
            <div
              data-testid="sync-pending-count"
              className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                pendingWriteCount > 0
                  ? 'text-blue-700 dark:text-blue-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {pendingWriteCount}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Last Successful Sync
            </div>
            <div
              data-testid="sync-last-synced"
              className="mt-1.5 text-xs font-semibold leading-snug text-slate-800 dark:text-slate-200"
            >
              {formatLastSyncedLabel(lastSyncedAt)}
            </div>
          </div>
        </div>

        {/* Manual Sync Now Button */}
        <div>
          <button
            type="button"
            data-testid="manual-sync-now-btn"
            disabled={syncDisabled}
            onClick={handleManualSync}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            {syncBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{syncBusy ? 'Syncing with Firebase...' : 'Sync Now'}</span>
          </button>
          {!isOnline && (
            <p className="mt-1.5 text-center text-[11px] text-amber-700 dark:text-amber-400">
              You are offline — changes are safely queued and will sync automatically.
            </p>
          )}
          {isOnline && !cloudSignedIn && (
            <p className="mt-1.5 text-center text-[11px] text-slate-500 dark:text-slate-400">
              Sign in to Cloud Sync to flush or pull data from Firebase.
            </p>
          )}
        </div>

        {/* Sync Error Log */}
        <section aria-label="Sync Error Log" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              Sync Error Log
              {syncErrors.length > 0 && (
                <span className="ml-1.5 rounded-full bg-red-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-red-700 dark:bg-red-950/70 dark:text-red-300">
                  {syncErrors.length}
                </span>
              )}
            </h3>
            {syncErrors.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="sync-retry-btn"
                  disabled={syncDisabled}
                  onClick={handleManualSync}
                  className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${syncBusy ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  Retry Now
                </button>
                <button
                  type="button"
                  onClick={onClearSyncErrors}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  Clear Log
                </button>
              </div>
            )}
          </div>

          {syncErrors.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200/90 bg-emerald-50/70 px-3 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>No sync or security rule errors.</span>
            </div>
          ) : (
            <ul className="max-h-48 space-y-2 overflow-y-auto pr-0.5">
              {syncErrors.map((entry) => (
                <li
                  key={entry.id}
                  className="rounded-lg border border-red-200/80 bg-red-50/60 p-2.5 text-xs dark:border-red-900/60 dark:bg-red-950/35"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="rounded bg-red-100 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-red-800 dark:bg-red-900/60 dark:text-red-200">
                        {entry.operation}
                      </span>
                      {entry.path && (
                        <span
                          title={entry.path}
                          className="truncate font-mono text-[10px] text-red-700/90 dark:text-red-300/90"
                        >
                          {entry.path}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-red-600/80 dark:text-red-400/80">
                      {formatErrorTimestamp(entry.timestamp)}
                    </span>
                  </div>
                  <p className="mt-1 break-words text-[11px] leading-snug text-red-900 dark:text-red-200">
                    {entry.message}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Admin-Only Diagnostics Section */}
        {isAdmin && (
          <section
            aria-label="Diagnostics"
            data-testid="sync-diagnostics-section"
            className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Diagnostics
              </h3>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                {clientDiagnosticCount} client · {syncErrors.length} sync
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="copy-diagnostics-btn"
                onClick={() => void handleCopyDiagnostics()}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
              >
                {diagnosticsCopied ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    <span>Copy Diagnostics</span>
                  </>
                )}
              </button>
              <button
                type="button"
                data-testid="download-diagnostics-btn"
                onClick={handleDownloadDiagnostics}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>Download Log</span>
              </button>
            </div>
          </section>
        )}
      </div>

      {/* Footer Maintenance Action */}
      {onResetOfflineCache && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
          {confirmReset ? (
            <div className="space-y-2">
              <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                Clears local IndexedDB cache and reloads the app. Unsynced online data may need re-login.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={() => void handleResetClick()}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 dark:bg-red-600 dark:hover:bg-red-500"
                >
                  {resetBusy ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  )}
                  {resetBusy ? 'Resetting...' : 'Confirm Reset & Reload'}
                </button>
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={() => setConfirmReset(false)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleResetClick()}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-amber-700/80 dark:hover:bg-amber-950/50 dark:hover:text-amber-300"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Reset Local Cache &amp; Reload
            </button>
          )}
        </div>
      )}
    </div>
  );
}
