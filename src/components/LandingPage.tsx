import { useState } from 'react';
import {
  Cloud,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  Moon,
  Package,
  Phone,
  ReceiptText,
  ShieldCheck,
  Sun,
  UserCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import type { ThemeMode } from '../utils/theme';

export interface LandingPageProps {
  companyName: string;
  tagline: string;
  address: string;
  phones: string;
  logoDataUrl: string | null;
  theme: ThemeMode;
  isOnline: boolean;
  authBusy?: boolean;
  authError?: string;
  authInfo?: string;
  onToggleTheme: () => void;
  onClearAuthMessages?: () => void;
  onSignInEmail: (email: string, password: string, loginIntent: 'admin' | 'staff') => Promise<void>;
  onSignInGoogle: () => Promise<void>;
  onSendPasswordReset: (email: string) => Promise<void>;
}

const CAPABILITY_HIGHLIGHTS = [
  {
    icon: Package,
    title: 'Wholesale Pipes & Fittings Inventory',
    description: 'Track stock by brand, size, packing, cost rate, and low-stock reorder thresholds.',
    accent: 'text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-950/60 dark:border-blue-900/60',
  },
  {
    icon: ReceiptText,
    title: 'Counter Billing & Gate Pass',
    description: 'Fast wholesale invoicing, A4 prints, PDF bills, returns, and dispatch gate passes.',
    accent: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/60 dark:border-emerald-900/60',
  },
  {
    icon: FileSpreadsheet,
    title: 'Party Udhaar Ledger & PDC Cheques',
    description: 'Real-time customer/supplier statements, aging buckets, and post-dated cheque tracking.',
    accent: 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/60 dark:border-amber-900/60',
  },
  {
    icon: Cloud,
    title: 'Offline-First PWA + Cloud Firestore Sync',
    description: 'Continue working during shop outages with automatic background cloud synchronization.',
    accent: 'text-slate-700 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-slate-800/80 dark:border-slate-700',
  },
] as const;

export function LandingPage({
  companyName,
  tagline,
  address,
  phones,
  logoDataUrl,
  theme,
  isOnline,
  authBusy = false,
  authError = '',
  authInfo = '',
  onToggleTheme,
  onClearAuthMessages,
  onSignInEmail,
  onSignInGoogle,
  onSendPasswordReset,
}: LandingPageProps) {
  const [loginTab, setLoginTab] = useState<'admin' | 'staff'>('admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localBusy, setLocalBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [localInfo, setLocalInfo] = useState('');

  const busy = authBusy || localBusy;
  const displayedError = localError || authError;
  const displayedInfo = localInfo || authInfo;

  const handleTabSwitch = (nextTab: 'admin' | 'staff') => {
    if (nextTab === loginTab) return;
    setLoginTab(nextTab);
    setLocalError('');
    setLocalInfo('');
    onClearAuthMessages?.();
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    setLocalInfo('');
    onClearAuthMessages?.();

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLocalError('Please enter a valid account email address.');
      return;
    }
    if (!password) {
      setLocalError('Please enter your account password.');
      return;
    }

    setLocalBusy(true);
    try {
      await onSignInEmail(cleanEmail, password, loginTab);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setLocalBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLocalError('');
    setLocalInfo('');
    onClearAuthMessages?.();
    setLocalBusy(true);
    try {
      await onSignInGoogle();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Google sign-in failed. Please try again.');
    } finally {
      setLocalBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    setLocalError('');
    setLocalInfo('');
    onClearAuthMessages?.();

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLocalError('Enter your account email address above, then click Forgot password.');
      return;
    }

    setLocalBusy(true);
    try {
      await onSendPasswordReset(cleanEmail);
      setLocalInfo(`Password reset link sent to ${cleanEmail}. Please check your Inbox or Spam folder.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not send password reset email.');
    } finally {
      setLocalBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Brand Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <BrandLogo logoDataUrl={logoDataUrl} size="md" />
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-slate-50">
                {companyName}
              </p>
              <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                {tagline}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span
              role="status"
              aria-live="polite"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                isOnline
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              {isOnline ? (
                <Wifi className="h-3 w-3" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3 w-3" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{isOnline ? 'Online' : 'Offline Mode'}</span>
            </span>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-8 sm:px-6 sm:py-12">
        <div className="grid w-full grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
          {/* System Overview Panel */}
          <section
            aria-labelledby="landing-overview-heading"
            className="space-y-6 lg:col-span-7"
          >
            <div className="space-y-3">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/60 dark:text-blue-300">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Authorized Trade Workspace
              </div>
              <h1
                id="landing-overview-heading"
                className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white"
              >
                Wholesale Billing, Inventory &amp; Ledger Operations
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
                Centralized shop management portal for <strong className="font-semibold text-slate-800 dark:text-slate-200">{companyName}</strong> ({tagline}). Sign in with your assigned Admin or Staff credentials to manage stock, counter bills, party ledgers, and daily cash.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {CAPABILITY_HIGHLIGHTS.map(({ icon: Icon, title, description, accent }) => (
                <article
                  key={title}
                  className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className={`mb-3 inline-flex h-9 w-9 items-center justify-center rounded-md border ${accent}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {title}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {description}
                  </p>
                </article>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-slate-200/80 bg-slate-100/70 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                <Lock className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                Role-based Admin &amp; Staff access
              </span>
              <span className="inline-flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                No public registration — invite only
              </span>
            </div>
          </section>

          {/* Login Card */}
          <section
            aria-labelledby="landing-login-heading"
            className="w-full rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="border-b border-slate-200 px-5 pt-5 pb-4 sm:px-6 dark:border-slate-800">
              <h2
                id="landing-login-heading"
                className="font-display text-lg font-bold text-slate-900 dark:text-slate-50"
              >
                Sign In to Workspace
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Select your access portal below to continue.
              </p>

              {/* Role Tabs */}
              <div
                role="tablist"
                aria-label="Login portal selection"
                className="mt-4 grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950"
              >
                <button
                  type="button"
                  role="tab"
                  id="landing-tab-admin"
                  data-testid="landing-admin-login-tab"
                  aria-selected={loginTab === 'admin'}
                  aria-controls="landing-login-panel"
                  disabled={busy}
                  onClick={() => handleTabSwitch('admin')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600/30 ${
                    loginTab === 'admin'
                      ? 'bg-white text-blue-800 shadow-xs dark:bg-slate-800 dark:text-blue-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Admin Login
                </button>
                <button
                  type="button"
                  role="tab"
                  id="landing-tab-staff"
                  data-testid="landing-staff-login-tab"
                  aria-selected={loginTab === 'staff'}
                  aria-controls="landing-login-panel"
                  disabled={busy}
                  onClick={() => handleTabSwitch('staff')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-amber-600/30 ${
                    loginTab === 'staff'
                      ? 'bg-white text-amber-800 shadow-xs dark:bg-slate-800 dark:text-amber-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Staff Login
                </button>
              </div>
            </div>

            <div
              id="landing-login-panel"
              role="tabpanel"
              aria-labelledby={loginTab === 'admin' ? 'landing-tab-admin' : 'landing-tab-staff'}
              className="space-y-4 p-5 sm:p-6"
            >
              <div
                className={`rounded-md border px-3 py-2 text-xs ${
                  loginTab === 'admin'
                    ? 'border-blue-200 bg-blue-50/70 text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200'
                    : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
                }`}
              >
                {loginTab === 'admin'
                  ? 'Full access to Approvals, Company Settings, Staff Roles, Pricing, Reports, Backups & Delete.'
                  : 'Market, Office & Shop Staff Login — add entries for Admin approval. Deleting records is Admin-only.'}
              </div>

              {displayedError && (
                <div
                  role="alert"
                  className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                >
                  {displayedError}
                </div>
              )}

              {displayedInfo && (
                <div
                  role="status"
                  className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                >
                  {displayedInfo}
                </div>
              )}

              <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
                <div>
                  <label
                    htmlFor="landing-email"
                    className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Email Address
                  </label>
                  <input
                    id="landing-email"
                    type="email"
                    autoComplete="username"
                    required
                    disabled={busy}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (localError) setLocalError('');
                    }}
                    placeholder={loginTab === 'admin' ? 'admin@hmtraders.pk' : 'staff@hmtraders.pk'}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor="landing-password"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handlePasswordReset}
                      className="text-[11px] font-medium text-blue-700 hover:underline focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:opacity-60 dark:text-blue-400"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="landing-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      disabled={busy}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (localError) setLocalError('');
                      }}
                      placeholder="Enter your password"
                      className="w-full rounded-md border border-slate-300 bg-white py-2 pr-10 pl-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/30 dark:hover:text-slate-200"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600/40 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                  )}
                  {loginTab === 'admin' ? 'Sign In as Admin' : 'Sign In as Staff'}
                </button>
              </form>

              {loginTab === 'admin' && (
                <>
                  <div className="relative py-0.5">
                    <div className="absolute inset-0 flex items-center" aria-hidden="true">
                      <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                    </div>
                    <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
                      <span className="bg-white px-2 text-slate-400 dark:bg-slate-900">or</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGoogleSignIn}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    <ShieldCheck className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                    Continue with Google (Whitelisted Admin)
                  </button>
                </>
              )}

              <p className="border-t border-slate-200 pt-3 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Accounts are provisioned exclusively by H.M Traders Admin.
              </p>
            </div>
          </section>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:text-slate-400">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
            {address && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>{address}</span>
              </span>
            )}
            {phones && (
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>{phones}</span>
              </span>
            )}
          </div>
          <p className="shrink-0 text-[11px] text-slate-400 dark:text-slate-500">
            Production Trade Portal · Hosted on Netlify &amp; Firebase
          </p>
        </div>
      </footer>
    </div>
  );
}
