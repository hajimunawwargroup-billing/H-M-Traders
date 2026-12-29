import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FilePlus2,
  FileSpreadsheet,
  PackagePlus,
  Pencil,
  Percent,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  PRODUCT_CATEGORIES,
  type AppAccessMode,
  type Party,
  type Product,
  type ProductCategory,
} from '../types/models';
import { extractDistinctCreators, getRolePermissions } from '../utils/accessControl';
import { containsUrdu, formatCurrency, getStockStatus } from '../utils/calculations';
import { buildLowStockSummary } from '../utils/lowStockAlerts';
import { buildProductsCsv, triggerFileDownload } from '../utils/exportBackup';
import { isQuantityTracked, sanitizeProductName } from '../utils/wholesaleProduct';
import { UrduText } from './UrduText';
import { ApprovalBadge, RolePill } from './ApprovalBadge';

interface InventoryViewProps {
  products: Product[];
  suppliers?: Party[];
  accessMode?: AppAccessMode;
  userRole?: import('../types/models').UserRole;
  initialLowStockOnly?: boolean;
  onAddProduct: () => void;
  onImportProducts: () => void;
  onOpenBulkPrice: (category: 'All' | ProductCategory, brand: 'All' | string) => void;
  onEditProduct: (product: Product) => void;
  onDeleteProduct: (product: Product) => void;
  onDeleteSelectedProducts: (products: Product[]) => void;
  onBulkSetTrackQuantity: (products: Product[], trackQuantity: boolean) => void;
  onCreateInvoiceFromSelected?: (products: Product[]) => void;
  onQuickUpdateProductRate?: (product: Product, nextRate: number) => void;
  onClearAllProducts?: () => void;
  onRestockProduct: (product: Product) => void;
  onRestockAllLowStock: (products: Product[]) => void;
}

type StockFilter = 'all' | 'low' | 'out';

