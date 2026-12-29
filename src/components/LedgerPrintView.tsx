import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, FileSpreadsheet, Loader2, Printer, RotateCcw } from 'lucide-react';
import type { CompanyProfile, LedgerEntry, Party } from '../types/models';
import { DEFAULT_LOGO_PATH } from '../store/seedData';
import { formatFixedAmount, formatInvoiceDate, getTodayIso } from '../utils/calculations';
import { buildLedgerStatement } from '../utils/ledgerReport';
import { buildPdfFilename, downloadElementAsA4Pdf } from '../utils/pdfExport';
import { BrandLogo } from './BrandLogo';

interface LedgerPrintViewProps {
  party: Party;
  entries: LedgerEntry[];
  company: CompanyProfile;
  onBack: () => void;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
}

export function LedgerPrintView({
  party,
  entries,
  company,
  onBack,
  onToast,
}: LedgerPrintViewProps) {
  const sheetRef = useRef<HTMLElement>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [letterheadError, setLetterheadError] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  useEffect(() => {
    setLetterheadError(false);
  }, [company.letterheadDataUrl]);

  const report = useMemo(
    () => buildLedgerStatement(party, entries, fromDate, toDate),
    [party, entries, fromDate, toDate],
  );

  const todayIso = getTodayIso();
  const printedDate = formatInvoiceDate(todayIso);
  const showLetterhead = Boolean(company.letterheadDataUrl) && !letterheadError;

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    if (!sheetRef.current) return;
    setPdfBusy(true);
    try {
      const filename = buildPdfFilename('statement', todayIso, party.name);
      await downloadElementAsA4Pdf(sheetRef.current, filename);
      onToast?.(`Saved ${filename}`);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not generate statement PDF.',
        'error',
      );
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      const { buildLedgerWorkbook, downloadWorkbook } = await import('../utils/excelExport');
      const wb = buildLedgerWorkbook(party, report, company);
      const filename = buildPdfFilename('statement', todayIso, party.name).replace(/\.pdf$/i, '.xlsx');
      downloadWorkbook(wb, filename);
      onToast?.(`Saved ${filename}`);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Failed to export statement Excel.',
        'error',
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Screen Toolbar */}
      <div className="no-print space-y-3 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Accounts
            </button>
            <span className="truncate text-sm font-semibold text-slate-800 dark:text-slate-200">
              {party.name} · Statement
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              Export Excel (.xlsx)
            </button>

            <button
              type="button"
              disabled={pdfBusy}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              {pdfBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Download PDF
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="stmt-from" className="text-xs font-medium text-slate-600 dark:text-slate-400">
            From
          </label>
          <input
            id="stmt-from"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-blue-500"
          />
          <label htmlFor="stmt-to" className="text-xs font-medium text-slate-600 dark:text-slate-400">
            To
          </label>
          <input
            id="stmt-to"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-blue-500"
          />
          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              All Dates
            </button>
          )}
        </div>
      </div>

      {/* Official A4 Party Ledger Statement Sheet */}
      <article
        ref={sheetRef}
        aria-label={`Account statement for ${party.name}`}
        className="print-sheet mx-auto flex min-h-[1080px] max-w-[820px] flex-col rounded-sm border border-slate-300 bg-white px-8 py-6 text-black shadow-xs sm:px-10 sm:py-7 dark:border-slate-700"
      >
        {/* H.M TRADERS Official Full-Width Letterhead Banner */}
        <header className="w-full">
          {showLetterhead ? (
            <div className="w-full overflow-hidden">
              <img
                src={company.letterheadDataUrl!}
                alt={`${company.name} — ${company.tagline}`}
                referrerPolicy="no-referrer"
                onError={() => setLetterheadError(true)}
                className="block h-auto w-full object-contain"
              />
            </div>
          ) : (
            <div className="border-b-[3px] border-black pb-3">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <BrandLogo logoDataUrl={company.logoDataUrl || DEFAULT_LOGO_PATH} size="lg" />
                  <div>
                    <div className="text-xs text-black">{company.address}</div>
                    <div className="font-mono text-xs text-black">{company.phones}</div>
                  </div>
                </div>
                <h1 className="font-display text-4xl font-extrabold tracking-tight text-[#6D1B18]">
                  {company.name}
                </h1>
              </div>
              <p className="mt-2 text-center text-base font-bold text-black">{company.tagline}</p>
            </div>
          )}
        </header>

        {/* Statement Title & Account Details */}
        <section className="mt-7 flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="sm:w-[60%]">
            <h2 className="text-[22px] font-normal leading-tight text-black">
              Account Statement
            </h2>
            <p className="mt-1.5 text-[14px] font-bold text-black">
              {party.name}
              {party.urduName && (
                <>
                  {' '}
                  <span dir="rtl" lang="ur" className="inline-block font-normal leading-tight">
                    ({party.urduName})
                  </span>
                </>
              )}
            </p>
            {(party.address || party.city) && (
              <p className="mt-0.5 text-[12px] text-black">
                {[party.address, party.city].filter(Boolean).join(', ')}
              </p>
            )}
            {party.phone && (
              <p className="mt-0.5 text-[12px] text-black tabular-nums">Ph: {party.phone}</p>
            )}
          </div>

          <div className="space-y-0.5 text-[13px] leading-[1.45] text-black sm:w-[40%] sm:pt-5">
            <div>
              <span className="font-bold">Account No</span>{' '}
              <span className="tabular-nums">{party.accountNo || '—'}</span>
            </div>
            <div>
              <span className="font-bold">Account Type</span>{' '}
              <span>{party.type === 'customer' ? 'Customer' : 'Supplier'}</span>
            </div>
            <div>
              <span className="font-bold">Period</span>{' '}
              <span className="tabular-nums">{report.periodLabel}</span>
            </div>
            <div>
              <span className="font-bold">Printed Date</span>{' '}
              <span className="tabular-nums">{printedDate}</span>
            </div>
          </div>
        </section>

        {/* Black-Bordered Official Ledger Table */}
        <section className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[580px] border-collapse border border-black text-[12.5px] text-black">
            <thead>
              <tr className="bg-white text-black">
                <th className="w-[14%] border border-black px-2 py-1.5 text-left font-bold whitespace-nowrap">
                  Date
                </th>
                <th className="w-[13%] border border-black px-2 py-1.5 text-left font-bold whitespace-nowrap">
                  Ref No.
                </th>
                <th className="w-[34%] border border-black px-2 py-1.5 text-left font-bold">
                  Particulars
                </th>
                <th className="w-[13%] border border-black px-2 py-1.5 text-right font-bold whitespace-nowrap">
                  Debit
                </th>
                <th className="w-[13%] border border-black px-2 py-1.5 text-right font-bold whitespace-nowrap">
                  Credit
                </th>
                <th className="w-[13%] border border-black px-2 py-1.5 text-right font-bold whitespace-nowrap">
                  Balance
                </th>
              </tr>
            </thead>
            <tbody>
              {report.entries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="border border-black px-3 py-6 text-center text-slate-600">
                    No ledger entries in the selected period.
                  </td>
                </tr>
              ) : (
                report.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="border border-black px-2 py-1.5 text-left tabular-nums whitespace-nowrap">
                      {formatInvoiceDate(entry.date)}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-left tabular-nums whitespace-nowrap">
                      {entry.refNo}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-left">
                      {entry.description}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {entry.debit > 0 ? formatFixedAmount(entry.debit) : '0.00'}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {entry.credit > 0 ? formatFixedAmount(entry.credit) : '0.00'}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right font-medium tabular-nums">
                      {formatFixedAmount(entry.runningBalance)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 font-bold text-black">
                <td colSpan={3} className="border border-black px-2 py-1.5 text-right">
                  Total
                </td>
                <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                  {formatFixedAmount(report.totalDebit)}
                </td>
                <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                  {formatFixedAmount(report.totalCredit)}
                </td>
                <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                  {formatFixedAmount(report.closingBalance)}
                </td>
              </tr>
            </tfoot>
          </table>
        </section>

        {/* Closing Summary matching Invoice Totals Styling */}
        <section className="print-break-inside-avoid mt-5">
          <div className="ml-auto w-full sm:w-[68%]">
            <div className="grid grid-cols-[1fr_auto] items-baseline gap-6 pb-1 text-[13px] text-black">
              <span className="text-right pr-6">Total Debit:</span>
              <span className="min-w-[130px] text-right tabular-nums">
                {formatFixedAmount(report.totalDebit)}
              </span>
            </div>
            <div className="grid grid-cols-[1fr_auto] items-baseline gap-6 pb-1.5 text-[13px] text-black">
              <span className="text-right pr-6">Total Credit:</span>
              <span className="min-w-[130px] text-right tabular-nums">
                {formatFixedAmount(report.totalCredit)}
              </span>
            </div>

            <div className="border-t border-slate-400" />

            <div className="grid grid-cols-[1fr_auto] items-baseline gap-6 py-1.5 text-[16px] font-bold text-black">
              <span className="text-right pr-6">
                Closing Balance ({report.closingStatusLabel}):
              </span>
              <span className="min-w-[130px] text-right tabular-nums whitespace-nowrap">
                Rs. {formatFixedAmount(Math.abs(report.closingBalance))}
              </span>
            </div>

            <div className="border-t border-slate-400" />
          </div>

          <p className="mt-2 text-[13px] leading-relaxed text-black">
            <span className="font-bold mr-2">Balance in Words</span>
            <span>{report.closingInWords}</span>
          </p>
        </section>

        {/* Signature Lines */}
        <section className="print-break-inside-avoid mt-16">
          <div className="grid grid-cols-2 gap-10">
            <div>
              <div className="min-h-[22px] pb-1 text-center text-[13px] font-bold uppercase tracking-wide text-black">
                {company.preparedByName}
              </div>
              <div className="border-t border-black pt-1 text-center text-[13px] font-bold text-black">
                {company.preparedByLabel}
              </div>
            </div>

            <div>
              <div className="min-h-[22px] pb-1 text-center text-[13px] font-bold uppercase tracking-wide text-black">
                {company.approvedByName}
              </div>
              <div className="border-t border-black pt-1 text-center text-[13px] font-bold text-black">
                {company.approvedByLabel}
              </div>
            </div>
          </div>

          <div className="mt-8 border-t border-black" />
        </section>

        <footer className="mt-auto pt-12 text-right text-[12px] text-black">
          Page 1
        </footer>
      </article>
    </div>
  );
}
