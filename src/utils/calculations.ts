import type {
  AppState,
  Invoice,
  LedgerEntry,
  LineItem,
  Party,
  Payment,
  Product,
  Purchase,
  SalesReturn,
} from '../types/models';

const URDU_REGEX = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function containsUrdu(text: string | undefined | null): boolean {
  if (!text) return false;
  return URDU_REGEX.test(text);
}

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export interface LineCalcResult {
  gross: number;
  discount: number;
  taxable: number;
  taxAmount: number;
  amount: number;
}

export function calculateLineAmount(
  quantity: number,
  rate: number,
  taxPercent: number,
  discount: number,
): LineCalcResult {
  const safeQty = Math.max(0, Number.isFinite(quantity) ? quantity : 0);
  const safeRate = Math.max(0, Number.isFinite(rate) ? rate : 0);
  const safeTaxPct = Math.max(0, Number.isFinite(taxPercent) ? taxPercent : 0);
  const gross = roundMoney(safeQty * safeRate);
  const safeDiscount = Math.min(gross, Math.max(0, Number.isFinite(discount) ? discount : 0));
  const taxable = roundMoney(gross - safeDiscount);
  const taxAmount = roundMoney((taxable * safeTaxPct) / 100);
  const amount = roundMoney(taxable + taxAmount);

  return {
    gross,
    discount: safeDiscount,
    taxable,
    taxAmount,
    amount,
  };
}

export interface DocumentTotals {
  subTotal: number;
  totalDiscount: number;
  totalTax: number;
  total: number;
}

export function calculateDocumentTotals(
  items: Pick<LineItem, 'quantity' | 'rate' | 'taxPercent' | 'discount'>[],
): DocumentTotals {
  let subTotal = 0;
  let totalDiscount = 0;
  let totalTax = 0;
  let total = 0;

  for (const item of items) {
    const calc = calculateLineAmount(item.quantity, item.rate, item.taxPercent, item.discount);
    subTotal += calc.gross;
    totalDiscount += calc.discount;
    totalTax += calc.taxAmount;
    total += calc.amount;
  }

  return {
    subTotal: roundMoney(subTotal),
    totalDiscount: roundMoney(totalDiscount),
    totalTax: roundMoney(totalTax),
    total: roundMoney(total),
  };
}

export function getTodayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function calculateDueDate(dateIso: string, termsDays: number): string {
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return dateIso;
  }
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  const safeDays = Math.max(0, Math.round(Number.isFinite(termsDays) ? termsDays : 0));
  date.setUTCDate(date.getUTCDate() + safeDays);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDisplayDate(dateIso: string): string {
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return dateIso;
  }
  const [year, month, day] = parts;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(day).padStart(2, '0')} ${months[month - 1] ?? ''} ${year}`;
}

export function formatInvoiceDate(dateIso: string): string {
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return dateIso;
  }
  const [year, month, day] = parts;
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

export function formatFixedAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? roundMoney(amount) : 0;
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function calculateDiscountAmount(
  quantity: number,
  rate: number,
  discountPercent: number,
): number {
  const safeQty = Math.max(0, Number.isFinite(quantity) ? quantity : 0);
  const safeRate = Math.max(0, Number.isFinite(rate) ? rate : 0);
  const safePct = Math.min(100, Math.max(0, Number.isFinite(discountPercent) ? discountPercent : 0));
  return roundMoney((safeQty * safeRate * safePct) / 100);
}

export function formatCurrency(amount: number, showSymbol = true): string {
  const safe = Number.isFinite(amount) ? roundMoney(amount) : 0;
  const isNegative = safe < 0;
  const abs = Math.abs(safe);
  const hasDecimals = Math.abs(abs - Math.round(abs)) > 0.001;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
  const sign = isNegative ? '-' : '';
  return showSymbol ? `${sign}Rs. ${formatted}` : `${sign}${formatted}`;
}

export function getNextNumber(prefix: string, existingNumbers: string[], startAt: number): string {
  let maxNum = startAt - 1;
  const pattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`);
  for (const numStr of existingNumbers) {
    const match = numStr.trim().match(pattern);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `${prefix}${maxNum + 1}`;
}

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function getStockStatus(
  product: Pick<Product, 'stockQty' | 'lowStockThreshold' | 'trackQuantity'>,
): 'out' | 'low' | 'ok' {
  if (product.trackQuantity === false) return 'ok';
  if (product.stockQty <= 0) return 'out';
  if (product.stockQty <= product.lowStockThreshold) return 'low';
  return 'ok';
}

export function computePartyBalance(
  party: Pick<Party, 'id' | 'type' | 'openingBalance'>,
  invoices: Pick<Invoice, 'customerId' | 'total'>[],
  purchases: Pick<Purchase, 'supplierId' | 'total'>[],
  payments: Pick<Payment, 'partyId' | 'amount'>[],
  salesReturns: Pick<SalesReturn, 'customerId' | 'total'>[] = [],
): number {
  const paid = payments
    .filter((p) => p.partyId === party.id)
    .reduce((sum, p) => sum + p.amount, 0);

  if (party.type === 'customer') {
    const billed = invoices
      .filter((inv) => inv.customerId === party.id)
      .reduce((sum, inv) => sum + inv.total, 0);
    const returned = salesReturns
      .filter((sr) => sr.customerId === party.id)
      .reduce((sum, sr) => sum + sr.total, 0);
    return roundMoney(party.openingBalance + billed - returned - paid);
  }

  const bought = purchases
    .filter((pur) => pur.supplierId === party.id)
    .reduce((sum, pur) => sum + pur.total, 0);
  return roundMoney(party.openingBalance + bought - paid);
}

