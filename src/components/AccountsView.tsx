import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  Banknote,
  CheckCircle2,
  ClockAlert,
  Download,
  FileDown,
  FileSpreadsheet,
  Landmark,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCircle2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AppAccessMode,
  Cheque,
  ChequeDirection,
  ChequeStatus,
  CompanyProfile,
  Invoice,
  Party,
  PartyType,
  Payment,
  Purchase,
  SalesReturn,
} from '../types/models';
import { extractDistinctCreators, getRolePermissions } from '../utils/accessControl';
import {
  AGING_BUCKET_META,
  computeOverdueAging,
  type AgingBucketId,
  type CustomerAgingRow,
} from '../utils/aging';
import {
  buildPartyLedger,
  computePartyBalance,
  formatCurrency,
  formatDisplayDate,
  getTodayIso,
} from '../utils/calculations';
import { buildAccountsCsv, triggerFileDownload } from '../utils/exportBackup';
import { buildLedgerStatement } from '../utils/ledgerReport';
import { UrduText } from './UrduText';
import { LedgerPrintView } from './LedgerPrintView';
import { CustomerProfileView } from './CustomerProfileView';
import { ApprovalBadge, RolePill } from './ApprovalBadge';

export type AccountsSubTab = 'directory' | 'overdue' | 'cheques';

interface AccountsViewProps {
  company: CompanyProfile;
  parties: Party[];
  invoices: Invoice[];
  salesReturns?: SalesReturn[];
  purchases: Purchase[];
  payments: Payment[];
  cheques?: Cheque[];
  accessMode?: AppAccessMode;
  initialTab?: AccountsSubTab;
  onAddParty: (defaultType: PartyType) => void;
  onEditParty: (party: Party) => void;
  onDeleteParty: (party: Party, onDeleted?: () => void) => void;
  onOpenPaymentModal: (partyId?: string) => void;
  onDeletePayment: (payment: Payment) => void;
  onOpenInvoice: (invoice: Invoice) => void;
  onNewInvoiceForCustomer: (customerId: string) => void;
  onNewPurchaseForSupplier: (supplierId: string) => void;
  onAddCheque?: (partyId?: string) => void;
  onMarkChequeCleared?: (cheque: Cheque) => void;
  onMarkChequeBounced?: (cheque: Cheque, reason: string) => void;
  onDeleteCheque?: (cheque: Cheque) => void;
  onRemindOverdue?: (row: CustomerAgingRow) => void;
  onNotifyBouncedCheque?: (cheque: Cheque, party?: Party) => void;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
}

