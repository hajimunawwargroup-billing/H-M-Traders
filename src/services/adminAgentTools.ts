import type {
  AdminSubAgentId,
  AgentProposalKind,
  AgentToolTraceStep,
  AppState,
  Invoice,
  LineItem,
  Payment,
  Product,
  UserRole,
} from '../types/models';
import {
  buildAddExpenseProposal,
  buildAddPartyProposal,
  buildAddProductProposal,
  buildBulkPriceUpdateProposal,
  buildManageChequeProposal,
  buildNavigateToItemProposal,
  buildPurchaseStockInProposal,
  buildRecordPaymentProposal,
  buildSalesReturnProposal,
  buildSendTeamChatProposal,
  buildToggleTrackQuantityProposal,
  buildUpdateProductProposal,
  findZeroPriceOrCostProductsTool,
  getDailyCashBookTool,
  getFieldVisitsSummaryTool,
  getPendingSlipsAndBillPhotosTool,
  getPurchasesSummaryTool,
  getTeamChatDigestTool,
  searchInvoicesAndReturnsTool,
  type AddExpenseProposalData,
  type AddPartyProposalData,
  type AddProductProposalData,
  type AdminAgentContextData,
  type BulkPriceUpdateProposalData,
  type ManageChequeProposalData,
  type NavigateItemProposalData,
  type PurchaseStockInProposalData,
  type RecordPaymentProposalData,
  type SalesReturnProposalData,
  type SendTeamChatProposalData,
  type ToggleTrackQtyProposalData,
  type UpdateProductProposalData,
} from './adminAgentExtraTools';

export type { AdminAgentContextData };

export const SUB_AGENT_DISPLAY_LABELS: Record<AdminSubAgentId, string> = {
  inventory_agent: 'Inventory & Pricing',
  billing_purchases_agent: 'Billing & Purchases',
  accounts_cfo_agent: 'Accounts & CFO',
  field_team_ops_agent: 'Field & Team Ops',
};
import type { ApprovalCollectionKey, CreateInvoiceInput } from '../store/stateActions';
import {
  WALK_IN_CUSTOMER_ID,
  isWalkInCustomerId,
  validateStockForInvoice,
} from '../store/stateActions';
import { computeOverdueAging, diffCalendarDays } from '../utils/aging';
import { fuzzyMatchParty, fuzzyMatchProduct } from '../utils/aiBillMatcher';
import {
  calculateDocumentTotals,
  calculateLineAmount,
  computePartyBalance,
  createId,
  getTodayIso,
  roundMoney,
} from '../utils/calculations';
import { clampDiscountPercent, isQuantityTracked } from '../utils/wholesaleProduct';

export interface ProductSearchMatch {
  id: string;
  code: string;
  sku: string;
  name: string;
  urduName: string;
  brand: string;
  unit: string;
  stockQty: number;
  trackQuantity: boolean;
  salePrice: number;
  purchasePrice: number;
  defaultSaleDiscount: number;
}

export interface CustomerSearchMatch {
  id: string;
  accountNo: string;
  type?: 'customer' | 'supplier';
  name: string;
  phone: string;
  city: string;
  balance: number;
  lastInvoiceDate: string | null;
}

export interface PnlSummaryResult {
  fromDate: string;
  toDate: string;
  invoiceCount: number;
  totalSales: number;
  salesReturns: number;
  netSales: number;
  cogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  expenses: number;
  expensesByCategory: Record<string, number>;
  netProfit: number;
  cashVsCreditSplit: {
    walkInCashSales: number;
    customerCashReceipts: number;
    customerBankAndChequeReceipts: number;
    totalCashAndReceiptsInPeriod: number;
    netCreditSalesExposure: number;
  };
}

export interface UdhaarAgingBuckets {
  days1To29: number;
  days30To59: number;
  days60To89: number;
  days90Plus: number;
}

export interface UdhaarAgingPartyRow {
  partyId: string;
  name: string;
  phone: string;
  accountNo: string;
  totalBalance: number;
  overdueAmount: number;
  maxDaysOverdue: number;
  buckets: UdhaarAgingBuckets;
}

export interface UdhaarAgingResult {
  todayIso: string;
  minDaysOverdue: number;
  totalOverdueParties: number;
  totalOverdueAmount: number;
  bucketTotals: UdhaarAgingBuckets;
  parties: UdhaarAgingPartyRow[];
}

export interface PdcCashForecastResult {
  todayIso: string;
  daysAhead: number;
  expectedCashInflow: number;
  expectedCashOutflow: number;
  netPdcForecast: number;
  pastDuePendingInflow: number;
  cheques: Array<{
    id: string;
    chequeNo: string;
    bankName: string;
    partyName: string;
    direction: 'received' | 'issued';
    amount: number;
    dueDate: string;
    daysUntilDue: number;
  }>;
}

export interface BrandProfitabilityRow {
  brand: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  unitVolume: number;
  catalogProducts: number;
  stockCostValue: number;
}

export interface BrandProfitabilityResult {
  fromDate: string;
  toDate: string;
  brands: BrandProfitabilityRow[];
}

export interface DeadSlowStockItem {
  id: string;
  code: string;
  name: string;
  urduName: string;
  brand: string;
  unit: string;
  stockQty: number;
  unitCost: number;
  blockedCapitalCostPkr: number;
  retailValuePkr: number;
  lastSoldDate: string | null;
  daysSinceLastSale: number | null;
}

export interface DeadSlowStockResult {
  todayIso: string;
  daysUnsoldThreshold: number;
  totalItemsCount: number;
  totalBlockedCapitalPkr: number;
  totalRetailValuePkr: number;
  items: DeadSlowStockItem[];
}

export interface PendingStaffAuditItem {
  id: string;
  collection: ApprovalCollectionKey;
  typeLabel: string;
  refNo: string;
  title: string;
  amount: number;
  date: string;
  createdByName: string;
  createdByRole: UserRole;
}

export interface ExcessDiscountFlag {
  invoiceId: string;
  invoiceNo: string;
  date: string;
  customerName: string;
  createdByName: string;
  createdByRole: UserRole;
  productName: string;
  appliedDiscountPercent: number;
  allowedDefaultSaleDiscount: number;
  discountAmountPkr: number;
}

export interface ZeroRateOrNegativeMarginFlag {
  invoiceId: string;
  invoiceNo: string;
  date: string;
  customerName: string;
  createdByName: string;
  productName: string;
  reason: 'zero_rate' | 'zero_amount' | 'negative_margin';
  unitRate: number;
  netUnitRealization: number;
  costPrice: number;
  estimatedLossPkr: number;
}

export interface StaffAuditResult {
  fromDate: string;
  toDate: string;
  pendingCount: number;
  pendingApprovals: PendingStaffAuditItem[];
  excessDiscountFlags: ExcessDiscountFlag[];
  zeroRateOrNegativeMarginFlags: ZeroRateOrNegativeMarginFlag[];
}

export interface SalesInvoiceProposalData {
  customerId: string;
  customerName: string;
  customerAccountNo: string;
  customerPhone: string;
  isWalkIn: boolean;
  date: string;
  termsDays: number;
  notes: string;
  items: LineItem[];
  subTotal: number;
  totalDiscount: number;
  total: number;
  invoiceInput: CreateInvoiceInput;
}

export interface ApproveStaffEntryProposalData {
  collection: ApprovalCollectionKey;
  recordId: string;
  typeLabel: string;
  refNo: string;
  title: string;
  amount: number;
  date: string;
  createdByName: string;
  createdByRole: UserRole;
}

export interface AdjustStockProposalData {
  productId: string;
  productName: string;
  urduName: string;
  code: string;
  unit: string;
  trackQuantity: boolean;
  currentQty: number;
  deltaQty: number;
  newQty: number;
  reason: string;
}

