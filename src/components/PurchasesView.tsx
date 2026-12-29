import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, PackagePlus, Plus, ScanLine, Trash2 } from 'lucide-react';
import type { AppAccessMode, Party, Product, Purchase } from '../types/models';
import type { CreatePurchaseInput, LineItemDraft } from '../store/stateActions';
import { extractDistinctCreators, getRolePermissions } from '../utils/accessControl';
import {
  calculateDiscountAmount,
  calculateDocumentTotals,
  calculateLineAmount,
  createId,
  formatCurrency,
  formatDisplayDate,
  getNextNumber,
  getTodayIso,
} from '../utils/calculations';
import { ProductCombobox } from './ProductCombobox';
import { UrduText } from './UrduText';
import { getRecommendedRestockQty } from '../utils/lowStockAlerts';
import { resolvePurchaseLineDefaults, sanitizeKgPerPcs } from '../utils/wholesaleProduct';
import { ApprovalBadge, RolePill } from './ApprovalBadge';

interface PurchasesViewProps {
  showForm: boolean;
  formSessionKey?: number;
  initialSupplierId?: string | null;
  accessMode?: AppAccessMode;
  userRole?: import('../types/models').UserRole;
  prefillProducts: Product[];
  purchases: Purchase[];
  suppliers: Party[];
  products: Product[];
  onToggleForm: (open: boolean) => void;
  onScanBillPhoto?: () => void;
  onCreatePurchase: (input: CreatePurchaseInput) => void;
  onDeletePurchase: (purchase: Purchase) => void;
}

function createPurchaseRow(
  product?: Product | null,
  includeCost = true,
): LineItemDraft & { id: string } {
  const quantity = product ? getRecommendedRestockQty(product) : 1;
  const pricing =
    product && includeCost
      ? resolvePurchaseLineDefaults(product, quantity)
      : { rate: 0, discountPercent: 0, discount: 0 };
  return {
    id: createId('prow'),
    productId: product?.id ?? '',
    productName: product?.name ?? '',
    urduName: product?.urduName ?? '',
    unit: product?.unit ?? 'Pcs',
    quantity,
    rate: includeCost ? pricing.rate : 0,
    taxPercent: 0,
    discountPercent: includeCost ? pricing.discountPercent : 0,
    discount: includeCost ? pricing.discount : 0,
    kgPerPcs: sanitizeKgPerPcs(product?.kgPerPcs),
  };
}

function buildInitialRows(
  prefillProducts: Product[],
  includeCost = true,
): (LineItemDraft & { id: string })[] {
  if (prefillProducts.length === 0) return [createPurchaseRow(null, includeCost)];
  return prefillProducts.map((product) => createPurchaseRow(product, includeCost));
}

