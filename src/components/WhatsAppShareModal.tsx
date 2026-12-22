import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, MessageCircle, Printer, Share2, X } from 'lucide-react';
import type { CompanyProfile, Invoice } from '../types/models';
import {
  buildWhatsAppShareUrl,
  formatWhatsAppInvoiceMessage,
  normalizeWhatsAppPhone,
} from '../utils/whatsapp';

interface WhatsAppShareModalProps {
  open: boolean;
  invoice: Invoice;
  company: CompanyProfile;
  onClose: () => void;
  onPrintPdf: () => void;
}

export function WhatsAppShareModal({
  open,
  invoice,
  company,
  onClose,
  onPrintPdf,
}: WhatsAppShareModalProps) {
  const defaultMessage = useMemo(
    () => formatWhatsAppInvoiceMessage(invoice, company),
    [invoice, company],
  );

  const [phone, setPhone] = useState(invoice.customerPhone || '');
  const [message, setMessage] = useState(defaultMessage);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPhone(invoice.customerPhone || '');
    setMessage(defaultMessage);
    setCopied(false);
  }, [open, invoice.customerPhone, defaultMessage]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const normalizedPhone = normalizeWhatsAppPhone(phone);
  const whatsappUrl = buildWhatsAppShareUrl(phone, message);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: `${company.name} — Invoice #${invoice.invoiceNo}`,
        text: message,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleSavePdfFirst = () => {
    onClose();
    window.setTimeout(() => {
      onPrintPdf();
    }, 120);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-share-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <MessageCircle className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <h2 id="wa-share-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Share Invoice #{invoice.invoiceNo} on WhatsApp
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close WhatsApp share dialog"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <div>
            <label
              htmlFor="wa-phone"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Customer WhatsApp Number
            </label>
            <input
              id="wa-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 0321-4456781 (leave blank to pick contact)"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-emerald-500 dark:focus:ring-emerald-500/20"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {normalizedPhone ? (
                <>
                  Will open chat with{' '}
                  <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
                    +{normalizedPhone}
                  </span>
                </>
              ) : (
                'Leave blank to choose a contact directly inside WhatsApp.'
              )}
            </p>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="wa-message" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Message Preview
              </label>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                    <span className="text-emerald-700 dark:text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy Message
                  </>
                )}
              </button>
            </div>
            <textarea
              id="wa-message"
              rows={9}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-slate-50/50 px-3 py-2 font-mono text-xs leading-relaxed text-slate-800 focus:border-emerald-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:focus:border-emerald-500 dark:focus:bg-slate-950 dark:focus:ring-emerald-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
            <span>Need to attach the printed A4 PDF?</span>
            <button
              type="button"
              onClick={handleSavePdfFirst}
              className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:underline whitespace-nowrap dark:text-blue-400"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Save A4 PDF
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            {canNativeShare && (
              <button
                type="button"
                onClick={handleNativeShare}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
                Share via Device
              </button>
            )}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 whitespace-nowrap dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              Open in WhatsApp
              <ExternalLink className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
