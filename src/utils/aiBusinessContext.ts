import type { AppAccessMode, AppState } from '../types/models';
import { computeOverdueAging, diffCalendarDays, getUpcomingDueCheques } from './aging';
import { computePartyBalance, getTodayIso, roundMoney } from './calculations';
import { buildLowStockSummary } from './lowStockAlerts';
import { buildDailyCashBook, buildProfitFinancialReport } from './reports';

export const ASSISTANT_STARTER_PROMPTS: string[] = [
  'Aaj ki sales aur closing cash kitna hai?',
  'Is mahine PIPELAR aur SONEX ki kitni sale hui?',
  'Kin customers ka 1 lakh se upar udhaar hai?',
  'Kaun se cheques is hafte clear hone wale hain?',
];

export interface AssistantCustomerBalanceItem {
  accountNo: string;
  name: string;
  city: string;
  phone: string;
  balance: number;
  overdueAmount: number;
  maxDaysOverdue: number;
}

export interface AssistantChequeItem {
  chequeNo: string;
  bankName: string;
  partyName: string;
  direction: 'received' | 'issued';
  amount: number;
  dueDate: string;
  status: string;
  daysUntilDue: number;
}

export interface AssistantBrandItem {
  brand: string;
  productCount: number;
  totalStockQty: number;
  stockSellingValue: number;
  thisMonthQtySold: number;
  thisMonthNetSales: number;
  allTimeNetSales: number;
  // Owner-only fields (strictly omitted in Staff Mode)
  stockCostValue?: number;
  thisMonthGrossProfit?: number;
  allTimeGrossProfit?: number;
}

export interface AssistantMonthItem {
  month: string;
  invoiceCount: number;
  grossSales: number;
  salesReturns: number;
  netSales: number;
  expenses: number;
  // Owner-only fields (strictly omitted in Staff Mode)
  purchases?: number;
  cogs?: number;
  grossProfit?: number;
  netProfit?: number;
}

export interface AssistantBusinessContext {
  asOfDate: string;
  currentMonth: string;
  companyName: string;
  accessMode: AppAccessMode;
  redactedFields?: string[];
  today: {
    invoiceCount: number;
    grossSales: number;
    salesReturns: number;
    netSales: number;
    openingCash: number;
    totalCashIn: number;
    totalCashOut: number;
    closingCash: number;
    totalBankIn: number;
    totalBankOut: number;
    totalExpensesToday: number;
  };
  thisMonth: {
    month: string;
    invoiceCount: number;
    grossSales: number;
    salesReturns: number;
    netSales: number;
    totalExpenses: number;
    // Owner-only fields (strictly omitted in Staff Mode)
    totalPurchases?: number;
    estimatedCogs?: number;
    grossProfit?: number;
    grossMarginPercent?: number;
    netProfit?: number;
  };
  allTimeSummary: {
    totalInvoices: number;
    netSales: number;
    totalExpenses: number;
    // Owner-only fields (strictly omitted in Staff Mode)
    totalPurchases?: number;
    grossProfit?: number;
    grossMarginPercent?: number;
    netProfit?: number;
  };
  receivables: {
    totalCustomerReceivables: number;
    customersWithBalanceOver100k: AssistantCustomerBalanceItem[];
    topReceivableCustomers: AssistantCustomerBalanceItem[];
    overdueSummary: {
      totalOverdue: number;
      overdueCustomerCount: number;
      buckets: {
        days1to15: number;
        days16to30: number;
        days31to60: number;
        days60Plus: number;
      };
    };
  };
  chequesPdc: {
    totalPendingCount: number;
    totalPendingReceivedAmount: number;
    totalPendingIssuedAmount: number;
    dueThisWeekOrOverdue: AssistantChequeItem[];
    allPendingCheques: AssistantChequeItem[];
    bouncedCount: number;
  };
  inventory: {
    totalProducts: number;
    totalStockSellingValue: number;
    // Owner-only field (strictly omitted in Staff Mode)
    totalStockCostValue?: number;
    outOfStockCount: number;
    lowStockCount: number;
    lowStockItems: Array<{
      code: string;
      name: string;
      brand: string;
      category: string;
      stockQty: number;
      lowStockThreshold: number;
      unit: string;
      rate: number;
    }>;
    categorySummary: Array<{
      category: string;
      productCount: number;
      totalStockQty: number;
      stockSellingValue: number;
    }>;
  };
  brandPerformance: AssistantBrandItem[];
  monthlyReports: AssistantMonthItem[];
  // Owner-only field (strictly omitted in Staff Mode)
  recentPurchases?: Array<{
    billNo: string;
    date: string;
    supplierName: string;
    total: number;
    itemCount: number;
  }>;
  recentInvoices: Array<{
    invoiceNo: string;
    date: string;
    customerName: string;
    total: number;
    dueDate: string;
  }>;
}

