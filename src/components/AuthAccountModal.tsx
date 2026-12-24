import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type { UserProfile } from '../types/models';
import {
  changeCurrentUserPassword,
  hasPasswordProvider,
  sendPasswordReset,
  signInWithEmail,
} from '../store/firebaseUsers';

interface AuthAccountModalProps {
  open: boolean;
  cloudUser: User | null;
  userProfile: UserProfile | null;
  onClose: () => void;
  onSignInGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export function AuthAccountModal({
  open,
  cloudUser,
  userProfile,
  onClose,
  onSignInGoogle,
  onSignOut,
  onToast,
}: AuthAccountModalProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (open) {
      setError('');
      setInfo('');
      setPassword('');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const canChangePassword = hasPasswordProvider(cloudUser);

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!email.trim() || !password) {
      setError('Enter both email address and password.');
      return;
    }
    setBusy(true);
    try {
      await signInWithEmail(email, password);
      onToast('Signed in to H.M TRADERS Cloud Sync');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setError('');
    setInfo('');
    const targetEmail = cloudUser?.email || email.trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      setError('Enter your account email address above, then click Forgot Password.');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordReset(targetEmail);
      setInfo(`Password reset link sent to ${targetEmail}. Check Inbox or Spam folder.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!currentPassword || !newPassword) {
      setError('Enter your current password and new password.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      await changeCurrentUserPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setInfo('Password updated successfully.');
      onToast('Account password updated');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleClick = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await onSignInGoogle();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-account-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h2
              id="auth-account-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {cloudUser ? 'Cloud Account & Security' : 'Sign In — Cloud Sync'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close account modal"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {info && (
            <div
              role="status"
              className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              {info}
            </div>
          )}

          {!cloudUser ? (
            <>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Sign in with your Admin or Staff account to sync inventory, billing, and ledgers securely across shop devices.
              </p>

              <form onSubmit={handleEmailSignIn} className="space-y-3" noValidate>
                <div>
                  <label
                    htmlFor="auth-email"
                    className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@hmtraders.pk"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor="auth-password"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={handleForgotPassword}
                      disabled={busy}
                      className="text-[11px] font-medium text-blue-700 hover:underline dark:text-blue-400"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    id="auth-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                  )}
                  Sign In with Email
                </button>
              </form>

              <div className="relative py-1">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                </div>
                <div className="relative flex justify-center text-[11px] uppercase">
                  <span className="bg-white px-2 text-slate-400 dark:bg-slate-900">or</span>
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleClick}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <ShieldCheck className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                Continue with Google (Admin)
              </button>
            </>
          ) : (
            <>
              <div className="rounded-md border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {userProfile?.name || cloudUser.displayName || 'Signed-in User'}
                    </p>
                    <p className="truncate font-mono text-xs text-slate-600 dark:text-slate-400">
                      {cloudUser.email}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                      userProfile?.role === 'staff'
                        ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-300'
                    }`}
                  >
                    {userProfile?.role === 'staff' ? 'Staff' : 'Admin'}
                  </span>
                </div>
                {userProfile?.workspaceId && (
                  <p className="mt-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Workspace: {userProfile.workspaceId.slice(0, 14)}…
                  </p>
                )}
              </div>

              {canChangePassword ? (
                <form
                  onSubmit={handleChangePassword}
                  className="space-y-3 rounded-md border border-slate-200 p-4 dark:border-slate-800"
                  noValidate
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <KeyRound className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                    Change Account Password
                  </div>
                  <div>
                    <label
                      htmlFor="change-cur-pw"
                      className="mb-1 block text-xs text-slate-600 dark:text-slate-400"
                    >
                      Current Password
                    </label>
                    <input
                      id="change-cur-pw"
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="change-new-pw"
                        className="mb-1 block text-xs text-slate-600 dark:text-slate-400"
                      >
                        New Password
                      </label>
                      <input
                        id="change-new-pw"
                        type="password"
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min 6 chars"
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="change-confirm-pw"
                        className="mb-1 block text-xs text-slate-600 dark:text-slate-400"
                      >
                        Confirm Password
                      </label>
                      <input
                        id="change-confirm-pw"
                        type="password"
                        autoComplete="new-password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                  >
                    <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Update Password
                  </button>
                </form>
              ) : (
                <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  Signed in via Google. You can also send a password reset email if you have linked an Email/Password login.
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleForgotPassword}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                >
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  Send Password Reset Email
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onSignOut();
                      onClose();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign Out
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