export function AccountsView({
  company,
  parties,
  invoices,
  salesReturns = [],
  purchases,
  payments,
  cheques = [],
  accessMode = 'owner',
  initialTab = 'directory',
  onAddParty,
  onEditParty,
  onDeleteParty,
  onOpenPaymentModal,
  onDeletePayment,
  onOpenInvoice,
  onNewInvoiceForCustomer,
  onNewPurchaseForSupplier,
  onAddCheque,
  onMarkChequeCleared,
  onMarkChequeBounced,
  onDeleteCheque,
  onRemindOverdue,
  onNotifyBouncedCheque,
  onToast,
}: AccountsViewProps) {
  const perms = getRolePermissions(accessMode);
  const todayIso = getTodayIso();
  const [accountsTab, setAccountsTab] = useState<AccountsSubTab>(initialTab);
  const [typeFilter, setTypeFilter] = useState<'all' | PartyType>('all');
  const [search, setSearch] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(parties[0]?.id ?? null);
  const [statementOpen, setStatementOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  // Overdue / Aging filter state
  const [bucketFilter, setBucketFilter] = useState<'all' | AgingBucketId>('all');

  // Cheques (PDC) filter & inline bounce reason state
  const [chequeDirFilter, setChequeDirFilter] = useState<'all' | ChequeDirection>('all');
  const [chequeStatusFilter, setChequeStatusFilter] = useState<'all' | ChequeStatus>('all');
  const [chequeStaffFilter, setChequeStaffFilter] = useState('all');
  const [bouncingChequeId, setBouncingChequeId] = useState<string | null>(null);
  const [bounceReasonDraft, setBounceReasonDraft] = useState('');

  const chequeCreatorOptions = useMemo(() => extractDistinctCreators(cheques), [cheques]);

  useEffect(() => {
    setAccountsTab(initialTab);
  }, [initialTab]);

  const agingSummary = useMemo(
    () => computeOverdueAging(parties, invoices, salesReturns, payments, todayIso),
    [parties, invoices, salesReturns, payments, todayIso],
  );

  const filteredAgingRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agingSummary.rows.filter((row) => {
      if (bucketFilter !== 'all' && row.buckets[bucketFilter] <= 0.005) return false;
      if (!q) return true;
      return (
        row.party.name.toLowerCase().includes(q) ||
        row.party.urduName.toLowerCase().includes(q) ||
        row.party.phone.toLowerCase().includes(q) ||
        row.party.accountNo.toLowerCase().includes(q)
      );
    });
  }, [agingSummary.rows, bucketFilter, search]);

  const filteredCheques = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cheques.filter((c) => {
      if (accessMode === 'owner' && chequeStaffFilter !== 'all' && c.createdBy !== chequeStaffFilter) {
        return false;
      }
      if (chequeDirFilter !== 'all' && c.direction !== chequeDirFilter) return false;
      if (chequeStatusFilter !== 'all' && c.status !== chequeStatusFilter) return false;
      if (!q) return true;
      return (
        c.chequeNo.toLowerCase().includes(q) ||
        c.bankName.toLowerCase().includes(q) ||
        c.partyName.toLowerCase().includes(q) ||
        c.remarks.toLowerCase().includes(q)
      );
    });
  }, [cheques, chequeDirFilter, chequeStatusFilter, search, accessMode, chequeStaffFilter]);

  const chequeTotals = useMemo(() => {
    let pendingReceived = 0;
    let pendingIssued = 0;
    let clearedTotal = 0;
    let bouncedTotal = 0;
    let pendingCount = 0;
    for (const c of cheques) {
      if (c.status === 'Pending') {
        pendingCount += 1;
        if (c.direction === 'received') pendingReceived += c.amount;
        else pendingIssued += c.amount;
      } else if (c.status === 'Cleared') {
        clearedTotal += c.amount;
      } else if (c.status === 'Bounced') {
        bouncedTotal += c.amount;
      }
    }
    return { pendingReceived, pendingIssued, clearedTotal, bouncedTotal, pendingCount };
  }, [cheques]);

  const balancesById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const party of parties) {
      map[party.id] = computePartyBalance(party, invoices, purchases, payments, salesReturns);
    }
    return map;
  }, [parties, invoices, purchases, payments, salesReturns]);

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parties.filter((p) => {
      if (typeFilter !== 'all' && p.type !== typeFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.urduName.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        p.accountNo.toLowerCase().includes(q) ||
        (p.contactPerson ?? '').toLowerCase().includes(q)
      );
    });
  }, [parties, typeFilter, search]);

  const activeParty =
    filteredParties.find((p) => p.id === selectedPartyId) ?? filteredParties[0] ?? null;

  const detailParty =
    (profileOpen || statementOpen
      ? parties.find((p) => p.id === selectedPartyId) ?? activeParty
      : activeParty) ?? null;

  const ledgerEntries = useMemo(() => {
    if (!detailParty) return [];
    return buildPartyLedger(detailParty, invoices, purchases, payments, salesReturns);
  }, [detailParty, invoices, purchases, payments, salesReturns]);

  const activeBalance = activeParty ? balancesById[activeParty.id] ?? 0 : 0;

  const totalReceivable = parties
    .filter((p) => p.type === 'customer' && (balancesById[p.id] ?? 0) > 0)
    .reduce((sum, p) => sum + (balancesById[p.id] ?? 0), 0);

  const totalPayable = parties
    .filter((p) => p.type === 'supplier' && (balancesById[p.id] ?? 0) > 0)
    .reduce((sum, p) => sum + (balancesById[p.id] ?? 0), 0);

  if (statementOpen && detailParty) {
    return (
      <LedgerPrintView
        party={detailParty}
        entries={ledgerEntries}
        company={company}
        onBack={() => setStatementOpen(false)}
        onToast={onToast}
      />
    );
  }

  if (profileOpen && detailParty) {
    return (
      <CustomerProfileView
        party={detailParty}
        company={company}
        invoices={invoices}
        purchases={purchases}
        payments={payments}
        salesReturns={salesReturns}
        cheques={cheques}
        accessMode={accessMode}
        onBack={() => setProfileOpen(false)}
        onEditParty={onEditParty}
        onDeleteParty={(partyToDelete) => {
          onDeleteParty(partyToDelete, () => setProfileOpen(false));
        }}
        onNewInvoiceForCustomer={onNewInvoiceForCustomer}
        onNewPurchaseForSupplier={onNewPurchaseForSupplier}
        onOpenInvoice={onOpenInvoice}
        onRecordPayment={(partyId) => onOpenPaymentModal(partyId)}
        onRecordCheque={onAddCheque}
        onOpenStatement={() => setStatementOpen(true)}
        onDeletePayment={onDeletePayment}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Customers &amp; Suppliers
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Receivable{' '}
            <span className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
              {formatCurrency(totalReceivable)}
            </span>
            {' · '}Payable{' '}
            <span className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
              {formatCurrency(totalPayable)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const csv = buildAccountsCsv(filteredParties, balancesById);
              triggerFileDownload('hm-traders-accounts.csv', csv, 'text/csv;charset=utf-8');
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => onAddParty(typeFilter === 'supplier' ? 'supplier' : 'customer')}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <UserPlus className="h-4 w-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            Add Account
          </button>
          <button
            type="button"
            onClick={() => onOpenPaymentModal(activeParty?.id)}
            className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <Banknote className="h-4 w-4" aria-hidden="true" />
            Record Payment / Receipt
          </button>
        </div>
      </div>

      {/* Section Tabs: Ledger Directory | Overdue / Aging | Cheques (PDC) */}
      <div
        className="flex flex-wrap items-center gap-1 border-b border-slate-200 pb-3 dark:border-slate-800"
        role="tablist"
        aria-label="Accounts ledger views"
      >
        <button
          type="button"
          role="tab"
          aria-selected={accountsTab === 'directory'}
          onClick={() => setAccountsTab('directory')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            accountsTab === 'directory'
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
          }`}
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          Ledger Directory ({parties.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={accountsTab === 'overdue'}
          onClick={() => setAccountsTab('overdue')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            accountsTab === 'overdue'
              ? 'bg-rose-700 text-white dark:bg-rose-600'
              : 'text-slate-600 hover:bg-rose-50 hover:text-rose-800 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-300'
          }`}
        >
          <ClockAlert className="h-3.5 w-3.5" aria-hidden="true" />
          Overdue / Aging ({agingSummary.overdueCustomerCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={accountsTab === 'cheques'}
          onClick={() => setAccountsTab('cheques')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            accountsTab === 'cheques'
              ? 'bg-amber-700 text-white dark:bg-amber-600'
              : 'text-slate-600 hover:bg-amber-50 hover:text-amber-900 dark:text-slate-400 dark:hover:bg-amber-950/40 dark:hover:text-amber-300'
          }`}
        >
          <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
          Cheques (PDC) ({chequeTotals.pendingCount} pending)
        </button>
      </div>

      {/* TAB 2: OVERDUE / AGING */}
      {accountsTab === 'overdue' && (
        <div className="space-y-5">
          {/* 4 Aging Bucket Filter Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <button
              type="button"
              onClick={() => setBucketFilter('all')}
              className={`rounded-lg border p-4 text-left transition-colors ${
                bucketFilter === 'all'
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                  : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
              }`}
            >
              <div className="text-xs font-medium opacity-80">Total Overdue</div>
              <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                {formatCurrency(agingSummary.totalOverdue)}
              </div>
              <div className="mt-0.5 text-[11px] opacity-75">
                {agingSummary.overdueCustomerCount} customers
              </div>
            </button>

            {AGING_BUCKET_META.map((bucket) => {
              const active = bucketFilter === bucket.id;
              return (
                <button
                  key={bucket.id}
                  type="button"
                  onClick={() => setBucketFilter(active ? 'all' : bucket.id)}
                  className={`rounded-lg border p-4 text-left transition-colors ${
                    active
                      ? 'border-rose-700 bg-rose-50 text-rose-950 dark:border-rose-500 dark:bg-rose-950/50 dark:text-rose-100'
                      : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                  }`}
                >
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {bucket.shortLabel}
                  </div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                    {formatCurrency(agingSummary.bucketTotals[bucket.id])}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {agingSummary.bucketCounts[bucket.id]} primary
                  </div>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter overdue customers..."
              className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {filteredAgingRows.length === 0 ? (
              <div className="px-6 py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No overdue customer invoices match the selected aging bucket.
              </div>
            ) : (
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Overdue Invoice(s)</th>
                    <th className="px-3 py-3 text-right font-medium">1–15d</th>
                    <th className="px-3 py-3 text-right font-medium">16–30d</th>
                    <th className="px-3 py-3 text-right font-medium">31–60d</th>
                    <th className="px-3 py-3 text-right font-medium">60+d</th>
                    <th className="px-4 py-3 text-right font-medium">Outstanding</th>
                    <th className="px-4 py-3 text-right font-medium">Remind</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredAgingRows.map((row) => (
                    <tr key={row.party.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPartyId(row.party.id);
                            setProfileOpen(true);
                          }}
                          className="text-left text-sm font-semibold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                        >
                          {row.party.name}
                        </button>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Acc #{row.party.accountNo || '—'} · {row.party.phone || 'No phone'} ·{' '}
                          <span className="font-semibold text-rose-700 dark:text-rose-400">
                            {row.maxDaysOverdue}d oldest
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="space-y-0.5">
                          {row.overdueInvoices.map((inv) => (
                            <div key={inv.invoiceId} className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              Inv #{inv.invoiceNo} · Due {formatDisplayDate(inv.dueDate)} ({inv.daysOverdue}d)
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {row.buckets['1-15'] > 0 ? formatCurrency(row.buckets['1-15'], false) : '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {row.buckets['16-30'] > 0 ? formatCurrency(row.buckets['16-30'], false) : '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-amber-800 dark:text-amber-400">
                        {row.buckets['31-60'] > 0 ? formatCurrency(row.buckets['31-60'], false) : '—'}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                        {row.buckets['60+'] > 0 ? formatCurrency(row.buckets['60+'], false) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                        {formatCurrency(row.totalOutstanding)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {onRemindOverdue && (
                          <button
                            type="button"
                            onClick={() => onRemindOverdue(row)}
                            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                          >
                            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            Remind on WhatsApp
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: POST-DATED CHEQUES (PDC) */}
      {accountsTab === 'cheques' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800">
            <div className="bg-white p-4 dark:bg-slate-900">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Pending Received (Customers)
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                {formatCurrency(chequeTotals.pendingReceived)}
              </div>
            </div>
            <div className="bg-white p-4 dark:bg-slate-900">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Pending Issued (Suppliers)
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-amber-800 tabular-nums dark:text-amber-400">
                {formatCurrency(chequeTotals.pendingIssued)}
              </div>
            </div>
            <div className="bg-white p-4 dark:bg-slate-900">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Cleared Total
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatCurrency(chequeTotals.clearedTotal)}
              </div>
            </div>
            <div className="bg-white p-4 dark:bg-slate-900">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Bounced Total
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-rose-700 tabular-nums dark:text-rose-400">
                {formatCurrency(chequeTotals.bouncedTotal)}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cheque #, bank, party..."
                  className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <select
                aria-label="Filter cheques by direction"
                value={chequeDirFilter}
                onChange={(e) => setChequeDirFilter(e.target.value as 'all' | ChequeDirection)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="all">All Directions</option>
                <option value="received">Received (Customer)</option>
                <option value="issued">Issued (Supplier)</option>
              </select>
              <select
                aria-label="Filter cheques by status"
                value={chequeStatusFilter}
                onChange={(e) => setChequeStatusFilter(e.target.value as 'all' | ChequeStatus)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="all">All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="Cleared">Cleared</option>
                <option value="Bounced">Bounced</option>
              </select>
              {accessMode === 'owner' && chequeCreatorOptions.length > 0 && (
                <select
                  aria-label="Filter cheques by staff user"
                  value={chequeStaffFilter}
                  onChange={(e) => setChequeStaffFilter(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="all">All Staff / Users</option>
                  {chequeCreatorOptions.map((c) => (
                    <option key={c.uid} value={c.uid}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const { buildChequesWorkbook, downloadWorkbook } = await import(
                      '../utils/excelExport'
                    );
                    const wb = buildChequesWorkbook(filteredCheques);
                    downloadWorkbook(wb, `hm-traders-cheques-pdc-${todayIso}.xlsx`);
                    onToast?.('Saved Cheques (PDC) Excel report');
                  } catch (err) {
                    onToast?.(
                      err instanceof Error ? err.message : 'Failed to export Cheques Excel report.',
                      'error',
                    );
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                Export Excel (.xlsx)
              </button>
              {onAddCheque && (
                <button
                  type="button"
                  onClick={() => onAddCheque()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Record Cheque (PDC)
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {filteredCheques.length === 0 ? (
              <div className="px-6 py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No post-dated cheques match your filters.
              </div>
            ) : (
              <table className="w-full min-w-[840px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-4 py-3 font-medium">Cheque &amp; Bank</th>
                    <th className="px-4 py-3 font-medium">Party</th>
                    <th className="px-4 py-3 font-medium">Dates</th>
                    <th className="px-4 py-3 text-right font-medium">Amount</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredCheques.map((chq) => {
                    const party = parties.find((p) => p.id === chq.partyId);
                    const isBouncing = bouncingChequeId === chq.id;
                    return (
                      <tr key={chq.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            #{chq.chequeNo}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">{chq.bankName}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {chq.partyName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {chq.direction === 'received'
                              ? 'Received (Customer)'
                              : 'Issued (Supplier)'}
                            {chq.remarks ? ` · ${chq.remarks}` : ''}
                          </div>
                          {chq.createdByName && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>by {chq.createdByName}</span>
                              {chq.createdByRole && <RolePill role={chq.createdByRole} />}
                              <ApprovalBadge
                                status={chq.approvalStatus}
                                rejectionReason={chq.rejectionReason}
                                compact
                              />
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            Due: {formatDisplayDate(chq.dueDate)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Logged: {formatDisplayDate(chq.issueDate)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                          {formatCurrency(chq.amount)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded px-2 py-0.5 text-[11px] font-semibold ${
                              chq.status === 'Cleared'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : chq.status === 'Bounced'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {chq.status}
                          </span>
                          {chq.status === 'Bounced' && chq.bounceReason && (
                            <div className="mt-1 text-[11px] text-rose-700 dark:text-rose-400">
                              {chq.bounceReason}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {isBouncing ? (
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <input
                                type="text"
                                value={bounceReasonDraft}
                                onChange={(e) => setBounceReasonDraft(e.target.value)}
                                placeholder="Reason (e.g. Insufficient funds)"
                                aria-label="Bounce reason"
                                className="w-44 rounded border border-rose-300 bg-white px-2 py-1 text-xs text-slate-900 dark:border-rose-800 dark:bg-slate-950 dark:text-slate-100"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  onMarkChequeBounced?.(chq, bounceReasonDraft);
                                  setBouncingChequeId(null);
                                  setBounceReasonDraft('');
                                }}
                                className="rounded bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-800"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setBouncingChequeId(null);
                                  setBounceReasonDraft('');
                                }}
                                className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              {chq.status === 'Pending' && onMarkChequeCleared && (
                                <button
                                  type="button"
                                  onClick={() => onMarkChequeCleared(chq)}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  Mark Cleared
                                </button>
                              )}
                              {chq.status === 'Pending' && onMarkChequeBounced && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBouncingChequeId(chq.id);
                                    setBounceReasonDraft('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                                >
                                  <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
                                  Mark Bounced
                                </button>
                              )}
                              {chq.status === 'Bounced' && onNotifyBouncedCheque && (
                                <button
                                  type="button"
                                  onClick={() => onNotifyBouncedCheque(chq, party)}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                  WhatsApp Alert
                                </button>
                              )}
                              {perms.canDeleteRecords && onDeleteCheque && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteCheque(chq)}
                                  aria-label={`Delete cheque ${chq.chequeNo}`}
                                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:text-slate-500 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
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

      {/* TAB 1: LEDGER DIRECTORY */}
      {accountsTab === 'directory' && (
        <>
          {/* Filters */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                data-global-search="true"
                aria-label="Search accounts"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, Urdu, acc #, or phone..."
                className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>

            <div
              className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900"
              role="group"
              aria-label="Account type filter"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'customer', label: 'Customers' },
                  { id: 'supplier', label: 'Suppliers' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setTypeFilter(tab.id)}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    typeFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

      {/* Directory + Ledger Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Accounts List */}
        <section aria-label="Accounts directory" className="xl:col-span-5">
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {filteredParties.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-600 dark:text-slate-400">
                No matching accounts found.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredParties.map((party) => {
                  const balance = balancesById[party.id] ?? 0;
                  const isSelected = activeParty?.id === party.id;
                  return (
                    <li key={party.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedPartyId(party.id)}
                        aria-current={isSelected ? 'true' : undefined}
                        className={`flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors ${
                          isSelected
                            ? 'bg-slate-100/90 dark:bg-slate-800/80'
                            : 'bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {party.name}
                          </div>
                          {party.urduName && (
                            <div className="truncate">
                              <UrduText
                                text={party.urduName}
                                className="text-xs text-slate-600 dark:text-slate-400"
                              />
                            </div>
                          )}
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {party.type === 'customer' ? 'Customer' : 'Supplier'}
                            {party.accountNo ? ` · Acc ${party.accountNo}` : ''}
                            {party.phone ? ` · ${party.phone}` : ''}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div
                            className={`font-mono text-sm font-semibold tabular-nums ${
                              balance > 0
                                ? party.type === 'customer'
                                  ? 'text-slate-900 dark:text-slate-100'
                                  : 'text-amber-800 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {formatCurrency(Math.abs(balance))}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {balance === 0
                              ? 'Settled'
                              : party.type === 'customer'
                              ? balance > 0
                                ? 'Due'
                                : 'Advance'
                              : balance > 0
                              ? 'Payable'
                              : 'Credit'}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Active Party Ledger */}
        <section aria-label="Account ledger" className="xl:col-span-7">
          {!activeParty ? (
            <div className="rounded-lg border border-slate-200 bg-white px-6 py-16 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              Select a customer or supplier to view their running ledger.
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-col gap-4 border-b border-slate-200 p-5 sm:flex-row sm:items-start sm:justify-between dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPartyId(activeParty.id);
                        setProfileOpen(true);
                      }}
                      className="text-left text-lg font-bold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                    >
                      {activeParty.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditParty(activeParty)}
                      aria-label={`Edit ${activeParty.name}`}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {activeParty.urduName && (
                    <UrduText
                      text={activeParty.urduName}
                      className="text-xs text-slate-600 dark:text-slate-400"
                    />
                  )}
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {activeParty.type === 'customer' ? 'Customer' : 'Supplier'}
                    {activeParty.contactPerson ? ` · ${activeParty.contactPerson}` : ''}
                    {activeParty.phone ? ` · ${activeParty.phone}` : ''}
                    {activeParty.address ? ` · ${activeParty.address}` : ''}
                    {activeParty.city ? `, ${activeParty.city}` : ''}
                  </p>
                </div>

                <div className="sm:text-right">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeParty.type === 'customer' ? 'Closing Receivable' : 'Closing Payable'}
                  </p>
                  <p className="mt-0.5 font-mono text-xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatCurrency(activeBalance)}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 sm:justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPartyId(activeParty.id);
                        setProfileOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <UserCircle2
                        className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400"
                        aria-hidden="true"
                      />
                      View Profile
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const { buildLedgerWorkbook, downloadWorkbook } = await import(
                            '../utils/excelExport'
                          );
                          const report = buildLedgerStatement(activeParty, ledgerEntries, '', '');
                          const wb = buildLedgerWorkbook(activeParty, report, company);
                          downloadWorkbook(
                            wb,
                            `hm-traders-ledger-${activeParty.accountNo || activeParty.name}.xlsx`,
                          );
                          onToast?.(`Exported ${activeParty.name} ledger to Excel`);
                        } catch (err) {
                          onToast?.(
                            err instanceof Error
                              ? err.message
                              : 'Failed to export ledger Excel report.',
                            'error',
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                      Export Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPartyId(activeParty.id);
                        setStatementOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <FileDown
                        className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400"
                        aria-hidden="true"
                      />
                      Export / Print PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPaymentModal(activeParty.id)}
                      className="px-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap dark:text-blue-400"
                    >
                      + {activeParty.type === 'customer' ? 'Log Receipt' : 'Log Payment'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                {ledgerEntries.length === 0 ? (
                  <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                    No transactions recorded for this account yet.
                  </div>
                ) : (
                  <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                        <th className="px-4 py-2.5 font-medium">Date</th>
                        <th className="px-4 py-2.5 font-medium">Ref / Details</th>
                        <th className="px-4 py-2.5 text-right font-medium">Debit</th>
                        <th className="px-4 py-2.5 text-right font-medium">Credit</th>
                        <th className="px-4 py-2.5 text-right font-medium">Balance</th>
                        <th className="w-9 px-2 py-2.5">
                          <span className="sr-only">Action</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {ledgerEntries.map((entry) => {
                        const paymentRecord =
                          entry.kind === 'payment'
                            ? payments.find((p) => p.id === entry.id)
                            : undefined;
                        return (
                          <tr
                            key={entry.id}
                            className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50"
                          >
                            <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap dark:text-slate-400">
                              {formatDisplayDate(entry.date)}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                                {entry.refNo}
                              </div>
                              <div className="text-slate-500 dark:text-slate-400">
                                {entry.description}
                              </div>
                              {paymentRecord?.createdByName && (
                                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  by {paymentRecord.createdByName}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap dark:text-slate-200">
                              {entry.debit > 0 ? formatCurrency(entry.debit, false) : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap dark:text-emerald-400">
                              {entry.credit > 0 ? formatCurrency(entry.credit, false) : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                              {formatCurrency(entry.runningBalance, false)}
                            </td>
                            <td className="px-2 py-2.5 text-center">
                              {paymentRecord && perms.canDeleteRecords && (
                                <button
                                  type="button"
                                  onClick={() => onDeletePayment(paymentRecord)}
                                  aria-label={`Delete payment ${paymentRecord.voucherNo}`}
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
        </section>
      </div>
        </>
      )}
    </div>
  );
}
