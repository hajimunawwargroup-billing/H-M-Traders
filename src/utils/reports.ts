import type { AppState, PaymentMode } from '../types/models';
import { computePartyBalance, roundMoney } from './calculations';

export interface CashBookEntry {
  id: string;
  date: string;
  voucherNo: string;
  kind: 'receipt' | 'supplier_payment' | 'expense';
  title: string;
  subtitle: string;
  mode: PaymentMode;
  cashIn: number;
  cashOut: number;
  runningCashBalance: number;
  sourceId: string;
}

export interface DailyCashBookReport {
  date: string;
  openingCash: number;
  totalCashIn: number;
  totalCashOut: number;
  closingCash: number;
  totalBankIn: number;
  totalBankOut: number;
  totalExpensesToday: number;
  entries: CashBookEntry[];
}

export function buildDailyCashBook(state: AppState, targetDateIso: string): DailyCashBookReport {
  const baseOpening = roundMoney(state.company.openingCashBalance ?? 0);

  // Calculate all cash-mode inflows & outflows strictly BEFORE targetDateIso
  let priorCashDelta = 0;
  for (const pay of state.payments) {
    if (pay.mode !== 'Cash' || pay.date >= targetDateIso) continue;
    if (pay.partyType === 'customer') {
      priorCashDelta += pay.amount;
    } else {
      priorCashDelta -= pay.amount;
    }
  }
  for (const exp of state.expenses) {
    if (exp.mode !== 'Cash' || exp.date >= targetDateIso) continue;
    priorCashDelta -= exp.amount;
  }

  const openingCash = roundMoney(baseOpening + priorCashDelta);

  const rawEntries: Omit<CashBookEntry, 'runningCashBalance'>[] = [];
  let totalCashIn = 0;
  let totalCashOut = 0;
  let totalBankIn = 0;
  let totalBankOut = 0;
  let totalExpensesToday = 0;

  for (const pay of state.payments) {
    if (pay.date !== targetDateIso) continue;
    const isReceipt = pay.partyType === 'customer';
    const isCash = pay.mode === 'Cash';

    if (isReceipt) {
      if (isCash) totalCashIn += pay.amount;
      else totalBankIn += pay.amount;
    } else {
      if (isCash) totalCashOut += pay.amount;
      else totalBankOut += pay.amount;
    }

    rawEntries.push({
      id: `cb_pay_${pay.id}`,
      date: pay.date,
      voucherNo: pay.voucherNo,
      kind: isReceipt ? 'receipt' : 'supplier_payment',
      title: pay.partyName,
      subtitle: `${isReceipt ? 'Customer receipt' : 'Supplier payment'}${pay.reference ? ` · ${pay.reference}` : ''}`,
      mode: pay.mode,
      cashIn: isReceipt ? pay.amount : 0,
      cashOut: isReceipt ? 0 : pay.amount,
      sourceId: pay.id,
    });
  }

  for (const exp of state.expenses) {
    if (exp.date !== targetDateIso) continue;
    totalExpensesToday += exp.amount;
    if (exp.mode === 'Cash') {
      totalCashOut += exp.amount;
    } else {
      totalBankOut += exp.amount;
    }

    rawEntries.push({
      id: `cb_exp_${exp.id}`,
      date: exp.date,
      voucherNo: exp.voucherNo,
      kind: 'expense',
      title: exp.category,
      subtitle: exp.description || 'Shop expense',
      mode: exp.mode,
      cashIn: 0,
      cashOut: exp.amount,
      sourceId: exp.id,
    });
  }

  rawEntries.sort((a, b) => a.voucherNo.localeCompare(b.voucherNo));

  let runningCash = openingCash;
  const entries: CashBookEntry[] = rawEntries.map((row) => {
    if (row.mode === 'Cash') {
      runningCash = roundMoney(runningCash + row.cashIn - row.cashOut);
    }
    return {
      ...row,
      runningCashBalance: runningCash,
    };
  });

  return {
    date: targetDateIso,
    openingCash,
    totalCashIn: roundMoney(totalCashIn),
    totalCashOut: roundMoney(totalCashOut),
    closingCash: roundMoney(openingCash + totalCashIn - totalCashOut),
    totalBankIn: roundMoney(totalBankIn),
    totalBankOut: roundMoney(totalBankOut),
    totalExpensesToday: roundMoney(totalExpensesToday),
    entries,
  };
}

export interface DailyClosingSummary {
  date: string;
  invoiceCount: number;
  grossSales: number;
  totalDiscounts: number;
  netBilledSales: number;
  returnsTotal: number;
  resellableReturnsTotal: number;
  damagedReturnsTotal: number;
  netSalesAfterReturns: number;
  cashCollectedToday: number;
  bankCollectedToday: number;
  totalCollectedToday: number;
  creditAddedToday: number;
  totalOutstandingReceivables: number;
}

