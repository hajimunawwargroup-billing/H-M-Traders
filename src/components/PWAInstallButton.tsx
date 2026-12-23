import { useState } from 'react';
import { Download, MonitorSmartphone, Share, X } from 'lucide-react';
import type { UsePWAInstallResult } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  pwa: UsePWAInstallResult;
  variant: 'sidebar' | 'settings';
  onAfterAction?: () => void;
}

export function PWAInstallButton({ pwa, variant, onAfterAction }: PWAInstallButtonProps) {
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  if (pwa.isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (!pwa.isInstallable || installing) return;
    setInstalling(true);
    try {
      await pwa.install();
      onAfterAction?.();
    } finally {
      setInstalling(false);
    }
  };

  const iosGuideModal = showIOSGuide ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 dark:bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-label="Install H.M TRADERS on iPhone or iPad"
    >
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Install H.M TRADERS on iPhone / iPad
          </h3>
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            aria-label="Close install instructions"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <ol className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <li>
            1. Tap the <strong className="text-slate-900 dark:text-slate-100">Share</strong> button{' '}
            <Share className="inline h-3.5 w-3.5 align-text-bottom" aria-hidden="true" /> in the
            Safari toolbar.
          </li>
          <li>
            2. Scroll down and tap{' '}
            <strong className="text-slate-900 dark:text-slate-100">Add to Home Screen</strong>.
          </li>
          <li>
            3. Tap <strong className="text-slate-900 dark:text-slate-100">Add</strong> to launch
            H.M TRADERS full-screen offline.
          </li>
        </ol>
        <button
          type="button"
          onClick={() => setShowIOSGuide(false)}
          className="mt-4 w-full rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
        >
          Got it
        </button>
      </div>
    </div>
  ) : null;

  if (variant === 'sidebar') {
    if (pwa.isInstallable) {
      return (
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleInstallClick()}
          data-testid="sidebar-install-app-btn"
          className="flex w-full items-center gap-2.5 rounded-md border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-emerald-900 transition-colors hover:border-emerald-300 hover:bg-emerald-100/80 disabled:opacity-60 whitespace-nowrap dark:border-emerald-800/70 dark:bg-emerald-950/45 dark:text-emerald-200 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/70"
        >
          <Download className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          {installing ? 'Installing...' : 'Install App'}
        </button>
      );
    }

    if (pwa.isIOS) {
      return (
        <>
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            data-testid="sidebar-install-ios-btn"
            className="flex w-full items-center gap-2.5 rounded-md border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-emerald-900 transition-colors hover:border-emerald-300 hover:bg-emerald-100/80 whitespace-nowrap dark:border-emerald-800/70 dark:bg-emerald-950/45 dark:text-emerald-200 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/70"
          >
            <Download className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            Install App
          </button>
          {iosGuideModal}
        </>
      );
    }

    return null;
  }

  // Settings variant
  return (
    <>
      <div
        data-testid="settings-install-app-card"
        className="rounded-md border border-emerald-200/90 bg-emerald-50/60 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/30"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <MonitorSmartphone
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400"
              aria-hidden="true"
            />
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Install H.M TRADERS App (Offline Ready)
              </h3>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                {pwa.isInstallable
                  ? 'Install on your Windows shop PC or Android phone for instant full-screen launch and offline billing.'
                  : pwa.isIOS
                  ? 'Add H.M TRADERS to your iPhone/iPad Home Screen for full-screen offline billing.'
                  : 'Install from your browser address bar or menu ("Install H.M TRADERS") to run offline on shop PC or Android.'}
              </p>
            </div>
          </div>

          {pwa.isInstallable && (
            <button
              type="button"
              disabled={installing}
              onClick={() => void handleInstallClick()}
              data-testid="settings-install-app-btn"
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {installing ? 'Installing...' : 'Install App'}
            </button>
          )}

          {!pwa.isInstallable && pwa.isIOS && (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              data-testid="settings-install-ios-btn"
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/60"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Install Guide
            </button>
          )}
        </div>
      </div>
      {iosGuideModal}
    </>
  );
}
