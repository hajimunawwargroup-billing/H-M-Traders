import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Camera,
  ChevronDown,
  ClipboardCheck,
  Cloud,
  Eye,
  FileText,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  Package,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Sun,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import type { UsePWAInstallResult } from '../hooks/usePWAInstall';
import type {
  AppAccessMode,
  CompanyProfile,
  SyncErrorEntry,
  UserRole,
  ViewId,
} from '../types/models';
import {
  resolveConnectivityStatus,
  type CloudSyncState,
} from '../utils/networkStatus';
import { getRoleDisplayLabel, getRoleShortLabel } from '../utils/adminWhitelist';
import type { ThemeMode } from '../utils/theme';
import { BrandLogo } from './BrandLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { SyncControlPanel } from './SyncControlPanel';

export type { CloudSyncState };

export interface AppShellProps {
  activeView: ViewId;
  company: CompanyProfile;
  lowStockCount: number;
  pendingApprovalCount?: number;
  unreadChatCount?: number;
  pendingBillPhotoCount?: number;
  pendingOrderSlipCount?: number;
  openCeoDirectiveCount?: number;
  theme: ThemeMode;
  isOnline: boolean;
  hasPendingOfflineWrites?: boolean;
  pendingWriteCount?: number;
  lastSyncedAt?: string | null;
  firestorePersistenceMode?: string;
  syncErrors?: SyncErrorEntry[];
  pwa: UsePWAInstallResult;
  cloudUserEmail: string | null;
  userRole?: UserRole | null;
  cloudSyncState: CloudSyncState;
  accessMode: AppAccessMode;
  canToggleAccessMode?: boolean;
  showTopNewInvoice?: boolean;
  onToggleAccessMode?: () => void;
  onManualSyncNow?: () => Promise<void>;
  onClearSyncErrors?: () => void;
  onResetOfflineCache?: () => Promise<void>;
  onToggleTheme: () => void;
  onNavigate: (view: ViewId) => void;
  onQuickNewInvoice: () => void;
  onQuickNewPurchase: () => void;
  onOpenSettings: () => void;
  onOpenQuickStartGuide: () => void;
  onOpenAiAssistant: () => void;
  onOpenAccountModal: () => void;
  onSignOutCloud: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: ViewId; label: string; shortcut: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', shortcut: 'D', icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', shortcut: 'I', icon: Package },
  { id: 'sales', label: 'Sales & Invoices', shortcut: 'S', icon: FileText },
  { id: 'purchases', label: 'Purchases', shortcut: 'B', icon: ShoppingCart },
  { id: 'accounts', label: 'Accounts Ledger', shortcut: 'A', icon: Users },
  { id: 'reports', label: 'Cash Book & Reports', shortcut: 'R', icon: BookOpen },
  { id: 'tracking', label: 'Field Tracking', shortcut: 'T', icon: MapPin },
  { id: 'chat', label: 'Team Chat', shortcut: 'C', icon: MessageSquare },
  { id: 'billPhotos', label: 'Bill Photos', shortcut: 'F', icon: Camera },
  { id: 'orderSlips', label: 'Order Slips', shortcut: 'O', icon: ClipboardCheck },
];