export type AgentActionProposal =
  | {
      id: string;
      kind: 'sales_invoice';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: SalesInvoiceProposalData;
      savedInvoice?: Invoice;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'sales_return';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: SalesReturnProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'purchase_stock_in';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: PurchaseStockInProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'add_product';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: AddProductProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'update_product';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: UpdateProductProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'bulk_price_update';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: BulkPriceUpdateProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'toggle_track_quantity';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: ToggleTrackQtyProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'adjust_stock';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: AdjustStockProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'add_party';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: AddPartyProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'record_payment_or_receipt';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: RecordPaymentProposalData;
      savedPayment?: Payment;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'add_shop_expense';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: AddExpenseProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'manage_pdc_cheque';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: ManageChequeProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'send_team_chat_message';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: SendTeamChatProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'navigate_to_item';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: NavigateItemProposalData;
      errorMessage?: string;
    }
  | {
      id: string;
      kind: 'approve_staff_entry';
      status: 'pending' | 'executed' | 'rejected' | 'error';
      data: ApproveStaffEntryProposalData;
      errorMessage?: string;
    };

export interface ToolExecutionOutcome {
  observation: Record<string, unknown>;
  proposal?: AgentActionProposal;
  resultSummary: string;
}

const MAX_LIST_RESULTS = 15;
const ALLOWED_APPROVAL_COLLECTIONS = new Set<ApprovalCollectionKey>([
  'invoices',
  'purchases',
  'payments',
  'salesReturns',
  'expenses',
  'cheques',
  'parties',
  'products',
]);

function normalizeText(raw: string | undefined | null): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/["'“”″]/g, ' ')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}/]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeDigits(raw: string | undefined | null): string {
  return (raw ?? '').replace(/\D/g, '');
}

function inDateRange(dateIso: string, fromDate?: string, toDate?: string): boolean {
  if (fromDate && dateIso < fromDate) return false;
  if (toDate && dateIso > toDate) return false;
  return true;
}

function resolveUnitCost(product: Product | undefined, fallbackRate: number): number {
  if (product && Number.isFinite(product.costPrice) && product.costPrice > 0) {
    return roundMoney(product.costPrice);
  }
  return roundMoney(Math.max(0, fallbackRate) * 0.85);
}

function buildProductCostMap(products: Product[]): Map<string, Product> {
  return new Map(products.map((p) => [p.id, p]));
}

function isPositiveDate(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim());
}

/**
 * 1. search_products — Bilingual fuzzy catalog lookup capped to top 15 matches.
 */
