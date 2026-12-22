import { useEffect, useState } from 'react';
import {
  FileText,
  LayoutDashboard,
  Menu,
  Moon,
  Package,
  Settings,
  ShoppingCart,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type { CompanyProfile, ViewId } from '../types/models';
import type { ThemeMode } from '../utils/theme';
import { BrandLogo } from './BrandLogo';

interface AppShellProps {
  activeView: ViewId;
  company: CompanyProfile;
  lowStockCount: number;
  theme: ThemeMode;
  showTopNewInvoice?: boolean;
  onToggleTheme: () => void;
  onNavigate: (view: ViewId) => void;
  onQuickNewInvoice: () => void;
  onQuickNewPurchase: () => void;
  onOpenSettings: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: ViewId; label: string; shortcut: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', shortcut: 'D', icon: LayoutDashboard },
  { id: 'inventory', label: 'Inventory', shortcut: 'I', icon: Package },
  { id: 'sales', label: 'Sales & Invoices', shortcut: 'S', icon: FileText },
  { id: 'purchases', label: 'Purchases', shortcut: 'B', icon: ShoppingCart },
  { id: 'accounts', label: 'Accounts Ledger', shortcut: 'A', icon: Users },
];

export function AppShell({
  activeView,
  company,
  lowStockCount,
  theme,
  showTopNewInvoice = true,
  onToggleTheme,
  onNavigate,
  onQuickNewInvoice,
  onQuickNewPurchase,
  onOpenSettings,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Global keyboard shortcuts when user is not typing in a field or interacting with a modal dialog
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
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
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onNavigate, onQuickNewInvoice, onQuickNewPurchase]);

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
        {NAV_ITEMS.map((item) => {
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
      </nav>

      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            onOpenSettings();
          }}
          className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <Settings className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
          Company Settings
        </button>
        <p className="mt-2 px-3 text-[11px] text-slate-400 whitespace-nowrap dark:text-slate-500">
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
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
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

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white whitespace-nowrap"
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
                className="rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap"
              >
                New Invoice
              </button>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