export function AppShell({
  activeView,
  company,
  lowStockCount,
  pendingApprovalCount = 0,
  unreadChatCount = 0,
  pendingBillPhotoCount = 0,
  pendingOrderSlipCount = 0,
  openCeoDirectiveCount = 0,
  theme,
  isOnline,
  hasPendingOfflineWrites = false,
  pendingWriteCount = 0,
  lastSyncedAt = null,
  firestorePersistenceMode,
  syncErrors = [],
  pwa,
  cloudUserEmail,
  userRole = null,
  cloudSyncState,
  accessMode,
  showTopNewInvoice = true,
  onManualSyncNow,
  onClearSyncErrors,
  onResetOfflineCache,
  onToggleTheme,
  onNavigate,
  onQuickNewInvoice,
  onQuickNewPurchase,
  onOpenSettings,
  onOpenQuickStartGuide,
  onOpenAiAssistant,
  onOpenAccountModal,
  onSignOutCloud,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [syncPanelOpen, setSyncPanelOpen] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);

  const effectivePendingWrites =
    pendingWriteCount > 0 || hasPendingOfflineWrites;

  const connectivity = resolveConnectivityStatus({
    isOnline,
    cloudSignedIn: Boolean(cloudUserEmail),
    cloudSyncState,
    hasPendingOfflineWrites: effectivePendingWrites,
  });

  const handleCloseSyncPanel = useCallback(() => {
    setSyncPanelOpen(false);
  }, []);

  const handleManualSyncNow = useCallback(async () => {
    if (!onManualSyncNow || syncBusy) return;
    setSyncBusy(true);
    try {
      await onManualSyncNow();
    } finally {
      setSyncBusy(false);
    }
  }, [onManualSyncNow, syncBusy]);

  const handleClearSyncErrors = useCallback(() => {
    onClearSyncErrors?.();
  }, [onClearSyncErrors]);

  // Global keyboard shortcuts when user is not typing in a field or interacting with a modal dialog
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (syncPanelOpen) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === '/') {
        const searchEl = document.querySelector<HTMLInputElement>('[data-global-search="true"]');
        if (searchEl) {
          e.preventDefault();
          searchEl.focus();
        }
      } else if (key === 'n') {
        e.preventDefault();
        onQuickNewInvoice();
      } else if (key === 'p') {
        e.preventDefault();
        onQuickNewPurchase();
      } else if (key === 'd') {
        onNavigate('dashboard');
      } else if (key === 'i') {
        onNavigate('inventory');
      } else if (key === 's') {
        onNavigate('sales');
      } else if (key === 'b') {
        onNavigate('purchases');
      } else if (key === 'a') {
        onNavigate('accounts');
      } else if (key === 'r') {
        onNavigate('reports');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onNavigate, onQuickNewInvoice, onQuickNewPurchase, syncPanelOpen]);

  const handleNavClick = (view: ViewId) => {
    onNavigate(view);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900">
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-4 dark:border-slate-800">
        <BrandLogo logoDataUrl={company.logoDataUrl} size="md" />
        <div className="min-w-0">
          <div className="font-display truncate text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {company.name}
          </div>
          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
            {company.tagline}
          </div>
        </div>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 space-y-1 px-3 py-4">
        {NAV_ITEMS.filter((item) => {
          if (item.id === 'orderSlips' && (userRole === 'shop' || userRole === 'staff')) {
            return false;
          }
          return true;
        }).map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2.5 text-sm font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-700 dark:focus-visible:outline-blue-400 ${
                isActive
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive
                      ? 'text-white dark:text-slate-900'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                {item.label}
              </span>
              {item.id === 'inventory' && lowStockCount > 0 ? (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    isActive
                      ? 'text-amber-300 dark:text-amber-700'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {lowStockCount}
                </span>
              ) : item.id === 'chat' && unreadChatCount > 0 ? (
                <span className="rounded-full bg-blue-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  {unreadChatCount}
                </span>
              ) : item.id === 'billPhotos' && pendingBillPhotoCount > 0 ? (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  {pendingBillPhotoCount}
                </span>
              ) : item.id === 'orderSlips' && pendingOrderSlipCount > 0 ? (
                <span className="rounded-full bg-blue-700 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  {pendingOrderSlipCount}
                </span>
              ) : (
                <span
                  className={`font-mono text-[11px] ${
                    isActive
                      ? 'text-slate-400 dark:text-slate-500'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                  aria-hidden="true"
                >
                  {item.shortcut}
                </span>
              )}
            </button>
          );
        })}

        {userRole === 'admin' && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenAiAssistant();
              }}
              data-testid="sidebar-ai-assistant-btn"
              className="flex w-full items-center justify-between gap-2 rounded-md border border-blue-200/90 bg-blue-50/70 px-3 py-2.5 text-sm font-semibold text-blue-900 transition-colors hover:border-blue-300 hover:bg-blue-100/75 whitespace-nowrap dark:border-blue-800/80 dark:bg-blue-950/45 dark:text-blue-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/75"
            >
              <span className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                H.M CFO &amp; Ops AI
              </span>
              {isOnline ? (
                <span className="rounded bg-blue-700/10 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-blue-800 dark:bg-blue-400/15 dark:text-blue-300">
                  AI
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                  <WifiOff className="h-2.5 w-2.5" aria-hidden="true" />
                  Offline
                </span>
              )}
            </button>
          </div>
        )}
      </nav>

      <div className="space-y-1.5 border-t border-slate-200 p-3 dark:border-slate-800">
        <PWAInstallButton
          pwa={pwa}
          variant="sidebar"
          onAfterAction={() => setMobileMenuOpen(false)}
        />
        {cloudUserEmail ? (
          <div className="rounded-md border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/60">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAccountModal();
                }}
                data-testid="sidebar-account-btn"
                title="Manage account & password"
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-medium text-slate-800 hover:text-blue-700 dark:text-slate-200 dark:hover:text-blue-300"
              >
                <Cloud
                  className={`h-3.5 w-3.5 shrink-0 ${
                    cloudSyncState === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{cloudUserEmail}</span>
              </button>
              <button
                type="button"
                onClick={onSignOutCloud}
                aria-label="Sign out of Cloud Sync"
                title="Sign out"
                className="shrink-0 rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1 flex items-center justify-between gap-1.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {cloudSyncState === 'syncing'
                  ? 'Syncing across devices...'
                  : cloudSyncState === 'error'
                  ? 'Sync paused · Saved locally'
                  : 'Cloud Sync active'}
              </p>
              {userRole && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    userRole === 'admin'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                      : userRole === 'ceo'
                        ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                        : userRole === 'market'
                          ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300'
                          : userRole === 'office'
                            ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                  }`}
                >
                  {getRoleShortLabel(userRole)}
                </span>
              )}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenAccountModal();
            }}
            data-testid="sidebar-signin-btn"
            className="flex w-full items-center gap-2.5 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-800 whitespace-nowrap dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:border-blue-800 dark:hover:bg-blue-950/40 dark:hover:text-blue-300"
          >
            <Cloud className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            Sign In / Cloud Sync
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            onOpenQuickStartGuide();
          }}
          data-testid="sidebar-quickstart-btn"
          className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <BookOpen className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          Quick-Start Guide (Print)
        </button>

        {accessMode === 'owner' && userRole === 'admin' && (
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenSettings();
            }}
            data-testid="sidebar-settings-btn"
            className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <Settings className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            Company Settings
          </button>
        )}
        <p className="px-3 text-[11px] text-slate-400 whitespace-nowrap dark:text-slate-500">
          N invoice · P purchase · / search
        </p>
      </div>
    </div>
  );

  const activeLabel = NAV_ITEMS.find((n) => n.id === activeView)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:w-[272px] lg:shrink-0 lg:border-r lg:border-slate-200 dark:lg:border-slate-800">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <button
            type="button"
            aria-label="Close navigation overlay"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-slate-900/50 dark:bg-black/70"
          />
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-3 top-3.5 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar (compact, single-row, <= 15% mobile height) */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900 sm:gap-4 sm:px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-display truncate text-sm font-bold text-slate-900 dark:text-slate-100 lg:hidden">
              {company.name}
            </span>
            <span className="hidden text-sm font-medium text-slate-600 dark:text-slate-400 lg:inline">
              {activeLabel}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Live Connectivity & Sync Status Pill + Control Panel */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setSyncPanelOpen((prev) => !prev)}
                data-testid="connectivity-status-pill"
                data-status-tone={connectivity.tone}
                aria-expanded={syncPanelOpen}
                aria-haspopup="dialog"
                title={connectivity.detail}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-blue-700 dark:focus-visible:outline-blue-400 ${
                  connectivity.tone === 'green'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/80 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/80'
                    : connectivity.tone === 'blue'
                    ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100/80 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950/80'
                    : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100/80 dark:border-amber-700/80 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-950/90'
                }`}
              >
                {connectivity.tone === 'blue' ? (
                  <Loader2 className="h-3 w-3 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      connectivity.tone === 'green'
                        ? 'bg-emerald-500'
                        : 'bg-amber-500'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span className="hidden sm:inline">{connectivity.label}</span>
                <span className="sm:hidden">
                  {connectivity.tone === 'green'
                    ? 'Online'
                    : connectivity.tone === 'blue'
                    ? 'Syncing'
                    : 'Offline'}
                </span>
                {pendingWriteCount > 0 && (
                  <span
                    className="rounded-full bg-blue-600/15 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-blue-800 dark:bg-blue-400/20 dark:text-blue-200"
                    title={`${pendingWriteCount} pending offline write${pendingWriteCount === 1 ? '' : 's'}`}
                  >
                    {pendingWriteCount}
                  </span>
                )}
                {syncErrors.length > 0 && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500"
                    aria-label={`${syncErrors.length} sync error${syncErrors.length === 1 ? '' : 's'}`}
                    title={`${syncErrors.length} sync error${syncErrors.length === 1 ? '' : 's'}`}
                  />
                )}
                <ChevronDown
                  className={`h-3 w-3 shrink-0 opacity-70 transition-transform ${
                    syncPanelOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              <SyncControlPanel
                open={syncPanelOpen}
                isOnline={isOnline}
                cloudSignedIn={Boolean(cloudUserEmail)}
                cloudSyncState={cloudSyncState}
                pendingWriteCount={pendingWriteCount}
                lastSyncedAt={lastSyncedAt}
                firestorePersistenceMode={firestorePersistenceMode}
                syncErrors={syncErrors}
                syncBusy={syncBusy}
                isAdmin={userRole === 'admin'}
                onClose={handleCloseSyncPanel}
                onManualSyncNow={handleManualSyncNow}
                onClearSyncErrors={handleClearSyncErrors}
                onResetOfflineCache={onResetOfflineCache}
              />
            </div>

            {/* Admin CEO Mentions / Directives Quick Badge */}
            {userRole === 'admin' && openCeoDirectiveCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onNavigate('dashboard');
                  window.setTimeout(() => {
                    document.getElementById('ceo-directives-panel')?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                  }, 120);
                }}
                data-testid="header-ceo-directives-badge"
                title={`${openCeoDirectiveCount} open CEO ${openCeoDirectiveCount === 1 ? 'request' : 'requests'}`}
                className="inline-flex items-center gap-1 rounded-full border border-indigo-300 bg-indigo-50 px-2 py-1 text-[11px] font-bold text-indigo-900 hover:bg-indigo-100 whitespace-nowrap dark:border-indigo-700/80 dark:bg-indigo-950/60 dark:text-indigo-300"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="font-mono tabular-nums">{openCeoDirectiveCount}</span>
                <span className="hidden md:inline">CEO</span>
              </button>
            )}

            {/* Admin Pending Approvals Quick Badge */}
            {userRole === 'admin' && pendingApprovalCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onNavigate('dashboard');
                  window.setTimeout(() => {
                    document.getElementById('pending-approvals-queue')?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                  }, 120);
                }}
                data-testid="header-approvals-badge"
                title={`${pendingApprovalCount} pending staff ${pendingApprovalCount === 1 ? 'entry' : 'entries'} awaiting Admin approval`}
                className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 whitespace-nowrap dark:border-amber-700/80 dark:bg-amber-950/60 dark:text-amber-300"
              >
                <ClipboardCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="font-mono tabular-nums">{pendingApprovalCount}</span>
                <span className="hidden md:inline">Pending</span>
              </button>
            )}

            {/* Authoritative Role Badge */}
            {userRole === 'admin' ? (
              <div
                data-testid="role-badge-admin"
                title="Signed in as verified Admin — full access, approvals & delete enabled"
                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-xs font-semibold text-emerald-800 whitespace-nowrap dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 sm:gap-1.5 sm:px-2.5"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span className="hidden sm:inline">Admin</span>
              </div>
            ) : userRole === 'ceo' ? (
              <div
                data-testid="role-badge-ceo"
                title="Signed in as CEO Watch — full executive read-only oversight"
                className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-xs font-semibold text-indigo-800 whitespace-nowrap dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-300 sm:gap-1.5 sm:px-2.5"
              >
                <Eye className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                <span>CEO Watch</span>
              </div>
            ) : (
              <div
                data-testid="staff-account-locked-badge"
                title={`Signed in as ${getRoleDisplayLabel(userRole)} — entries require Admin approval & deletion is Admin-only`}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs font-semibold text-amber-900 whitespace-nowrap dark:border-amber-700/80 dark:bg-amber-950/60 dark:text-amber-300 sm:gap-1.5 sm:px-2.5"
              >
                <Lock className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                <span>{getRoleShortLabel(userRole)}</span>
              </div>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white whitespace-nowrap sm:px-2.5"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>

            {showTopNewInvoice && (
              <button
                type="button"
                onClick={onQuickNewInvoice}
                className="rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap sm:px-3.5 sm:py-2"
              >
                <span className="sm:hidden">+ Bill</span>
                <span className="hidden sm:inline">New Invoice</span>
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1200px] flex-1 px-3 py-5 pb-24 sm:px-6 sm:py-6 lg:px-8 lg:py-8 lg:pb-8">
          {children}
        </main>

        {/* Thumb-friendly Mobile Bottom Navigation Bar */}
        <nav
          aria-label="Mobile quick navigation"
          data-testid="mobile-bottom-nav"
          className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 lg:hidden"
        >
          <div className="grid grid-cols-5">
            {(
              [
                { id: 'dashboard' as const, label: 'Home', icon: LayoutDashboard },
                { id: 'inventory' as const, label: 'Stock', icon: Package },
                { id: 'sales' as const, label: 'Sales', icon: FileText },
                { id: 'accounts' as const, label: 'Ledger', icon: Users },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition-colors ${
                    isActive
                      ? 'text-blue-700 dark:text-blue-400'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.id === 'inventory' && lowStockCount > 0 && (
                    <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-amber-500" />
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open more navigation options"
              className="relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              <Menu className="h-4.5 w-4.5" aria-hidden="true" />
              <span>More</span>
              {userRole === 'admin' && pendingApprovalCount > 0 && (
                <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-amber-500" />
              )}
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}