export function searchProductsTool(
  state: AppState,
  args: { query?: string; brand?: string; inStockOnly?: boolean },
): ProductSearchMatch[] {
  const queryText = String(args.query ?? '').trim();
  const queryNorm = normalizeText(queryText);
  const queryTokens = queryNorm ? queryNorm.split(' ').filter(Boolean) : [];
  const brandNorm = normalizeText(args.brand);
  const inStockOnly = args.inStockOnly === true;

  const scored: Array<{ product: Product; score: number }> = [];

  for (const p of state.products) {
    if (brandNorm) {
      const pBrand = normalizeText(p.brand);
      const pName = normalizeText(p.name);
      if (!pBrand.includes(brandNorm) && !pName.includes(brandNorm)) continue;
    }

    if (inStockOnly && p.trackQuantity !== false && p.stockQty <= 0) {
      continue;
    }

    let score = 0;
    if (!queryNorm) {
      score = p.stockQty > 0 ? 10 : 1;
    } else {
      const codeNorm = normalizeText(p.code || p.sku);
      const nameNorm = normalizeText(p.name);
      const urduNorm = normalizeText(p.urduName);
      const brandLabelNorm = normalizeText(p.brand);
      const haystack = `${codeNorm} ${brandLabelNorm} ${nameNorm} ${urduNorm}`.trim();

      if (codeNorm && codeNorm === queryNorm) score += 120;
      else if (codeNorm && codeNorm.includes(queryNorm)) score += 70;

      if (nameNorm === queryNorm || (urduNorm && urduNorm === queryNorm)) score += 100;
      else if (nameNorm.includes(queryNorm) || (urduNorm && urduNorm.includes(queryNorm))) score += 65;

      let tokenHits = 0;
      for (const tok of queryTokens) {
        if (haystack.includes(tok)) tokenHits += 1;
      }
      if (queryTokens.length > 0 && tokenHits > 0) {
        score += Math.round((tokenHits / queryTokens.length) * 55);
      }

      if (score === 0) {
        const fuzzy = fuzzyMatchProduct(
          {
            rawName: queryText,
            urduName: /[\u0600-\u06FF]/.test(queryText) ? queryText : '',
            brand: args.brand ?? '',
            productCode: queryText,
          },
          [p],
        );
        if (fuzzy.score >= 30) {
          score = fuzzy.score;
        }
      }
    }

    if (score > 0 || !queryNorm) {
      if (inStockOnly && p.stockQty > 0) score += 3;
      scored.push({ product: p, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.product.stockQty - a.product.stockQty;
  });

  return scored.slice(0, MAX_LIST_RESULTS).map(({ product: p }) => ({
    id: p.id,
    code: p.code || p.sku,
    sku: p.sku || p.code,
    name: p.name,
    urduName: p.urduName,
    brand: p.brand ?? '',
    unit: p.unit || 'Pcs',
    stockQty: roundMoney(p.stockQty),
    trackQuantity: p.trackQuantity !== false,
    salePrice: roundMoney(p.rate),
    purchasePrice: roundMoney(p.costPrice),
    defaultSaleDiscount: clampDiscountPercent(p.defaultSaleDiscount),
  }));
}

/**
 * 2. search_customers — Exact udhaar balance & last invoice date lookup (top 15).
 */
export function searchCustomersTool(
  state: AppState,
  args: { query?: string; partyType?: 'customer' | 'supplier' | 'all' },
): CustomerSearchMatch[] {
  const queryText = String(args.query ?? '').trim();
  const queryNorm = normalizeText(queryText);
  const queryDigits = normalizeDigits(queryText);
  const queryTokens = queryNorm ? queryNorm.split(' ').filter(Boolean) : [];
  const partyType =
    args.partyType === 'supplier' || args.partyType === 'all' ? args.partyType : 'customer';

  const lastInvByCustomer = new Map<string, string>();
  for (const inv of state.invoices) {
    if (isWalkInCustomerId(inv.customerId)) continue;
    const prev = lastInvByCustomer.get(inv.customerId);
    if (!prev || inv.date > prev) {
      lastInvByCustomer.set(inv.customerId, inv.date);
    }
  }

  const customers =
    partyType === 'all'
      ? state.parties
      : state.parties.filter((p) => p.type === partyType);
  const scored: Array<{ row: CustomerSearchMatch; score: number }> = [];

  for (const party of customers) {
    let score = 0;
    const balance = computePartyBalance(
      party,
      state.invoices,
      state.purchases,
      state.payments,
      state.salesReturns,
    );

    if (!queryNorm && !queryDigits) {
      score = balance > 0 ? 10 : 1;
    } else {
      const nameNorm = normalizeText(party.name);
      const urduNorm = normalizeText(party.urduName);
      const contactNorm = normalizeText(party.contactPerson);
      const accNorm = normalizeText(party.accountNo);
      const cityNorm = normalizeText(party.city);
      const phoneDigits = normalizeDigits(party.phone);

      if (accNorm && accNorm === queryNorm) score += 120;
      if (queryDigits.length >= 4 && phoneDigits.includes(queryDigits)) score += 110;
      if (nameNorm === queryNorm || (urduNorm && urduNorm === queryNorm)) score += 100;
      else if (
        (queryNorm.length >= 2 && nameNorm.includes(queryNorm)) ||
        (urduNorm && queryNorm.length >= 2 && urduNorm.includes(queryNorm)) ||
        (contactNorm && queryNorm.length >= 2 && contactNorm.includes(queryNorm)) ||
        (cityNorm && queryNorm.length >= 3 && cityNorm.includes(queryNorm))
      ) {
        score += 70;
      }

      const haystack = `${accNorm} ${nameNorm} ${urduNorm} ${contactNorm} ${cityNorm}`.trim();
      let tokenHits = 0;
      for (const tok of queryTokens) {
        if (haystack.includes(tok)) tokenHits += 1;
      }
      if (queryTokens.length > 0 && tokenHits > 0) {
        score += Math.round((tokenHits / queryTokens.length) * 55);
      }

      if (score === 0 && queryText.length >= 3) {
        const fuzzy = fuzzyMatchParty(queryText, [party], party.type);
        if (fuzzy.score >= 35) score = fuzzy.score;
      }
    }

    if (score > 0) {
      scored.push({
        score,
        row: {
          id: party.id,
          accountNo: party.accountNo,
          type: party.type,
          name: party.name,
          phone: party.phone,
          city: party.city,
          balance,
          lastInvoiceDate: lastInvByCustomer.get(party.id) ?? null,
        },
      });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.row.balance - a.row.balance;
  });

  return scored.slice(0, MAX_LIST_RESULTS).map((s) => s.row);
}

/**
 * 3. get_pnl_summary — Exact PKR P&L and cash vs credit split.
 */
export function getPnlSummaryTool(
  state: AppState,
  args: { fromDate?: string; toDate?: string },
  todayIso = getTodayIso(),
): PnlSummaryResult {
  const fromDate = isPositiveDate(args.fromDate)
    ? args.fromDate.trim()
    : `${todayIso.slice(0, 7)}-01`;
  const toDate = isPositiveDate(args.toDate) ? args.toDate.trim() : todayIso;
  const productMap = buildProductCostMap(state.products);

  let invoiceCount = 0;
  let totalSales = 0;
  let walkInCashSales = 0;
  let cogs = 0;

  for (const inv of state.invoices) {
    if (!inDateRange(inv.date, fromDate, toDate)) continue;
    invoiceCount += 1;
    totalSales += inv.total;
    if (isWalkInCustomerId(inv.customerId)) {
      walkInCashSales += inv.total;
    }
    for (const item of inv.items) {
      const unitCost = resolveUnitCost(productMap.get(item.productId), item.rate);
      cogs += unitCost * item.quantity;
    }
  }

  let salesReturns = 0;
  for (const sr of state.salesReturns) {
    if (!inDateRange(sr.date, fromDate, toDate)) continue;
    salesReturns += sr.total;
    for (const item of sr.items) {
      const unitCost = resolveUnitCost(productMap.get(item.productId), item.rate);
      cogs -= unitCost * item.quantity;
    }
  }

  let expenses = 0;
  const expensesByCategory: Record<string, number> = {};
  for (const exp of state.expenses) {
    if (!inDateRange(exp.date, fromDate, toDate)) continue;
    expenses += exp.amount;
    expensesByCategory[exp.category] = roundMoney(
      (expensesByCategory[exp.category] ?? 0) + exp.amount,
    );
  }

  let customerCashReceipts = 0;
  let customerBankAndChequeReceipts = 0;
  for (const pay of state.payments) {
    if (!inDateRange(pay.date, fromDate, toDate)) continue;
    if (pay.partyType !== 'customer') continue;
    if (pay.mode === 'Cash') customerCashReceipts += pay.amount;
    else customerBankAndChequeReceipts += pay.amount;
  }

  const safeTotalSales = roundMoney(totalSales);
  const safeReturns = roundMoney(salesReturns);
  const netSales = roundMoney(Math.max(0, safeTotalSales - safeReturns));
  const safeCogs = roundMoney(Math.max(0, cogs));
  const grossProfit = roundMoney(netSales - safeCogs);
  const grossMarginPercent = netSales > 0 ? roundMoney((grossProfit / netSales) * 100) : 0;
  const safeExpenses = roundMoney(expenses);
  const netProfit = roundMoney(grossProfit - safeExpenses);
  const safeWalkInCash = roundMoney(walkInCashSales);
  const safeCashReceipts = roundMoney(customerCashReceipts);
  const safeBankChequeReceipts = roundMoney(customerBankAndChequeReceipts);

  return {
    fromDate,
    toDate,
    invoiceCount,
    totalSales: safeTotalSales,
    salesReturns: safeReturns,
    netSales,
    cogs: safeCogs,
    grossProfit,
    grossMarginPercent,
    expenses: safeExpenses,
    expensesByCategory,
    netProfit,
    cashVsCreditSplit: {
      walkInCashSales: safeWalkInCash,
      customerCashReceipts: safeCashReceipts,
      customerBankAndChequeReceipts: safeBankChequeReceipts,
      totalCashAndReceiptsInPeriod: roundMoney(
        safeCashReceipts + safeBankChequeReceipts,
      ),
      netCreditSalesExposure: roundMoney(Math.max(0, netSales - safeWalkInCash)),
    },
  };
}

/**
 * 4. get_udhaar_aging — 30 / 60 / 90+ day FIFO overdue exposure sorted highest first.
 */
export function getUdhaarAgingTool(
  state: AppState,
  args: { minDaysOverdue?: number },
  todayIso = getTodayIso(),
): UdhaarAgingResult {
  const minDays = Math.max(1, Math.round(Number(args.minDaysOverdue) || 1));
  const aging = computeOverdueAging(
    state.parties,
    state.invoices,
    state.salesReturns,
    state.payments,
    todayIso,
  );

  const bucketTotals: UdhaarAgingBuckets = {
    days1To29: 0,
    days30To59: 0,
    days60To89: 0,
    days90Plus: 0,
  };

  const partyRows: UdhaarAgingPartyRow[] = [];

  for (const row of aging.rows) {
    if (row.maxDaysOverdue < minDays) continue;

    const buckets: UdhaarAgingBuckets = {
      days1To29: 0,
      days30To59: 0,
      days60To89: 0,
      days90Plus: 0,
    };

    for (const inv of row.overdueInvoices) {
      if (inv.daysOverdue >= 90) {
        buckets.days90Plus = roundMoney(buckets.days90Plus + inv.unpaidAmount);
      } else if (inv.daysOverdue >= 60) {
        buckets.days60To89 = roundMoney(buckets.days60To89 + inv.unpaidAmount);
      } else if (inv.daysOverdue >= 30) {
        buckets.days30To59 = roundMoney(buckets.days30To59 + inv.unpaidAmount);
      } else {
        buckets.days1To29 = roundMoney(buckets.days1To29 + inv.unpaidAmount);
      }
    }

    bucketTotals.days1To29 = roundMoney(bucketTotals.days1To29 + buckets.days1To29);
    bucketTotals.days30To59 = roundMoney(bucketTotals.days30To59 + buckets.days30To59);
    bucketTotals.days60To89 = roundMoney(bucketTotals.days60To89 + buckets.days60To89);
    bucketTotals.days90Plus = roundMoney(bucketTotals.days90Plus + buckets.days90Plus);

    partyRows.push({
      partyId: row.party.id,
      name: row.party.name,
      phone: row.party.phone,
      accountNo: row.party.accountNo,
      totalBalance: row.totalOutstanding,
      overdueAmount: row.overdueAmount,
      maxDaysOverdue: row.maxDaysOverdue,
      buckets,
    });
  }

  partyRows.sort(
    (a, b) => b.overdueAmount - a.overdueAmount || b.maxDaysOverdue - a.maxDaysOverdue,
  );

  return {
    todayIso,
    minDaysOverdue: minDays,
    totalOverdueParties: partyRows.length,
    totalOverdueAmount: roundMoney(partyRows.reduce((s, r) => s + r.overdueAmount, 0)),
    bucketTotals,
    parties: partyRows.slice(0, 20),
  };
}

/**
 * 5. get_pdc_cash_forecast — Upcoming pending PDC cheques and cash inflow forecast.
 */
export function getPdcCashForecastTool(
  state: AppState,
  args: { daysAhead?: number },
  todayIso = getTodayIso(),
): PdcCashForecastResult {
  const daysAhead = Math.max(1, Math.min(365, Math.round(Number(args.daysAhead) || 30)));
  const upcoming = (state.cheques ?? [])
    .filter((c) => c.status === 'Pending')
    .map((c) => ({
      cheque: c,
      daysUntilDue: diffCalendarDays(todayIso, c.dueDate),
    }))
    .filter((x) => x.daysUntilDue <= daysAhead)
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  let expectedCashInflow = 0;
  let expectedCashOutflow = 0;
  let pastDuePendingInflow = 0;

  for (const entry of upcoming) {
    if (entry.cheque.direction === 'received') {
      expectedCashInflow += entry.cheque.amount;
      if (entry.daysUntilDue < 0) {
        pastDuePendingInflow += entry.cheque.amount;
      }
    } else {
      expectedCashOutflow += entry.cheque.amount;
    }
  }

  return {
    todayIso,
    daysAhead,
    expectedCashInflow: roundMoney(expectedCashInflow),
    expectedCashOutflow: roundMoney(expectedCashOutflow),
    netPdcForecast: roundMoney(expectedCashInflow - expectedCashOutflow),
    pastDuePendingInflow: roundMoney(pastDuePendingInflow),
    cheques: upcoming.slice(0, 25).map(({ cheque: c, daysUntilDue }) => ({
      id: c.id,
      chequeNo: c.chequeNo,
      bankName: c.bankName,
      partyName: c.partyName,
      direction: c.direction,
      amount: roundMoney(c.amount),
      dueDate: c.dueDate,
      daysUntilDue,
    })),
  };
}

/**
 * 6. get_brand_profitability — Brand-wise revenue, COGS, gross margin %, and unit volume.
 */
export function getBrandProfitabilityTool(
  state: AppState,
  args: { fromDate?: string; toDate?: string },
): BrandProfitabilityResult {
  const fromDate = isPositiveDate(args.fromDate) ? args.fromDate.trim() : '';
  const toDate = isPositiveDate(args.toDate) ? args.toDate.trim() : '';
  const productMap = buildProductCostMap(state.products);
  const brandByName = new Map<string, string>();

  const agg = new Map<
    string,
    {
      brand: string;
      revenue: number;
      cogs: number;
      unitVolume: number;
      catalogProducts: number;
      stockCostValue: number;
    }
  >();

  const ensureBrand = (rawBrand: string | undefined) => {
    const label = (rawBrand ?? '').trim() || 'Unbranded';
    const key = label.toLowerCase();
    let row = agg.get(key);
    if (!row) {
      row = {
        brand: label,
        revenue: 0,
        cogs: 0,
        unitVolume: 0,
        catalogProducts: 0,
        stockCostValue: 0,
      };
      agg.set(key, row);
    }
    return row;
  };

  for (const p of state.products) {
    const label = (p.brand ?? '').trim() || 'Unbranded';
    if (p.name.trim()) brandByName.set(p.name.trim().toLowerCase(), label);
    const b = ensureBrand(label);
    b.catalogProducts += 1;
    b.stockCostValue += Math.max(0, p.stockQty) * resolveUnitCost(p, p.rate);
  }

  const getBrand = (productId: string, productName: string) => {
    const prod = productMap.get(productId);
    if (prod) return (prod.brand ?? '').trim() || 'Unbranded';
    return brandByName.get(productName.trim().toLowerCase()) || 'Unbranded';
  };

  for (const inv of state.invoices) {
    if (!inDateRange(inv.date, fromDate, toDate)) continue;
    for (const item of inv.items) {
      const b = ensureBrand(getBrand(item.productId, item.productName));
      b.revenue += item.amount;
      b.unitVolume += item.quantity;
      b.cogs += resolveUnitCost(productMap.get(item.productId), item.rate) * item.quantity;
    }
  }

  for (const sr of state.salesReturns) {
    if (!inDateRange(sr.date, fromDate, toDate)) continue;
    for (const item of sr.items) {
      const b = ensureBrand(getBrand(item.productId, item.productName));
      b.revenue -= item.amount;
      b.unitVolume -= item.quantity;
      b.cogs -= resolveUnitCost(productMap.get(item.productId), item.rate) * item.quantity;
    }
  }

  const brands: BrandProfitabilityRow[] = Array.from(agg.values())
    .map((b) => {
      const revenue = roundMoney(Math.max(0, b.revenue));
      const cogs = roundMoney(Math.max(0, b.cogs));
      const grossProfit = roundMoney(revenue - cogs);
      return {
        brand: b.brand,
        revenue,
        cogs,
        grossProfit,
        grossMarginPercent: revenue > 0 ? roundMoney((grossProfit / revenue) * 100) : 0,
        unitVolume: roundMoney(Math.max(0, b.unitVolume)),
        catalogProducts: b.catalogProducts,
        stockCostValue: roundMoney(b.stockCostValue),
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.stockCostValue - a.stockCostValue);

  return {
    fromDate,
    toDate,
    brands: brands.slice(0, 25),
  };
}

/**
 * 7. get_dead_slow_stock — Unsold tracked stock with blocked capital in PKR.
 */
export function getDeadSlowStockTool(
  state: AppState,
  args: { daysUnsold?: number },
  todayIso = getTodayIso(),
): DeadSlowStockResult {
  const daysUnsold = Math.max(1, Math.min(730, Math.round(Number(args.daysUnsold) || 60)));

  const lastSoldByProductId = new Map<string, string>();
  for (const inv of state.invoices) {
    for (const item of inv.items) {
      if (!item.productId) continue;
      const prev = lastSoldByProductId.get(item.productId);
      if (!prev || inv.date > prev) {
        lastSoldByProductId.set(item.productId, inv.date);
      }
    }
  }

  const slowItems: DeadSlowStockItem[] = [];
  let totalBlockedCapitalPkr = 0;
  let totalRetailValuePkr = 0;

  for (const p of state.products) {
    if (!isQuantityTracked(p) || p.stockQty <= 0) continue;
    const lastSoldDate = lastSoldByProductId.get(p.id) ?? null;
    const daysSinceLastSale = lastSoldDate ? diffCalendarDays(lastSoldDate, todayIso) : null;
    if (daysSinceLastSale !== null && daysSinceLastSale < daysUnsold) continue;

    const unitCost = resolveUnitCost(p, p.rate);
    const blockedCapitalCostPkr = roundMoney(p.stockQty * unitCost);
    const retailValuePkr = roundMoney(p.stockQty * p.rate);
    totalBlockedCapitalPkr += blockedCapitalCostPkr;
    totalRetailValuePkr += retailValuePkr;

    slowItems.push({
      id: p.id,
      code: p.code || p.sku,
      name: p.name,
      urduName: p.urduName,
      brand: p.brand ?? '',
      unit: p.unit || 'Pcs',
      stockQty: roundMoney(p.stockQty),
      unitCost,
      blockedCapitalCostPkr,
      retailValuePkr,
      lastSoldDate,
      daysSinceLastSale,
    });
  }

  slowItems.sort((a, b) => b.blockedCapitalCostPkr - a.blockedCapitalCostPkr);

  return {
    todayIso,
    daysUnsoldThreshold: daysUnsold,
    totalItemsCount: slowItems.length,
    totalBlockedCapitalPkr: roundMoney(totalBlockedCapitalPkr),
    totalRetailValuePkr: roundMoney(totalRetailValuePkr),
    items: slowItems.slice(0, 25),
  };
}

function collectPendingAuditItems(
  state: AppState,
  fromDate: string,
  toDate: string,
): PendingStaffAuditItem[] {
  const out: PendingStaffAuditItem[] = [];

  for (const inv of state.invoices) {
    if (inv.approvalStatus === 'pending' && inDateRange(inv.date, fromDate, toDate)) {
      out.push({
        id: inv.id,
        collection: 'invoices',
        typeLabel: 'Invoice',
        refNo: `Inv #${inv.invoiceNo}`,
        title: inv.customerName,
        amount: roundMoney(inv.total),
        date: inv.date,
        createdByName: inv.createdByName || 'Staff',
        createdByRole: inv.createdByRole ?? 'shop',
      });
    }
  }
  for (const pur of state.purchases) {
    if (pur.approvalStatus === 'pending' && inDateRange(pur.date, fromDate, toDate)) {
      out.push({
        id: pur.id,
        collection: 'purchases',
        typeLabel: 'Purchase',
        refNo: pur.billNo,
        title: pur.supplierName,
        amount: roundMoney(pur.total),
        date: pur.date,
        createdByName: pur.createdByName || 'Staff',
        createdByRole: pur.createdByRole ?? 'office',
      });
    }
  }
  for (const pay of state.payments) {
    if (pay.approvalStatus === 'pending' && inDateRange(pay.date, fromDate, toDate)) {
      out.push({
        id: pay.id,
        collection: 'payments',
        typeLabel: pay.partyType === 'customer' ? 'Receipt' : 'Payment',
        refNo: pay.voucherNo,
        title: pay.partyName,
        amount: roundMoney(pay.amount),
        date: pay.date,
        createdByName: pay.createdByName || 'Staff',
        createdByRole: pay.createdByRole ?? 'market',
      });
    }
  }
  for (const sr of state.salesReturns) {
    if (sr.approvalStatus === 'pending' && inDateRange(sr.date, fromDate, toDate)) {
      out.push({
        id: sr.id,
        collection: 'salesReturns',
        typeLabel: 'Return',
        refNo: sr.returnNo,
        title: sr.customerName,
        amount: roundMoney(sr.total),
        date: sr.date,
        createdByName: sr.createdByName || 'Staff',
        createdByRole: sr.createdByRole ?? 'shop',
      });
    }
  }
  for (const exp of state.expenses) {
    if (exp.approvalStatus === 'pending' && inDateRange(exp.date, fromDate, toDate)) {
      out.push({
        id: exp.id,
        collection: 'expenses',
        typeLabel: 'Expense',
        refNo: exp.voucherNo,
        title: exp.category,
        amount: roundMoney(exp.amount),
        date: exp.date,
        createdByName: exp.createdByName || 'Staff',
        createdByRole: exp.createdByRole ?? 'office',
      });
    }
  }
  for (const chq of state.cheques ?? []) {
    const chqDate = chq.dueDate || chq.issueDate;
    if (chq.approvalStatus === 'pending' && inDateRange(chqDate, fromDate, toDate)) {
      out.push({
        id: chq.id,
        collection: 'cheques',
        typeLabel: 'Cheque',
        refNo: `#${chq.chequeNo}`,
        title: chq.partyName,
        amount: roundMoney(chq.amount),
        date: chqDate,
        createdByName: chq.createdByName || 'Staff',
        createdByRole: chq.createdByRole ?? 'market',
      });
    }
  }
  for (const party of state.parties) {
    const pDate = party.createdAt.slice(0, 10);
    if (party.approvalStatus === 'pending' && inDateRange(pDate, fromDate, toDate)) {
      out.push({
        id: party.id,
        collection: 'parties',
        typeLabel: party.type === 'customer' ? 'Customer' : 'Supplier',
        refNo: party.accountNo || 'NEW',
        title: party.name,
        amount: 0,
        date: pDate,
        createdByName: party.createdByName || 'Staff',
        createdByRole: party.createdByRole ?? 'market',
      });
    }
  }
  for (const prod of state.products) {
    if (prod.approvalStatus === 'pending' && inDateRange(prod.updatedAt, fromDate, toDate)) {
      out.push({
        id: prod.id,
        collection: 'products',
        typeLabel: 'Product',
        refNo: prod.code || prod.sku || 'SKU',
        title: prod.name,
        amount: roundMoney(prod.rate),
        date: prod.updatedAt,
        createdByName: prod.createdByName || 'Staff',
        createdByRole: prod.createdByRole ?? 'office',
      });
    }
  }

  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * 8. audit_staff_entries — Pending approvals, excess discounts, zero-rate & negative-margin bills.
 */
export function auditStaffEntriesTool(
  state: AppState,
  args: { fromDate?: string; toDate?: string },
): StaffAuditResult {
  const fromDate = isPositiveDate(args.fromDate) ? args.fromDate.trim() : '';
  const toDate = isPositiveDate(args.toDate) ? args.toDate.trim() : '';
  const productMap = buildProductCostMap(state.products);
  const pendingApprovals = collectPendingAuditItems(state, fromDate, toDate);
  const excessDiscountFlags: ExcessDiscountFlag[] = [];
  const zeroRateOrNegativeMarginFlags: ZeroRateOrNegativeMarginFlag[] = [];
  const maxStaffDiscFallback = clampDiscountPercent(state.company.maxStaffDiscountPercent ?? 10);

  for (const inv of state.invoices) {
    if (!inDateRange(inv.date, fromDate, toDate)) continue;
    const role = inv.createdByRole ?? 'admin';
    const isStaffCreated = role !== 'admin' && role !== 'ceo';

    for (const item of inv.items) {
      const product = productMap.get(item.productId);
      const gross = roundMoney(item.quantity * item.rate);
      const effectivePct = gross > 0 ? roundMoney((item.discount / gross) * 100) : 0;
      const defaultSaleDisc = clampDiscountPercent(product?.defaultSaleDiscount ?? 0);
      const allowedThreshold =
        defaultSaleDisc > 0 ? defaultSaleDisc : isStaffCreated ? 0 : maxStaffDiscFallback;

      if (effectivePct > allowedThreshold + 0.05 && item.discount > 0) {
        if (isStaffCreated || defaultSaleDisc > 0 || effectivePct > maxStaffDiscFallback) {
          excessDiscountFlags.push({
            invoiceId: inv.id,
            invoiceNo: inv.invoiceNo,
            date: inv.date,
            customerName: inv.customerName,
            createdByName: inv.createdByName || 'Unknown',
            createdByRole: role,
            productName: item.productName,
            appliedDiscountPercent: effectivePct,
            allowedDefaultSaleDiscount: defaultSaleDisc,
            discountAmountPkr: roundMoney(item.discount),
          });
        }
      }

      const netUnit = item.quantity > 0 ? roundMoney(item.amount / item.quantity) : 0;
      const costPrice = product && product.costPrice > 0 ? roundMoney(product.costPrice) : 0;

      if (item.rate <= 0) {
        zeroRateOrNegativeMarginFlags.push({
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          date: inv.date,
          customerName: inv.customerName,
          createdByName: inv.createdByName || 'Unknown',
          productName: item.productName,
          reason: 'zero_rate',
          unitRate: roundMoney(item.rate),
          netUnitRealization: netUnit,
          costPrice,
          estimatedLossPkr: roundMoney(costPrice * item.quantity),
        });
      } else if (item.amount <= 0) {
        zeroRateOrNegativeMarginFlags.push({
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          date: inv.date,
          customerName: inv.customerName,
          createdByName: inv.createdByName || 'Unknown',
          productName: item.productName,
          reason: 'zero_amount',
          unitRate: roundMoney(item.rate),
          netUnitRealization: netUnit,
          costPrice,
          estimatedLossPkr: roundMoney(costPrice * item.quantity),
        });
      } else if (costPrice > 0 && netUnit + 0.01 < costPrice) {
        zeroRateOrNegativeMarginFlags.push({
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          date: inv.date,
          customerName: inv.customerName,
          createdByName: inv.createdByName || 'Unknown',
          productName: item.productName,
          reason: 'negative_margin',
          unitRate: roundMoney(item.rate),
          netUnitRealization: netUnit,
          costPrice,
          estimatedLossPkr: roundMoney((costPrice - netUnit) * item.quantity),
        });
      }
    }
  }

  return {
    fromDate,
    toDate,
    pendingCount: pendingApprovals.length,
    pendingApprovals: pendingApprovals.slice(0, 25),
    excessDiscountFlags: excessDiscountFlags.slice(0, 25),
    zeroRateOrNegativeMarginFlags: zeroRateOrNegativeMarginFlags.slice(0, 25),
  };
}

/**
 * Proposal Tool 1: propose_sales_invoice — builds a confirmation card (NO mutation, NO GST/FBR).
 */
export function buildSalesInvoiceProposal(
  state: AppState,
  args: Record<string, unknown>,
  todayIso = getTodayIso(),
): ToolExecutionOutcome {
  const rawItems = Array.isArray(args.items) ? args.items : [];
  if (rawItems.length === 0) {
    return {
      observation: {
        ok: false,
        error: 'At least one line item is required to propose a sales invoice.',
      },
      resultSummary: 'Rejected proposal: no items',
    };
  }

  // Match customer
  const requestedCustomerId = String(args.customerId ?? '').trim();
  const requestedCustomerName = String(args.customerName ?? '').trim();
  const requestedPhone = String(args.customerPhone ?? '').trim().slice(0, 40);

  let matchedCustomer =
    requestedCustomerId && !isWalkInCustomerId(requestedCustomerId)
      ? state.parties.find((p) => p.type === 'customer' && p.id === requestedCustomerId) ?? null
      : null;

  if (!matchedCustomer && requestedCustomerName) {
    const fuzzy = fuzzyMatchParty(requestedCustomerName, state.parties, 'customer');
    if (fuzzy.party && fuzzy.confidence === 'high') {
      matchedCustomer = fuzzy.party;
    }
  }

  const customerName = matchedCustomer?.name || requestedCustomerName;
  if (!customerName) {
    return {
      observation: {
        ok: false,
        error: 'Customer name is required. Ask Admin for the customer name (or call search_customers).',
      },
      resultSummary: 'Rejected proposal: missing customer name',
    };
  }

  const customerId = matchedCustomer?.id ?? WALK_IN_CUSTOMER_ID;
  const customerAccountNo = matchedCustomer?.accountNo ?? 'Walk-in';
  const customerPhone = matchedCustomer?.phone || requestedPhone;
  const isWalkIn = isWalkInCustomerId(customerId);
  const termsDays = Math.max(
    0,
    Math.round(
      args.termsDays !== undefined
        ? Number(args.termsDays) || 0
        : matchedCustomer?.creditTermsDays ?? state.company.defaultTermsDays ?? 0,
    ),
  );
  const invoiceDate = isPositiveDate(args.date) ? args.date.trim() : todayIso;
  const notes = String(args.notes ?? '').trim().slice(0, 300);

  const builtItems: LineItem[] = [];
  for (const rawItem of rawItems) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as Record<string, unknown>;
    const reqProdId = String(item.productId ?? '').trim();
    const reqProdName = String(item.productName ?? item.name ?? '').trim();

    let product = reqProdId
      ? state.products.find((p) => p.id === reqProdId || p.code === reqProdId || p.sku === reqProdId) ?? null
      : null;
    if (!product && reqProdName) {
      const fuzzy = fuzzyMatchProduct(
        { rawName: reqProdName, urduName: '', brand: '', productCode: reqProdId },
        state.products,
      );
      if (fuzzy.product && (fuzzy.confidence === 'high' || fuzzy.confidence === 'medium')) {
        product = fuzzy.product;
      }
    }

    if (!product) {
      return {
        observation: {
          ok: false,
          error: `Product "${reqProdName || reqProdId || 'unknown'}" not found in catalog. Call search_products first.`,
        },
        resultSummary: `Product not found: ${reqProdName || reqProdId}`,
      };
    }

    const quantity = roundMoney(Math.max(0, Number(item.quantity ?? item.qty ?? 0)));
    if (quantity <= 0) {
      return {
        observation: {
          ok: false,
          error: `Invalid quantity for "${product.name}". Quantity must be greater than 0.`,
        },
        resultSummary: `Invalid qty for ${product.name}`,
      };
    }

    const overrideRate = Number(item.rate ?? item.unitPrice ?? 0);
    const resolvedRate =
      Number.isFinite(overrideRate) && overrideRate > 0
        ? roundMoney(overrideRate)
        : roundMoney(product.rate);

    if (resolvedRate <= 0) {
      return {
        observation: {
          ok: false,
          needsRateFromAdmin: true,
          productId: product.id,
          productName: product.name,
          error: `Product "${product.name}" has salePrice = Rs. 0 in catalog. Ask Admin for the unit rate before creating the invoice proposal.`,
        },
        resultSummary: `Missing salePrice for ${product.name}`,
      };
    }

    const discountPercent =
      item.discountPercent !== undefined
        ? clampDiscountPercent(Number(item.discountPercent))
        : clampDiscountPercent(product.defaultSaleDiscount ?? 0);
    const discountAmount = roundMoney((quantity * resolvedRate * discountPercent) / 100);
    const calc = calculateLineAmount(quantity, resolvedRate, 0, discountAmount);

    builtItems.push({
      id: createId('li'),
      productId: product.id,
      productName: product.name,
      urduName: product.urduName,
      unit: product.unit || 'Pcs',
      quantity,
      rate: resolvedRate,
      taxPercent: 0, // GST/FBR excluded per H.M TRADERS contract
      discountPercent,
      discount: calc.discount,
      amount: calc.amount,
      ...(product.kgPerPcs && product.kgPerPcs > 0 ? { kgPerPcs: product.kgPerPcs } : {}),
    });
  }

  if (builtItems.length === 0) {
    return {
      observation: { ok: false, error: 'No valid line items provided.' },
      resultSummary: 'Rejected proposal: empty valid items',
    };
  }

  // Stock validation for tracked items
  const stockErrors = validateStockForInvoice(state.products, builtItems);
  if (stockErrors.length > 0) {
    const first = stockErrors[0];
    return {
      observation: {
        ok: false,
        error: `Insufficient stock for "${first.productName}": requested ${first.requestedQty} ${first.unit}, only ${first.availableQty} ${first.unit} available.`,
        stockErrors,
      },
      resultSummary: `Insufficient stock: ${first.productName}`,
    };
  }

  const totals = calculateDocumentTotals(builtItems);
  const invoiceInput: CreateInvoiceInput = {
    customerId: isWalkIn ? WALK_IN_CUSTOMER_ID : customerId,
    customerName,
    customerAccountNo: isWalkIn ? 'Walk-in' : customerAccountNo,
    customerPhone,
    date: invoiceDate,
    termsDays,
    notes,
    items: builtItems.map((li) => ({
      id: li.id,
      productId: li.productId,
      productName: li.productName,
      urduName: li.urduName,
      unit: li.unit,
      quantity: li.quantity,
      rate: li.rate,
      taxPercent: 0,
      discountPercent: li.discountPercent,
      discount: li.discount,
      kgPerPcs: li.kgPerPcs,
    })),
  };

  const proposal: AgentActionProposal = {
    id: createId('prop'),
    kind: 'sales_invoice',
    status: 'pending',
    data: {
      customerId,
      customerName,
      customerAccountNo,
      customerPhone,
      isWalkIn,
      date: invoiceDate,
      termsDays,
      notes,
      items: builtItems,
      subTotal: totals.subTotal,
      totalDiscount: totals.totalDiscount,
      total: totals.total,
      invoiceInput,
    },
  };

  return {
    proposal,
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      total: totals.total,
      itemCount: builtItems.length,
      message:
        'Invoice Confirmation Card displayed to Admin. Nothing is saved yet — Admin must click "Approve & Save".',
    },
    resultSummary: `Proposed invoice for ${customerName}: Rs. ${totals.total}`,
  };
}

/**
 * Proposal Tool 2: propose_approve_staff_entry — confirmation card for Admin approval.
 */
export function buildApproveStaffEntryProposal(
  state: AppState,
  args: Record<string, unknown>,
): ToolExecutionOutcome {
  const collection = String(args.collection ?? '').trim() as ApprovalCollectionKey;
  const recordId = String(args.recordId ?? '').trim();

  if (!ALLOWED_APPROVAL_COLLECTIONS.has(collection)) {
    return {
      observation: {
        ok: false,
        error: `Invalid collection "${collection}". Allowed: ${Array.from(ALLOWED_APPROVAL_COLLECTIONS).join(', ')}.`,
      },
      resultSummary: `Invalid collection: ${collection}`,
    };
  }
  if (!recordId) {
    return {
      observation: { ok: false, error: 'recordId is required.' },
      resultSummary: 'Missing recordId',
    };
  }

  const pendingItems = collectPendingAuditItems(state, '', '');
  const matchedPending = pendingItems.find(
    (item) =>
      item.collection === collection &&
      (item.id === recordId ||
        item.refNo.toLowerCase() === recordId.toLowerCase() ||
        item.refNo.toLowerCase().includes(recordId.toLowerCase())),
  );

  if (!matchedPending) {
    return {
      observation: {
        ok: false,
        error: `No pending record found in "${collection}" matching "${recordId}". Call audit_staff_entries to see exact pending IDs.`,
      },
      resultSummary: `Pending entry not found: ${collection}/${recordId}`,
    };
  }

  const proposal: AgentActionProposal = {
    id: createId('prop'),
    kind: 'approve_staff_entry',
    status: 'pending',
    data: {
      collection: matchedPending.collection,
      recordId: matchedPending.id,
      typeLabel: matchedPending.typeLabel,
      refNo: matchedPending.refNo,
      title: matchedPending.title,
      amount: matchedPending.amount,
      date: matchedPending.date,
      createdByName: matchedPending.createdByName,
      createdByRole: matchedPending.createdByRole,
    },
  };

  return {
    proposal,
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      refNo: matchedPending.refNo,
      message:
        'Approval Confirmation Card displayed to Admin. Nothing is approved yet — Admin must click "Approve Entry".',
    },
    resultSummary: `Proposed approval: ${matchedPending.typeLabel} ${matchedPending.refNo}`,
  };
}

/**
 * Proposal Tool 3: propose_adjust_stock — confirmation card showing before/after qty & reason.
 */
export function buildAdjustStockProposal(
  state: AppState,
  args: Record<string, unknown>,
): ToolExecutionOutcome {
  const productId = String(args.productId ?? '').trim();
  const reason = String(args.reason ?? '').trim().slice(0, 200);
  if (!productId) {
    return {
      observation: { ok: false, error: 'productId is required. Call search_products first.' },
      resultSummary: 'Missing productId',
    };
  }
  if (!reason) {
    return {
      observation: { ok: false, error: 'A clear reason for the stock adjustment is required.' },
      resultSummary: 'Missing adjustment reason',
    };
  }

  const product = state.products.find(
    (p) =>
      p.id === productId ||
      p.code.toLowerCase() === productId.toLowerCase() ||
      p.sku.toLowerCase() === productId.toLowerCase(),
  );
  if (!product) {
    return {
      observation: {
        ok: false,
        error: `Product "${productId}" not found. Call search_products first.`,
      },
      resultSummary: `Product not found: ${productId}`,
    };
  }

  const currentQty = roundMoney(product.stockQty);
  const hasDelta = args.deltaQty !== undefined && Number.isFinite(Number(args.deltaQty));
  const hasNewQty = args.newStockQty !== undefined && Number.isFinite(Number(args.newStockQty));
  if (!hasDelta && !hasNewQty) {
    return {
      observation: {
        ok: false,
        error: 'Provide either deltaQty (e.g. +10 or -5) or newStockQty.',
      },
      resultSummary: 'Missing deltaQty / newStockQty',
    };
  }

  const rawNext = hasDelta
    ? currentQty + Number(args.deltaQty)
    : Number(args.newStockQty);
  const newQty = Math.max(0, roundMoney(rawNext));
  const deltaQty = roundMoney(newQty - currentQty);

  const proposal: AgentActionProposal = {
    id: createId('prop'),
    kind: 'adjust_stock',
    status: 'pending',
    data: {
      productId: product.id,
      productName: product.name,
      urduName: product.urduName,
      code: product.code || product.sku,
      unit: product.unit || 'Pcs',
      trackQuantity: isQuantityTracked(product),
      currentQty,
      deltaQty,
      newQty,
      reason,
    },
  };

  return {
    proposal,
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      currentQty,
      deltaQty,
      newQty,
      message:
        'Stock Adjustment Confirmation Card displayed to Admin. Nothing is updated yet — Admin must click "Approve Stock Update".',
    },
    resultSummary: `Proposed stock adjust: ${product.name} (${currentQty} → ${newQty})`,
  };
}

export function sanitizeToolArgsForLog(rawArgs: unknown): Record<string, unknown> {
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawArgs as Record<string, unknown>)) {
    if (typeof v === 'string') clean[k] = v.slice(0, 120);
    else if (typeof v === 'number' || typeof v === 'boolean' || v === null) clean[k] = v;
    else if (Array.isArray(v)) clean[k] = `[${v.length} items]`;
    else if (v && typeof v === 'object') clean[k] = '[object]';
  }
  return clean;
}