export function PurchasesView({
  showForm,
  formSessionKey = 0,
  initialSupplierId = null,
  accessMode = 'owner',
  userRole,
  prefillProducts,
  purchases,
  suppliers,
  products,
  onToggleForm,
  onScanBillPhoto,
  onCreatePurchase,
  onDeletePurchase,
}: PurchasesViewProps) {
  const perms = getRolePermissions(accessMode, undefined, userRole);
  const nextBillNo = getNextNumber('PUR-', purchases.map((p) => p.billNo), 2001);
  const [billNo, setBillNo] = useState(nextBillNo);
  const [supplierId, setSupplierId] = useState(
    () =>
      (initialSupplierId && suppliers.some((s) => s.id === initialSupplierId)
        ? initialSupplierId
        : suppliers[0]?.id) ?? '',
  );
  const [supplierRefNo, setSupplierRefNo] = useState('');
  const [date, setDate] = useState(getTodayIso());
  const [rows, setRows] = useState<(LineItemDraft & { id: string })[]>(() =>
    buildInitialRows(prefillProducts, perms.canViewCostPrice),
  );
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [staffFilter, setStaffFilter] = useState('all');

  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const latestNextBillNoRef = useRef(nextBillNo);
  const latestSuppliersRef = useRef(suppliers);
  latestNextBillNoRef.current = nextBillNo;
  latestSuppliersRef.current = suppliers;

  useEffect(() => {
    if (!showForm) return;
    const currentSuppliers = latestSuppliersRef.current;
    const resolvedSupplierId =
      initialSupplierId && currentSuppliers.some((s) => s.id === initialSupplierId)
        ? initialSupplierId
        : currentSuppliers[0]?.id ?? '';
    setBillNo(latestNextBillNoRef.current);
    setSupplierId(resolvedSupplierId);
    setSupplierRefNo('');
    setDate(getTodayIso());
    setRows(buildInitialRows(prefillProducts, perms.canViewCostPrice));
    setNotes('');
    setError('');
  }, [showForm, formSessionKey, initialSupplierId, prefillProducts, perms.canViewCostPrice]);

  const creatorOptions = useMemo(() => extractDistinctCreators(purchases), [purchases]);
  const filteredPurchases = useMemo(() => {
    if (accessMode !== 'owner' || staffFilter === 'all') return purchases;
    return purchases.filter((p) => p.createdBy === staffFilter);
  }, [purchases, accessMode, staffFilter]);

  const totals = useMemo(() => calculateDocumentTotals(rows), [rows]);

  const updateRow = (rowId: string, patch: Partial<LineItemDraft>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const next = { ...r, ...patch };
        const pct = next.discountPercent ?? 0;
        if ('discountPercent' in patch || 'quantity' in patch || 'rate' in patch) {
          next.discount = calculateDiscountAmount(next.quantity, next.rate, pct);
        }
        return next;
      }),
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) {
      setError('Please select a supplier.');
      return;
    }
    const enteredRows = rows.filter((r) => r.productName.trim() !== '');
    if (enteredRows.length === 0) {
      setError('Add at least one item with a product name and quantity greater than 0.');
      return;
    }
    for (const row of enteredRows) {
      if (!Number.isFinite(row.quantity) || row.quantity <= 0) {
        setError(`Quantity for "${row.productName}" must be greater than 0 (zero/negative not allowed).`);
        return;
      }
      if (!Number.isFinite(row.rate) || row.rate < 0) {
        setError(`Purchase rate for "${row.productName}" cannot be negative.`);
        return;
      }
    }
    setError('');
    onCreatePurchase({
      billNo,
      supplierId,
      supplierRefNo,
      date,
      items: enteredRows.map((r) =>
        perms.canViewCostPrice
          ? r
          : { ...r, rate: 0, discountPercent: 0, discount: 0 },
      ),
      notes,
    });
  };

  if (showForm) {
    return (
      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onToggleForm(false)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back
            </button>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Add Purchase (Stock In)
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Stock quantities are added to inventory automatically on save.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onScanBillPhoto && (
              <button
                type="button"
                onClick={onScanBillPhoto}
                data-testid="purchases-scan-bill-btn"
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-blue-300 bg-blue-50/75 px-3.5 py-2.5 text-sm font-medium text-blue-800 hover:bg-blue-100/75 whitespace-nowrap dark:border-blue-800/80 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950"
              >
                <ScanLine className="h-4 w-4" aria-hidden="true" />
                Scan Bill Photo
              </button>
            )}
            <button
              type="submit"
              className="inline-flex items-center justify-center rounded-md bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              Save Purchase Bill
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <section className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:p-6 md:grid-cols-12 dark:border-slate-800 dark:bg-slate-900">
          <div className="md:col-span-5">
            <label
              htmlFor="pur-supplier"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Supplier
            </label>
            <select
              id="pur-supplier"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            >
              <option value="">Select supplier...</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {initialSupplierId && supplierId === initialSupplierId && prefillProducts.length > 0 && (
              <p
                data-testid="preferred-supplier-hint"
                className="mt-1 text-[11px] font-medium text-blue-700 dark:text-blue-400"
              >
                Preferred supplier pre-selected for restock
              </p>
            )}
          </div>
          <div className="md:col-span-2">
            <label
              htmlFor="pur-bill-no"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Bill No.
            </label>
            <input
              id="pur-bill-no"
              type="text"
              value={billNo}
              onChange={(e) => setBillNo(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>
          <div className="md:col-span-3">
            <label
              htmlFor="pur-ref-no"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Supplier Bill / Ref No.
            </label>
            <input
              id="pur-ref-no"
              type="text"
              value={supplierRefNo}
              onChange={(e) => setSupplierRefNo(e.target.value)}
              placeholder="e.g. ASI-9102"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>
          <div className="md:col-span-2">
            <label
              htmlFor="pur-date"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Date
            </label>
            <input
              id="pur-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto lg:overflow-visible">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <th className="w-12 px-3 py-3 font-medium">Sr.</th>
                  <th className="px-3 py-3 font-medium">Product Name</th>
                  <th className="w-28 px-3 py-3 text-right font-medium">Qty Received</th>
                  {perms.canViewCostPrice && (
                    <>
                      <th className="w-32 px-3 py-3 text-right font-medium">Purchase Rate</th>
                      <th className="w-24 px-3 py-3 text-right font-medium">Dis %</th>
                      <th className="w-32 px-3 py-3 text-right font-medium">Amount</th>
                    </>
                  )}
                  <th className="w-12 px-2 py-3 text-center font-medium">
                    <span className="sr-only">Remove row</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((row, idx) => {
                  const calc = calculateLineAmount(row.quantity, row.rate, 0, row.discount);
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
                          ariaLabel={`Purchase product for row ${idx + 1}`}
                          onSelect={(product) => {
                            setRows((prev) =>
                              prev.map((r) => {
                                if (r.id !== row.id) return r;
                                const resolved = perms.canViewCostPrice
                                  ? resolvePurchaseLineDefaults(product, r.quantity)
                                  : { rate: 0, discountPercent: 0, discount: 0 };
                                return {
                                  ...r,
                                  productId: product.id,
                                  productName: product.name,
                                  urduName: product.urduName,
                                  unit: product.unit || 'Pcs',
                                  rate: resolved.rate,
                                  discountPercent: resolved.discountPercent,
                                  discount: resolved.discount,
                                  kgPerPcs: sanitizeKgPerPcs(product.kgPerPcs),
                                };
                              }),
                            );
                            requestAnimationFrame(() => {
                              qtyRefs.current[row.id]?.focus();
                              qtyRefs.current[row.id]?.select();
                            });
                          }}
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
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          ref={(el) => {
                            qtyRefs.current[row.id] = el;
                          }}
                          type="number"
                          min="0"
                          step="any"
                          aria-label={`Purchase quantity for row ${idx + 1}`}
                          value={row.quantity}
                          onChange={(e) =>
                            updateRow(row.id, { quantity: Number(e.target.value) || 0 })
                          }
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                        />
                        <div className="mt-1 text-right text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {row.unit || 'Pcs'}
                        </div>
                      </td>
                      {perms.canViewCostPrice && (
                        <>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              aria-label={`Purchase rate for row ${idx + 1}`}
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
                              aria-label={`Purchase discount percent for row ${idx + 1}`}
                              value={row.discountPercent ?? 0}
                              onChange={(e) =>
                                updateRow(row.id, { discountPercent: Number(e.target.value) || 0 })
                              }
                              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                            />
                            {calc.discount > 0 && (
                              <div className="mt-1 text-right font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                                -{formatCurrency(calc.discount, false)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums dark:text-slate-100">
                            {formatCurrency(calc.amount, false)}
                          </td>
                        </>
                      )}
                      <td className="px-2 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setRows((prev) =>
                              prev.length <= 1
                                ? [createPurchaseRow(null, perms.canViewCostPrice)]
                                : prev.filter((r) => r.id !== row.id),
                            )
                          }
                          aria-label={`Remove purchase row ${idx + 1}`}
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
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 px-4 py-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() =>
                setRows((prev) => [...prev, createPurchaseRow(null, perms.canViewCostPrice)])
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Line Item
            </button>
            {perms.canViewCostPrice && (
              <div className="text-right">
                {totals.totalDiscount > 0 && (
                  <div className="mb-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Sub Total {formatCurrency(totals.subTotal)} · Discount{' '}
                    <span className="font-mono text-emerald-700 dark:text-emerald-400">
                      -{formatCurrency(totals.totalDiscount)}
                    </span>
                  </div>
                )}
                <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Total Bill:{' '}
                  <span className="font-mono tabular-nums">{formatCurrency(totals.total)}</span>
                </div>
              </div>
            )}
          </div>
        </section>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <label
            htmlFor="pur-notes"
            className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Remarks (Optional)
          </label>
          <input
            id="pur-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Received at godown #1"
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
          />
        </div>
      </form>
    );
  }

  const totalPurchased = filteredPurchases.reduce((sum, p) => sum + p.total, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Purchases (Stock In)
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {filteredPurchases.length} {filteredPurchases.length === 1 ? 'bill' : 'bills'} recorded
            {perms.canViewCostPrice && (
              <>
                {' · '}Total{' '}
                <span className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
                  {formatCurrency(totalPurchased)}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {accessMode === 'owner' && creatorOptions.length > 0 && (
            <select
              aria-label="Filter purchases by staff user"
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-blue-500"
            >
              <option value="all">All Staff / Users</option>
              {creatorOptions.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {perms.canCreatePurchase && onScanBillPhoto && (
            <button
              type="button"
              onClick={onScanBillPhoto}
              data-testid="purchases-scan-bill-btn"
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-blue-300 bg-blue-50/75 px-3.5 py-2.5 text-sm font-medium text-blue-800 hover:bg-blue-100/75 whitespace-nowrap dark:border-blue-800/80 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              Scan Bill Photo
            </button>
          )}
          {perms.canCreatePurchase && (
            <button
              type="button"
              onClick={() => onToggleForm(true)}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <PackagePlus className="h-4 w-4" aria-hidden="true" />
              Add Purchase (Stock In)
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filteredPurchases.length === 0 ? (
          <div className="px-6 py-14 text-center text-sm text-slate-600 dark:text-slate-400">
            No purchase bills recorded yet.
          </div>
        ) : (
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <th className="px-4 py-3 font-medium">Bill No.</th>
                <th className="px-4 py-3 font-medium">Supplier</th>
                <th className="px-4 py-3 font-medium">Supplier Ref</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 text-right font-medium">Items</th>
                {perms.canViewCostPrice && (
                  <th className="px-4 py-3 text-right font-medium">Total</th>
                )}
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredPurchases.map((pur) => (
                <tr
                  key={pur.id}
                  className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                >
                  <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 tabular-nums dark:text-slate-100">
                    {pur.billNo}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>{pur.supplierName}</span>
                      <ApprovalBadge
                        status={pur.approvalStatus}
                        rejectionReason={pur.rejectionReason}
                        compact
                      />
                    </div>
                    {pur.createdByName && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        <span>by {pur.createdByName}</span>
                        {pur.createdByRole && <RolePill role={pur.createdByRole} />}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                    {pur.supplierRefNo || '—'}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap dark:text-slate-400">
                    {formatDisplayDate(pur.date)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                    {pur.items.length}
                  </td>
                  {perms.canViewCostPrice && (
                    <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                      {formatCurrency(pur.total)}
                    </td>
                  )}
                  <td className="px-4 py-3 text-right">
                    {perms.canDeleteRecords && (
                      <button
                        type="button"
                        onClick={() => onDeletePurchase(pur)}
                        aria-label={`Delete purchase ${pur.billNo}`}
                        className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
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
  );
}