export function buildDailyClosingSummary(
  state: AppState,
  targetDateIso: string,
): DailyClosingSummary {
  let invoiceCount = 0;
  let grossSales = 0;
  let totalDiscounts = 0;
  let netBilledSales = 0;

  for (const inv of state.invoices) {
    if (inv.date !== targetDateIso) continue;
    invoiceCount += 1;
    grossSales += inv.subTotal;
    totalDiscounts += inv.totalDiscount;
    netBilledSales += inv.total;
  }

  let returnsTotal = 0;
  let resellableReturnsTotal = 0;
  let damagedReturnsTotal = 0;

  for (const sr of state.salesReturns) {
    if (sr.date !== targetDateIso) continue;
    returnsTotal += sr.total;
    if (sr.condition === 'damaged') {
      damagedReturnsTotal += sr.total;
    } else {
      resellableReturnsTotal += sr.total;
    }
  }

  let cashCollectedToday = 0;
  let bankCollectedToday = 0;
  for (const pay of state.payments) {
    if (pay.date !== targetDateIso || pay.partyType !== 'customer') continue;
    if (pay.mode === 'Cash') {
      cashCollectedToday += pay.amount;
    } else {
      bankCollectedToday += pay.amount;
    }
  }

  const totalCollectedToday = roundMoney(cashCollectedToday + bankCollectedToday);
  const netSalesAfterReturns = roundMoney(Math.max(0, netBilledSales - returnsTotal));
  const creditAddedToday = roundMoney(Math.max(0, netSalesAfterReturns - totalCollectedToday));

  let totalOutstandingReceivables = 0;
  for (const party of state.parties) {
    if (party.type !== 'customer') continue;
    const bal = computePartyBalance(
      party,
      state.invoices,
      state.purchases,
      state.payments,
      state.salesReturns,
    );
    if (bal > 0) {
      totalOutstandingReceivables += bal;
    }
  }

  return {
    date: targetDateIso,
    invoiceCount,
    grossSales: roundMoney(grossSales),
    totalDiscounts: roundMoney(totalDiscounts),
    netBilledSales: roundMoney(netBilledSales),
    returnsTotal: roundMoney(returnsTotal),
    resellableReturnsTotal: roundMoney(resellableReturnsTotal),
    damagedReturnsTotal: roundMoney(damagedReturnsTotal),
    netSalesAfterReturns,
    cashCollectedToday: roundMoney(cashCollectedToday),
    bankCollectedToday: roundMoney(bankCollectedToday),
    totalCollectedToday,
    creditAddedToday,
    totalOutstandingReceivables: roundMoney(totalOutstandingReceivables),
  };
}

export interface MonthlySummaryRow {
  month: string; // YYYY-MM
  invoiceCount: number;
  grossSales: number;
  salesReturns: number;
  netSales: number;
  purchases: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
}

export interface ProductProfitRow {
  productId: string;
  productName: string;
  urduName: string;
  netQtySold: number;
  netRevenue: number;
  estimatedCost: number;
  grossProfit: number;
  marginPercent: number;
}

export interface OverdueCustomerRow {
  partyId: string;
  customerName: string;
  accountNo: string;
  phone: string;
  balance: number;
  oldestUnpaidDueDate: string;
  daysOverdue: number;
}

export interface BrandSummaryRow {
  brand: string;
  productCount: number;
  totalStockQty: number;
  stockValue: number;
  stockCostValue: number;
  netQtySold: number;
  netSales: number;
  grossProfit: number;
}

export interface ProfitFinancialReport {
  grossSales: number;
  totalReturns: number;
  netSales: number;
  totalPurchases: number;
  estimatedCogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  totalExpenses: number;
  netProfit: number;
  monthlyRows: MonthlySummaryRow[];
  topProducts: ProductProfitRow[];
  brandSummary: BrandSummaryRow[];
  overdueCustomers: OverdueCustomerRow[];
}

function inDateRange(dateIso: string, fromDate: string, toDate: string): boolean {
  if (fromDate && dateIso < fromDate) return false;
  if (toDate && dateIso > toDate) return false;
  return true;
}

function daysBetween(earlierIso: string, laterIso: string): number {
  const [y1, m1, d1] = earlierIso.split('-').map(Number);
  const [y2, m2, d2] = laterIso.split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 0;
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.max(0, Math.round((t2 - t1) / 86_400_000));
}