export function buildPartyLedger(
  party: Party,
  invoices: Invoice[],
  purchases: Purchase[],
  payments: Payment[],
  salesReturns: SalesReturn[] = [],
): LedgerEntry[] {
  const rows: Omit<LedgerEntry, 'runningBalance'>[] = [];

  if (party.openingBalance !== 0) {
    rows.push({
      id: `open_${party.id}`,
      date: party.createdAt.slice(0, 10),
      refNo: 'OPENING',
      description: 'Opening balance brought forward',
      kind: 'opening',
      debit: party.type === 'customer' ? Math.max(0, party.openingBalance) : Math.max(0, -party.openingBalance),
      credit: party.type === 'customer' ? Math.max(0, -party.openingBalance) : Math.max(0, party.openingBalance),
    });
  }

  if (party.type === 'customer') {
    for (const inv of invoices.filter((i) => i.customerId === party.id)) {
      rows.push({
        id: inv.id,
        date: inv.date,
        refNo: inv.invoiceNo,
        description: `Sales invoice (${inv.items.length} ${inv.items.length === 1 ? 'item' : 'items'})`,
        kind: 'invoice',
        debit: inv.total,
        credit: 0,
      });
    }
    for (const sr of salesReturns.filter((r) => r.customerId === party.id)) {
      rows.push({
        id: sr.id,
        date: sr.date,
        refNo: sr.returnNo,
        description: `Sales return against Inv ${sr.invoiceNo}${sr.reason ? ` · ${sr.reason}` : ''}`,
        kind: 'return',
        debit: 0,
        credit: sr.total,
      });
    }
    for (const pay of payments.filter((p) => p.partyId === party.id)) {
      rows.push({
        id: pay.id,
        date: pay.date,
        refNo: pay.voucherNo,
        description: `Receipt via ${pay.mode}${pay.reference ? ` · ${pay.reference}` : ''}`,
        kind: 'payment',
        debit: 0,
        credit: pay.amount,
      });
    }
  } else {
    for (const pur of purchases.filter((p) => p.supplierId === party.id)) {
      rows.push({
        id: pur.id,
        date: pur.date,
        refNo: pur.billNo,
        description: `Purchase bill${pur.supplierRefNo ? ` · Ref ${pur.supplierRefNo}` : ''}`,
        kind: 'purchase',
        debit: 0,
        credit: pur.total,
      });
    }
    for (const pay of payments.filter((p) => p.partyId === party.id)) {
      rows.push({
        id: pay.id,
        date: pay.date,
        refNo: pay.voucherNo,
        description: `Payment via ${pay.mode}${pay.reference ? ` · ${pay.reference}` : ''}`,
        kind: 'payment',
        debit: pay.amount,
        credit: 0,
      });
    }
  }

  rows.sort((a, b) => {
    if (a.kind === 'opening') return -1;
    if (b.kind === 'opening') return 1;
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.refNo.localeCompare(b.refNo);
  });

  let running = 0;
  return rows.map((row) => {
    running = party.type === 'customer'
      ? roundMoney(running + row.debit - row.credit)
      : roundMoney(running + row.credit - row.debit);
    return {
      ...row,
      runningBalance: running,
    };
  });
}

export interface DashboardMetrics {
  todaysSales: number;
  todaysInvoiceCount: number;
  pendingReceivables: number;
  pendingPayables: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalInventoryValue: number;
  totalProducts: number;
  lowStockProducts: Product[];
}

export function computeDashboardMetrics(state: AppState, todayIso: string): DashboardMetrics {
  const todaysInvoices = state.invoices.filter((inv) => inv.date === todayIso);
  const todaysReturns = state.salesReturns.filter((sr) => sr.date === todayIso);
  const todaysSales = roundMoney(
    Math.max(
      0,
      todaysInvoices.reduce((sum, inv) => sum + inv.total, 0) -
        todaysReturns.reduce((sum, sr) => sum + sr.total, 0),
    ),
  );

  let pendingReceivables = 0;
  let pendingPayables = 0;
  for (const party of state.parties) {
    const balance = computePartyBalance(
      party,
      state.invoices,
      state.purchases,
      state.payments,
      state.salesReturns,
    );
    if (party.type === 'customer' && balance > 0) {
      pendingReceivables += balance;
    } else if (party.type === 'supplier' && balance > 0) {
      pendingPayables += balance;
    }
  }

  const lowStockProducts = state.products
    .filter((p) => p.trackQuantity !== false && p.stockQty <= p.lowStockThreshold)
    .sort((a, b) => {
      const aOut = a.stockQty <= 0 ? 0 : 1;
      const bOut = b.stockQty <= 0 ? 0 : 1;
      if (aOut !== bOut) return aOut - bOut;
      return a.stockQty - a.lowStockThreshold - (b.stockQty - b.lowStockThreshold);
    });

  const outOfStockCount = state.products.filter(
    (p) => p.trackQuantity !== false && p.stockQty <= 0,
  ).length;
  const totalInventoryValue = roundMoney(
    state.products.reduce((sum, p) => sum + Math.max(0, p.stockQty) * p.rate, 0),
  );

  return {
    todaysSales,
    todaysInvoiceCount: todaysInvoices.length,
    pendingReceivables: roundMoney(pendingReceivables),
    pendingPayables: roundMoney(pendingPayables),
    lowStockCount: lowStockProducts.length,
    outOfStockCount,
    totalInventoryValue,
    totalProducts: state.products.length,
    lowStockProducts,
  };
}
