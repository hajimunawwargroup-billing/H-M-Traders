import type { LineItem, Product } from '../types/models';
import { calculateDiscountAmount } from './calculations';
import type { CustomerLastRateInfo } from './pricing';

/**
 * Returns true if quantity tracking & low-stock alerts are enabled for a product.
 * Defaults to true when omitted (100% backward-compatible with existing products).
 */
export function isQuantityTracked(product: Pick<Product, 'trackQuantity'>): boolean {
  return product.trackQuantity !== false;
}

export function clampDiscountPercent(val: number | undefined | null): number {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(Math.min(100, n) * 100) / 100;
}

export function sanitizeKgPerPcs(val: number | undefined | null): number {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 1000) / 1000;
}

/**
 * Strips stray leading/trailing quotation marks imported from CSV/Excel cells
 * (e.g. `"SONEX FIT P/lug Elbow +` -> `SONEX FIT P/lug Elbow +`) while preserving
 * legitimate inch symbols like `4"` or `1/2"` when preceded by a digit or fraction.
 */
export function sanitizeProductName(raw: string): string {
  let s = String(raw ?? '').trim();
  // Remove leading stray quote characters
  s = s.replace(/^["'“”‘’]+/, '').trim();
  // Remove trailing stray quotes ONLY when NOT immediately preceded by a digit/fraction inch mark
  while (/["'“”‘’]$/.test(s)) {
    const beforeLast = s.length >= 2 ? s[s.length - 2] : '';
    const lastChar = s[s.length - 1];
    if (lastChar === '"' && /[\d½¼¾⅛⅜⅝⅞]/.test(beforeLast)) {
      break;
    }
    s = s.slice(0, -1).trim();
  }
  return s;
}

export interface ResolvedSalePricing {
  rate: number;
  discountPercent: number;
  discount: number;
  source: 'customer_history' | 'catalog';
}

/**
 * Resolves selling rate & auto-fill discount percent for a Sales Invoice row.
 * - If the customer has remembered rate history for this product, uses the remembered
 *   rate & remembered discountPercent (avoiding unintended double discounting).
 * - Otherwise uses catalog rate & product.defaultSaleDiscount.
 */
export function resolveSaleLineDefaults(
  product: Pick<Product, 'rate' | 'defaultSaleDiscount'>,
  quantity: number,
  customerLastRate?: CustomerLastRateInfo,
): ResolvedSalePricing {
  if (customerLastRate) {
    const discountPercent = clampDiscountPercent(customerLastRate.discountPercent ?? 0);
    return {
      rate: customerLastRate.rate,
      discountPercent,
      discount: calculateDiscountAmount(quantity, customerLastRate.rate, discountPercent),
      source: 'customer_history',
    };
  }

  const discountPercent = clampDiscountPercent(product.defaultSaleDiscount);
  return {
    rate: product.rate,
    discountPercent,
    discount: calculateDiscountAmount(quantity, product.rate, discountPercent),
    source: 'catalog',
  };
}

export interface ResolvedPurchasePricing {
  rate: number;
  discountPercent: number;
  discount: number;
}

/**
 * Resolves purchase rate & auto-fill default purchase discount percent for a Purchase Bill row.
 */
export function resolvePurchaseLineDefaults(
  product: Pick<Product, 'costPrice' | 'rate' | 'defaultPurchaseDiscount'>,
  quantity: number,
): ResolvedPurchasePricing {
  const rate = product.costPrice > 0 ? product.costPrice : product.rate;
  const discountPercent = clampDiscountPercent(product.defaultPurchaseDiscount);
  return {
    rate,
    discountPercent,
    discount: calculateDiscountAmount(quantity, rate, discountPercent),
  };
}

export interface ShipmentWeightSummary {
  totalWeightKg: number;
  hasWeight: boolean;
  weightedLineCount: number;
}

/**
 * Calculates total estimated shipment weight (in KGs) for a Delivery Challan / Gate Pass.
 * Uses each line item's saved `kgPerPcs` when present, falling back to live product catalog weight.
 */
export function calculateShipmentWeight(
  items: Pick<LineItem, 'productId' | 'quantity' | 'kgPerPcs'>[],
  products: Pick<Product, 'id' | 'kgPerPcs'>[] = [],
): ShipmentWeightSummary {
  const productWeightById = new Map<string, number>();
  for (const p of products) {
    const w = sanitizeKgPerPcs(p.kgPerPcs);
    if (w > 0) productWeightById.set(p.id, w);
  }

  let total = 0;
  let weightedLineCount = 0;

  for (const item of items) {
    const qty = Math.max(0, Number.isFinite(item.quantity) ? item.quantity : 0);
    if (qty <= 0) continue;
    const itemWeight = sanitizeKgPerPcs(item.kgPerPcs);
    const unitWeight =
      itemWeight > 0 ? itemWeight : productWeightById.get(item.productId) ?? 0;
    if (unitWeight > 0) {
      total += qty * unitWeight;
      weightedLineCount += 1;
    }
  }

  const totalWeightKg = Math.round(total * 100) / 100;
  return {
    totalWeightKg,
    hasWeight: totalWeightKg > 0,
    weightedLineCount,
  };
}

export function formatWeightKg(weightKg: number): string {
  const safe = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 0;
  return `${safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} kg`;
}

/**
 * Resolves the preferred supplier ID to pre-select when clicking "Restock"
 * on one or more products.
 */
export function resolvePreferredSupplierIdForRestock(
  products: Pick<Product, 'preferredSupplierId'>[],
  validSupplierIds?: Set<string>,
): string | null {
  for (const p of products) {
    const id = (p.preferredSupplierId ?? '').trim();
    if (!id) continue;
    if (!validSupplierIds || validSupplierIds.has(id)) {
      return id;
    }
  }
  return null;
}
