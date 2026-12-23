import * as XLSX from 'xlsx';
import type {
  AppState,
  Cheque,
  CompanyProfile,
  Invoice,
  Party,
  Product,
} from '../types/models';
import {
  buildPartyLedger,
  computePartyBalance,
  formatInvoiceDate,
  roundMoney,
} from './calculations';
import type { LedgerStatementReport } from './ledgerReport';
import { buildDailyCashBook, type DailyCashBookReport } from './reports';
import {
  clampDiscountPercent,
  isQuantityTracked,
  sanitizeKgPerPcs,
} from './wholesaleProduct';

function setAutoColWidths(ws: XLSX.WorkSheet, rows: (string | number | null | undefined)[][]) {
  const colWidths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, idx) => {
      const len = String(cell ?? '').length;
      colWidths[idx] = Math.min(48, Math.max(colWidths[idx] ?? 10, len + 3));
    });
  }
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
}

function sheetFromAoA(rows: (string | number | null | undefined)[][]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  setAutoColWidths(ws, rows);
  return ws;
}

export function buildSingleInvoiceWorkbook(
  invoice: Invoice,
  company: CompanyProfile,
): XLSX.WorkBook {
  const rows: (string | number)[][] = [
    [company.name, '', '', '', '', '', ''],
    [company.tagline, '', '', '', '', '', ''],
    [company.address, '', '', '', company.phones, '', ''],
    ['', '', '', '', '', '', ''],
    ['INVOICE', `Inv No. ${invoice.invoiceNo}`, '', '', 'Date', formatInvoiceDate(invoice.date), ''],
    ['Customer', invoice.customerName, '', '', 'Due Date', formatInvoiceDate(invoice.dueDate), ''],
    [
      'Account No.',
      invoice.customerAccountNo || '—',
      '',
      '',
      'Term Days',
      invoice.termsDays,
      '',
    ],
    ['Phone', invoice.customerPhone || '—', '', '', 'Address', invoice.customerAddress || '—', ''],
    ['', '', '', '', '', '', ''],
    ['SrNo', 'Product Name', 'Urdu Name', 'Unit', 'Quantity', 'Rate (Rs.)', 'Discount (Rs.)', 'Amount (Rs.)'],
    ...invoice.items.map((item, idx) => [
      idx + 1,
      item.productName,
      item.urduName || '',
      item.unit || 'Pcs',
      item.quantity,
      item.rate,
      item.discount,
      item.amount,
    ]),
    ['', '', '', '', '', '', '', ''],
    ['', '', '', '', '', '', 'Sub Total', invoice.subTotal],
    ['', '', '', '', '', '', 'Total Discount', invoice.totalDiscount],
    ['', '', '', '', '', '', 'Grand Total (Rs.)', invoice.total],
    ['Total in Words', invoice.totalInWords, '', '', '', '', '', ''],
  ];

  if (invoice.notes) {
    rows.push(['Remarks', invoice.notes, '', '', '', '', '', '']);
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetFromAoA(rows), `Inv ${invoice.invoiceNo}`.slice(0, 31));
  return wb;
}

