import { useMemo, useState } from 'react';
import { Banknote, FileDown, Pencil, Search, Trash2, UserCircle2, UserPlus } from 'lucide-react';
import type { CompanyProfile, Invoice, Party, PartyType, Payment, Purchase } from '../types/models';
import {
  buildPartyLedger,
  computePartyBalance,
  formatCurrency,
  formatDisplayDate,
} from '../utils/calculations';
import { UrduText } from './UrduText';
import { LedgerPrintView } from './LedgerPrintView';
import { CustomerProfileView } from './CustomerProfileView';

interface AccountsViewProps {
  company: CompanyProfile;
  parties: Party[];
  invoices: Invoice[];
  purchases: Purchase[];
  payments: Payment[];
  onAddParty: (defaultType: PartyType) => void;
  onEditParty: (party: Party) => void;
  onDeleteParty: (party: Party, onDeleted?: () => void) => void;
  onOpenPaymentModal: (partyId?: string) => void;
  onDeletePayment: (payment: Payment) => void;
  onOpenInvoice: (invoice: Invoice) => void;
  onNewInvoiceForCustomer: (customerId: string) => void;
  onNewPurchaseForSupplier: (supplierId: string) => void;
}

export function AccountsView({
  company,
  parties,
  invoices,
  purchases,
  payments,
  onAddParty,
  onEditParty,
  onDeleteParty,
  onOpenPaymentModal,
  onDeletePayment,
  onOpenInvoice,
  onNewInvoiceForCustomer,
  onNewPurchaseForSupplier,
}: AccountsViewProps) {
  const [typeFilter, setTypeFilter] = useState<'all' | PartyType>('all');
  const [search, setSearch] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(parties[0]?.id ?? null);
  const [statementOpen, setStatementOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const balancesById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const party of parties) {
      map[party.id] = computePartyBalance(party, invoices, purchases, payments);
    }
    return map;
  }, [parties, invoices, purchases, payments]);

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
    return buildPartyLedger(detailParty, invoices, purchases, payments);
  }, [detailParty, invoices, purchases, payments]);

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
        onBack={() => setProfileOpen(false)}
        onEditParty={onEditParty}
        onDeleteParty={(partyToDelete) => {
          onDeleteParty(partyToDelete, () => setProfileOpen(false));
        }}
        onNewInvoiceForCustomer={onNewInvoiceForCustomer}
        onNewPurchaseForSupplier={onNewPurchaseForSupplier}
        onOpenInvoice={onOpenInvoice}
        onRecordPayment={(partyId) => onOpenPaymentModal(partyId)}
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
                              {paymentRecord && (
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
    </div>
  );
}
