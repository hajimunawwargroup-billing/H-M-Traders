import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Mail, Send, X } from 'lucide-react';
import type { CompanyProfile, Invoice, Party } from '../types/models';
import { formatCurrency, formatInvoiceDate } from '../utils/calculations';
import {
  buildInvoiceEmailUrl,
  openExternalLinkSafely,
  sendInvoiceToCustomer,
} from '../utils/customerSend';
import { generateInvoicePdfFile, triggerBlobDownload } from '../utils/pdfExport';

interface SendQueueModalProps {
  invoices: Invoice[];
  parties: Party[];
  company: CompanyProfile;
  onToast: (message: string) => void;
  onClose: () => void;
}

export const SendQueueModal: React.FC<SendQueueModalProps> = ({
  invoices,
  parties,
  company,
  onToast,
  onClose,
}) => {
  const [sentIds, setSentIds] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSendOne = async (inv: Invoice) => {
    setBusyId(inv.id);
    try {
      const party = parties.find((p) => p.id === inv.customerId);
      const result = await sendInvoiceToCustomer(inv, company, null, party?.phone || inv.customerPhone);
      if (result.method !== 'cancelled') {
        setSentIds((prev) => (prev.includes(inv.id) ? prev : [...prev, inv.id]));
      }
      if (result.method === 'desktop_whatsapp') {
        onToast(
          result.copiedToClipboard
            ? 'Invoice picture copied — press Ctrl+V in WhatsApp chat (PNG also saved)'
            : 'Invoice picture (.png) saved — attach it in the opened WhatsApp chat',
        );
      } else if (result.method === 'native_share') {
        onToast(`Shared Invoice #${inv.invoiceNo} picture`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to prepare invoice picture.');
    } finally {
      setBusyId(null);
    }
  };

  const handleEmailOne = async (inv: Invoice, email: string) => {
    setBusyId(inv.id);
    try {
      const { blob, filename } = await generateInvoicePdfFile(inv, company, null);
      triggerBlobDownload(blob, filename);
      openExternalLinkSafely(buildInvoiceEmailUrl(email, inv, company), false);
      setSentIds((prev) => (prev.includes(inv.id) ? prev : [...prev, inv.id]));
      onToast(`PDF downloaded & email draft opened for ${email}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to prepare email.');
    } finally {
      setBusyId(null);
    }
  };

  const sentCount = sentIds.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="send-queue-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <Send className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2
                id="send-queue-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                Send Selected Invoices ({sentCount}/{invoices.length} Sent)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click Send next to each customer to generate their PDF and open WhatsApp or Email
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close send queue"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
          {invoices.map((inv) => {
            const party = parties.find((p) => p.id === inv.customerId);
            const email = party?.email?.trim() || '';
            const phone = party?.phone || inv.customerPhone;
            const isSent = sentIds.includes(inv.id);
            const isBusy = busyId === inv.id;

            return (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                      Inv #{inv.invoiceNo}
                    </span>
                    <span className="truncate text-sm font-semibold text-slate-800 dark:text-slate-200">
                      {inv.customerName}
                    </span>
                    {isSent && (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Sent
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>{formatInvoiceDate(inv.date)}</span>
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {formatCurrency(inv.total)}
                    </span>
                    <span>{phone || 'No phone saved'}</span>
                    {email && <span className="text-sky-700 dark:text-sky-400">{email}</span>}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {email && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleEmailOne(inv, email)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Email
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleSendOne(inv)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-xs disabled:opacity-60 ${
                      isSent
                        ? 'bg-slate-600 hover:bg-slate-700'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Preparing...
                      </>
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" />
                        {isSent ? 'Send Again' : 'Send to Customer'}
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/80">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Desktop automatically downloads the A4 PDF and opens WhatsApp.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
