import { useMemo, useState } from 'react';
import { Check, CheckCircle2, ClipboardCheck, X } from 'lucide-react';
import type { AppState, UserRole } from '../types/models';
import type { ApprovalCollectionKey } from '../store/stateActions';
import { formatCurrency, formatDisplayDate } from '../utils/calculations';
import { RolePill } from './ApprovalBadge';

export interface PendingApprovalItem {
  key: string;
  collection: ApprovalCollectionKey;
  id: string;
  typeLabel: string;
  refNo: string;
  title: string;
  subtitle?: string;
  amount?: number;
  date: string;
  createdByName: string;
  createdByRole: UserRole;
}

interface ApprovalsPanelProps {
  state: AppState;
  onApprove: (collection: ApprovalCollectionKey, id: string) => void;
  onReject: (collection: ApprovalCollectionKey, id: string, reason: string) => void;
}

export function collectPendingApprovalItems(state: AppState): PendingApprovalItem[] {
  const items: PendingApprovalItem[] = [];

  for (const inv of state.invoices) {
    if (inv.approvalStatus === 'pending') {
      items.push({
        key: `invoices:${inv.id}`,
        collection: 'invoices',
        id: inv.id,
        typeLabel: 'Invoice',
        refNo: `Inv #${inv.invoiceNo}`,
        title: inv.customerName,
        subtitle: `${inv.items.length} ${inv.items.length === 1 ? 'item' : 'items'}`,
        amount: inv.total,
        date: inv.date,
        createdByName: inv.createdByName || 'Staff',
        createdByRole: inv.createdByRole ?? 'shop',
      });
    }
  }

  for (const pur of state.purchases) {
    if (pur.approvalStatus === 'pending') {
      items.push({
        key: `purchases:${pur.id}`,
        collection: 'purchases',
        id: pur.id,
        typeLabel: 'Purchase',
        refNo: pur.billNo,
        title: pur.supplierName,
        subtitle: `${pur.items.length} ${pur.items.length === 1 ? 'item' : 'items'}`,
        amount: pur.total,
        date: pur.date,
        createdByName: pur.createdByName || 'Staff',
        createdByRole: pur.createdByRole ?? 'office',
      });
    }
  }

  for (const pay of state.payments) {
    if (pay.approvalStatus === 'pending') {
      items.push({
        key: `payments:${pay.id}`,
        collection: 'payments',
        id: pay.id,
        typeLabel: pay.partyType === 'customer' ? 'Receipt' : 'Payment',
        refNo: pay.voucherNo,
        title: pay.partyName,
        subtitle: pay.mode,
        amount: pay.amount,
        date: pay.date,
        createdByName: pay.createdByName || 'Staff',
        createdByRole: pay.createdByRole ?? 'market',
      });
    }
  }

  for (const sr of state.salesReturns) {
    if (sr.approvalStatus === 'pending') {
      items.push({
        key: `salesReturns:${sr.id}`,
        collection: 'salesReturns',
        id: sr.id,
        typeLabel: 'Return',
        refNo: sr.returnNo,
        title: sr.customerName,
        subtitle: sr.condition === 'damaged' ? 'Damaged' : 'Resellable',
        amount: sr.total,
        date: sr.date,
        createdByName: sr.createdByName || 'Staff',
        createdByRole: sr.createdByRole ?? 'shop',
      });
    }
  }

  for (const exp of state.expenses) {
    if (exp.approvalStatus === 'pending') {
      items.push({
        key: `expenses:${exp.id}`,
        collection: 'expenses',
        id: exp.id,
        typeLabel: 'Expense',
        refNo: exp.voucherNo,
        title: exp.category,
        subtitle: exp.description || exp.mode,
        amount: exp.amount,
        date: exp.date,
        createdByName: exp.createdByName || 'Staff',
        createdByRole: exp.createdByRole ?? 'office',
      });
    }
  }

  for (const chq of state.cheques ?? []) {
    if (chq.approvalStatus === 'pending') {
      items.push({
        key: `cheques:${chq.id}`,
        collection: 'cheques',
        id: chq.id,
        typeLabel: 'Cheque',
        refNo: `#${chq.chequeNo}`,
        title: chq.partyName,
        subtitle: `${chq.bankName} · ${chq.direction}`,
        amount: chq.amount,
        date: chq.dueDate || chq.issueDate,
        createdByName: chq.createdByName || 'Staff',
        createdByRole: chq.createdByRole ?? 'market',
      });
    }
  }

  for (const party of state.parties) {
    if (party.approvalStatus === 'pending') {
      items.push({
        key: `parties:${party.id}`,
        collection: 'parties',
        id: party.id,
        typeLabel: party.type === 'customer' ? 'Customer' : 'Supplier',
        refNo: party.accountNo || 'NEW',
        title: party.name,
        subtitle: party.city || party.phone || undefined,
        date: party.createdAt.slice(0, 10),
        createdByName: party.createdByName || 'Staff',
        createdByRole: party.createdByRole ?? 'market',
      });
    }
  }

  for (const prod of state.products) {
    if (prod.approvalStatus === 'pending') {
      items.push({
        key: `products:${prod.id}`,
        collection: 'products',
        id: prod.id,
        typeLabel: 'Product',
        refNo: prod.code || prod.sku || 'SKU',
        title: prod.name,
        subtitle: `${prod.brand || prod.category} · ${prod.stockQty} ${prod.unit}`,
        amount: prod.rate,
        date: prod.updatedAt,
        createdByName: prod.createdByName || 'Staff',
        createdByRole: prod.createdByRole ?? 'office',
      });
    }
  }

  return items.sort((a, b) => b.date.localeCompare(a.date));
}

