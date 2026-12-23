import type { AppState, Expense, Invoice, Party, Product } from '../types/models';
import type { CashBookEntry } from './reports';
import {
  DEFAULT_LETTERHEAD_PATH,
  DEFAULT_LOGO_PATH,
  LEGACY_DEFAULT_LETTERHEAD_PATH,
  STATE_VERSION,
} from '../store/seedData';
import { roundMoney } from './calculations';
import {
  clampDiscountPercent,
  isQuantityTracked,
  sanitizeKgPerPcs,
} from './wholesaleProduct';

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates an Excel-compatible UTF-8 CSV with BOM so Urdu text renders cleanly in Microsoft Excel.
 */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildProductsCsv(
  products: Product[],
  suppliers: Party[] = [],
  includeCostPrice = true,
): string {
  const supplierNameById = new Map<string, string>();
  for (const sup of suppliers) {
    supplierNameById.set(sup.id, sup.name);
  }

  const headers = includeCostPrice
    ? [
        'Product Code',
        'Product Name',
        'Urdu Name',
        'Brand',
        'Category',
        'Packing',
        'Unit',
        'Stock Qty',
        'Cost Price (Rs.)',
        'Selling Rate (Rs.)',
        'Low Stock Threshold',
        'Track Quantity',
        'Default Sale Discount %',
        'Default Purchase Discount %',
        'KGs Per Pcs',
        'Preferred Supplier',
        'Stock Value (Rs.)',
      ]
    : [
        'Product Code',
        'Product Name',
        'Urdu Name',
        'Brand',
        'Category',
        'Packing',
        'Unit',
        'Stock Qty',
        'Selling Rate (Rs.)',
        'Low Stock Threshold',
        'Track Quantity',
        'Default Sale Discount %',
        'KGs Per Pcs',
        'Preferred Supplier',
        'Stock Value (Rs.)',
      ];

  return toCsv(
    headers,
    products.map((p) => {
      const tracked = isQuantityTracked(p) ? 'Yes' : 'No';
      const saleDis = clampDiscountPercent(p.defaultSaleDiscount);
      const purDis = clampDiscountPercent(p.defaultPurchaseDiscount);
      const kg = sanitizeKgPerPcs(p.kgPerPcs);
      const supplierLabel = p.preferredSupplierId
        ? supplierNameById.get(p.preferredSupplierId) ?? p.preferredSupplierId
        : '';
      return includeCostPrice
        ? [
            p.code || p.sku,
            p.name,
            p.urduName,
            p.brand ?? '',
            p.category,
            p.packing ?? '',
            p.unit,
            p.stockQty,
            p.costPrice,
            p.rate,
            p.lowStockThreshold,
            tracked,
            saleDis,
            purDis,
            kg,
            supplierLabel,
            roundMoney(Math.max(0, p.stockQty) * p.rate),
          ]
        : [
            p.code || p.sku,
            p.name,
            p.urduName,
            p.brand ?? '',
            p.category,
            p.packing ?? '',
            p.unit,
            p.stockQty,
            p.rate,
            p.lowStockThreshold,
            tracked,
            saleDis,
            kg,
            supplierLabel,
            roundMoney(Math.max(0, p.stockQty) * p.rate),
          ];
    }),
  );
}

export function buildInvoicesCsv(invoices: Invoice[]): string {
  return toCsv(
    ['Invoice No.', 'Date', 'Due Date', 'Account No.', 'Customer Name', 'Items Count', 'Sub Total (Rs.)', 'Discount (Rs.)', 'Total (Rs.)', 'Notes'],
    invoices.map((inv) => [
      inv.invoiceNo,
      inv.date,
      inv.dueDate,
      inv.customerAccountNo,
      inv.customerName,
      inv.items.length,
      inv.subTotal,
      inv.totalDiscount,
      inv.total,
      inv.notes,
    ]),
  );
}

export function buildAccountsCsv(parties: Party[], balancesById: Record<string, number>): string {
  return toCsv(
    ['Account No.', 'Type', 'Name', 'Urdu Name', 'Contact Person', 'Phone', 'Address', 'City', 'Opening Balance', 'Current Balance', 'Status'],
    parties.map((p) => {
      const bal = balancesById[p.id] ?? 0;
      const status =
        bal === 0
          ? 'Settled'
          : p.type === 'customer'
          ? bal > 0
            ? 'Receivable'
            : 'Advance'
          : bal > 0
          ? 'Payable'
          : 'Credit';
      return [
        p.accountNo,
        p.type,
        p.name,
        p.urduName,
        p.contactPerson ?? '',
        p.phone,
        p.address,
        p.city,
        p.openingBalance,
        bal,
        status,
      ];
    }),
  );
}

