import type { Invoice, Product, ProductCategory } from '../types/models';
import { roundMoney } from './calculations';

export type BulkPriceMode = 'percent_inc' | 'percent_dec' | 'fixed_inc' | 'fixed_dec';
export type BulkPriceRounding = 'none' | 'nearest_1' | 'nearest_5';

export interface BulkPricePreviewRow {
  product: Product;
  oldRate: number;
  newRate: number;
  diff: number;
}

export function computeAdjustedRate(
  currentRate: number,
  mode: BulkPriceMode,
  amount: number,
  rounding: BulkPriceRounding = 'none',
): number {
  const safeRate = Math.max(0, Number.isFinite(currentRate) ? currentRate : 0);
  const safeAmount = Math.max(0, Number.isFinite(amount) ? amount : 0);

  let raw = safeRate;
  if (mode === 'percent_inc') {
    raw = safeRate * (1 + safeAmount / 100);
  } else if (mode === 'percent_dec') {
    raw = safeRate * (1 - Math.min(100, safeAmount) / 100);
  } else if (mode === 'fixed_inc') {
    raw = safeRate + safeAmount;
  } else if (mode === 'fixed_dec') {
    raw = safeRate - safeAmount;
  }

  raw = Math.max(0, raw);

  if (rounding === 'nearest_1') {
    return Math.round(raw);
  }
  if (rounding === 'nearest_5') {
    return Math.round(raw / 5) * 5;
  }
  return roundMoney(raw);
}

export function matchesBulkPriceScope(
  product: Product,
  category: 'All' | ProductCategory,
  brand: 'All' | string = 'All',
): boolean {
  if (category !== 'All' && product.category !== category) return false;
  if (brand !== 'All') {
    const productBrand = (product.brand ?? '').trim().toLowerCase();
    const targetBrand = brand.trim().toLowerCase();
    if (targetBrand === '__unbranded__') {
      if (productBrand !== '') return false;
    } else if (productBrand !== targetBrand) {
      return false;
    }
  }
  return true;
}

export function previewBulkPriceUpdate(
  products: Product[],
  category: 'All' | ProductCategory,
  mode: BulkPriceMode,
  amount: number,
  rounding: BulkPriceRounding = 'none',
  brand: 'All' | string = 'All',
): BulkPricePreviewRow[] {
  return products
    .filter((p) => matchesBulkPriceScope(p, category, brand))
    .map((product) => {
      const newRate = computeAdjustedRate(product.rate, mode, amount, rounding);
      return {
        product,
        oldRate: product.rate,
        newRate,
        diff: roundMoney(newRate - product.rate),
      };
    });
}

export interface CustomerLastRateInfo {
  rate: number;
  discountPercent: number;
  invoiceNo: string;
  date: string;
}

/**
 * Finds the most recent selling rate (and discount %) billed to a specific customer for each productId.
 * Sorted newest-first by invoice date, then createdAt timestamp.
 */
export function getCustomerLastRates(
  customerId: string,
  invoices: Invoice[],
  excludeInvoiceId?: string,
): Record<string, CustomerLastRateInfo> {
  if (!customerId) return {};

  const customerInvoices = invoices
    .filter((inv) => inv.customerId === customerId && inv.id !== excludeInvoiceId)
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });

  const result: Record<string, CustomerLastRateInfo> = {};
  for (const inv of customerInvoices) {
    for (const item of inv.items) {
      if (!item.productId) continue;
      if (result[item.productId]) continue;
      result[item.productId] = {
        rate: item.rate,
        discountPercent: Number.isFinite(item.discountPercent) ? item.discountPercent : 0,
        invoiceNo: inv.invoiceNo,
        date: inv.date,
      };
    }
  }
  return result;
}
