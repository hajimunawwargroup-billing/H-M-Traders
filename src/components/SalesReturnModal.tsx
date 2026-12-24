import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { Invoice, SalesReturnCondition } from '../types/models';
import type { CreateSalesReturnInput } from '../store/stateActions';
import {
  calculateDocumentTotals,
  formatCurrency,
  getTodayIso,
  roundMoney,
} from '../utils/calculations';
import { UrduText } from './UrduText';

interface SalesReturnModalProps {
  open: boolean;
  invoice: Invoice | null;
  onClose: () => void;
  onSave: (input: CreateSalesReturnInput) => void;
}

const COMMON_REASONS = [
  'Excess quantity returned',
  'Damaged / cracked item',
  'Wrong size / specification',
  'Customer order adjustment',
];

export function SalesReturnModal({ open, invoice, onClose, onSave }: SalesReturnModalProps) {
  const [date, setDate] = useState(getTodayIso());
  const [reason, setReason] = useState(COMMON_REASONS[0]);
  const [condition, setCondition] = useState<SalesReturnCondition>('resellable');
  const [returnQtyByItemId, setReturnQtyByItemId] = useState<Record<string, number>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && invoice) {
      setDate(getTodayIso());
      setReason(COMMON_REASONS[0]);
      setCondition('resellable');
      const init: Record<string, number> = {};
      for (const item of invoice.items) {
        init[item.id] = 0;
      }
      setReturnQtyByItemId(init);
      setError('');
    }
  }, [open, invoice]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const draftItems = useMemo(() => {
    if (!invoice) return [];
    return invoice.items
      .map((item) => {
        const qty = Math.min(item.quantity, Math.max(0, returnQtyByItemId[item.id] ?? 0));
        const unitDiscount = item.quantity > 0 ? item.discount / item.quantity : 0;
        return {
          productId: item.productId,
          productName: item.productName,
          urduName: item.urduName,
          unit: item.unit,
          quantity: roundMoney(qty),
          rate: item.rate,
          taxPercent: item.taxPercent,
          discountPercent: item.discountPercent,
          discount: roundMoney(unitDiscount * qty),
        };
      })
      .filter((d) => d.quantity > 0);
  }, [invoice, returnQtyByItemId]);

  const totals = useMemo(() => calculateDocumentTotals(draftItems), [draftItems]);

  if (!open || !invoice) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (draftItems.length === 0) {
      setError('Enter a return quantity greater than 0 for at least one item.');
      return;
    }
    setError('');
    onSave({
      invoiceId: invoice.id,
      date,
      reason,
      condition,
      items: draftItems,
    });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sales-return-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
            <div>
              <h2
                id="sales-return-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Record Sales Return (Inv No. {invoice.invoiceNo})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {invoice.customerName} · Restores returned items to stock and credits customer ledger
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sales return modal"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col" noValidate>
          <div className="space-y-4 overflow-y-auto p-6">
            {error && (
              <div
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="sr-date"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Return Date
                </label>
                <input
                  id="sr-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="sr-reason"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Reason
                </label>
                <input
                  id="sr-reason"
                  type="text"
                  list="sr-reason-options"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Damaged item or excess stock returned"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <datalist id="sr-reason-options">
                  {COMMON_REASONS.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>
            </div>

            {/* Resellable vs Damaged Return Condition */}
            <div>
              <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Returned Stock Condition
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Return stock condition">
                <button
                  type="button"
                  role="radio"
                  aria-checked={condition === 'resellable'}
                  data-testid="return-condition-resellable"
                  onClick={() => setCondition('resellable')}
                  className={`rounded-md border px-3 py-2.5 text-left transition-colors ${
                    condition === 'resellable'
                      ? 'border-emerald-500 bg-emerald-50/80 text-emerald-950 dark:border-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <div className="text-xs font-semibold">Resellable — Restock Inventory</div>
                  <div className="mt-0.5 text-[11px] opacity-80">
                    Adds returned qty back into sellable stock and credits customer.
                  </div>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={condition === 'damaged'}
                  data-testid="return-condition-damaged"
                  onClick={() => {
                    setCondition('damaged');
                    if (reason === COMMON_REASONS[0]) {
                      setReason('Damaged / cracked item');
                    }
                  }}
                  className={`rounded-md border px-3 py-2.5 text-left transition-colors ${
                    condition === 'damaged'
                      ? 'border-amber-500 bg-amber-50/80 text-amber-950 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <div className="text-xs font-semibold">Damaged / Defective — Credit Only</div>
                  <div className="mt-0.5 text-[11px] opacity-80">
                    Credits customer &amp; adjusts daily net sales WITHOUT inflating stock.
                  </div>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                    <th className="px-3 py-2 font-medium">Product</th>
                    <th className="px-3 py-2 text-right font-medium">Billed Qty</th>
                    <th className="px-3 py-2 text-right font-medium">Rate</th>
                    <th className="w-28 px-3 py-2 text-right font-medium">Return Qty</th>
                    <th className="px-3 py-2 text-right font-medium">Credit Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {invoice.items.map((item) => {
                    const retQty = returnQtyByItemId[item.id] ?? 0;
                    const lineCredit = roundMoney(retQty * item.rate);
                    return (
                      <tr key={item.id}>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {item.productName}
                          </div>
                          {item.urduName && (
                            <UrduText
                              text={item.urduName}
                              className="text-slate-500 dark:text-slate-400"
                            />
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums dark:text-slate-400">
                          {item.quantity} {item.unit}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums dark:text-slate-400">
                          {formatCurrency(item.rate)}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="0"
                            max={item.quantity}
                            step="any"
                            aria-label={`Return quantity for ${item.productName}`}
                            value={retQty}
                            onChange={(e) => {
                              const val = Math.min(item.quantity, Math.max(0, Number(e.target.value) || 0));
                              setReturnQtyByItemId((prev) => ({ ...prev, [item.id]: val }));
                            }}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                          {formatCurrency(lineCredit)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-800/50">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Total Credit Note Amount
              </span>
              <span className="font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {formatCurrency(totals.total)}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-6 py-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              {condition === 'damaged' ? 'Save Damaged Return (Credit Only)' : 'Save Return & Restock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
