import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, MessageCircle, X } from 'lucide-react';
import type { Cheque, CompanyProfile, Party } from '../types/models';
import {
  formatBouncedChequeMessage,
  formatOverdueReminderMessage,
  type CustomerAgingRow,
  type ReminderLanguage,
} from '../utils/aging';
import { buildWhatsAppShareUrl, normalizeWhatsAppPhone } from '../utils/whatsapp';

export type ReminderModalTarget =
  | { kind: 'overdue'; row: CustomerAgingRow }
  | { kind: 'bounced_cheque'; cheque: Cheque; party?: Party };

interface OverdueReminderModalProps {
  target: ReminderModalTarget;
  company: CompanyProfile;
  onClose: () => void;
}

export const OverdueReminderModal: React.FC<OverdueReminderModalProps> = ({
  target,
  company,
  onClose,
}) => {
  const initialPhone =
    target.kind === 'overdue' ? target.row.party.phone : target.party?.phone ?? '';
  const partyLabel =
    target.kind === 'overdue' ? target.row.party.name : target.cheque.partyName;

  const [lang, setLang] = useState<ReminderLanguage>('en');
  const [phone, setPhone] = useState(initialPhone);
  const [message, setMessage] = useState(() =>
    target.kind === 'overdue'
      ? formatOverdueReminderMessage(target.row, company, 'en')
      : formatBouncedChequeMessage(target.cheque, target.party, company, 'en'),
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const next =
      target.kind === 'overdue'
        ? formatOverdueReminderMessage(target.row, company, lang)
        : formatBouncedChequeMessage(target.cheque, target.party, company, lang);
    setMessage(next);
  }, [lang, target, company]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const normalizedPhone = normalizeWhatsAppPhone(phone);
  const whatsappUrl = buildWhatsAppShareUrl(phone, message);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard is unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whatsapp-reminder-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <MessageCircle className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2
                id="whatsapp-reminder-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                {target.kind === 'overdue'
                  ? 'WhatsApp Payment Reminder'
                  : 'WhatsApp Bounced Cheque Alert'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{partyLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reminder dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {/* Language toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Message Language
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  lang === 'en'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLang('roman_ur')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  lang === 'roman_ur'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Roman Urdu
              </button>
            </div>
          </div>

          {/* Phone number */}
          <div>
            <label
              htmlFor="reminder-phone"
              className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
            >
              <span>WhatsApp Number</span>
              {normalizedPhone && (
                <span className="font-mono text-[11px] font-medium normal-case text-emerald-700 dark:text-emerald-400">
                  +{normalizedPhone}
                </span>
              )}
            </label>
            <input
              id="reminder-phone"
              type="tel"
              placeholder="e.g. 0300-1234567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {/* Editable message preview */}
          <div>
            <label
              htmlFor="reminder-message"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
            >
              Message Preview (Editable)
            </label>
            <textarea
              id="reminder-message"
              rows={10}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 font-sans text-xs leading-relaxed text-slate-800 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:focus:bg-slate-950"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/80">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy Text
              </>
            )}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Close
            </button>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Open in WhatsApp
              <ExternalLink className="h-3 w-3 opacity-80" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
