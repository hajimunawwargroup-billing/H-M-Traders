import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import type { CompanyProfile, Party, Product } from '../types/models';
import type { CreateInvoiceInput, LineItemDraft } from '../store/stateActions';
import {
  calculateDiscountAmount,
  calculateDocumentTotals,
  calculateDueDate,
  calculateLineAmount,
  createId,
  formatFixedAmount,
  getTodayIso,
} from '../utils/calculations';
import { numberToWords } from '../utils/numberToWords';
import { ProductCombobox } from './ProductCombobox';
import { UrduText } from './UrduText';

interface InvoiceBuilderProps {
  company: CompanyProfile;
  customers: Party[];
  products: Product[];
  nextInvoiceNo: string;
  initialCustomerId?: string | null;
  onCancel: () => void;
  onSave: (input: CreateInvoiceInput) => void;
}

function createEmptyRow(): LineItemDraft & { id: string } {
  return {
    id: createId('row'),
    productId: '',
    productName: '',
    urduName: '',
    unit: 'Length',
    quantity: 1,
    rate: 0,
    taxPercent: 0,
    discountPercent: 0,
    discount: 0,
  };
}

export function InvoiceBuilder({
  company,
  customers,
  products,
  nextInvoiceNo,
  initialCustomerId,
  onCancel,
  onSave,
}: InvoiceBuilderProps) {
  const today = getTodayIso();
  const initialCustomer =
    customers.find((c) => c.id === initialCustomerId) ?? customers[0] ?? null;
  const [invoiceNo, setInvoiceNo] = useState(nextInvoiceNo);
  const [customerId, setCustomerId] = useState(initialCustomer?.id ?? '');
  const [date, setDate] = useState(today);
  const [termsDays, setTermsDays] = useState(
    String(initialCustomer?.creditTermsDays ?? company.defaultTermsDays),
  );
  const [rows, setRows] = useState<(LineItemDraft & { id: string })[]>([createEmptyRow()]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const productInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const qtyInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const numericTerms = Math.max(0, Number.parseInt(termsDays, 10) || 0);
  const dueDate = useMemo(() => calculateDueDate(date, numericTerms), [date, numericTerms]);
  const totals = useMemo(() => calculateDocumentTotals(rows), [rows]);
  const totalInWords = useMemo(() => numberToWords(totals.total), [totals.total]);
  const selectedCustomer = customers.find((c) => c.id === customerId);

  const handleCustomerChange = (nextCustomerId: string) => {
    setCustomerId(nextCustomerId);
    const nextCustomer = customers.find((c) => c.id === nextCustomerId);
    if (nextCustomer && nextCustomer.creditTermsDays !== undefined) {
      setTermsDays(String(nextCustomer.creditTermsDays));
    }
  };

  const updateRow = (rowId: string, patch: Partial<LineItemDraft>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const next = { ...r, ...patch };
        const pct = next.discountPercent ?? 0;
        if ('discountPercent' in patch) {
          next.discount = calculateDiscountAmount(next.quantity, next.rate, pct);
        } else if (('quantity' in patch || 'rate' in patch) && pct > 0) {
          next.discount = calculateDiscountAmount(next.quantity, next.rate, pct);
        }
        return next;
      }),
    );
  };

  const addRow = (focusNew = false) => {
    const fresh = createEmptyRow();
    setRows((prev) => [...prev, fresh]);
    if (focusNew) {
      requestAnimationFrame(() => {
        productInputRefs.current[fresh.id]?.focus();
      });
    }
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => (prev.length <= 1 ? [createEmptyRow()] : prev.filter((r) => r.id !== rowId)));
  };

  const handleSelectProduct = (rowId: string, product: Product) => {
    updateRow(rowId, {
      productId: product.id,
      productName: product.name,
      urduName: product.urduName,
      unit: product.unit,
      rate: product.rate,
    });
    requestAnimationFrame(() => {
      qtyInputRefs.current[rowId]?.focus();
      qtyInputRefs.current[rowId]?.select();
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      setError('Please select a customer before saving.');
      return;
    }
    const validRows = rows.filter((r) => r.productName.trim() !== '' && r.quantity > 0);
    if (validRows.length === 0) {
      setError('Add at least one item with a product name and quantity greater than 0.');
      return;
    }
    setError('');
    onSave({
      invoiceNo,
      customerId,
      date,
      termsDays: numericTerms,
      dueDate,
      items: validRows,
      notes,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          handleSubmit(e);
        }
      }}
      className="space-y-6"
      noValidate
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back
          </button>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              New Sales Invoice
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Stock deducts automatically on save · Press Ctrl+Enter to save
            </p>
          </div>
        </div>

        <button
          type="submit"
          className="inline-flex items-center justify-center rounded-md bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
        >
          Save &amp; Preview Invoice
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* Invoice Metadata */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-5">
            <label
              htmlFor="inv-customer"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Customer
            </label>
            <select
              id="inv-customer"
              value={customerId}
              onChange={(e) => handleCustomerChange(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            >
              <option value="">Select customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.accountNo ? `(Acc #${c.accountNo})` : ''}
                </option>
              ))}
            </select>
            {selectedCustomer && (
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Account No:{' '}
                <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
                  {selectedCustomer.accountNo}
                </span>
                {selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ''}
              </p>
            )}
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="inv-no"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Inv No.
            </label>
            <input
              id="inv-no"
              type="text"
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="inv-date"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Date
            </label>
            <input
              id="inv-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>

          <div className="md:col-span-1">
            <label
              htmlFor="inv-terms"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Term Days
            </label>
            <input
              id="inv-terms"
              type="number"
              min="0"
              value={termsDays}
              onChange={(e) => setTermsDays(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="inv-due"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Due Date
            </label>
            <input
              id="inv-due"
              type="date"
              value={dueDate}
              readOnly
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400"
            />
          </div>
        </div>
      </section>

      {/* Dynamic Line Items Table matching exact PDF columns: SrNo, Product Name, Quantity, Rate, Dis %, Discount, Amount */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto lg:overflow-visible">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <th className="w-12 px-3 py-3 font-medium">SrNo</th>
                <th className="px-3 py-3 font-medium">Product Name</th>
                <th className="w-24 px-3 py-3 text-right font-medium">Quantity</th>
                <th className="w-28 px-3 py-3 text-right font-medium">Rate</th>
                <th className="w-20 px-3 py-3 text-right font-medium">Dis %</th>
                <th className="w-28 px-3 py-3 text-right font-medium">Discount</th>
                <th className="w-32 px-3 py-3 text-right font-medium">Amount</th>
                <th className="w-12 px-2 py-3 text-center font-medium">
                  <span className="sr-only">Remove row</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((row, idx) => {
                const calc = calculateLineAmount(row.quantity, row.rate, 0, row.discount);
                const stockProduct = products.find((p) => p.id === row.productId);
                const exceedsStock = stockProduct && row.quantity > stockProduct.stockQty;
                return (
                  <tr key={row.id} className="align-top">
                    <td className="px-3 py-3 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-2.5">
                      <ProductCombobox
                        products={products}
                        selectedProductId={row.productId}
                        valueText={row.productName}
                        ariaLabel={`Product for row ${idx + 1}`}
                        inputRef={(el) => {
                          productInputRefs.current[row.id] = el;
                        }}
                        onSelect={(product) => handleSelectProduct(row.id, product)}
                        onCustomTextChange={(text) =>
                          updateRow(row.id, { productId: '', productName: text, urduName: '' })
                        }
                      />
                      {row.urduName && (
                        <div className="mt-1">
                          <UrduText
                            text={row.urduName}
                            className="text-xs text-slate-500 dark:text-slate-400"
                          />
                        </div>
                      )}
                      {exceedsStock && (
                        <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                          Only {stockProduct.stockQty} {stockProduct.unit} currently in stock
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        ref={(el) => {
                          qtyInputRefs.current[row.id] = el;
                        }}
                        type="number"
                        min="0"
                        step="any"
                        aria-label={`Quantity for row ${idx + 1}`}
                        value={row.quantity}
                        onChange={(e) => updateRow(row.id, { quantity: Number(e.target.value) || 0 })}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        aria-label={`Rate for row ${idx + 1}`}
                        value={row.rate}
                        onChange={(e) => updateRow(row.id, { rate: Number(e.target.value) || 0 })}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        aria-label={`Discount percent for row ${idx + 1}`}
                        value={row.discountPercent ?? 0}
                        onChange={(e) =>
                          updateRow(row.id, { discountPercent: Number(e.target.value) || 0 })
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        aria-label={`Discount for row ${idx + 1}`}
                        value={row.discount}
                        onChange={(e) =>
                          updateRow(row.id, {
                            discountPercent: 0,
                            discount: Number(e.target.value) || 0,
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (idx === rows.length - 1) {
                              addRow(true);
                            } else {
                              const nextId = rows[idx + 1].id;
                              productInputRefs.current[nextId]?.focus();
                            }
                          }
                        }}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                      />
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                      {formatFixedAmount(calc.amount)}
                    </td>
                    <td className="px-2 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => removeRow(row.id)}
                        aria-label={`Remove row ${idx + 1}`}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:text-slate-500 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => addRow(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Line Item
          </button>
        </div>
      </section>

      {/* Notes & Summary */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <label
            htmlFor="inv-notes"
            className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Notes / Delivery Remarks (Optional)
          </label>
          <textarea
            id="inv-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Leave blank for clean print matching standard H.M Traders invoice..."
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
          />
          <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total in Words</p>
            <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
              {totalInWords}
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span>Sub Total</span>
              <span className="font-mono text-slate-900 tabular-nums dark:text-slate-100">
                {formatFixedAmount(totals.subTotal)}
              </span>
            </div>
            {totals.totalDiscount > 0 && (
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>Total Discount</span>
                <span className="font-mono text-slate-900 tabular-nums dark:text-slate-100">
                  -{formatFixedAmount(totals.totalDiscount)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-lg font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              <span>Total</span>
              <span className="font-mono tabular-nums">Rs. {formatFixedAmount(totals.total)}</span>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-700 px-5 py-2 text-sm font-medium text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              Save &amp; Preview
            </button>
          </div>
        </div>
      </section>
    </form>
  );
}
