import React, { useEffect, useRef, useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { isValidPin, verifyOwnerPin } from '../utils/accessControl';

interface PinUnlockModalProps {
  savedPin: string;
  onUnlock: () => void;
  onClose: () => void;
}

export const PinUnlockModal: React.FC<PinUnlockModalProps> = ({
  savedPin,
  onUnlock,
  onClose,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidPin(pin)) {
      setError('Enter a 4-digit numeric PIN.');
      return;
    }
    if (!verifyOwnerPin(pin, savedPin)) {
      setError('Incorrect Owner PIN. Please try again.');
      setPin('');
      inputRef.current?.focus();
      return;
    }
    onUnlock();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-unlock-title"
    >
      <div className="w-full max-w-sm overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#6D1B18]/10 text-[#6D1B18] dark:bg-amber-500/15 dark:text-amber-300">
              <Lock className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2
                id="pin-unlock-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                Unlock Owner Mode
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enter your 4-digit Owner PIN
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PIN dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label
              htmlFor="owner-pin-entry"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
            >
              4-Digit Owner PIN
            </label>
            <input
              ref={inputRef}
              id="owner-pin-entry"
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoComplete="off"
              placeholder="••••"
              value={pin}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                setPin(digits);
                if (error) setError('');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.5em] text-slate-900 focus:border-[#6D1B18] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-amber-500"
            />
            {error && (
              <p className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-400">
                {error}
              </p>
            )}
          </div>

          <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:bg-slate-800/70 dark:text-slate-400">
            Unlocking restores access to Cost Rates, Profit Reports, Bulk Price Editor, Invoice Editing/Deleting, and Company Settings.
          </p>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6D1B18] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#581512]"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Unlock Owner Mode
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