export function InventoryView({
  products,
  suppliers = [],
  accessMode = 'owner',
  userRole,
  initialLowStockOnly = false,
  onAddProduct,
  onImportProducts,
  onOpenBulkPrice,
  onEditProduct,
  onDeleteProduct,
  onDeleteSelectedProducts,
  onBulkSetTrackQuantity,
  onCreateInvoiceFromSelected,
  onQuickUpdateProductRate,
  onRestockProduct,
  onRestockAllLowStock,
}: InventoryViewProps) {
  const perms = getRolePermissions(accessMode, undefined, userRole);
  const [search, setSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState<'All' | string>('All');
  const [categoryFilter, setCategoryFilter] = useState<'All' | ProductCategory>('All');
  const [stockFilter, setStockFilter] = useState<StockFilter>(initialLowStockOnly ? 'low' : 'all');
  const [staffFilter, setStaffFilter] = useState('all');
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [editingRateId, setEditingRateId] = useState<string | null>(null);
  const [editingRateValue, setEditingRateValue] = useState('');
  const selectAllRef = useRef<HTMLInputElement>(null);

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
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const creatorOptions = useMemo(() => extractDistinctCreators(products), [products]);

  const alertSummary = useMemo(() => buildLowStockSummary(products), [products]);
  const visibleAlerts = showAllAlerts ? alertSummary.items : alertSummary.items.slice(0, 4);
  const hasOutOfStock = alertSummary.outOfStockCount > 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const targetBrand = brandFilter.trim().toLowerCase();
    return products.filter((p) => {
      if (accessMode === 'owner' && staffFilter !== 'all' && p.createdBy !== staffFilter) {
        return false;
      }
      if (brandFilter !== 'All' && (p.brand ?? '').trim().toLowerCase() !== targetBrand) {
        return false;
      }
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      const status = getStockStatus(p);
      if (stockFilter === 'low' && status === 'ok') return false;
      if (stockFilter === 'out' && status !== 'out') return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.urduName.toLowerCase().includes(q) ||
        (p.code || '').toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        (p.packing || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, brandFilter, categoryFilter, stockFilter, accessMode, staffFilter]);

  const totalValue = useMemo(
    () => filtered.reduce((sum, p) => sum + Math.max(0, p.stockQty) * p.rate, 0),
    [filtered],
  );

  // Prune selection against existing products so deleted/replaced items never linger
  const existingProductIds = useMemo(() => new Set(products.map((p) => p.id)), [products]);
  const validSelectedIds = useMemo(() => {
    const next = new Set<string>();
    for (const id of selectedIds) {
      if (existingProductIds.has(id)) next.add(id);
    }
    return next;
  }, [selectedIds, existingProductIds]);

  const selectedProducts = useMemo(
    () => products.filter((p) => validSelectedIds.has(p.id)),
    [products, validSelectedIds],
  );

  const visibleSelectedCount = useMemo(
    () => filtered.filter((p) => validSelectedIds.has(p.id)).length,
    [filtered, validSelectedIds],
  );

  const allVisibleSelected = filtered.length > 0 && visibleSelectedCount === filtered.length;
  const someVisibleSelected = visibleSelectedCount > 0 && visibleSelectedCount < filtered.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const toggleSelectOne = (productId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const p of filtered) next.delete(p.id);
      } else {
        for (const p of filtered) next.add(p.id);
      }
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 xl:flex-row xl:items-end xl:justify-between">
        <div className="shrink-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Inventory &amp; Products
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Showing {filtered.length} of {products.length} items · Value{' '}
            <span className="font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
              {formatCurrency(totalValue)}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                const { buildInventoryWorkbook, downloadWorkbook } = await import(
                  '../utils/excelExport'
                );
                const wb = buildInventoryWorkbook(filtered, perms.canViewCostPrice, suppliers);
                downloadWorkbook(wb, 'hm-traders-inventory.xlsx');
              } catch (err) {
                console.error('Failed to export inventory Excel:', err);
              }
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100/70 dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950 whitespace-nowrap sm:text-sm"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => {
              const csv = buildProductsCsv(filtered, suppliers, perms.canViewCostPrice);
              triggerFileDownload('hm-traders-inventory.csv', csv, 'text/csv;charset=utf-8');
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap sm:text-sm"
          >
            <Download className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            Export CSV
          </button>
          {perms.canBulkUpdatePrices && (
            <>
              <button
                type="button"
                onClick={onImportProducts}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-blue-300 bg-blue-50/75 px-3 py-2 text-xs font-medium text-blue-800 hover:bg-blue-100/75 dark:border-blue-800/80 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950 whitespace-nowrap sm:text-sm"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                Import Products (Excel / CSV)
              </button>
              <button
                type="button"
                onClick={() => onOpenBulkPrice(categoryFilter, brandFilter)}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap sm:text-sm"
              >
                <Percent className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                Bulk Update Prices
              </button>
            </>
          )}
          {perms.canCreateProduct && (
            <button
              type="button"
              onClick={onAddProduct}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 whitespace-nowrap sm:text-sm"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Product
            </button>
          )}
        </div>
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
                  {perms.canViewCostPrice && (
                    <>
                      {' · '}Est. reorder batch{' '}
                      <span className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                        {formatCurrency(alertSummary.estimatedRestockCost)}
                      </span>
                    </>
                  )}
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
        <div className="relative w-full lg:max-w-xs">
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
            placeholder="Search brand, code, English, or Urdu... (/)"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="inv-brand-filter">
            Filter by brand
          </label>
          <select
            id="inv-brand-filter"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-800 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-blue-500"
          >
            <option value="All">All Brands</option>
            {availableBrands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="inv-category-filter">
            Filter by category
          </label>
          <select
            id="inv-category-filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'All' | ProductCategory)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-800 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-blue-500"
          >
            <option value="All">All Categories</option>
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          {accessMode === 'owner' && creatorOptions.length > 0 && (
            <select
              aria-label="Filter products by staff user"
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-800 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-blue-500"
            >
              <option value="all">All Staff / Users</option>
              {creatorOptions.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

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
          {perms.canDeleteRecords && filtered.length > 0 && (
            <div
              className="inline-flex items-center rounded-md border border-slate-300 bg-white text-xs dark:border-slate-700 dark:bg-slate-900"
              role="group"
              aria-label="Bulk track quantity for filtered products"
            >
              <span className="border-r border-slate-200 px-2.5 py-2 font-medium text-slate-500 dark:border-slate-700 dark:text-slate-400 whitespace-nowrap">
                Track Filtered ({filtered.length}):
              </span>
              <button
                type="button"
                data-testid="bulk-track-filtered-on"
                onClick={() => onBulkSetTrackQuantity(filtered, true)}
                className="px-2.5 py-2 font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40 whitespace-nowrap"
              >
                On
              </button>
              <button
                type="button"
                data-testid="bulk-track-filtered-off"
                onClick={() => onBulkSetTrackQuantity(filtered, false)}
                className="border-l border-slate-200 px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Off
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bulk Selection Bar (Create Invoice available to all roles; Track/Delete Admin-only) */}
      {selectedProducts.length > 0 && (
        <div
          role="region"
          aria-label="Bulk product actions"
          data-testid="inventory-bulk-bar"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/75 px-4 py-3 dark:border-blue-900/70 dark:bg-blue-950/35"
        >
          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
            <span className="font-mono font-semibold tabular-nums">{selectedProducts.length}</span>{' '}
            {selectedProducts.length === 1 ? 'product' : 'products'} selected
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onCreateInvoiceFromSelected && (
              <button
                type="button"
                data-testid="inventory-create-invoice-selected"
                onClick={() => {
                  onCreateInvoiceFromSelected(selectedProducts);
                  setSelectedIds(new Set());
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 whitespace-nowrap"
              >
                <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                Create Invoice ({selectedProducts.length} selected)
              </button>
            )}
            {perms.canDeleteRecords && (
              <>
                <button
                  type="button"
                  data-testid="bulk-track-selected-on"
                  onClick={() => onBulkSetTrackQuantity(selectedProducts, true)}
                  className="rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/50 whitespace-nowrap"
                >
                  Track Qty: On
                </button>
                <button
                  type="button"
                  data-testid="bulk-track-selected-off"
                  onClick={() => onBulkSetTrackQuantity(selectedProducts, false)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Track Qty: Off
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Clear Selection
            </button>
            {perms.canDeleteRecords && (
              <button
                type="button"
                onClick={() => onDeleteSelectedProducts(selectedProducts)}
                className="inline-flex items-center gap-1.5 rounded-md bg-red-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-500 whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete Selected ({selectedProducts.length})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Product Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {products.length === 0
                ? 'No products in your catalog yet. Add a product or import an Excel/CSV file.'
                : 'No products match your current filter.'}
            </p>
            {(search || brandFilter !== 'All' || categoryFilter !== 'All' || stockFilter !== 'all' || staffFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setBrandFilter('All');
                  setCategoryFilter('All');
                  setStockFilter('all');
                  setStaffFilter('all');
                }}
                className="mt-3 text-sm font-medium text-blue-700 hover:underline dark:text-blue-400"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <table className="w-full min-w-[840px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <th className="w-10 px-4 py-3">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    aria-label="Select all visible products"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
                  />
                </th>
                <th className="px-4 py-3 font-medium">Product Code</th>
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
                const displayCode = product.code || product.sku;
                const isSelected = validSelectedIds.has(product.id);
                return (
                  <tr
                    key={product.id}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-red-50/40 hover:bg-red-50/70 dark:bg-red-950/20 dark:hover:bg-red-950/35'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <td className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${sanitizeProductName(product.name)}`}
                        checked={isSelected}
                        onChange={() => toggleSelectOne(product.id)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
                      />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-block rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {displayCode || '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-start gap-2.5">
                        {product.thumbnailDataUrl && (
                          <img
                            src={product.thumbnailDataUrl}
                            alt={product.name}
                            className="h-9 w-9 shrink-0 rounded-md border border-slate-200 bg-white object-cover dark:border-slate-700"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              dir={containsUrdu(product.name) ? 'rtl' : 'ltr'}
                              className={`font-medium text-slate-900 dark:text-slate-100 ${
                                containsUrdu(product.name) ? 'font-urdu' : ''
                              }`}
                            >
                              {sanitizeProductName(product.name)}
                            </span>
                            {product.brand && (
                              <span className="inline-block shrink-0 rounded border border-blue-200 bg-blue-50/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-blue-800 dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-blue-300">
                                {product.brand}
                              </span>
                            )}
                          </div>
                          {product.urduName && (
                            <div>
                              <UrduText
                                text={product.urduName}
                                className="text-xs text-slate-600 dark:text-slate-400"
                              />
                            </div>
                          )}
                          {product.createdByName && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                              <span>by {product.createdByName}</span>
                              {product.createdByRole && <RolePill role={product.createdByRole} />}
                              <ApprovalBadge
                                status={product.approvalStatus}
                                rejectionReason={product.rejectionReason}
                                compact
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                      <div>{product.category}</div>
                      {product.packing && (
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {product.packing}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                      {product.stockQty}{' '}
                      <span className="font-sans text-xs font-normal text-slate-500 dark:text-slate-400">
                        {product.unit}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      {isQuantityTracked(product) ? product.lowStockThreshold : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                      {editingRateId === product.id && perms.canBulkUpdatePrices && onQuickUpdateProductRate ? (
                        <input
                          type="number"
                          min="0"
                          step="any"
                          autoFocus
                          aria-label={`Edit unit price for ${sanitizeProductName(product.name)}`}
                          value={editingRateValue}
                          onChange={(e) => setEditingRateValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              onQuickUpdateProductRate(product, Math.max(0, Number(editingRateValue) || 0));
                              setEditingRateId(null);
                            } else if (e.key === 'Escape') {
                              setEditingRateId(null);
                            }
                          }}
                          onBlur={() => {
                            onQuickUpdateProductRate(product, Math.max(0, Number(editingRateValue) || 0));
                            setEditingRateId(null);
                          }}
                          className="w-24 rounded border border-blue-500 bg-white px-2 py-0.5 text-right font-mono text-xs text-slate-900 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                        />
                      ) : perms.canBulkUpdatePrices && onQuickUpdateProductRate ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRateId(product.id);
                            setEditingRateValue(String(product.rate));
                          }}
                          title="Click to edit Unit Price inline (Enter to save)"
                          className={`rounded px-1.5 py-0.5 text-right transition-colors hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-blue-950/50 dark:hover:text-blue-300 ${
                            product.rate <= 0
                              ? 'border border-dashed border-amber-400 bg-amber-50/70 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                              : ''
                          }`}
                        >
                          {formatCurrency(product.rate)}
                        </button>
                      ) : (
                        <div>{formatCurrency(product.rate)}</div>
                      )}
                      {perms.canViewCostPrice && (
                        <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          Cost {formatCurrency(product.costPrice)}
                        </div>
                      )}
                      {((product.defaultSaleDiscount ?? 0) > 0 || (product.kgPerPcs ?? 0) > 0) && (
                        <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          {(product.defaultSaleDiscount ?? 0) > 0 && `Dis ${product.defaultSaleDiscount}%`}
                          {(product.defaultSaleDiscount ?? 0) > 0 && (product.kgPerPcs ?? 0) > 0 && ' · '}
                          {(product.kgPerPcs ?? 0) > 0 && `${product.kgPerPcs} kg/${product.unit}`}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {!isQuantityTracked(product) ? (
                        <span className="text-slate-500 dark:text-slate-400">Not tracked</span>
                      ) : status === 'out' ? (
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
                        {perms.canBulkUpdatePrices && (
                          <button
                            type="button"
                            onClick={() => onEditProduct(product)}
                            aria-label={`Edit ${product.name}`}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                        {perms.canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => onDeleteProduct(product)}
                            aria-label={`Delete ${product.name}`}
                            className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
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