export function buildSalesWorkbook(invoices: Invoice[], company: CompanyProfile): XLSX.WorkBook {
  const summaryRows: (string | number)[][] = [
    [`${company.name} — Sales Summary`],
    [''],
    [
      'Invoice No.',
      'Date',
      'Due Date',
      'Account No.',
      'Customer Name',
      'Phone',
      'Items Count',
      'Sub Total (Rs.)',
      'Discount (Rs.)',
      'Total (Rs.)',
      'Notes',
    ],
    ...invoices.map((inv) => [
      inv.invoiceNo,
      inv.date,
      inv.dueDate,
      inv.customerAccountNo,
      inv.customerName,
      inv.customerPhone,
      inv.items.length,
      inv.subTotal,
      inv.totalDiscount,
      inv.total,
      inv.notes,
    ]),
  ];

  const lineRows: (string | number)[][] = [
    [
      'Invoice No.',
      'Date',
      'Customer Name',
      'SrNo',
      'Product Name',
      'Urdu Name',
      'Unit',
      'Quantity',
      'Rate (Rs.)',
      'Discount %',
      'Discount (Rs.)',
      'Amount (Rs.)',
    ],
  ];

  for (const inv of invoices) {
    inv.items.forEach((item, idx) => {
      lineRows.push([
        inv.invoiceNo,
        inv.date,
        inv.customerName,
        idx + 1,
        item.productName,
        item.urduName || '',
        item.unit,
        item.quantity,
        item.rate,
        item.discountPercent,
        item.discount,
        item.amount,
      ]);
    });
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetFromAoA(summaryRows), 'Sales Summary');
  XLSX.utils.book_append_sheet(wb, sheetFromAoA(lineRows), 'Line Items');
  return wb;
}

