import { lazy, Suspense, useMemo } from 'react';
import { ArrowRight, Camera, ClockAlert, FilePlus2, Landmark, PackagePlus, Plus } from 'lucide-react';
import type {
  AppAccessMode,
  AppState,
  CeoDirective,
  Invoice,
  Product,
  UserRole,
} from '../types/models';
import type { ApprovalCollectionKey } from '../store/stateActions';
import { getRolePermissions } from '../utils/accessControl';
import { ApprovalsPanel } from './ApprovalsPanel';

const LazyCeoDirectivesPanel = lazy(() =>
  import('./CeoDirectivesPanel').then((m) => ({ default: m.CeoDirectivesPanel })),
);
import {
  computeDashboardMetrics,
  formatCurrency,
  formatDisplayDate,
  getStockStatus,
  getTodayIso,
} from '../utils/calculations';
import {
  AGING_BUCKET_META,
  computeOverdueAging,
  getUpcomingDueCheques,
} from '../utils/aging';
import { UrduText } from './UrduText';

interface DashboardViewProps {
  state: AppState;
  accessMode?: AppAccessMode;
  userRole?: UserRole;
  ceoDirectives?: CeoDirective[];
  pendingOrderSlipCount?: number;
  onNavigateOrderSlips?: () => void;
  onResolveCeoDirective?: (directive: CeoDirective, adminReply: string) => Promise<void>;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
  onApproveRecord?: (collection: ApprovalCollectionKey, id: string) => void;
  onRejectRecord?: (collection: ApprovalCollectionKey, id: string, reason: string) => void;
  onNewInvoice: () => void;
  onAddPurchase: (prefillProduct?: Product) => void;
  onAddProduct: () => void;
  onOpenInvoice: (invoice: Invoice) => void;
  onNavigateInventory: (filterLow?: boolean) => void;
  onNavigateSales: () => void;
  onNavigateAccounts: (tab?: 'directory' | 'overdue' | 'cheques') => void;
}