export function ApprovalsPanel({ state, onApprove, onReject }: ApprovalsPanelProps) {
  const [roleFilter, setRoleFilter] = useState<'all' | 'market' | 'office' | 'shop'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ApprovalCollectionKey>('all');
  const [rejectingKey, setRejectingKey] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const allPending = useMemo(() => collectPendingApprovalItems(state), [state]);

  const filtered = useMemo(() => {
    return allPending.filter((item) => {
      if (roleFilter !== 'all') {
        const normalized = item.createdByRole === 'staff' ? 'shop' : item.createdByRole;
        if (normalized !== roleFilter) return false;
      }
      if (typeFilter !== 'all' && item.collection !== typeFilter) return false;
      return true;
    });
  }, [allPending, roleFilter, typeFilter]);

  if (allPending.length === 0) return null;

  return (
    <section
      id="pending-approvals-queue"
      aria-labelledby="approvals-heading"
      data-testid="approvals-panel"
      className="rounded-lg border border-amber-300 bg-amber-50/50 p-4 dark:border-amber-800/80 dark:bg-amber-950/20 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="approvals-heading"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              Pending Approvals Queue ({allPending.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
              Review entries submitted by Market, Office, and Shop staff. Only Admin can approve,
              reject, or delete.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'market', 'office', 'shop'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(r)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors ${
                roleFilter === r
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {r === 'all' ? 'All Roles' : r}
            </button>
          ))}
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | ApprovalCollectionKey)}
            aria-label="Filter pending approvals by record type"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="all">All Types</option>
            <option value="invoices">Invoices</option>
            <option value="purchases">Purchases</option>
            <option value="payments">Payments / Receipts</option>
            <option value="salesReturns">Returns</option>
            <option value="expenses">Expenses</option>
            <option value="cheques">Cheques</option>
            <option value="parties">Parties</option>
            <option value="products">Products</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-4 flex items-center gap-2 rounded-md border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          No pending entries match the selected filter.
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          {filtered.map((item) => {
            const isRejecting = rejectingKey === item.key;
            return (
              <div
                key={item.key}
                className="flex flex-col gap-3 rounded-md border border-amber-200/90 bg-white p-3.5 dark:border-amber-900/50 dark:bg-slate-900 md:flex-row md:items-center md:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {item.typeLabel}
                    </span>
                    <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.refNo}
                    </span>
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </span>
                    {item.subtitle && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        · {item.subtitle}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{formatDisplayDate(item.date)}</span>
                    <span>·</span>
                    <span>By {item.createdByName}</span>
                    <RolePill role={item.createdByRole} />
                    {item.amount !== undefined && (
                      <>
                        <span>·</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                          {formatCurrency(item.amount)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {isRejecting ? (
                  <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center md:w-auto">
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Optional rejection reason"
                      className="w-full rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-rose-600 focus:outline-none dark:border-rose-800 dark:bg-slate-950 dark:text-slate-100 sm:w-52"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onReject(item.collection, item.id, rejectReason);
                          setRejectingKey(null);
                          setRejectReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 whitespace-nowrap"
                      >
                        Confirm Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectingKey(null);
                          setRejectReason('');
                        }}
                        className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onApprove(item.collection, item.id)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap md:flex-none"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRejectingKey(item.key);
                        setRejectReason('');
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/40 md:flex-none"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Reject
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
