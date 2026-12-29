import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  Trash2,
} from 'lucide-react';
import type { AppAccessMode, AppState, Expense } from '../types/models';
import { getRolePermissions } from '../utils/accessControl';
import {
  formatCurrency,
  formatDisplayDate,
  getTodayIso,
} from '../utils/calculations';
import {
  buildDailyCashBook,
  buildDailyClosingSummary,
  buildProfitFinancialReport,
} from '../utils/reports';
import { buildCashBookCsv, triggerFileDownload } from '../utils/exportBackup';
import { UrduText } from './UrduText';

interface ReportsViewProps {
  state: AppState;
  accessMode?: AppAccessMode;
  onAddExpense: (defaultDate: string) => void;
  onDeleteExpense: (expense: Expense) => void;
  onUpdateOpeningCash: (amount: number) => void;
  onOpenPaymentModal: () => void;
}

type ReportsTab = 'cashbook' | 'profit';
type PeriodPreset = 'all' | 'this_month' | 'last_30';

function shiftDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function ReportsView({
  state,
  accessMode = 'owner',
  onAddExpense,
  onDeleteExpense,
  onUpdateOpeningCash,
  onOpenPaymentModal,
}: ReportsViewProps) {
  const perms = getRolePermissions(accessMode);
  const todayIso = getTodayIso();
  const [tab, setTab] = useState<ReportsTab>('cashbook');
  const [cashDate, setCashDate] = useState(todayIso);
  const [editingOpening, setEditingOpening] = useState(false);
  const [openingInput, setOpeningInput] = useState(String(state.company.openingCashBalance ?? 0));

  useEffect(() => {
    if (!perms.canViewProfit && tab === 'profit') {
      setTab('cashbook');
    }
  }, [perms.canViewProfit, tab]);

  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const effectiveRange = useMemo(() => {
    if (periodPreset === 'this_month') {
      return { from: `${todayIso.slice(0, 7)}-01`, to: todayIso };
    }
    if (periodPreset === 'last_30') {
      return { from: shiftDaysIso(todayIso, -30), to: todayIso };
    }
    return { from: fromDate, to: toDate };
  }, [periodPreset, fromDate, toDate, todayIso]);

  const cashBook = useMemo(
    () => buildDailyCashBook(state, cashDate),
    [state, cashDate],
  );

  const dailyClosing = useMemo(
    () => buildDailyClosingSummary(state, cashDate),
    [state, cashDate],
  );

  const profitReport = useMemo(
    () => buildProfitFinancialReport(state, effectiveRange.from, effectiveRange.to, todayIso),
    [state, effectiveRange.from, effectiveRange.to, todayIso],
  );

  const handleExportCashBookCsv = () => {
    const csv = buildCashBookCsv(cashBook.entries, cashDate);
    triggerFileDownload(`hm-traders-cashbook-${cashDate}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleExportCashBookExcel = async () => {
    try {
      const { buildCashBookWorkbook, downloadWorkbook } = await import('../utils/excelExport');
      const wb = buildCashBookWorkbook(cashBook, cashDate, state.company);
      downloadWorkbook(wb, `hm-traders-cashbook-${cashDate}.xlsx`);
    } catch (err) {
      console.error('Failed to export cash book Excel:', err);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="no-print flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {perms.canViewProfit ? 'Cash Book & Reports' : 'Daily Cash Book'}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {perms.canViewProfit
              ? 'Daily Roznamcha cash register, shop expenses, and profit margin analytics'
              : 'Daily Roznamcha cash register and shop expenses'}
          </p>
        </div>

        <div
          className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900"
          role="tablist"
          aria-label="Report section"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'cashbook'}
            onClick={() => setTab('cashbook')}
            className={`inline-flex items-center gap-1.5 rounded px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'cashbook'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Daily Cash Book
          </button>
          {perms.canViewProfit && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'profit'}
              onClick={() => setTab('profit')}
              className={`inline-flex items-center gap-1.5 rounded px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'profit'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              Profit &amp; Monthly Reports
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: DAILY CASH BOOK (ROZNAMCHA) */}
      {tab === 'cashbook' && (
        <div className="space-y-6">
          {/* Controls Bar */}
          <div className="no-print flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="cashbook-date" className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Date:
              </label>
              <input
                id="cashbook-date"
                type="date"
                value={cashDate}
                onChange={(e) => setCashDate(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setCashDate(todayIso)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setCashDate(shiftDaysIso(todayIso, -1))}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Yesterday
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportCashBookExcel}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                Export Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={handleExportCashBookCsv}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print Roznamcha
              </button>
              <button
                type="button"
                onClick={onOpenPaymentModal}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                + Receipt / Payment
              </button>
              <button
                type="button"
                onClick={() => onAddExpense(cashDate)}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Shop Expense
              </button>
            </div>
          </div>

          {/* Daily Closing Sales, Discounts, Returns, Collection & Credit Summary */}
          <section
            aria-label="Daily closing summary"
            data-testid="daily-closing-summary"
            className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/50">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Daily Closing Summary — {formatDisplayDate(cashDate)}
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {dailyClosing.invoiceCount}{' '}
                {dailyClosing.invoiceCount === 1 ? 'bill' : 'bills'} · Total Receivables:{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {formatCurrency(dailyClosing.totalOutstandingReceivables)}
                </span>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-px bg-slate-200 sm:grid-cols-3 lg:grid-cols-6 dark:bg-slate-800">
              <div className="bg-white p-4 dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Gross Sales
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatCurrency(dailyClosing.grossSales)}
                </div>
              </div>
              <div className="bg-white p-4 dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Discounts
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-amber-700 tabular-nums dark:text-amber-400">
                  {formatCurrency(dailyClosing.totalDiscounts)}
                </div>
              </div>
              <div className="bg-white p-4 dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Returns
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-red-700 tabular-nums dark:text-red-400">
                  {formatCurrency(dailyClosing.returnsTotal)}
                </div>
                {dailyClosing.returnsTotal > 0 && (
                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    Resell: {formatCurrency(dailyClosing.resellableReturnsTotal, false)} · Dmg:{' '}
                    {formatCurrency(dailyClosing.damagedReturnsTotal, false)}
                  </div>
                )}
              </div>
              <div className="bg-white p-4 dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Net Sales
                </div>
                <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatCurrency(dailyClosing.netSalesAfterReturns)}
                </div>
              </div>
              <div className="bg-white p-4 dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Cash Collected
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                  {formatCurrency(dailyClosing.totalCollectedToday)}
                </div>
                {dailyClosing.bankCollectedToday > 0 && (
                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    Cash {formatCurrency(dailyClosing.cashCollectedToday, false)} · Bank{' '}
                    {formatCurrency(dailyClosing.bankCollectedToday, false)}
                  </div>
                )}
              </div>
              <div className="bg-white p-4 dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Credit / Udhaar
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-blue-700 tabular-nums dark:text-blue-400">
                  {formatCurrency(dailyClosing.creditAddedToday)}
                </div>
              </div>
            </div>
          </section>

          {/* 4-Metric Cash Strip */}
          <section aria-label="Daily cash summary">
            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
              <div className="bg-white p-5 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Opening Cash in Hand
                  </span>
                  {perms.canEditOpeningCash && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpeningInput(String(state.company.openingCashBalance ?? 0));
                        setEditingOpening((v) => !v);
                      }}
                      className="no-print text-[11px] font-medium text-blue-700 hover:underline dark:text-blue-400"
                    >
                      {editingOpening ? 'Cancel' : 'Edit Base'}
                    </button>
                  )}
                </div>
                {editingOpening ? (
                  <div className="mt-2 flex items-center gap-1.5">
                    <input
                      type="number"
                      value={openingInput}
                      onChange={(e) => setOpeningInput(e.target.value)}
                      aria-label="Base opening cash balance"
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateOpeningCash(Number(openingInput) || 0);
                        setEditingOpening(false);
                      }}
                      className="rounded bg-blue-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-800"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatCurrency(cashBook.openingCash)}
                  </div>
                )}
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Carried forward to {formatDisplayDate(cashDate)}
                </p>
              </div>

              <div className="bg-white p-5 dark:bg-slate-900">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Cash In (Drawer)
                </span>
                <div className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                  {formatCurrency(cashBook.totalCashIn)}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Bank / Cheque In: {formatCurrency(cashBook.totalBankIn)}
                </p>
              </div>

              <div className="bg-white p-5 dark:bg-slate-900">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Cash Out (Drawer)
                </span>
                <div className="mt-2 font-mono text-2xl font-semibold text-red-700 tabular-nums dark:text-red-400">
                  {formatCurrency(cashBook.totalCashOut)}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  <span className="whitespace-nowrap">
                    Expenses: {formatCurrency(cashBook.totalExpensesToday)}
                  </span>
                  {' · '}
                  <span className="whitespace-nowrap">
                    Bank Out: {formatCurrency(cashBook.totalBankOut)}
                  </span>
                </p>
              </div>

              <div className="bg-white p-5 dark:bg-slate-900">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Closing Cash in Hand
                </span>
                <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatCurrency(cashBook.closingCash)}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {cashBook.entries.length}{' '}
                  {cashBook.entries.length === 1 ? 'entry' : 'entries'} on {formatDisplayDate(cashDate)}
                </p>
              </div>
            </div>
          </section>

          {/* Daily Cash Book Table */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Roznamcha Register — {formatDisplayDate(cashDate)}
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Running balance tracks physical Cash drawer; Bank/Cheque rows shown for reference
              </span>
            </div>

            {cashBook.entries.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  No receipts, payments, or shop expenses recorded on {formatDisplayDate(cashDate)}.
                </p>
                <button
                  type="button"
                  onClick={() => onAddExpense(cashDate)}
                  className="no-print mt-3 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  Log Shop Expense
                </button>
              </div>
            ) : (
              <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-4 py-3 font-medium">Voucher</th>
                    <th className="px-4 py-3 font-medium">Party / Expense</th>
                    <th className="px-4 py-3 font-medium">Mode</th>
                    <th className="px-4 py-3 text-right font-medium">Cash In</th>
                    <th className="px-4 py-3 text-right font-medium">Cash Out</th>
                    <th className="px-4 py-3 text-right font-medium">Cash Balance</th>
                    <th className="no-print w-10 px-2 py-3">
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cashBook.entries.map((entry) => {
                    const expenseObj =
                      entry.kind === 'expense'
                        ? state.expenses.find((e) => e.id === entry.sourceId)
                        : undefined;
                    return (
                      <tr
                        key={entry.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                      >
                        <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 tabular-nums dark:text-slate-100">
                          {entry.voucherNo}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {entry.title}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {entry.subtitle}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap dark:text-slate-300">
                          {entry.mode}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-medium text-emerald-700 tabular-nums whitespace-nowrap dark:text-emerald-400">
                          {entry.cashIn > 0 ? formatCurrency(entry.cashIn) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-medium text-red-700 tabular-nums whitespace-nowrap dark:text-red-400">
                          {entry.cashOut > 0 ? formatCurrency(entry.cashOut) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                          {formatCurrency(entry.runningCashBalance)}
                        </td>
                        <td className="no-print px-2 py-3 text-center">
                          {expenseObj && perms.canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => onDeleteExpense(expenseObj)}
                              aria-label={`Delete expense ${expenseObj.voucherNo}`}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:text-slate-500 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PROFIT & MONTHLY FINANCIAL REPORTS */}
      {tab === 'profit' && perms.canViewProfit && (
        <div className="space-y-6">
          {/* Period Filter */}
          <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900"
              role="group"
              aria-label="Report period"
            >
              {(
                [
                  { id: 'all', label: 'All Time' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'last_30', label: 'Last 30 Days' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriodPreset(p.id)}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    periodPreset === p.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {periodPreset === 'all' && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Custom:</span>
                <input
                  type="date"
                  aria-label="Report from date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  aria-label="Report to date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            )}
          </div>

          {/* 4-KPI Profit Strip */}
          <section aria-label="Profit summary">
            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
              <div className="bg-white p-5 dark:bg-slate-900">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Net Sales
                </span>
                <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatCurrency(profitReport.netSales)}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Returns deducted: {formatCurrency(profitReport.totalReturns)}
                </p>
              </div>

              <div className="bg-white p-5 dark:bg-slate-900">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Estimated Cost (COGS)
                </span>
                <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatCurrency(profitReport.estimatedCogs)}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Purchases logged: {formatCurrency(profitReport.totalPurchases)}
                </p>
              </div>

              <div className="bg-white p-5 dark:bg-slate-900">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Gross Profit
                </span>
                <div className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                  {formatCurrency(profitReport.grossProfit)}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Avg margin: {profitReport.grossMarginPercent}%
                </p>
              </div>

              <div className="bg-white p-5 dark:bg-slate-900">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Net Profit (After Expenses)
                </span>
                <div
                  className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
                    profitReport.netProfit >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {formatCurrency(profitReport.netProfit)}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Shop expenses: {formatCurrency(profitReport.totalExpenses)}
                </p>
              </div>
            </div>
          </section>

          {/* Monthly Financial Breakdown */}
          <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Monthly Sales, Purchases &amp; Profit Summary
              </h2>
            </div>
            {profitReport.monthlyRows.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No transactions in the selected period.
              </div>
            ) : (
              <table className="w-full min-w-[740px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-4 py-3 font-medium">Month</th>
                    <th className="px-4 py-3 text-right font-medium">Invoices</th>
                    <th className="px-4 py-3 text-right font-medium">Net Sales</th>
                    <th className="px-4 py-3 text-right font-medium">Purchases</th>
                    <th className="px-4 py-3 text-right font-medium">Gross Profit</th>
                    <th className="px-4 py-3 text-right font-medium">Expenses</th>
                    <th className="px-4 py-3 text-right font-medium">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {profitReport.monthlyRows.map((row) => (
                    <tr key={row.month} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {row.month}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums dark:text-slate-400">
                        {row.invoiceCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums dark:text-slate-100">
                        {formatCurrency(row.netSales)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums dark:text-slate-300">
                        {formatCurrency(row.purchases)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium text-emerald-700 tabular-nums dark:text-emerald-400">
                        {formatCurrency(row.grossProfit)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-red-700 tabular-nums dark:text-red-400">
                        {formatCurrency(row.expenses)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          row.netProfit >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {formatCurrency(row.netProfit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* Brand-wise Sales & Stock Value */}
          <section
            aria-label="Brand-wise sales and stock value"
            data-testid="reports-brand-summary"
            className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-col gap-1 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Brand-wise Sales &amp; Stock Value
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Stock value reflects current inventory; sales reflect selected period
              </span>
            </div>
            {profitReport.brandSummary.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                No products or brand sales recorded yet.
              </div>
            ) : (
              <table className="w-full min-w-[660px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-4 py-2.5 font-medium">Brand</th>
                    <th className="px-4 py-2.5 text-right font-medium">Items</th>
                    <th className="px-4 py-2.5 text-right font-medium">Stock Value</th>
                    <th className="px-4 py-2.5 text-right font-medium">Qty Sold</th>
                    <th className="px-4 py-2.5 text-right font-medium">Net Sales</th>
                    <th className="px-4 py-2.5 text-right font-medium">Gross Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {profitReport.brandSummary.map((row) => (
                    <tr key={row.brand} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        {row.brand === 'Unbranded' ? (
                          <span className="font-medium text-slate-500 dark:text-slate-400">
                            Unbranded
                          </span>
                        ) : (
                          <span className="inline-block rounded border border-blue-200 bg-blue-50/80 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-blue-800 dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-blue-300">
                            {row.brand}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums dark:text-slate-400">
                        {row.productCount}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                        {formatCurrency(row.stockValue)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums dark:text-slate-400">
                        {row.netQtySold}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                        {formatCurrency(row.netSales)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          row.grossProfit >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {formatCurrency(row.grossProfit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50/80 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100">
                    <td className="px-4 py-2.5">
                      Total ({profitReport.brandSummary.length}{' '}
                      {profitReport.brandSummary.length === 1 ? 'brand' : 'brands'})
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {profitReport.brandSummary.reduce((sum, r) => sum + r.productCount, 0)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {formatCurrency(
                        profitReport.brandSummary.reduce((sum, r) => sum + r.stockValue, 0),
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {profitReport.brandSummary.reduce((sum, r) => sum + r.netQtySold, 0)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {formatCurrency(
                        profitReport.brandSummary.reduce((sum, r) => sum + r.netSales, 0),
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums dark:text-emerald-400">
                      {formatCurrency(
                        profitReport.brandSummary.reduce((sum, r) => sum + r.grossProfit, 0),
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}
          </section>

          {/* Product Profitability + Overdue Receivables */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white xl:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Top Products by Gross Profit
                </h2>
              </div>
              {profitReport.topProducts.length === 0 ? (
                <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  No sales recorded yet.
                </div>
              ) : (
                <table className="w-full min-w-[460px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                      <th className="px-4 py-2.5 font-medium">Product</th>
                      <th className="px-4 py-2.5 text-right font-medium">Qty</th>
                      <th className="px-4 py-2.5 text-right font-medium">Revenue</th>
                      <th className="px-4 py-2.5 text-right font-medium">Profit</th>
                      <th className="px-4 py-2.5 text-right font-medium">Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {profitReport.topProducts.map((p) => (
                      <tr key={p.productId || p.productName}>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {p.productName}
                          </div>
                          {p.urduName && (
                            <UrduText
                              text={p.urduName}
                              className="text-slate-500 dark:text-slate-400"
                            />
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums dark:text-slate-400">
                          {p.netQtySold}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-900 tabular-nums dark:text-slate-100">
                          {formatCurrency(p.netRevenue)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                          {formatCurrency(p.grossProfit)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums dark:text-slate-400">
                          {p.marginPercent}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="rounded-lg border border-slate-200 bg-white xl:col-span-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Overdue Customer Receivables
                </h2>
              </div>
              {profitReport.overdueCustomers.length === 0 ? (
                <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  No overdue receivables right now.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {profitReport.overdueCustomers.map((c) => (
                    <li key={c.partyId} className="flex items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {c.customerName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Acc #{c.accountNo} ·{' '}
                          <span className="font-medium text-amber-700 dark:text-amber-400">
                            {c.daysOverdue}d overdue
                          </span>
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                        {formatCurrency(c.balance)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