export function buildTraceStep(
  step: number,
  toolName: string,
  args: unknown,
  resultSummary: string,
): AgentToolTraceStep {
  return {
    step,
    toolName,
    sanitizedArgs: sanitizeToolArgsForLog(args),
    resultSummary: resultSummary.slice(0, 200),
  };
}

export function getProposalKindFromProposals(
  proposals: AgentActionProposal[],
): AgentProposalKind {
  return proposals.length > 0 ? proposals[proposals.length - 1].kind : 'none';
}

function isContextData(value: AppState | AdminAgentContextData): value is AdminAgentContextData {
  return typeof value === 'object' && value !== null && 'state' in value;
}

/**
 * Dispatcher executing ONLY allowed deterministic read tools & approval-gated proposal tools.
 * Accepts either raw `AppState` (legacy callers/tests) or full `AdminAgentContextData`.
 * HARD PROHIBITION: Zero delete/remove/clear/wipe tools exist or are permitted.
 */
export function executeAdminAgentTool(
  stateOrCtx: AppState | AdminAgentContextData,
  toolName: string,
  rawArgs: Record<string, unknown> | undefined,
  todayIso = getTodayIso(),
): ToolExecutionOutcome {
  const ctx: AdminAgentContextData = isContextData(stateOrCtx)
    ? stateOrCtx
    : { state: stateOrCtx };
  const state = ctx.state;
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  const lowerName = toolName.toLowerCase();
  if (
    lowerName.includes('delete') ||
    lowerName.includes('remove') ||
    lowerName.includes('clear') ||
    lowerName.includes('wipe')
  ) {
    return {
      observation: {
        ok: false,
        error: 'Security prohibition: AI Agent has zero delete/remove/clear/wipe capabilities.',
      },
      resultSummary: `Blocked prohibited tool: ${toolName}`,
    };
  }

  switch (toolName) {
    case 'search_products': {
      const results = searchProductsTool(state, {
        query: typeof args.query === 'string' ? args.query : '',
        brand: typeof args.brand === 'string' ? args.brand : undefined,
        inStockOnly: args.inStockOnly === true,
      });
      return {
        observation: { ok: true, count: results.length, products: results },
        resultSummary: `Found ${results.length} products`,
      };
    }
    case 'find_zero_price_or_cost_products': {
      const res = findZeroPriceOrCostProductsTool(state, {
        brand: typeof args.brand === 'string' ? args.brand : undefined,
        limit: args.limit !== undefined ? Number(args.limit) : undefined,
      });
      return {
        observation: { ok: true, ...res },
        resultSummary: `${res.totalFlaggedCount} zero-price/cost items (${res.zeroSalePriceCount} sale=0, ${res.zeroCostPriceCount} cost=0)`,
      };
    }
    case 'search_customers': {
      const rawPt = String(args.partyType ?? 'customer').trim().toLowerCase();
      const partyType: 'customer' | 'supplier' | 'all' =
        rawPt === 'supplier' || rawPt === 'all' ? rawPt : 'customer';
      const results = searchCustomersTool(state, {
        query: typeof args.query === 'string' ? args.query : '',
        partyType,
      });
      return {
        observation: { ok: true, count: results.length, customers: results },
        resultSummary: `Found ${results.length} ${partyType === 'all' ? 'parties' : `${partyType}s`}`,
      };
    }
    case 'search_invoices_and_returns': {
      const res = searchInvoicesAndReturnsTool(state, {
        query: typeof args.query === 'string' ? args.query : undefined,
        fromDate: typeof args.fromDate === 'string' ? args.fromDate : undefined,
        toDate: typeof args.toDate === 'string' ? args.toDate : undefined,
      });
      return {
        observation: { ok: true, ...res },
        resultSummary: `${res.invoiceCount} invoices (Rs. ${res.invoicesTotalPkr}), ${res.returnCount} returns`,
      };
    }
    case 'get_purchases_summary': {
      const res = getPurchasesSummaryTool(state, {
        fromDate: typeof args.fromDate === 'string' ? args.fromDate : undefined,
        toDate: typeof args.toDate === 'string' ? args.toDate : undefined,
      });
      return {
        observation: { ok: true, ...res },
        resultSummary: `${res.purchaseCount} purchases: Rs. ${res.totalPurchasesPkr}`,
      };
    }
    case 'get_daily_cash_book': {
      const res = getDailyCashBookTool(
        state,
        { date: typeof args.date === 'string' ? args.date : undefined },
        todayIso,
      );
      return {
        observation: { ok: true, ...res },
        resultSummary: `Roznamcha ${res.date}: NetSales Rs. ${res.netSalesAfterReturns}, Closing Cash Rs. ${res.closingCashInHand}`,
      };
    }
    case 'get_field_visits_summary': {
      const res = getFieldVisitsSummaryTool(
        ctx,
        {
          staffName: typeof args.staffName === 'string' ? args.staffName : undefined,
          city: typeof args.city === 'string' ? args.city : undefined,
          days: args.days !== undefined ? Number(args.days) : undefined,
        },
        todayIso,
      );
      return {
        observation: { ok: true, ...res },
        resultSummary: `${res.totalVisits} visits across ${res.latestLocations.length} staff`,
      };
    }
    case 'get_team_chat_digest': {
      const res = getTeamChatDigestTool(ctx, {
        staffName: typeof args.staffName === 'string' ? args.staffName : undefined,
        role: typeof args.role === 'string' ? args.role : undefined,
      });
      return {
        observation: { ok: true, ...res },
        resultSummary: `${res.threadCount} threads, ${res.totalUnreadForAdmin} unread`,
      };
    }
    case 'get_pending_slips_and_bill_photos': {
      const res = getPendingSlipsAndBillPhotosTool(ctx);
      return {
        observation: { ok: true, ...res },
        resultSummary: `${res.pendingOrderSlipsCount} pending slips, ${res.pendingBillPhotosCount} pending bill photos`,
      };
    }
    case 'get_pnl_summary': {
      const result = getPnlSummaryTool(
        state,
        {
          fromDate: typeof args.fromDate === 'string' ? args.fromDate : undefined,
          toDate: typeof args.toDate === 'string' ? args.toDate : undefined,
        },
        todayIso,
      );
      return {
        observation: { ok: true, ...result },
        resultSummary: `P&L ${result.fromDate}..${result.toDate}: NetSales Rs. ${result.netSales}, NetProfit Rs. ${result.netProfit}`,
      };
    }
    case 'get_udhaar_aging': {
      const result = getUdhaarAgingTool(
        state,
        {
          minDaysOverdue:
            args.minDaysOverdue !== undefined ? Number(args.minDaysOverdue) : undefined,
        },
        todayIso,
      );
      return {
        observation: { ok: true, ...result },
        resultSummary: `${result.totalOverdueParties} overdue parties: Rs. ${result.totalOverdueAmount}`,
      };
    }
    case 'get_pdc_cash_forecast': {
      const result = getPdcCashForecastTool(
        state,
        { daysAhead: args.daysAhead !== undefined ? Number(args.daysAhead) : undefined },
        todayIso,
      );
      return {
        observation: { ok: true, ...result },
        resultSummary: `PDC ${result.daysAhead}d inflow: Rs. ${result.expectedCashInflow}`,
      };
    }
    case 'get_brand_profitability': {
      const result = getBrandProfitabilityTool(state, {
        fromDate: typeof args.fromDate === 'string' ? args.fromDate : undefined,
        toDate: typeof args.toDate === 'string' ? args.toDate : undefined,
      });
      return {
        observation: { ok: true, ...result },
        resultSummary: `Analyzed ${result.brands.length} brands`,
      };
    }
    case 'get_dead_slow_stock': {
      const result = getDeadSlowStockTool(
        state,
        { daysUnsold: args.daysUnsold !== undefined ? Number(args.daysUnsold) : undefined },
        todayIso,
      );
      return {
        observation: { ok: true, ...result },
        resultSummary: `${result.totalItemsCount} slow items, Rs. ${result.totalBlockedCapitalPkr} blocked`,
      };
    }
    case 'audit_staff_entries': {
      const result = auditStaffEntriesTool(state, {
        fromDate: typeof args.fromDate === 'string' ? args.fromDate : undefined,
        toDate: typeof args.toDate === 'string' ? args.toDate : undefined,
      });
      return {
        observation: { ok: true, ...result },
        resultSummary: `${result.pendingCount} pending, ${result.excessDiscountFlags.length} disc flags, ${result.zeroRateOrNegativeMarginFlags.length} rate/margin flags`,
      };
    }
    case 'propose_add_product':
      return buildAddProductProposal(args);
    case 'propose_update_product':
      return buildUpdateProductProposal(state, args);
    case 'propose_bulk_price_update':
      return buildBulkPriceUpdateProposal(state, args);
    case 'propose_toggle_track_quantity':
      return buildToggleTrackQuantityProposal(state, args);
    case 'propose_adjust_stock':
      return buildAdjustStockProposal(state, args);
    case 'propose_sales_invoice':
      return buildSalesInvoiceProposal(state, args, todayIso);
    case 'propose_sales_return':
      return buildSalesReturnProposal(state, args, todayIso);
    case 'propose_purchase_stock_in':
      return buildPurchaseStockInProposal(state, args, todayIso);
    case 'propose_add_party':
      return buildAddPartyProposal(args);
    case 'propose_record_payment_or_receipt':
      return buildRecordPaymentProposal(state, args, todayIso);
    case 'propose_add_shop_expense':
      return buildAddExpenseProposal(args, todayIso);
    case 'propose_manage_pdc_cheque':
      return buildManageChequeProposal(state, args, todayIso);
    case 'propose_send_team_chat_message':
      return buildSendTeamChatProposal(ctx, args);
    case 'propose_approve_staff_entry':
      return buildApproveStaffEntryProposal(state, args);
    case 'propose_navigate_to_item':
      return buildNavigateToItemProposal(args);
    default:
      return {
        observation: { ok: false, error: `Unknown tool "${toolName}".` },
        resultSummary: `Unknown tool: ${toolName}`,
      };
  }
}
