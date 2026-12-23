import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  Eye,
  FileDown,
  FilePlus2,
  Landmark,
  Mail,
  MapPin,
  MessageCircle,
  PackagePlus,
  Pencil,
  Phone,
  Trash2,
  User,
} from 'lucide-react';
import type {
  AppAccessMode,
  Cheque,
  CompanyProfile,
  Invoice,
  Party,
  Payment,
  Purchase,
  SalesReturn,
} from '../types/models';
import { getRolePermissions } from '../utils/accessControl';
import {
  buildPartyLedger,
  formatCurrency,
  formatDisplayDate,
  formatFixedAmount,
} from '../utils/calculations';
import { computePartyProfileSummary } from '../utils/customerProfile';
import { getClosingStatusLabel } from '../utils/ledgerReport';
import { buildWhatsAppShareUrl, normalizeWhatsAppPhone } from '../utils/whatsapp';
import { UrduText } from './UrduText';

type ProfileTab = 'documents' | 'payments' | 'ledger';

interface CustomerProfileViewProps {
  party: Party;
  company: CompanyProfile;
  invoices: Invoice[];
  purchases: Purchase[];
  payments: Payment[];
  salesReturns?: SalesReturn[];
  cheques?: Cheque[];
  accessMode?: AppAccessMode;
  onBack: () => void;
  onEditParty: (party: Party) => void;
  onDeleteParty: (party: Party) => void;
  onNewInvoiceForCustomer: (customerId: string) => void;
  onNewPurchaseForSupplier: (supplierId: string) => void;
  onOpenInvoice: (invoice: Invoice) => void;
  onRecordPayment: (partyId: string) => void;
  onRecordCheque?: (partyId: string) => void;
  onOpenStatement: () => void;
  onDeletePayment: (payment: Payment) => void;
}

