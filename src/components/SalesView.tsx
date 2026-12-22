import { useMemo, useState } from 'react';
import { Eye, FilePlus2, Search, Trash2 } from 'lucide-react';
import type { CompanyProfile, Invoice, Party, Product } from '../types/models';
import type { CreateInvoiceInput } from '../store/stateActions';
import { formatCurrency, formatDisplayDate, getNextNumber } from '../utils/calculations';
import { InvoiceBuilder } from './InvoiceBuilder';
import { InvoicePrintView } from './InvoicePrintView';

export type SalesSubView = 'list' | 'new' | 'preview';

interface SalesViewProps {
  mode: SalesSubView;
  selectedInvoiceId: string | null;
  initialCustomerId?: string | null;
  company: CompanyProfile;
  invoices: Invoice[];
  customers: Party[];
  products: Product[];
  onChangeMode: (mode: SalesSubView, invoiceId?: string | null) => void;
  onCreateInvoice: (input: CreateInvoiceInput) => void;
  onDeleteInvoice: (invoice: Invoice) => void;
  onEditCompany: () => void;
}

export function SalesView({
  mode,
  selectedInvoiceId,
  initialCustomerId,
  company,
  invoices,
  customers,
  products,
  onChangeMode,
  onCreateInvoice,
  onDeleteInvoice,
  onEditCompany,
}: SalesViewProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter(
      (inv) =>
        inv.invoiceNo.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.items.some(
          (i) =>
            i.productName.toLowerCase().includes(q) || i.urduName.toLowerCase().includes(q),
        ),
    );
  }, [invoices, search]);

  const selectedInvoice = invoices.find((inv) => inv.id === selectedInvoiceId) ?? null;

  if (mode === 'new') {
    const nextNo = getNextNumber('', invoices.map((i) => i.invoiceNo), 11);
    return (
      <InvoiceBuilder
        key={initialCustomerId ?? 'default'}
        company={company}
        customers={customers}
        products={products}
        nextInvoiceNo={nextNo}
        initialCustomerId={initialCustomerId}
        onCancel={() => onChangeMode('list', null)}
        onSave={onCreateInvoice}
      />
    );
  }

  if (mode === 'preview' && selectedInvoice) {
    return (
      <InvoicePrintView
        invoice={selectedInvoice}
        company={company}
        onBack={() => onChangeMode('list', null)}
        onEditCompany={onEditCompany}
        onDelete={onDeleteInvoice}
      />
    );
  }

  const totalBilled = filtered.reduce((sum, inv) => sum + inv.total, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Sales &amp; Invoices
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {filtered.length} {filtered.length === 1 ? 'invoice' : 'invoices'} · Total billed{' '}
            <span className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
              {formatCurrency(totalBilled)}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChangeMode('new', null)}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
        >
          <FilePlus2 className="h-4 w-4" aria-hidden="true" />
          New Invoice
        </button>
      </div>

      <div className="relative max-w-sm">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
          aria-hidden="true"
        />
        <input
          type="search"
          data-global-search="true"
          aria-label="Search invoices"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search invoice no., customer, or item..."
          className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">No invoices found.</p>
            <button
              type="button"
              onClick={() => onChangeMode('new', null)}
              className="mt-3 rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              Create Invoice
            </button>
          </div>
        ) : (
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <th className="px-4 py-3 font-medium">Invoice No.</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Due Date</th>
                <th className="px-4 py-3 text-right font-medium">Items</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((inv) => (
                <tr
                  key={inv.id}
                  className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                >
                  <td className="px-4 py-3 font-mono text-xs font-medium tabular-nums">
                    <button
                      type="button"
                      onClick={() => onChangeMode('preview', inv.id)}
                      className="text-blue-700 hover:underline dark:text-blue-400"
                    >
                      {inv.invoiceNo}
                    </button>
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                    {inv.customerName}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap dark:text-slate-400">
                    {formatDisplayDate(inv.date)}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap dark:text-slate-400">
                    {formatDisplayDate(inv.dueDate)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                    {inv.items.length}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                    {formatCurrency(inv.total)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onChangeMode('preview', inv.id)}
                        aria-label={`View and print ${inv.invoiceNo}`}
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteInvoice(inv)}
                        aria-label={`Delete ${inv.invoiceNo}`}
                        className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
