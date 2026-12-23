import { useEffect, useMemo, useState } from 'react';
import { Percent, X } from 'lucide-react';
import { PRODUCT_CATEGORIES, type Product, type ProductCategory } from '../types/models';
import { formatCurrency } from '../utils/calculations';
import {
  previewBulkPriceUpdate,
  type BulkPriceMode,
  type BulkPriceRounding,
} from '../utils/pricing';

interface BulkPriceModalProps {
  open: boolean;
  products: Product[];
  initialCategory?: 'All' | ProductCategory;
  initialBrand?: 'All' | string;
  onClose: () => void;
  onApply: (
    category: 'All' | ProductCategory,
    brand: 'All' | string,
    mode: BulkPriceMode,
    amount: number,
    rounding: BulkPriceRounding,
  ) => void;
}

export function BulkPriceModal({
  open,
  products,
  initialCategory = 'All',
  initialBrand = 'All',
  onClose,
  onApply,
}: BulkPriceModalProps) {
  const [brand, setBrand] = useState<'All' | string>(initialBrand);
  const [category, setCategory] = useState<'All' | ProductCategory>(initialCategory);
  const [mode, setMode] = useState<BulkPriceMode>('percent_inc');
  const [amount, setAmount] = useState('5');
  const [rounding, setRounding] = useState<BulkPriceRounding>('nearest_1');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setBrand(initialBrand);
      setCategory(initialCategory);
      setMode('percent_inc');
      setAmount('5');
      setRounding('nearest_1');
      setError('');
    }
  }, [open, initialCategory, initialBrand]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(PRODUCT_CATEGORIES);
    for (const p of products) {
      if (p.category && p.category.trim()) set.add(p.category.trim());
    }
    return Array.from(set);
  }, [products]);

  const availableBrands = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of products) {
      const trimmed = (p.brand ?? '').trim();
      if (trimmed) {
        const key = trimmed.toLowerCase();
        if (!seen.has(key)) seen.set(key, trimmed);
      }
    }
    if (initialBrand !== 'All' && initialBrand.trim()) {
      const key = initialBrand.trim().toLowerCase();
      if (!seen.has(key)) seen.set(key, initialBrand.trim());
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  }, [products, initialBrand]);

  const numericAmount = Number(amount);
  const validAmount = Number.isFinite(numericAmount) && numericAmount > 0 ? numericAmount : 0;

  const previewRows = useMemo(
    () => previewBulkPriceUpdate(products, category, mode, validAmount, rounding, brand),
    [products, category, brand, mode, validAmount, rounding],
  );

  if (!open) return null;

  const changedCount = previewRows.filter((r) => r.diff !== 0).length;
  const scopeLabel =
    brand !== 'All' && category !== 'All'
      ? `${brand} + ${category}`
      : brand !== 'All'
      ? `${brand} (all categories)`
      : category !== 'All'
      ? `${category} (all brands)`
      : 'all products';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Enter an adjustment amount greater than 0.');
      return;
    }
    if (previewRows.length === 0) {
      setError('No products match the selected brand and category.');
      return;
    }
    setError('');
    onApply(category, brand, mode, numericAmount, rounding);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-price-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Percent className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h2
              id="bulk-price-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Bulk Update Selling Prices
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bulk price modal"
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

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="bp-brand"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Brand
                </label>
                <select
                  id="bp-brand"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="All">All Brands</option>
                  {availableBrands.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="bp-category"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Category
                </label>
                <select
                  id="bp-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as 'All' | ProductCategory)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="All">All Categories</option>
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="bp-mode"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Adjustment Type
                </label>
                <select
                  id="bp-mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as BulkPriceMode)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="percent_inc">Increase by %</option>
                  <option value="percent_dec">Decrease by %</option>
                  <option value="fixed_inc">Increase by Rs.</option>
                  <option value="fixed_dec">Decrease by Rs.</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="bp-amount"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  {mode.startsWith('percent') ? 'Percentage (%)' : 'Amount (Rs.)'}
                </label>
                <input
                  id="bp-amount"
                  type="number"
                  min="0"
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="bp-rounding"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Rounding
                </label>
                <select
                  id="bp-rounding"
                  value={rounding}
                  onChange={(e) => setRounding(e.target.value as BulkPriceRounding)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="nearest_1">Nearest Rs. 1</option>
                  <option value="nearest_5">Nearest Rs. 5</option>
                  <option value="none">Exact (2 decimals)</option>
                </select>
              </div>
            </div>

            {/* Live Preview Table */}
            <div>
              <div className="mb-2 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span className="font-medium">
                  Live Preview ({previewRows.length}{' '}
                  {previewRows.length === 1 ? 'item' : 'items'} in {scopeLabel})
                </span>
                <span className="font-mono tabular-nums">{changedCount} prices changing</span>
              </div>

              <div className="max-h-64 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800">
                {previewRows.length === 0 ? (
                  <div className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    No products match the selected brand and category.
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800">
                      <tr className="border-b border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300">
                        <th className="px-3 py-2 font-medium">Product</th>
                        <th className="px-3 py-2 text-right font-medium">Current Rate</th>
                        <th className="px-3 py-2 text-right font-medium">New Rate</th>
                        <th className="px-3 py-2 text-right font-medium">Change</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {previewRows.map((row) => (
                        <tr key={row.product.id}>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-slate-900 dark:text-slate-100">
                                {row.product.name}
                              </span>
                              {row.product.brand && (
                                <span className="inline-block shrink-0 rounded border border-blue-200 bg-blue-50/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-blue-800 dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-blue-300">
                                  {row.product.brand}
                                </span>
                              )}
                              <span className="text-slate-500 dark:text-slate-400">
                                {row.product.category}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-slate-600 tabular-nums dark:text-slate-400">
                            {formatCurrency(row.oldRate)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                            {formatCurrency(row.newRate)}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-mono tabular-nums ${
                              row.diff > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : row.diff < 0
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {row.diff > 0 ? `+${row.diff}` : row.diff}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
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
              disabled={changedCount === 0}
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              Update {changedCount} {changedCount === 1 ? 'Product' : 'Products'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