export function CustomerProfileView({
  party,
  company,
  invoices,
  purchases,
  payments,
  salesReturns = [],
  cheques = [],
  accessMode = 'owner',
  onBack,
  onEditParty,
  onDeleteParty,
  onNewInvoiceForCustomer,
  onNewPurchaseForSupplier,
  onOpenInvoice,
  onRecordPayment,
  onRecordCheque,
  onOpenStatement,
  onDeletePayment,
}: CustomerProfileViewProps) {
  const perms = getRolePermissions(accessMode);
  const [activeTab, setActiveTab] = useState<ProfileTab>('documents');
  const isCustomer = party.type === 'customer';
  const pendingCheques = useMemo(
    () => cheques.filter((c) => c.partyId === party.id && c.status === 'Pending'),
    [cheques, party.id],
  );
  const pendingChequesTotal = useMemo(
    () => pendingCheques.reduce((sum, c) => sum + c.amount, 0),
    [pendingCheques],
  );

  const summary = useMemo(
    () => computePartyProfileSummary(party, invoices, purchases, payments, salesReturns),
    [party, invoices, purchases, payments, salesReturns],
  );

  const partyInvoices = useMemo(
    () => invoices.filter((inv) => inv.customerId === party.id),
    [invoices, party.id],
  );

  const partyPurchases = useMemo(
    () => purchases.filter((pur) => pur.supplierId === party.id),
    [purchases, party.id],
  );

  const partyPayments = useMemo(
    () => payments.filter((pay) => pay.partyId === party.id),
    [payments, party.id],
  );

  const ledgerEntries = useMemo(
    () => buildPartyLedger(party, invoices, purchases, payments, salesReturns),
    [party, invoices, purchases, payments, salesReturns],
  );

  const statusLabel = getClosingStatusLabel(party.type, summary.balance);
  const termsDays = party.creditTermsDays ?? 0;

  const hasWhatsAppPhone = Boolean(normalizeWhatsAppPhone(party.phone));
  const whatsappUrl = useMemo(() => {
    const balanceLine =
      Math.abs(summary.balance) < 0.005
        ? 'Account Status: Settled (Rs. 0.00)'
        : `Current Balance: Rs. ${formatFixedAmount(Math.abs(summary.balance))} (${statusLabel})`;
    const message = [
      `Assalam-o-Alaikum ${party.contactPerson || party.name},`,
      '',
      `*${company.name}* — Account Update`,
      `Account: ${party.name}${party.accountNo ? ` (Acc #${party.accountNo})` : ''}`,
      balanceLine,
    ].join('\n');
    return buildWhatsAppShareUrl(party.phone, message);
  }, [party, company.name, summary.balance, statusLabel]);

  const fullAddress = [party.address, party.city].filter(Boolean).join(', ');
  const progressWidth =
    summary.creditUsagePercent !== null
      ? Math.min(100, Math.max(0, summary.creditUsagePercent))
      : 0;

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 lg:flex-row lg:items-start lg:justify-between dark:border-slate-800">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Accounts Ledger
          </button>

          <div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {party.name}
              </h1>
              {party.urduName && (
                <UrduText
                  text={party.urduName}
                  className="text-base text-slate-600 dark:text-slate-400"
                />
              )}
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {isCustomer ? 'Customer Profile' : 'Supplier Profile'}
              {party.accountNo ? (
                <>
                  {' · '}Account{' '}
                  <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    #{party.accountNo}
                  </span>
                </>
              ) : null}
              {party.contactPerson ? ` · Contact: ${party.contactPerson}` : ''}
              {summary.lastActivityDate
                ? ` · Last activity: ${formatDisplayDate(summary.lastActivityDate)}`
                : ''}
            </p>
            {summary.overCreditLimit && (
              <p className="mt-1.5 text-xs font-medium text-red-700 dark:text-red-400">
                Receivable exceeds credit limit of {formatCurrency(summary.creditLimit)} by{' '}
                <span className="font-mono tabular-nums">
                  {formatCurrency(summary.balance - summary.creditLimit)}
                </span>
                .
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          {isCustomer ? (
            <button
              type="button"
              onClick={() => onNewInvoiceForCustomer(party.id)}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              New Invoice
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNewPurchaseForSupplier(party.id)}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Purchase
            </button>
          )}

          <button
            type="button"
            onClick={() => onRecordPayment(party.id)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Banknote className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            {isCustomer ? 'Record Receipt' : 'Record Payment'}
          </button>

          <button
            type="button"
            onClick={onOpenStatement}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FileDown className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            Statement PDF
          </button>

          {hasWhatsAppPhone && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-700 bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap dark:border-emerald-600 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              WhatsApp
            </a>
          )}

          <button
            type="button"
            onClick={() => onEditParty(party)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Pencil className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" aria-hidden="true" />
            Edit Profile
          </button>

          {perms.canDeleteRecords && (
            <button
              type="button"
              onClick={() => onDeleteParty(party)}
              aria-label={`Delete ${party.name}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-red-900/60 dark:hover:bg-red-950/60 dark:hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Delete</span>
            </button>
          )}
        </div>
      </div>

      {/* 4-Column Summary Strip */}
      <section
        aria-label="Account summary metrics"
        className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800"
      >
        <div className="bg-white p-5 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Current Balance</p>
          <p
            className={`mt-1.5 font-mono text-2xl font-bold tracking-tight tabular-nums ${
              summary.overCreditLimit
                ? 'text-red-700 dark:text-red-400'
                : summary.balance > 0
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {formatCurrency(Math.abs(summary.balance))}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{statusLabel}</p>
        </div>

        <div className="bg-white p-5 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isCustomer ? 'Total Billed' : 'Total Purchased'}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
            {formatCurrency(summary.totalBilled)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {summary.documentCount}{' '}
            {isCustomer
              ? summary.documentCount === 1
                ? 'invoice'
                : 'invoices'
              : summary.documentCount === 1
              ? 'purchase bill'
              : 'purchase bills'}
          </p>
        </div>

        <div className="bg-white p-5 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isCustomer ? 'Total Received' : 'Total Paid'}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
            {formatCurrency(summary.totalPaid)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {summary.paymentCount}{' '}
            {isCustomer
              ? summary.paymentCount === 1
                ? 'receipt'
                : 'receipts'
              : summary.paymentCount === 1
              ? 'payment'
              : 'payments'}
          </p>
        </div>

        <div className="bg-white p-5 dark:bg-slate-900">
          {isCustomer ? (
            <>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Credit Limit &amp; Terms
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
                {summary.creditLimit > 0 ? formatCurrency(summary.creditLimit) : 'No Limit'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {summary.creditUsagePercent !== null
                  ? `${summary.creditUsagePercent}% used · ${termsDays} Days`
                  : `${termsDays} Days default terms`}
              </p>
              {summary.creditLimit > 0 && (
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all ${
                      summary.overCreditLimit ? 'bg-red-600 dark:bg-red-500' : 'bg-blue-700 dark:bg-blue-500'
                    }`}
                    style={{ width: `${progressWidth}%` }}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Opening Balance &amp; Terms
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
                {formatCurrency(party.openingBalance)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {termsDays} Days payment terms
              </p>
            </>
          )}
        </div>
      </section>

      {/* Profile Details & Frequently Ordered Items */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section
          aria-label="Contact and profile details"
          className="rounded-lg border border-slate-200 bg-white lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Profile Details
            </h2>
            <button
              type="button"
              onClick={() => onEditParty(party)}
              className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              Edit
            </button>
          </div>
          <dl className="divide-y divide-slate-100 px-5 text-sm dark:divide-slate-800">
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">
                <User className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                Contact Person
              </dt>
              <dd className="text-right font-medium text-slate-900 dark:text-slate-100">
                {party.contactPerson || '—'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">
                <Phone className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                Phone / WhatsApp
              </dt>
              <dd className="text-right font-mono text-xs font-medium text-slate-900 tabular-nums dark:text-slate-100">
                {party.phone || '—'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">
                <Mail className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                Email
              </dt>
              <dd className="text-right text-xs font-medium text-slate-900 dark:text-slate-100">
                {party.email || '—'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">
                <MapPin className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                Address
              </dt>
              <dd className="text-right text-xs text-slate-800 dark:text-slate-200">
                {fullAddress || '—'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">
                Opening Balance
              </dt>
              <dd className="text-right font-mono text-xs font-medium text-slate-900 tabular-nums dark:text-slate-100">
                {formatCurrency(party.openingBalance)}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">
                Default Terms
              </dt>
              <dd className="text-right font-mono text-xs text-slate-800 tabular-nums dark:text-slate-200">
                {termsDays === 0 ? 'Cash / 0 Days' : `${termsDays} Days`}
              </dd>
            </div>
            <div className="py-3">
              <dt className="text-xs text-slate-500 dark:text-slate-400">Notes</dt>
              <dd className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                {party.notes || 'No profile notes added yet.'}
              </dd>
            </div>
          </dl>
        </section>

        <section
          aria-label="Frequently ordered items"
          className="rounded-lg border border-slate-200 bg-white lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {isCustomer ? 'Frequently Ordered Items' : 'Frequently Purchased Items'}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Top items by value</span>
          </div>

          {summary.topProducts.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              No items recorded for this account yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-5 py-2.5 font-medium">Product</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total Qty</th>
                    <th className="px-5 py-2.5 text-right font-medium">Total Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {summary.topProducts.map((item) => (
                    <tr key={item.productName} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {item.productName}
                        </div>
                        {item.urduName && !item.productName.includes(item.urduName) && (
                          <UrduText
                            text={item.urduName}
                            className="text-xs text-slate-500 dark:text-slate-400"
                          />
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap dark:text-slate-300">
                        {item.totalQty}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                        {formatCurrency(item.totalSpent)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Pending Post-Dated Cheques (Tracked separately from cleared ledger balance) */}
      {(pendingCheques.length > 0 || onRecordCheque) && (
        <section
          aria-label="Pending cheques"
          className="rounded-lg border border-amber-200 bg-amber-50/40 dark:border-amber-900/60 dark:bg-amber-950/20"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/80 px-5 py-3 dark:border-amber-900/50">
            <div className="flex items-center gap-2">
              <Landmark className="h-4 w-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Pending Cheques (PDC) ({pendingCheques.length})
              </h2>
              <span className="text-xs text-amber-900/80 dark:text-amber-300/80">
                · Held separately — not deducted from cleared ledger balance until cleared
              </span>
            </div>
            <div className="flex items-center gap-3">
              {pendingChequesTotal > 0 && (
                <span className="font-mono text-sm font-bold text-amber-900 tabular-nums dark:text-amber-300">
                  {formatCurrency(pendingChequesTotal)}
                </span>
              )}
              {onRecordCheque && (
                <button
                  type="button"
                  onClick={() => onRecordCheque(party.id)}
                  className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-50 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-300"
                >
                  + Record PDC
                </button>
              )}
            </div>
          </div>

          {pendingCheques.length > 0 ? (
            <div className="divide-y divide-amber-200/60 dark:divide-amber-900/40">
              {pendingCheques.map((chq) => (
                <div
                  key={chq.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      Chq #{chq.chequeNo}
                    </span>
                    <span className="text-slate-700 dark:text-slate-300">{chq.bankName}</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      Clearing: {formatDisplayDate(chq.dueDate)}
                    </span>
                    {chq.remarks && (
                      <span className="text-slate-500 dark:text-slate-400">· {chq.remarks}</span>
                    )}
                  </div>
                  <span className="font-mono font-semibold text-amber-900 tabular-nums dark:text-amber-300">
                    {formatCurrency(chq.amount)} (Pending)
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-3 text-xs text-slate-600 dark:text-slate-400">
              No pending post-dated cheques for {party.name}.
            </p>
          )}
        </section>
      )}

      {/* Tabbed Transaction History */}
      <section
        aria-label="Account history"
        className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Profile history tabs">
            {(
              [
                {
                  id: 'documents',
                  label: isCustomer
                    ? `Invoices (${partyInvoices.length})`
                    : `Purchases (${partyPurchases.length})`,
                },
                {
                  id: 'payments',
                  label: `Payments & Receipts (${partyPayments.length})`,
                },
                {
                  id: 'ledger',
                  label: `Full Ledger (${ledgerEntries.length})`,
                },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'ledger' && (
            <button
              type="button"
              onClick={onOpenStatement}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap dark:text-blue-400"
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              Export / Print Statement PDF
            </button>
          )}
        </div>

        {/* Tab 1: Invoices or Purchases */}
        {activeTab === 'documents' && isCustomer && (
          <div className="overflow-x-auto">
            {partyInvoices.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No invoices created for {party.name} yet.
                </p>
                <button
                  type="button"
                  onClick={() => onNewInvoiceForCustomer(party.id)}
                  className="mt-3 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  Create First Invoice
                </button>
              </div>
            ) : (
              <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-5 py-2.5 font-medium">Inv No.</th>
                    <th className="px-4 py-2.5 font-medium">Date</th>
                    <th className="px-4 py-2.5 font-medium">Due Date</th>
                    <th className="px-4 py-2.5 text-right font-medium">Items</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    <th className="px-5 py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {partyInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-3 font-mono font-medium">
                        <button
                          type="button"
                          onClick={() => onOpenInvoice(inv)}
                          className="text-blue-700 hover:underline dark:text-blue-400"
                        >
                          Inv #{inv.invoiceNo}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap dark:text-slate-400">
                        {formatDisplayDate(inv.date)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap dark:text-slate-400">
                        {formatDisplayDate(inv.dueDate)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums dark:text-slate-300">
                        {inv.items.length}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                        {formatCurrency(inv.total)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenInvoice(inv)}
                          className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-blue-700 dark:text-slate-300 dark:hover:text-blue-400"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          View / Print
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activeTab === 'documents' && !isCustomer && (
          <div className="overflow-x-auto">
            {partyPurchases.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                No purchase bills recorded for {party.name} yet.
              </div>
            ) : (
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-5 py-2.5 font-medium">Bill No.</th>
                    <th className="px-4 py-2.5 font-medium">Supplier Ref</th>
                    <th className="px-4 py-2.5 font-medium">Date</th>
                    <th className="px-4 py-2.5 text-right font-medium">Items</th>
                    <th className="px-5 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {partyPurchases.map((pur) => (
                    <tr key={pur.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                        {pur.billNo}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                        {pur.supplierRefNo || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap dark:text-slate-400">
                        {formatDisplayDate(pur.date)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums dark:text-slate-300">
                        {pur.items.length}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                        {formatCurrency(pur.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Tab 2: Payments & Receipts */}
        {activeTab === 'payments' && (
          <div className="overflow-x-auto">
            {partyPayments.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No {isCustomer ? 'receipts' : 'payments'} logged for {party.name} yet.
                </p>
                <button
                  type="button"
                  onClick={() => onRecordPayment(party.id)}
                  className="mt-3 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {isCustomer ? 'Record Receipt' : 'Record Payment'}
                </button>
              </div>
            ) : (
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-5 py-2.5 font-medium">Voucher No.</th>
                    <th className="px-4 py-2.5 font-medium">Date</th>
                    <th className="px-4 py-2.5 font-medium">Mode</th>
                    <th className="px-4 py-2.5 font-medium">Reference / Notes</th>
                    <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                    <th className="w-10 px-3 py-2.5">
                      <span className="sr-only">Delete</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {partyPayments.map((pay) => (
                    <tr key={pay.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                        {pay.voucherNo}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap dark:text-slate-400">
                        {formatDisplayDate(pay.date)}
                      </td>
                      <td className="px-4 py-3 text-slate-800 dark:text-slate-200">{pay.mode}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {[pay.reference, pay.notes].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap dark:text-emerald-400">
                        {formatCurrency(pay.amount)}
                      </td>
                      <td className="px-3 py-3 text-center">
                        {perms.canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => onDeletePayment(pay)}
                            aria-label={`Delete payment ${pay.voucherNo}`}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:text-slate-500 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Tab 3: Full Ledger */}
        {activeTab === 'ledger' && (
          <div className="overflow-x-auto">
            {ledgerEntries.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                No ledger entries recorded yet.
              </div>
            ) : (
              <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="px-5 py-2.5 font-medium">Date</th>
                    <th className="px-4 py-2.5 font-medium">Ref / Details</th>
                    <th className="px-4 py-2.5 text-right font-medium">Debit</th>
                    <th className="px-4 py-2.5 text-right font-medium">Credit</th>
                    <th className="px-5 py-2.5 text-right font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {ledgerEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-2.5 text-slate-600 whitespace-nowrap dark:text-slate-400">
                        {formatDisplayDate(entry.date)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                          {entry.refNo}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">{entry.description}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap dark:text-slate-200">
                        {entry.debit > 0 ? formatCurrency(entry.debit, false) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap dark:text-emerald-400">
                        {entry.credit > 0 ? formatCurrency(entry.credit, false) : '—'}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                        {formatCurrency(entry.runningBalance, false)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