export function buildCashBookCsv(entries: CashBookEntry[], dateIso: string): string {
  return toCsv(
    ['Date', 'Voucher No.', 'Type', 'Party / Category', 'Details', 'Mode', 'Cash In (Rs.)', 'Cash Out (Rs.)', 'Running Cash Balance (Rs.)'],
    entries.map((e) => [
      e.date || dateIso,
      e.voucherNo,
      e.kind,
      e.title,
      e.subtitle,
      e.mode,
      e.cashIn,
      e.cashOut,
      e.runningCashBalance,
    ]),
  );
}

export function buildExpensesCsv(expenses: Expense[]): string {
  return toCsv(
    ['Voucher No.', 'Date', 'Category', 'Mode', 'Amount (Rs.)', 'Description'],
    expenses.map((e) => [e.voucherNo, e.date, e.category, e.mode, e.amount, e.description]),
  );
}

export function serializeBackup(state: AppState): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      app: 'H.M TRADERS',
      state,
    },
    null,
    2,
  );
}

export type BackupValidationResult =
  | { ok: true; state: AppState }
  | { ok: false; error: string };

export function parseAndValidateBackup(rawJson: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Selected file is not valid JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Backup file format is invalid.' };
  }

  const maybeWrapper = parsed as { state?: unknown };
  const candidate = (maybeWrapper.state && typeof maybeWrapper.state === 'object'
    ? maybeWrapper.state
    : parsed) as Partial<AppState>;

  if (
    !candidate.company ||
    !Array.isArray(candidate.products) ||
    !Array.isArray(candidate.parties) ||
    !Array.isArray(candidate.invoices) ||
    !Array.isArray(candidate.purchases) ||
    !Array.isArray(candidate.payments)
  ) {
    return {
      ok: false,
      error: 'Backup file is missing required H.M TRADERS sections (company, products, parties, invoices, purchases, payments).',
    };
  }

  const normalizedProducts: Product[] = candidate.products.map((p) => {
    const code = String(p.code || p.sku || '').trim();
    return {
      ...p,
      code,
      sku: code,
      brand: String(p.brand ?? '').trim(),
      packing: String(p.packing ?? '').trim(),
      costPrice:
        typeof p.costPrice === 'number' && Number.isFinite(p.costPrice)
          ? roundMoney(p.costPrice)
          : roundMoney((p.rate ?? 0) * 0.85),
      trackQuantity: p.trackQuantity !== false,
      defaultSaleDiscount: clampDiscountPercent(p.defaultSaleDiscount),
      defaultPurchaseDiscount: clampDiscountPercent(p.defaultPurchaseDiscount),
      preferredSupplierId: String(p.preferredSupplierId ?? '').trim().slice(0, 80),
      kgPerPcs: sanitizeKgPerPcs(p.kgPerPcs),
    };
  });

  const rawPin = typeof candidate.company.ownerPin === 'string' ? candidate.company.ownerPin.trim() : '';
  const ownerPin = /^\d{4}$/.test(rawPin) ? rawPin : '1234';

  const normalizedState: AppState = {
    version: STATE_VERSION,
    company: {
      name: candidate.company.name || 'H.M TRADERS',
      tagline: candidate.company.tagline ?? 'Deals In Asli Shahbaz Industry',
      address: candidate.company.address ?? '',
      phones: candidate.company.phones ?? '',
      email: candidate.company.email ?? '',
      defaultTermsDays: Number(candidate.company.defaultTermsDays ?? 0),
      openingCashBalance: Number(candidate.company.openingCashBalance ?? 0),
      ownerPin,
      preparedByName: candidate.company.preparedByName ?? '',
      approvedByName: candidate.company.approvedByName ?? '',
      preparedByLabel: candidate.company.preparedByLabel ?? 'Prepared By',
      approvedByLabel: candidate.company.approvedByLabel ?? 'Approved By',
      logoDataUrl: candidate.company.logoDataUrl || DEFAULT_LOGO_PATH,
      letterheadDataUrl:
        !candidate.company.letterheadDataUrl ||
        candidate.company.letterheadDataUrl === LEGACY_DEFAULT_LETTERHEAD_PATH
          ? DEFAULT_LETTERHEAD_PATH
          : candidate.company.letterheadDataUrl,
    },
    products: normalizedProducts,
    parties: candidate.parties.map((p) => ({ ...p, email: p.email ?? '' })),
    invoices: candidate.invoices,
    salesReturns: Array.isArray(candidate.salesReturns) ? candidate.salesReturns : [],
    purchases: candidate.purchases,
    payments: candidate.payments,
    expenses: Array.isArray(candidate.expenses) ? candidate.expenses : [],
    cheques: Array.isArray(candidate.cheques) ? candidate.cheques : [],
  };

  return { ok: true, state: normalizedState };
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