/**
 * Builds a grounded live business data snapshot for H.M AI Business Assistant.
 * In Staff Mode, all profit margins, gross/net profit, COGS, product cost prices,
 * and purchase rates/bills are strictly excluded from the returned object.
 */
export function buildAssistantBusinessContext(
  state: AppState,
  accessMode: AppAccessMode,
  todayIso: string = getTodayIso(),
): AssistantBusinessContext {
  const isOwner = accessMode === 'owner';
  const currentMonth = todayIso.slice(0, 7);
  const monthStart = `${currentMonth}-01`;
  const monthEnd = `${currentMonth}-31`;

  // 1. Today's sales & daily cash book
  const todayCashBook = buildDailyCashBook(state, todayIso);
  const todayInvoices = state.invoices.filter((i) => i.date === todayIso);
  const todayReturns = state.salesReturns.filter((sr) => sr.date === todayIso);
  const todayGrossSales = roundMoney(todayInvoices.reduce((s, i) => s + i.total, 0));
  const todayReturnsTotal = roundMoney(todayReturns.reduce((s, r) => s + r.total, 0));
  const todayNetSales = roundMoney(Math.max(0, todayGrossSales - todayReturnsTotal));

  // 2. Current month & all-time reports
  const thisMonthReport = buildProfitFinancialReport(state, monthStart, monthEnd, todayIso);
  const allTimeReport = buildProfitFinancialReport(state, '', '', todayIso);

  // 3. Customer receivables & overdue aging
  const aging = computeOverdueAging(
    state.parties,
    state.invoices,
    state.salesReturns,
    state.payments,
    todayIso,
  );
  const agingByPartyId = new Map(aging.rows.map((r) => [r.party.id, r]));

  const customerBalances: AssistantCustomerBalanceItem[] = [];
  let totalCustomerReceivables = 0;

  for (const party of state.parties) {
    if (party.type !== 'customer') continue;
    const balance = computePartyBalance(
      party,
      state.invoices,
      state.purchases,
      state.payments,
      state.salesReturns,
    );
    if (balance > 0.005) {
      totalCustomerReceivables += balance;
      const agingRow = agingByPartyId.get(party.id);
      customerBalances.push({
        accountNo: party.accountNo,
        name: party.name,
        city: party.city,
        phone: party.phone,
        balance: roundMoney(balance),
        overdueAmount: agingRow ? agingRow.overdueAmount : 0,
        maxDaysOverdue: agingRow ? agingRow.maxDaysOverdue : 0,
      });
    }
  }
  customerBalances.sort((a, b) => b.balance - a.balance);

  const customersWithBalanceOver100k = customerBalances.filter((c) => c.balance >= 100_000);

  // 4. Cheques (PDC) — due within next 7 days (this week) + overdue + all pending
  const cheques = state.cheques ?? [];
  const pendingCheques = cheques.filter((c) => c.status === 'Pending');
  const dueThisWeekAlerts = getUpcomingDueCheques(cheques, todayIso, 7);

  const mapCheque = (c: (typeof cheques)[number]): AssistantChequeItem => ({
    chequeNo: c.chequeNo,
    bankName: c.bankName,
    partyName: c.partyName,
    direction: c.direction,
    amount: roundMoney(c.amount),
    dueDate: c.dueDate,
    status: c.status,
    daysUntilDue: diffCalendarDays(todayIso, c.dueDate),
  });

  const allPendingCheques = pendingCheques
    .map(mapCheque)
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue)
    .slice(0, 25);

  const dueThisWeekOrOverdue = dueThisWeekAlerts.map((a) => mapCheque(a.cheque));

  // 5. Inventory & Low Stock
  const lowStock = buildLowStockSummary(state.products);
  const totalStockSellingValue = roundMoney(
    state.products.reduce((s, p) => s + Math.max(0, p.stockQty) * p.rate, 0),
  );
  const totalStockCostValue = roundMoney(
    state.products.reduce((s, p) => s + Math.max(0, p.stockQty) * (p.costPrice || p.rate * 0.85), 0),
  );

  const catMap = new Map<
    string,
    { category: string; productCount: number; totalStockQty: number; stockSellingValue: number }
  >();
  for (const p of state.products) {
    const cat = (p.category || 'General').trim();
    const row = catMap.get(cat) ?? {
      category: cat,
      productCount: 0,
      totalStockQty: 0,
      stockSellingValue: 0,
    };
    row.productCount += 1;
    row.totalStockQty = roundMoney(row.totalStockQty + Math.max(0, p.stockQty));
    row.stockSellingValue = roundMoney(row.stockSellingValue + Math.max(0, p.stockQty) * p.rate);
    catMap.set(cat, row);
  }

  // 6. Brand performance combining this-month and all-time metrics
  const thisMonthBrandMap = new Map(
    thisMonthReport.brandSummary.map((b) => [b.brand.toLowerCase(), b]),
  );
  const brandPerformance: AssistantBrandItem[] = allTimeReport.brandSummary.slice(0, 25).map((b) => {
    const mBrand = thisMonthBrandMap.get(b.brand.toLowerCase());
    const base: AssistantBrandItem = {
      brand: b.brand,
      productCount: b.productCount,
      totalStockQty: b.totalStockQty,
      stockSellingValue: b.stockValue,
      thisMonthQtySold: mBrand ? mBrand.netQtySold : 0,
      thisMonthNetSales: mBrand ? mBrand.netSales : 0,
      allTimeNetSales: b.netSales,
    };
    if (isOwner) {
      base.stockCostValue = b.stockCostValue;
      base.thisMonthGrossProfit = mBrand ? mBrand.grossProfit : 0;
      base.allTimeGrossProfit = b.grossProfit;
    }
    return base;
  });

  // 7. Monthly report rows (last 6 months)
  const monthlyReports: AssistantMonthItem[] = allTimeReport.monthlyRows.slice(0, 6).map((m) => {
    const base: AssistantMonthItem = {
      month: m.month,
      invoiceCount: m.invoiceCount,
      grossSales: m.grossSales,
      salesReturns: m.salesReturns,
      netSales: m.netSales,
      expenses: m.expenses,
    };
    if (isOwner) {
      base.purchases = m.purchases;
      base.cogs = m.cogs;
      base.grossProfit = m.grossProfit;
      base.netProfit = m.netProfit;
    }
    return base;
  });

  const thisMonthBlock: AssistantBusinessContext['thisMonth'] = {
    month: currentMonth,
    invoiceCount: state.invoices.filter((i) => i.date.startsWith(currentMonth)).length,
    grossSales: thisMonthReport.grossSales,
    salesReturns: thisMonthReport.totalReturns,
    netSales: thisMonthReport.netSales,
    totalExpenses: thisMonthReport.totalExpenses,
  };
  if (isOwner) {
    thisMonthBlock.totalPurchases = thisMonthReport.totalPurchases;
    thisMonthBlock.estimatedCogs = thisMonthReport.estimatedCogs;
    thisMonthBlock.grossProfit = thisMonthReport.grossProfit;
    thisMonthBlock.grossMarginPercent = thisMonthReport.grossMarginPercent;
    thisMonthBlock.netProfit = thisMonthReport.netProfit;
  }

  const allTimeBlock: AssistantBusinessContext['allTimeSummary'] = {
    totalInvoices: state.invoices.length,
    netSales: allTimeReport.netSales,
    totalExpenses: allTimeReport.totalExpenses,
  };
  if (isOwner) {
    allTimeBlock.totalPurchases = allTimeReport.totalPurchases;
    allTimeBlock.grossProfit = allTimeReport.grossProfit;
    allTimeBlock.grossMarginPercent = allTimeReport.grossMarginPercent;
    allTimeBlock.netProfit = allTimeReport.netProfit;
  }

  const inventoryBlock: AssistantBusinessContext['inventory'] = {
    totalProducts: state.products.length,
    totalStockSellingValue,
    outOfStockCount: lowStock.outOfStockCount,
    lowStockCount: lowStock.lowStockCount,
    lowStockItems: lowStock.items.slice(0, 20).map((entry) => ({
      code: entry.product.code || entry.product.sku,
      name: entry.product.name,
      brand: entry.product.brand || 'Unbranded',
      category: entry.product.category,
      stockQty: entry.product.stockQty,
      lowStockThreshold: entry.product.lowStockThreshold,
      unit: entry.product.unit,
      rate: entry.product.rate,
    })),
    categorySummary: Array.from(catMap.values()).sort(
      (a, b) => b.stockSellingValue - a.stockSellingValue,
    ),
  };
  if (isOwner) {
    inventoryBlock.totalStockCostValue = totalStockCostValue;
  }

  const snapshot: AssistantBusinessContext = {
    asOfDate: todayIso,
    currentMonth,
    companyName: state.company.name || 'H.M TRADERS',
    accessMode,
    today: {
      invoiceCount: todayInvoices.length,
      grossSales: todayGrossSales,
      salesReturns: todayReturnsTotal,
      netSales: todayNetSales,
      openingCash: todayCashBook.openingCash,
      totalCashIn: todayCashBook.totalCashIn,
      totalCashOut: todayCashBook.totalCashOut,
      closingCash: todayCashBook.closingCash,
      totalBankIn: todayCashBook.totalBankIn,
      totalBankOut: todayCashBook.totalBankOut,
      totalExpensesToday: todayCashBook.totalExpensesToday,
    },
    thisMonth: thisMonthBlock,
    allTimeSummary: allTimeBlock,
    receivables: {
      totalCustomerReceivables: roundMoney(totalCustomerReceivables),
      customersWithBalanceOver100k,
      topReceivableCustomers: customerBalances.slice(0, 25),
      overdueSummary: {
        totalOverdue: aging.totalOverdue,
        overdueCustomerCount: aging.overdueCustomerCount,
        buckets: {
          days1to15: aging.bucketTotals['1-15'],
          days16to30: aging.bucketTotals['16-30'],
          days31to60: aging.bucketTotals['31-60'],
          days60Plus: aging.bucketTotals['60+'],
        },
      },
    },
    chequesPdc: {
      totalPendingCount: pendingCheques.length,
      totalPendingReceivedAmount: roundMoney(
        pendingCheques
          .filter((c) => c.direction === 'received')
          .reduce((s, c) => s + c.amount, 0),
      ),
      totalPendingIssuedAmount: roundMoney(
        pendingCheques
          .filter((c) => c.direction === 'issued')
          .reduce((s, c) => s + c.amount, 0),
      ),
      dueThisWeekOrOverdue,
      allPendingCheques,
      bouncedCount: cheques.filter((c) => c.status === 'Bounced').length,
    },
    inventory: inventoryBlock,
    brandPerformance,
    monthlyReports,
    recentInvoices: state.invoices.slice(0, 15).map((inv) => ({
      invoiceNo: inv.invoiceNo,
      date: inv.date,
      customerName: inv.customerName,
      total: inv.total,
      dueDate: inv.dueDate,
    })),
  };

  if (isOwner) {
    snapshot.recentPurchases = state.purchases.slice(0, 15).map((pur) => ({
      billNo: pur.billNo,
      date: pur.date,
      supplierName: pur.supplierName,
      total: pur.total,
      itemCount: pur.items.length,
    }));
  } else {
    snapshot.redactedFields = [
      'profit_margins_hidden',
      'cost_rates_hidden',
      'purchase_bills_hidden',
    ];
  }

  return snapshot;
}

export function serializeAssistantContext(snapshot: AssistantBusinessContext): string {
  return JSON.stringify(snapshot);
}
