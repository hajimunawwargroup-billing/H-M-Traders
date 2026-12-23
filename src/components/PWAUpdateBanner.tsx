import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';

export function PWAUpdateBanner() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    let intervalId: number | undefined;
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        // Periodically check for updates while online without interrupting active counter work
        intervalId = window.setInterval(() => {
          if (navigator.onLine) {
            void registration.update();
          }
        }, 60 * 60 * 1000);
      },
    });
    updateSwRef.current = updateSW;

    return () => {
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
    };
  }, []);

  if (!needRefresh) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="pwa-update-banner"
      className="no-print fixed bottom-5 left-5 z-50 flex items-center gap-3 rounded-lg border border-blue-200 bg-white px-3.5 py-2.5 text-xs text-slate-900 shadow-lg dark:border-blue-800 dark:bg-slate-900 dark:text-slate-100"
    >
      <span className="h-2 w-2 shrink-0 rounded-full bg-blue-600 dark:bg-blue-400" aria-hidden="true" />
      <span className="font-medium">New version available</span>
      <button
        type="button"
        onClick={() => {
          void updateSwRef.current?.(true);
        }}
        className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
      >
        <RefreshCw className="h-3 w-3" aria-hidden="true" />
        Reload
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        aria-label="Dismiss update notification"
        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
