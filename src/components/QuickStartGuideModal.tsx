import React, { useEffect } from 'react';
import { X, Printer, BookOpen, ShieldCheck, HardDriveDownload, AlertTriangle, PhoneCall, Globe } from 'lucide-react';
import { HOSTING_METADATA } from '../firebase';

interface QuickStartGuideModalProps {
  open: boolean;
  onClose: () => void;
  companyName: string;
  companyPhone?: string;
}

export const QuickStartGuideModal: React.FC<QuickStartGuideModalProps> = ({
  open,
  onClose,
  companyName,
  companyPhone,
}) => {
  useEffect(() => {
    const cleanup = () => {
      document.body.classList.remove('printing-quick-start-guide');
    };
    window.addEventListener('afterprint', cleanup);
    return () => {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
    };
  }, []);

  if (!open) return null;

  const handlePrint = () => {
    document.body.classList.add('printing-quick-start-guide');
    window.setTimeout(() => {
      window.print();
    }, 60);
  };

  return (
    <div
      data-testid="quick-start-guide-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6 backdrop-blur-xs overflow-y-auto"
    >
      <div className="quick-start-print-sheet relative w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden my-auto">
        {/* Top Action Bar (hidden on print) */}
        <div className="print:hidden flex items-center justify-between gap-3 px-5 py-3.5 bg-slate-900 text-white border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-sm font-bold tracking-tight">1-Page Printable Quick-Start Guide</h2>
              <p className="text-[11px] text-slate-300">Formatted to print cleanly on a single A4 page for counter staff & owner</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              data-testid="print-quick-start-btn"
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print 1-Page Guide
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Quick-Start Guide"
              className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Content */}
        <div className="p-6 sm:p-7 space-y-4 text-slate-800 dark:text-slate-100 max-h-[82vh] overflow-y-auto print:max-h-none print:overflow-visible print:p-5 print:text-black print:bg-white">
          {/* Header Banner */}
          <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 dark:border-slate-600 pb-3 print:border-slate-900">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-amber-600 print:text-slate-700">
                Operator & Owner Desk Sheet
              </p>
              <h1 className="text-xl font-black tracking-tight text-slate-900 dark:text-white print:text-black">
                {companyName || 'H.M TRADERS'} — Quick-Start Operations Guide
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-300 print:text-slate-700 mt-0.5">
                Inventory, Wholesale Billing, Accounts Ledger & Cloud Backup · {companyPhone ? `Shop: ${companyPhone}` : 'Live Web App'}
              </p>
            </div>
            <div className="text-right text-[11px] leading-tight shrink-0">
              <div className="font-bold text-slate-900 dark:text-white print:text-black flex items-center justify-end gap-1">
                <Globe className="w-3.5 h-3.5 text-emerald-600 print:text-slate-800" />
                {HOSTING_METADATA.liveUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}
              </div>
              <div className="text-slate-500 dark:text-slate-400 print:text-slate-700 mt-0.5">
                Works Online & Offline (PWA)
              </div>
            </div>
          </div>

          {/* 2-Column Main Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:grid-cols-2 print:gap-3.5">
            {/* Section 1: Daily Operations */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 print:border-slate-400 print:rounded-lg">
              <div className="flex items-center gap-2 mb-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 print:text-black shrink-0" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white print:text-black">
                  1. Daily Shop Workflow
                </h3>
              </div>
              <ol className="space-y-1.5 text-[11.5px] leading-snug list-decimal pl-4 text-slate-700 dark:text-slate-300 print:text-slate-900">
                <li>
                  <strong className="text-slate-900 dark:text-white print:text-black">Stock-In (Purchases):</strong> Open <em>Purchases</em> → Select Supplier → Add items with positive Qty & Rate. Stock increments automatically and supplier ledger updates.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white print:text-black">Billing (Sales Invoices):</strong> Open <em>Sales & Invoices</em> → Choose Customer → Add items. Tracked items cannot be oversold beyond stock. Enter <em>Cash / Received Now</em> for partial payments; the balance posts to Customer Udhaar automatically.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white print:text-black">Sales Returns:</strong> Open <em>Sales → Returns</em> and choose <strong>Resellable</strong> (restores stock + credits customer) or <strong>Damaged / Defective</strong> (credits customer only; keeps stock clean).
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white print:text-black">End-of-Day Closing:</strong> Open <em>Cash Book & Reports → Daily Cash Book</em>. Verify <strong>Gross Sales, Discounts, Returns, Net Sales, Cash Collected & Credit/Udhaar</strong> before locking counter cash.
                </li>
              </ol>
            </section>

            {/* Section 2: Backup, Restore & Roles */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 print:border-slate-400 print:rounded-lg">
              <div className="flex items-center gap-2 mb-2">
                <HardDriveDownload className="w-4 h-4 text-blue-600 print:text-black shrink-0" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white print:text-black">
                  2. Weekly Backup, Restore & Staff Roles
                </h3>
              </div>
              <ul className="space-y-1.5 text-[11.5px] leading-snug list-disc pl-4 text-slate-700 dark:text-slate-300 print:text-slate-900">
                <li>
                  <strong className="text-slate-900 dark:text-white print:text-black">One-Click Full Backup (Weekly):</strong> Owner opens <em>Settings → Backup, Wipe & Hosting</em> → Click <strong>Download Full Cloud Backup (.json)</strong>. Save a copy to USB or Google Drive every Saturday evening.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white print:text-black">Safe Restore:</strong> In the same tab, choose a verified backup file, review the preview record counts, type <code className="font-mono font-bold">RESTORE</code>, and confirm.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white print:text-black">Staff Accounts & Limits:</strong> Owner creates Staff logins inside <em>Settings → Users & Staff</em>. Staff can create bills, purchases, receipts, and returns up to the configured <em>Max Staff Discount %</em>, but <strong>cannot delete records, view profit margins, or wipe data</strong>.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white print:text-black">Deactivate Former Staff:</strong> Toggle a staff account to <em>Inactive</em> in <em>Users & Staff</em> — cloud access revokes immediately.
                </li>
              </ul>
            </section>
          </div>

          {/* Section 3: Troubleshooting & Common Fixes */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 print:border-slate-400 print:rounded-lg">
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 print:text-black shrink-0" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white print:text-black">
                3. Quick Fixes for Common Issues
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11.5px] leading-snug print:grid-cols-3">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5 print:bg-slate-50 print:border print:border-slate-300">
                <p className="font-bold text-slate-900 dark:text-white print:text-black mb-0.5">Internet Disconnected?</p>
                <p className="text-slate-600 dark:text-slate-300 print:text-slate-800">
                  Continue billing normally. The app queues invoices & receipts locally and auto-syncs to Cloud Firestore as soon as internet returns.
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5 print:bg-slate-50 print:border print:border-slate-300">
                <p className="font-bold text-slate-900 dark:text-white print:text-black mb-0.5">Forgot / Change Password?</p>
                <p className="text-slate-600 dark:text-slate-300 print:text-slate-800">
                  Click the sidebar account card to open <em>Account & Sign-In</em>. Use <strong>Forgot Password</strong> for email reset or <strong>Change Password</strong> when signed in.
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5 print:bg-slate-50 print:border print:border-slate-300">
                <p className="font-bold text-slate-900 dark:text-white print:text-black mb-0.5">Invoice Print Cut Off?</p>
                <p className="text-slate-600 dark:text-slate-300 print:text-slate-800">
                  In Chrome print preview, set Paper Size to <strong>A4</strong>, Scale to <strong>Default (100%)</strong>, and enable <strong>Background Graphics</strong> for the letterhead banner.
                </p>
              </div>
            </div>
          </section>

          {/* Footer: Technical Support Partner */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 rounded-xl bg-slate-900 text-white px-4 py-3 print:bg-slate-100 print:text-black print:border print:border-slate-900">
            <div className="flex items-center gap-2.5">
              <PhoneCall className="w-4 h-4 text-amber-400 print:text-black shrink-0" />
              <div className="text-xs">
                <span className="font-extrabold">Technical Support & Maintenance: </span>
                <span className="font-bold text-amber-300 print:text-black">{HOSTING_METADATA.supportAgency}</span>
                <span className="mx-1.5 opacity-60">•</span>
                <span className="font-mono font-bold">{HOSTING_METADATA.supportPhone}</span>
              </div>
            </div>
            <div className="text-[11px] text-slate-300 print:text-slate-800">
              {HOSTING_METADATA.supportHours} · Hosted on Netlify + Firebase
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