export function DashboardView({
  state,
  accessMode = 'owner',
  userRole,
  ceoDirectives = [],
  pendingOrderSlipCount = 0,
  onNavigateOrderSlips,
  onResolveCeoDirective,
  onToast,
  onApproveRecord,
  onRejectRecord,
  onNewInvoice,
  onAddPurchase,
  onAddProduct,
  onOpenInvoice,
  onNavigateInventory,
  onNavigateSales,
  onNavigateAccounts,
}: DashboardViewProps) {
  const perms = getRolePermissions(accessMode, state.company.maxStaffDiscountPercent, userRole);
  const todayIso = getTodayIso();
  const metrics = useMemo(() => computeDashboardMetrics(state, todayIso), [state, todayIso]);
  const agingSummary = useMemo(
    () =>
      computeOverdueAging(
        state.parties,
        state.invoices,
        state.salesReturns,
        state.payments,
        todayIso,
      ),
    [state.parties, state.invoices, state.salesReturns, state.payments, todayIso],
  );
  const upcomingCheques = useMemo(
    () => getUpcomingDueCheques(state.cheques ?? [], todayIso, 3),
    [state.cheques, todayIso],
  );
  const recentInvoices = state.invoices.slice(0, 6);

  return (
    <div className="space-y-8">
      {/* Header & Quick Actions */}
      <section className="flex flex-col gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm text-slate-500 dark:text-slate-400">{formatDisplayDate(todayIso)}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Daily Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {state.company.name} · {state.company.tagline}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
          <button
            type="button"
            onClick={onNewInvoice}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 whitespace-nowrap sm:w-auto"
          >
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            New Invoice
          </button>
          {perms.canCreatePurchase && (
            <button
              type="button"
              onClick={() => onAddPurchase()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap sm:w-auto"
            >
              <PackagePlus className="h-4 w-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
              Add Purchase (Stock In)
            </button>
          )}
          {perms.canCreateProduct && (
            <button
              type="button"
              onClick={onAddProduct}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap sm:w-auto"
            >
              <Plus className="h-4 w-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
              Add Product
            </button>
          )}
          {onNavigateOrderSlips && (userRole === 'market' || (userRole === 'admin' && pendingOrderSlipCount > 0)) && (
            <button
              type="button"
              onClick={onNavigateOrderSlips}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-blue-300 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-900 transition-colors hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-200 whitespace-nowrap sm:w-auto"
            >
              <Camera className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              {userRole === 'market'
                ? 'Send Order Slip'
                : `Order Slips (${pendingOrderSlipCount})`}
            </button>
          )}
        </div>
      </section>

      {/* Admin-only CEO Mentions / Change Requests */}
      {userRole === 'admin' && ceoDirectives.length > 0 && (
        <Suspense fallback={null}>
          <LazyCeoDirectivesPanel
            directives={ceoDirectives}
            userRole="admin"
            onResolveDirective={onResolveCeoDirective}
            onToast={onToast}
          />
        </Suspense>
      )}

      {/* Admin-only Pending Approvals Queue */}
      {perms.canApproveRecords && onApproveRecord && onRejectRecord && (
        <ApprovalsPanel
          state={state}
          onApprove={onApproveRecord}
          onReject={onRejectRecord}
        />
      )}

      {/* 4 KPI Strip — single flat hairline container with clean 1px gridlines */}
      <section aria-label="Key business metrics">
        <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 dark:border-slate-800 dark:bg-slate-800 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={onNavigateSales}
            className="group flex flex-col justify-between bg-white p-6 text-left transition-colors hover:bg-slate-50/80 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-700 dark:bg-slate-900 dark:hover:bg-slate-800/70"
          >
            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
              Today&apos;s Sales
            </span>
            <span className="mt-3 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
              {formatCurrency(metrics.todaysSales)}
            </span>
            <span className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {metrics.todaysInvoiceCount}{' '}
              {metrics.todaysInvoiceCount === 1 ? 'invoice' : 'invoices'} billed today
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateAccounts('directory')}
            className="group flex flex-col justify-between bg-white p-6 text-left transition-colors hover:bg-slate-50/80 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-700 dark:bg-slate-900 dark:hover:bg-slate-800/70"
          >
            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
              Pending Receivables
            </span>
            <span className="mt-3 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
              {formatCurrency(metrics.pendingReceivables)}
            </span>
            <span className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Payables due: {formatCurrency(metrics.pendingPayables)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateInventory(true)}
            className="group flex flex-col justify-between bg-white p-6 text-left transition-colors hover:bg-slate-50/80 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-700 dark:bg-slate-900 dark:hover:bg-slate-800/70"
          >
            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
              Low Stock Alerts
            </span>
            <span
              className={`mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                metrics.lowStockCount > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {metrics.lowStockCount} {metrics.lowStockCount === 1 ? 'item' : 'items'}
            </span>
            <span className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {metrics.outOfStockCount > 0
                ? `${metrics.outOfStockCount} out of stock right now`
                : 'All stocked items above zero'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateInventory(false)}
            className="group flex flex-col justify-between bg-white p-6 text-left transition-colors hover:bg-slate-50/80 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-blue-700 dark:bg-slate-900 dark:hover:bg-slate-800/70"
          >
            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
              Total Inventory Value
            </span>
            <span className="mt-3 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
              {formatCurrency(metrics.totalInventoryValue)}
            </span>
            <span className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Across {metrics.totalProducts} active catalog items
            </span>
          </button>
        </div>
      </section>

      {/* Operational Alerts: Overdue Receivables Aging + Upcoming PDC Cheques */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Compact Overdue Receivables Summary Card */}
        <div
          className={`flex flex-col justify-between rounded-lg border bg-white p-5 dark:bg-slate-900 ${
            upcomingCheques.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'
          } ${
            agingSummary.overdueCustomerCount > 0
              ? 'border-rose-200 dark:border-rose-900/70'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400">
                <ClockAlert className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Overdue Receivables (Aging)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {agingSummary.overdueCustomerCount > 0
                    ? `${agingSummary.overdueCustomerCount} ${agingSummary.overdueCustomerCount === 1 ? 'customer has' : 'customers have'} invoices past due date`
                    : 'No customer invoices are currently past their due date'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="font-mono text-lg font-bold text-rose-700 tabular-nums dark:text-rose-400">
                {formatCurrency(agingSummary.totalOverdue)}
              </span>
              <button
                type="button"
                onClick={() => onNavigateAccounts('overdue')}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
              >
                Open Aging
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {AGING_BUCKET_META.map((bucket) => (
              <button
                key={bucket.id}
                type="button"
                onClick={() => onNavigateAccounts('overdue')}
                className="rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-left transition-colors hover:border-slate-300 hover:bg-slate-100/70 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-slate-700"
              >
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {bucket.shortLabel}
                </div>
                <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatCurrency(agingSummary.bucketTotals[bucket.id])}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Upcoming Post-Dated Cheques Due Alert (Today - Next 3 Days) */}
        {upcomingCheques.length > 0 && (
          <div className="flex flex-col justify-between rounded-lg border border-amber-300 bg-amber-50/60 p-5 dark:border-amber-800/70 dark:bg-amber-950/25 lg:col-span-5">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                    <Landmark className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Cheques Due for Clearing ({upcomingCheques.length})
                    </h2>
                    <p className="mt-0.5 text-xs text-amber-900/80 dark:text-amber-300/90">
                      Pending PDCs due today or within 3 days
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateAccounts('cheques')}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-300 whitespace-nowrap"
                >
                  Manage
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <ul className="mt-3 space-y-2">
                {upcomingCheques.slice(0, 3).map(({ cheque, daysUntilDue }) => (
                  <li
                    key={cheque.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-amber-200/80 bg-white px-3 py-2 text-xs dark:border-amber-900/60 dark:bg-slate-900/90"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {cheque.partyName}
                      </span>
                      <span className="ml-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        #{cheque.chequeNo} · {cheque.bankName}
                      </span>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                        {formatCurrency(cheque.amount)}
                      </div>
                      <div className="text-[11px] font-medium text-amber-800 dark:text-amber-400">
                        {daysUntilDue < 0
                          ? `${Math.abs(daysUntilDue)}d past due`
                          : daysUntilDue === 0
                          ? 'Due Today'
                          : `In ${daysUntilDue}d`}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* Two-Column Activity: Recent Invoices + Low Stock Watchlist */}
      <section className="grid grid-cols-1 gap-8 xl:grid-cols-12">
        {/* Recent Invoices */}
        <div className="xl:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent Invoices
            </h2>
            <button
              type="button"
              onClick={onNavigateSales}
              className="inline-flex items-center gap-1 text-sm font-medium text-blue-700 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 whitespace-nowrap"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {recentInvoices.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  No sales invoices created yet.
                </p>
                <button
                  type="button"
                  onClick={onNewInvoice}
                  className="mt-3 rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  Create First Invoice
                </button>
              </div>
            ) : (
              <table className="w-full min-w-[500px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-4 py-3 font-medium">Invoice No.</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentInvoices.map((inv) => (
                    <tr
                      key={inv.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/50"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 tabular-nums dark:text-slate-100">
                        <button
                          type="button"
                          onClick={() => onOpenInvoice(inv)}
                          className="text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-700 dark:text-blue-400"
                        >
                          {inv.invoiceNo}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-slate-800 dark:text-slate-200">
                        {inv.customerName}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">
                        {formatDisplayDate(inv.date)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                        {formatCurrency(inv.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Low Stock Watchlist */}
        <div className="xl:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Reorder Watchlist
            </h2>
            <button
              type="button"
              onClick={() => onNavigateInventory(true)}
              className="inline-flex items-center gap-1 text-sm font-medium text-blue-700 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 whitespace-nowrap"
            >
              Open inventory
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {metrics.lowStockProducts.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-600 dark:text-slate-400">
                All products are currently above their low-stock threshold.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {metrics.lowStockProducts.slice(0, 6).map((product) => {
                  const status = getStockStatus(product);
                  return (
                    <li
                      key={product.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {product.name}
                        </p>
                        {product.urduName && (
                          <div className="truncate">
                            <UrduText
                              text={product.urduName}
                              className="text-xs text-slate-600 dark:text-slate-400"
                            />
                          </div>
                        )}
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span
                            className={
                              status === 'out'
                                ? 'font-medium text-red-700 dark:text-red-400'
                                : 'font-medium text-amber-700 dark:text-amber-400'
                            }
                          >
                            {status === 'out' ? 'Out of stock' : 'Low stock'}
                          </span>
                          {' · '}
                          <span className="font-mono tabular-nums">
                            {product.stockQty} / {product.lowStockThreshold} {product.unit}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddPurchase(product)}
                        className="shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                      >
                        Restock
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
