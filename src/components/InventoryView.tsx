import { useMemo, useState } from 'react';
import { AlertTriangle, PackagePlus, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { PRODUCT_CATEGORIES, type Product, type ProductCategory } from '../types/models';
import { formatCurrency, getStockStatus } from '../utils/calculations';
import { buildLowStockSummary } from '../utils/lowStockAlerts';
import { UrduText } from './UrduText';

interface InventoryViewProps {
  products: Product[];
  initialLowStockOnly?: boolean;
  onAddProduct: () => void;
  onEditProduct: (product: Product) => void;
  onDeleteProduct: (product: Product) => void;
  onRestockProduct: (product: Product) => void;
  onRestockAllLowStock: (products: Product[]) => void;
}

type StockFilter = 'all' | 'low' | 'out';

export function InventoryView({
  products,
  initialLowStockOnly = false,
  onAddProduct,
  onEditProduct,
  onDeleteProduct,
  onRestockProduct,
  onRestockAllLowStock,
}: InventoryViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | ProductCategory>('All');
  const [stockFilter, setStockFilter] = useState<StockFilter>(initialLowStockOnly ? 'low' : 'all');
  const [showAllAlerts, setShowAllAlerts] = useState(false);

  const alertSummary = useMemo(() => buildLowStockSummary(products), [products]);
  const visibleAlerts = showAllAlerts ? alertSummary.items : alertSummary.items.slice(0, 4);
  const hasOutOfStock = alertSummary.outOfStockCount > 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      const status = getStockStatus(p);
      if (stockFilter === 'low' && status === 'ok') return false;
      if (stockFilter === 'out' && status !== 'out') return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.urduName.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, stockFilter]);

  const totalValue = useMemo(
    () => filtered.reduce((sum, p) => sum + Math.max(0, p.stockQty) * p.rate, 0),
    [filtered],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Inventory &amp; Products
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Showing {filtered.length} of {products.length} items · Value{' '}
            <span className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
              {formatCurrency(totalValue)}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={onAddProduct}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Product
        </button>
      </div>

      {/* Prominent Low-Stock Alert Banner */}
      {alertSummary.totalAlertCount > 0 && (
        <section
          role="region"
          aria-label="Low stock alerts"
          className={`overflow-hidden rounded-lg border bg-white dark:bg-slate-900 ${
            hasOutOfStock
              ? 'border-red-300 dark:border-red-900/80'
              : 'border-amber-300 dark:border-amber-800/80'
          }`}
        >
          <div
            className={`flex flex-col gap-3 border-b px-5 py-4 lg:flex-row lg:items-center lg:justify-between ${
              hasOutOfStock
                ? 'border-red-200 bg-red-50/75 dark:border-red-900/70 dark:bg-red-950/45'
                : 'border-amber-200 bg-amber-50/80 dark:border-amber-900/60 dark:bg-amber-950/35'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
                  hasOutOfStock
                    ? 'border-red-200 bg-white text-red-700 dark:border-red-900/80 dark:bg-slate-900 dark:text-red-400'
                    : 'border-amber-200 bg-white text-amber-700 dark:border-amber-800/80 dark:bg-slate-900 dark:text-amber-400'
                }`}
              >
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Low-Stock Action Needed: {alertSummary.totalAlertCount}{' '}
                  {alertSummary.totalAlertCount === 1 ? 'item requires' : 'items require'} restocking
                </h2>
                <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                  {alertSummary.outOfStockCount > 0 && (
                    <span className="font-semibold text-red-700 dark:text-red-400">
                      {alertSummary.outOfStockCount} out of stock
                    </span>
                  )}
                  {alertSummary.outOfStockCount > 0 && alertSummary.lowStockCount > 0 && ' · '}
                  {alertSummary.lowStockCount > 0 && (
                    <span className="font-semibold text-amber-800 dark:text-amber-400">
                      {alertSummary.lowStockCount} below threshold
                    </span>
                  )}
                  {' · '}Est. reorder batch{' '}
                  <span className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                    {formatCurrency(alertSummary.estimatedRestockCost)}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStockFilter((prev) => (prev === 'low' ? 'all' : 'low'))}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {stockFilter === 'low' ? 'Show All Items' : 'Filter Low Stock'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onRestockAllLowStock(alertSummary.items.map((item) => item.product))
                }
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap"
              >
                <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                Restock All ({alertSummary.totalAlertCount})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-px bg-slate-200 dark:bg-slate-800 md:grid-cols-2">
            {visibleAlerts.map(({ product, status, recommendedRestockQty }) => (
              <div
                key={product.id}
                className="flex items-center justify-between gap-3 bg-white px-5 py-3 dark:bg-slate-900"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {product.name}
                    </span>
                    {product.urduName && (
                      <UrduText
                        text={product.urduName}
                        className="truncate text-xs text-slate-500 dark:text-slate-400 sm:shrink-0"
                      />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    <span
                      className={
                        status === 'out'
                          ? 'font-semibold text-red-700 dark:text-red-400'
                          : 'font-semibold text-amber-800 dark:text-amber-400'
                      }
                    >
                      {status === 'out' ? 'Out of stock' : 'Low stock'}
                    </span>
                    {' · '}
                    <span className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-200">
                      {product.stockQty} / {product.lowStockThreshold} {product.unit}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onRestockProduct(product)}
                  aria-label={`Quick restock ${product.name}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-blue-200 bg-blue-50/60 px-2.5 py-1.5 text-xs font-semibold text-blue-800 hover:border-blue-300 hover:bg-blue-100/70 dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:border-blue-700 dark:hover:bg-blue-900/60 whitespace-nowrap"
                >
                  <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Restock +{recommendedRestockQty}
                </button>
              </div>
            ))}
          </div>

          {alertSummary.totalAlertCount > 4 && (
            <div className="border-t border-slate-200 bg-slate-50/60 px-5 py-2 text-right dark:border-slate-800 dark:bg-slate-800/40">
              <button
                type="button"
                onClick={() => setShowAllAlerts((prev) => !prev)}
                className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
              >
                {showAllAlerts
                  ? 'Show fewer alerts'
                  : `Show all ${alertSummary.totalAlertCount} low-stock items`}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            data-global-search="true"
            aria-label="Search inventory products"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search English, Urdu, or code... (/)"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="sr-only" htmlFor="inv-category-filter">
            Filter by category
          </label>
          <select
            id="inv-category-filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'All' | ProductCategory)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-blue-500"
          >
            <option value="All">All Categories</option>
            {PRODUCT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <div
            className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900"
            role="group"
            aria-label="Stock status filter"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'low', label: 'Low Stock' },
                { id: 'out', label: 'Out of Stock' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStockFilter(tab.id)}
                className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  stockFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Product Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No products match your current filter.
            </p>
            {(search || categoryFilter !== 'All' || stockFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('All');
                  setStockFilter('all');
                }}
                className="mt-3 text-sm font-medium text-blue-700 hover:underline dark:text-blue-400"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <th className="px-4 py-3 font-medium">Product Name</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 text-right font-medium">Current Stock</th>
                <th className="px-4 py-3 text-right font-medium">Threshold</th>
                <th className="px-4 py-3 text-right font-medium">Unit Price</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((product) => {
                const status = getStockStatus(product);
                return (
                  <tr
                    key={product.id}
                    className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {product.name}
                      </div>
                      {product.urduName && (
                        <div>
                          <UrduText
                            text={product.urduName}
                            className="text-xs text-slate-600 dark:text-slate-400"
                          />
                        </div>
                      )}
                      <div className="font-mono text-xs text-slate-400 dark:text-slate-500">
                        {product.sku}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                      {product.category}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                      {product.stockQty}{' '}
                      <span className="font-sans text-xs font-normal text-slate-500 dark:text-slate-400">
                        {product.unit}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      {product.lowStockThreshold}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                      {formatCurrency(product.rate)}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {status === 'out' ? (
                        <span className="font-medium text-red-700 dark:text-red-400">
                          Out of stock
                        </span>
                      ) : status === 'low' ? (
                        <span className="font-medium text-amber-700 dark:text-amber-400">
                          Low stock
                        </span>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-400">In stock</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {status !== 'ok' && (
                          <button
                            type="button"
                            onClick={() => onRestockProduct(product)}
                            className="mr-1 px-1.5 py-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                          >
                            Restock
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditProduct(product)}
                          aria-label={`Edit ${product.name}`}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteProduct(product)}
                          aria-label={`Delete ${product.name}`}
                          className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
