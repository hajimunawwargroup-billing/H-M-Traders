import type { Party, Product } from '../types/models';
import { createId, roundMoney } from './calculations';
import { resolveSaleLineDefaults, sanitizeKgPerPcs } from './wholesaleProduct';

export interface ManualBillScanItem {
  name: string;
  qty: number;
  unitPrice: number;
  total: number;
}

export interface ManualBillScanResult {
  customerName: string;
  customerPhone: string;
  city: string;
  invoiceDate: string;
  items: ManualBillScanItem[];
  grandTotal: number;
  notes: string;
}

export interface MatchedScanInvoiceRow {
  id: string;
  productId: string;
  productName: string;
  urduName: string;
  unit: string;
  quantity: number;
  rate: number;
  taxPercent: number;
  discountPercent: number;
  discount: number;
  kgPerPcs: number;
  matched: boolean;
}

export interface ManualBillDraftPrefill {
  customerId: string;
  customerName: string;
  customerPhone: string;
  city: string;
  saveAsNewCustomer: boolean;
  date: string;
  notes: string;
  rows: MatchedScanInvoiceRow[];
  matchedCount: number;
  totalScannedItems: number;
}

function normalizeIsoDate(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }
  return '';
}

/**
 * Safely parses and sanitizes a raw JSON response from `/api/scan-bill`.
 */
export function parseManualBillScanResult(raw: unknown): ManualBillScanResult {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: ManualBillScanItem[] = rawItems
    .map((entry) => {
      const rec = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
      const name = String(rec.name ?? '').trim().slice(0, 160);
      const qtyNum = Number(rec.qty);
      const qty = Number.isFinite(qtyNum) && qtyNum > 0 ? Math.round(qtyNum * 1000) / 1000 : 1;
      const unitNum = Number(rec.unitPrice);
      const totalNum = Number(rec.total);
      const safeUnit = Number.isFinite(unitNum) && unitNum >= 0 ? roundMoney(unitNum) : 0;
      const safeTotal = Number.isFinite(totalNum) && totalNum >= 0 ? roundMoney(totalNum) : 0;
      const unitPrice = safeUnit > 0 ? safeUnit : safeTotal > 0 ? roundMoney(safeTotal / qty) : 0;
      const total = safeTotal > 0 ? safeTotal : roundMoney(qty * unitPrice);
      return { name, qty, unitPrice, total };
    })
    .filter((item) => item.name.length > 0);

  const computedTotal = roundMoney(items.reduce((sum, item) => sum + item.total, 0));
  const rawGrand = Number(obj.grandTotal);
  const grandTotal =
    Number.isFinite(rawGrand) && rawGrand > 0 ? roundMoney(rawGrand) : computedTotal;

  return {
    customerName: String(obj.customerName ?? '').trim().slice(0, 160),
    customerPhone: String(obj.customerPhone ?? '').trim().slice(0, 40),
    city: String(obj.city ?? '').trim().slice(0, 80),
    invoiceDate: normalizeIsoDate(String(obj.invoiceDate ?? '')),
    items,
    grandTotal,
    notes: String(obj.notes ?? '').trim().slice(0, 300),
  };
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF\s"/.-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function scoreProductMatch(query: string, product: Product): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;

  const name = product.name.toLowerCase();
  const code = (product.code || product.sku || '').toLowerCase();
  const urdu = (product.urduName || '').toLowerCase();

  if (code && (code === q || q.includes(code))) return 100;
  if (name === q || (urdu && urdu === q)) return 95;
  if (name.includes(q) || q.includes(name)) return 80;

  const qTokens = tokenize(q);
  const pTokens = new Set(tokenize(`${product.name} ${product.brand ?? ''} ${product.urduName ?? ''} ${code}`));
  if (qTokens.length === 0 || pTokens.size === 0) return 0;

  let hits = 0;
  for (const token of qTokens) {
    if (pTokens.has(token)) {
      hits += 1;
    } else {
      for (const pt of pTokens) {
        if (pt.length >= 3 && token.length >= 3 && (pt.includes(token) || token.includes(pt))) {
          hits += 0.65;
          break;
        }
      }
    }
  }
  return Math.round((hits / qTokens.length) * 75);
}

function findBestProductMatch(rawName: string, products: Product[]): Product | null {
  let best: Product | null = null;
  let bestScore = 0;
  for (const product of products) {
    const score = scoreProductMatch(rawName, product);
    if (score > bestScore) {
      bestScore = score;
      best = product;
    }
  }
  return bestScore >= 42 ? best : null;
}

function findBestCustomerMatch(
  customerName: string,
  customerPhone: string,
  customers: Party[],
): Party | null {
  const cleanPhone = customerPhone.replace(/\D/g, '');
  if (cleanPhone.length >= 7) {
    const byPhone = customers.find(
      (c) => c.phone.replace(/\D/g, '').endsWith(cleanPhone.slice(-7)),
    );
    if (byPhone) return byPhone;
  }

  const q = customerName.trim().toLowerCase();
  if (!q) return null;

  const exact = customers.find(
    (c) => c.name.trim().toLowerCase() === q || c.urduName.trim().toLowerCase() === q,
  );
  if (exact) return exact;

  const partial = customers.find(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      (c.name.length >= 4 && q.includes(c.name.toLowerCase())),
  );
  return partial ?? null;
}

/**
 * Converts a parsed manual bill scan into an InvoiceBuilder draft prefill,
 * fuzzy-matching existing products and customers.
 */
export function matchScannedBillToDraft(
  scan: ManualBillScanResult,
  products: Product[],
  customers: Party[],
): ManualBillDraftPrefill {
  const matchedCustomer = findBestCustomerMatch(scan.customerName, scan.customerPhone, customers);
  let matchedCount = 0;

  const rows: MatchedScanInvoiceRow[] = scan.items.map((item) => {
    const product = findBestProductMatch(item.name, products);
    if (product) {
      matchedCount += 1;
      const defaults = resolveSaleLineDefaults(product, item.qty);
      const rate = item.unitPrice > 0 ? item.unitPrice : defaults.rate;
      return {
        id: createId('scan_row'),
        productId: product.id,
        productName: product.name,
        urduName: product.urduName,
        unit: product.unit || 'Pcs',
        quantity: item.qty,
        rate,
        taxPercent: 0,
        discountPercent: defaults.discountPercent,
        discount: defaults.discount,
        kgPerPcs: sanitizeKgPerPcs(product.kgPerPcs),
        matched: true,
      };
    }

    return {
      id: createId('scan_row'),
      productId: '',
      productName: item.name,
      urduName: '',
      unit: 'Pcs',
      quantity: item.qty,
      rate: item.unitPrice,
      taxPercent: 0,
      discountPercent: 0,
      discount: 0,
      kgPerPcs: 0,
      matched: false,
    };
  });

  return {
    customerId: matchedCustomer?.id ?? '',
    customerName: matchedCustomer?.name ?? scan.customerName,
    customerPhone: matchedCustomer?.phone ?? scan.customerPhone,
    city: matchedCustomer?.city || scan.city,
    saveAsNewCustomer: !matchedCustomer && Boolean(scan.customerName.trim()),
    date: scan.invoiceDate,
    notes: scan.notes,
    rows,
    matchedCount,
    totalScannedItems: scan.items.length,
  };
}