export function buildProfitFinancialReport(
  state: AppState,
  fromDate = '',
  toDate = '',
  todayIso = '',
): ProfitFinancialReport {
  const costByProductId = new Map<string, number>();
  const brandByProductId = new Map<string, string>();
  const brandByProductName = new Map<string, string>();

  const brandMap = new Map<
    string,
    {
      brand: string;
      productCount: number;
      totalStockQty: number;
      stockValue: number;
      stockCostValue: number;
      netQtySold: number;
      netSales: number;
      cogs: number;
    }
  >();

  const ensureBrand = (rawBrand: string | undefined) => {
    const label = (rawBrand ?? '').trim() || 'Unbranded';
    const key = label.toLowerCase();
    let row = brandMap.get(key);
    if (!row) {
      row = {
        brand: label,
        productCount: 0,
        totalStockQty: 0,
        stockValue: 0,
        stockCostValue: 0,
        netQtySold: 0,
        netSales: 0,
        cogs: 0,
      };
      brandMap.set(key, row);
    }
    return row;
  };

  for (const p of state.products) {
    const unitCost = p.costPrice > 0 ? p.costPrice : roundMoney(p.rate * 0.85);
    costByProductId.set(p.id, unitCost);
    const brandLabel = (p.brand ?? '').trim() || 'Unbranded';
    brandByProductId.set(p.id, brandLabel);
    if (p.name.trim()) {
      brandByProductName.set(p.name.trim().toLowerCase(), brandLabel);
    }
    const b = ensureBrand(brandLabel);
    const safeStock = Math.max(0, p.stockQty);
    b.productCount += 1;
    b.totalStockQty += safeStock;
    b.stockValue += safeStock * p.rate;
    b.stockCostValue += safeStock * unitCost;
  }

  const getItemUnitCost = (productId: string, sellingRate: number) => {
    const known = costByProductId.get(productId);
    if (known !== undefined) return known;
    return roundMoney(sellingRate * 0.85);
  };

  const getItemBrand = (productId: string, productName: string) => {
    if (productId && brandByProductId.has(productId)) {
      return brandByProductId.get(productId)!;
    }
    const byName = brandByProductName.get(productName.trim().toLowerCase());
    if (byName) return byName;
    return 'Unbranded';
  };

  const monthMap = new Map<string, MonthlySummaryRow>();
  const ensureMonth = (monthKey: string): MonthlySummaryRow => {
    let row = monthMap.get(monthKey);
    if (!row) {
      row = {
        month: monthKey,
        invoiceCount: 0,
        grossSales: 0,
        salesReturns: 0,
        netSales: 0,
        purchases: 0,
        cogs: 0,
        grossProfit: 0,
        expenses: 0,
        netProfit: 0,
      };
      monthMap.set(monthKey, row);
    }
    return row;
  };

  const productStats = new Map<
    string,
    { productId: string; productName: string; urduName: string; qty: number; rev: number; cost: number }
  >();

  let grossSales = 0;
  let totalReturns = 0;
  let totalPurchases = 0;
  let estimatedCogs = 0;
  let totalExpenses = 0;

  for (const inv of state.invoices) {
    if (!inDateRange(inv.date, fromDate, toDate)) continue;
    grossSales += inv.total;
    const m = ensureMonth(inv.date.slice(0, 7));
    m.invoiceCount += 1;
    m.grossSales += inv.total;

    for (const item of inv.items) {
      const unitCost = getItemUnitCost(item.productId, item.rate);
      const itemCost = roundMoney(unitCost * item.quantity);
      estimatedCogs += itemCost;
      m.cogs += itemCost;

      const key = item.productId || item.productName;
      const existing = productStats.get(key) ?? {
        productId: item.productId,
        productName: item.productName,
        urduName: item.urduName,
        qty: 0,
        rev: 0,
        cost: 0,
      };
      existing.qty += item.quantity;
      existing.rev += item.amount;
      existing.cost += itemCost;
      productStats.set(key, existing);

      const brandRow = ensureBrand(getItemBrand(item.productId, item.productName));
      brandRow.netQtySold += item.quantity;
      brandRow.netSales += item.amount;
      brandRow.cogs += itemCost;
    }
  }

  for (const sr of state.salesReturns) {
    if (!inDateRange(sr.date, fromDate, toDate)) continue;
    totalReturns += sr.total;
    const m = ensureMonth(sr.date.slice(0, 7));
    m.salesReturns += sr.total;

    for (const item of sr.items) {
      const unitCost = getItemUnitCost(item.productId, item.rate);
      const itemCost = roundMoney(unitCost * item.quantity);
      estimatedCogs -= itemCost;
      m.cogs -= itemCost;

      const key = item.productId || item.productName;
      const existing = productStats.get(key);
      if (existing) {
        existing.qty -= item.quantity;
        existing.rev -= item.amount;
        existing.cost -= itemCost;
      }

      const brandRow = ensureBrand(getItemBrand(item.productId, item.productName));
      brandRow.netQtySold -= item.quantity;
      brandRow.netSales -= item.amount;
      brandRow.cogs -= itemCost;
    }
  }

  for (const pur of state.purchases) {
    if (!inDateRange(pur.date, fromDate, toDate)) continue;
    totalPurchases += pur.total;
    const m = ensureMonth(pur.date.slice(0, 7));
    m.purchases += pur.total;
  }

  for (const exp of state.expenses) {
    if (!inDateRange(exp.date, fromDate, toDate)) continue;
    totalExpenses += exp.amount;
    const m = ensureMonth(exp.date.slice(0, 7));
    m.expenses += exp.amount;
  }

  const netSales = roundMoney(Math.max(0, grossSales - totalReturns));
  estimatedCogs = roundMoney(Math.max(0, estimatedCogs));
  const grossProfit = roundMoney(netSales - estimatedCogs);
  const grossMarginPercent = netSales > 0 ? roundMoney((grossProfit / netSales) * 100) : 0;
  const netProfit = roundMoney(grossProfit - totalExpenses);

  const monthlyRows = Array.from(monthMap.values())
    .map((m) => {
      const mNetSales = roundMoney(Math.max(0, m.grossSales - m.salesReturns));
      const mCogs = roundMoney(Math.max(0, m.cogs));
      const mGross = roundMoney(mNetSales - mCogs);
      const mNet = roundMoney(mGross - m.expenses);
      return {
        ...m,
        grossSales: roundMoney(m.grossSales),
        salesReturns: roundMoney(m.salesReturns),
        netSales: mNetSales,
        purchases: roundMoney(m.purchases),
        cogs: mCogs,
        grossProfit: mGross,
        expenses: roundMoney(m.expenses),
        netProfit: mNet,
      };
    })
    .sort((a, b) => b.month.localeCompare(a.month));

  const topProducts: ProductProfitRow[] = Array.from(productStats.values())
    .filter((p) => p.qty > 0 && p.rev > 0)
    .map((p) => {
      const rev = roundMoney(p.rev);
      const cost = roundMoney(Math.max(0, p.cost));
      const profit = roundMoney(rev - cost);
      return {
        productId: p.productId,
        productName: p.productName,
        urduName: p.urduName,
        netQtySold: roundMoney(p.qty),
        netRevenue: rev,
        estimatedCost: cost,
        grossProfit: profit,
        marginPercent: rev > 0 ? roundMoney((profit / rev) * 100) : 0,
      };
    })
    .sort((a, b) => b.grossProfit - a.grossProfit)
    .slice(0, 10);

  // Overdue receivables aging
  const refToday = todayIso || new Date().toISOString().slice(0, 10);
  const overdueCustomers: OverdueCustomerRow[] = [];
  for (const party of state.parties) {
    if (party.type !== 'customer') continue;
    const balance = computePartyBalance(
      party,
      state.invoices,
      state.purchases,
      state.payments,
      state.salesReturns,
    );
    if (balance <= 0) continue;

    const custInvoices = state.invoices
      .filter((i) => i.customerId === party.id && i.dueDate < refToday)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    if (custInvoices.length > 0) {
      const oldestDue = custInvoices[0].dueDate;
      overdueCustomers.push({
        partyId: party.id,
        customerName: party.name,
        accountNo: party.accountNo,
        phone: party.phone,
        balance,
        oldestUnpaidDueDate: oldestDue,
        daysOverdue: daysBetween(oldestDue, refToday),
      });
    }
  }
  overdueCustomers.sort((a, b) => b.daysOverdue - a.daysOverdue || b.balance - a.balance);

  const brandSummary: BrandSummaryRow[] = Array.from(brandMap.values())
    .map((b) => {
      const safeSales = roundMoney(Math.max(0, b.netSales));
      const safeCogs = roundMoney(Math.max(0, b.cogs));
      return {
        brand: b.brand,
        productCount: b.productCount,
        totalStockQty: roundMoney(b.totalStockQty),
        stockValue: roundMoney(b.stockValue),
        stockCostValue: roundMoney(b.stockCostValue),
        netQtySold: roundMoney(Math.max(0, b.netQtySold)),
        netSales: safeSales,
        grossProfit: roundMoney(safeSales - safeCogs),
      };
    })
    .filter((b) => b.productCount > 0 || b.netSales > 0)
    .sort((a, b) => {
      if (b.netSales !== a.netSales) return b.netSales - a.netSales;
      if (b.stockValue !== a.stockValue) return b.stockValue - a.stockValue;
      if (a.brand === 'Unbranded') return 1;
      if (b.brand === 'Unbranded') return -1;
      return a.brand.localeCompare(b.brand);
    });

  return {
    grossSales: roundMoney(grossSales),
    totalReturns: roundMoney(totalReturns),
    netSales,
    totalPurchases: roundMoney(totalPurchases),
    estimatedCogs,
    grossProfit,
    grossMarginPercent,
    totalExpenses: roundMoney(totalExpenses),
    netProfit,
    monthlyRows,
    topProducts,
    brandSummary,
    overdueCustomers,
  };
}