export function buildInventoryWorkbook(
  products: Product[],
  includeCostPrice = true,
  suppliers: Party[] = [],
): XLSX.WorkBook {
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

  const rows: (string | number)[][] = [
    headers,
    ...products.map((p) => {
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
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetFromAoA(rows), 'Inventory');
  return wb;
}

export function buildLedgerWorkbook(
  party: Party,
  report: LedgerStatementReport,
  company: CompanyProfile,
): XLSX.WorkBook {
  const rows: (string | number)[][] = [
    [company.name, '', '', '', '', ''],
    [company.tagline, '', '', '', '', ''],
    ['Account Statement', party.name, party.urduName || '', '', 'Account No.', party.accountNo || '—'],
    ['Type', party.type === 'customer' ? 'Customer' : 'Supplier', 'Phone', party.phone || '—', 'Period', report.periodLabel],
    ['', '', '', '', '', ''],
    ['Date', 'Ref No.', 'Particulars', 'Debit (Rs.)', 'Credit (Rs.)', 'Balance (Rs.)'],
    ...report.entries.map((entry) => [
      entry.date,
      entry.refNo,
      entry.description,
      entry.debit,
      entry.credit,
      entry.runningBalance,
    ]),
    ['', '', 'Totals', report.totalDebit, report.totalCredit, report.closingBalance],
    ['Closing Status', report.closingStatusLabel, 'Balance in Words', report.closingInWords, '', ''],
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetFromAoA(rows), 'Party Ledger');
  return wb;
}

export function buildCashBookWorkbook(
  cashBook: DailyCashBookReport,
  dateIso: string,
  company: CompanyProfile,
): XLSX.WorkBook {
  const rows: (string | number)[][] = [
    [`${company.name} — Daily Cash Book (Roznamcha)`],
    ['Date', dateIso, 'Opening Cash (Rs.)', cashBook.openingCash, 'Closing Cash (Rs.)', cashBook.closingCash],
    ['Cash In (Rs.)', cashBook.totalCashIn, 'Cash Out (Rs.)', cashBook.totalCashOut, 'Bank/Cheque In', cashBook.totalBankIn],
    [''],
    [
      'Date',
      'Voucher No.',
      'Type',
      'Party / Category',
      'Details',
      'Mode',
      'Cash In (Rs.)',
      'Cash Out (Rs.)',
      'Running Cash Balance (Rs.)',
    ],
    ...cashBook.entries.map((e) => [
      e.date,
      e.voucherNo,
      e.kind,
      e.title,
      e.subtitle,
      e.mode,
      e.cashIn,
      e.cashOut,
      e.runningCashBalance,
    ]),
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetFromAoA(rows), 'Daily Cash Book');
  return wb;
}

export function buildChequesWorkbook(cheques: Cheque[]): XLSX.WorkBook {
  const rows: (string | number)[][] = [
    [
      'Cheque No.',
      'Direction',
      'Party Type',
      'Party Name',
      'Bank Name',
      'Amount (Rs.)',
      'Issue / Received Date',
      'Clearing / Due Date',
      'Status',
      'Remarks',
      'Bounce Reason',
    ],
    ...cheques.map((c) => [
      c.chequeNo,
      c.direction === 'received' ? 'Received (Customer)' : 'Issued (Supplier)',
      c.partyType,
      c.partyName,
      c.bankName,
      c.amount,
      c.issueDate,
      c.dueDate,
      c.status,
      c.remarks,
      c.bounceReason ?? '',
    ]),
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetFromAoA(rows), 'Cheques PDC');
  return wb;
}

export function buildFullBusinessWorkbook(state: AppState, todayIso: string): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // 1. Products
  const suppliers = state.parties.filter((p) => p.type === 'supplier');
  const prodSheet = buildInventoryWorkbook(state.products, true, suppliers).Sheets['Inventory'];
  XLSX.utils.book_append_sheet(wb, prodSheet, 'Products');

  // 2. Invoices
  const invSummarySheet = buildSalesWorkbook(state.invoices, state.company).Sheets['Sales Summary'];
  XLSX.utils.book_append_sheet(wb, invSummarySheet, 'Invoices');

  // 3. Customers & Suppliers
  const balancesById: Record<string, number> = {};
  for (const p of state.parties) {
    balancesById[p.id] = computePartyBalance(
      p,
      state.invoices,
      state.purchases,
      state.payments,
      state.salesReturns,
    );
  }
  const accountsRows: (string | number)[][] = [
    [
      'Account No.',
      'Type',
      'Name',
      'Urdu Name',
      'Contact Person',
      'Phone',
      'Email',
      'Address',
      'City',
      'Opening Balance (Rs.)',
      'Current Balance (Rs.)',
      'Credit Limit (Rs.)',
      'Terms (Days)',
    ],
    ...state.parties.map((p) => [
      p.accountNo,
      p.type,
      p.name,
      p.urduName,
      p.contactPerson ?? '',
      p.phone,
      p.email ?? '',
      p.address,
      p.city,
      p.openingBalance,
      balancesById[p.id] ?? 0,
      p.creditLimit ?? 0,
      p.creditTermsDays ?? 0,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, sheetFromAoA(accountsRows), 'Customers & Suppliers');

  // 4. Ledger (Combined across all parties)
  const ledgerRows: (string | number)[][] = [
    ['Account No.', 'Party Name', 'Urdu Name', 'Type', 'Date', 'Ref No.', 'Particulars', 'Debit (Rs.)', 'Credit (Rs.)', 'Running Balance (Rs.)'],
  ];
  for (const party of state.parties) {
    const entries = buildPartyLedger(
      party,
      state.invoices,
      state.purchases,
      state.payments,
      state.salesReturns,
    );
    for (const entry of entries) {
      ledgerRows.push([
        party.accountNo,
        party.name,
        party.urduName,
        party.type,
        entry.date,
        entry.refNo,
        entry.description,
        entry.debit,
        entry.credit,
        entry.runningBalance,
      ]);
    }
  }
  XLSX.utils.book_append_sheet(wb, sheetFromAoA(ledgerRows), 'Ledger');

  // 5. Cash Book (Today)
  const cashBook = buildDailyCashBook(state, todayIso);
  const cashSheet = buildCashBookWorkbook(cashBook, todayIso, state.company).Sheets['Daily Cash Book'];
  XLSX.utils.book_append_sheet(wb, cashSheet, 'Cash Book');

  // 6. Cheques (PDC)
  const chequesSheet = buildChequesWorkbook(state.cheques ?? []).Sheets['Cheques PDC'];
  XLSX.utils.book_append_sheet(wb, chequesSheet, 'Cheques');

  return wb;
}

export function downloadWorkbook(wb: XLSX.WorkBook, filename: string): void {
  const safeName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  const arrayBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
