import type {
  AppState,
  BillPhotoSubmission,
  ChequeDirection,
  ExpenseCategory,
  FieldVisit,
  OrderSlip,
  PartyType,
  Payment,
  PaymentMode,
  Product,
  StaffMessage,
  UserProfile,
  UserRole,
  ViewId,
} from '../types/models';
import { EXPENSE_CATEGORIES } from '../types/models';
import type {
  ChequeInput,
  CreatePurchaseInput,
  CreateSalesReturnInput,
  ExpenseInput,
  PartyInput,
  PaymentInput,
  ProductInput,
} from '../store/stateActions';
import { fuzzyMatchParty, fuzzyMatchProduct } from '../utils/aiBillMatcher';
import {
  calculateDocumentTotals,
  calculateLineAmount,
  computePartyBalance,
  createId,
  getTodayIso,
  roundMoney,
} from '../utils/calculations';
import { buildGoogleMapsUrl, buildStaffChatThreads } from '../utils/fieldOps';
import {
  matchesBulkPriceScope,
  previewBulkPriceUpdate,
  type BulkPriceMode,
  type BulkPriceRounding,
} from '../utils/pricing';
import { buildDailyCashBook, buildDailyClosingSummary } from '../utils/reports';
import { clampDiscountPercent } from '../utils/wholesaleProduct';
import type { ToolExecutionOutcome } from './adminAgentTools';

export interface AdminAgentContextData {
  state: AppState;
  fieldVisits?: FieldVisit[];
  staffMessages?: StaffMessage[];
  workspaceUsers?: UserProfile[];
  billPhotoSubmissions?: BillPhotoSubmission[];
  orderSlips?: OrderSlip[];
}

export interface AddProductProposalData {
  productInput: ProductInput;
  summaryName: string;
  brand: string;
  category: string;
  unit: string;
  salePrice: number;
  costPrice: number;
  stockQty: number;
  trackQuantity: boolean;
}

export interface UpdateProductProposalData {
  productId: string;
  productName: string;
  code: string;
  diffs: Array<{ field: string; before: string; after: string }>;
  productInput: ProductInput;
}

export interface BulkPriceUpdateProposalData {
  brand: string;
  category: string;
  mode: BulkPriceMode;
  amount: number;
  rounding: BulkPriceRounding;
  affectedCount: number;
  samples: Array<{ name: string; oldRate: number; newRate: number; diff: number }>;
}

export interface ToggleTrackQtyProposalData {
  productIds: string[];
  targetTrackQuantity: boolean;
  scopeLabel: string;
  affectedCount: number;
  sampleNames: string[];
}

export interface SalesReturnProposalData {
  invoiceId: string;
  invoiceNo: string;
  customerName: string;
  condition: 'resellable' | 'damaged';
  reason: string;
  date: string;
  total: number;
  itemCount: number;
  returnInput: CreateSalesReturnInput;
}

export interface PurchaseStockInProposalData {
  supplierId: string;
  supplierName: string;
  supplierRefNo: string;
  date: string;
  total: number;
  itemCount: number;
  purchaseInput: CreatePurchaseInput;
}

export interface AddPartyProposalData {
  partyType: PartyType;
  name: string;
  urduName: string;
  phone: string;
  city: string;
  openingBalance: number;
  partyInput: PartyInput;
}

export interface RecordPaymentProposalData {
  partyId: string;
  partyName: string;
  partyType: PartyType;
  partyPhone: string;
  amount: number;
  mode: PaymentMode;
  date: string;
  reference: string;
  currentBalance: number;
  projectedBalance: number;
  paymentInput: PaymentInput;
}

export interface AddExpenseProposalData {
  category: ExpenseCategory;
  amount: number;
  mode: PaymentMode;
  date: string;
  description: string;
  expenseInput: ExpenseInput;
}

export interface ManageChequeProposalData {
  action: 'add' | 'clear' | 'bounce';
  chequeId?: string;
  chequeNo: string;
  bankName: string;
  partyName: string;
  direction: ChequeDirection;
  amount: number;
  dueDate: string;
  bounceReason?: string;
  chequeInput?: ChequeInput;
}

export interface SendTeamChatProposalData {
  threadStaffUid: string;
  threadStaffName: string;
  threadStaffRole: UserRole;
  text: string;
  linkedInvoiceId?: string;
}

export interface NavigateItemProposalData {
  targetView: ViewId;
  label: string;
  description: string;
  lowStockOnly?: boolean;
  accountsTab?: 'directory' | 'overdue' | 'cheques';
  invoiceId?: string;
}

export type ExtraSavedResult =
  | { kind: 'payment'; savedPayment: Payment; partyPhone: string }
  | { kind: 'generic'; summary: string };

const VALID_BULK_MODES = new Set<BulkPriceMode>([
  'percent_inc',
  'percent_dec',
  'fixed_inc',
  'fixed_dec',
]);
const VALID_ROUNDINGS = new Set<BulkPriceRounding>(['none', 'nearest_1', 'nearest_5']);
const VALID_PAYMENT_MODES = new Set<PaymentMode>(['Cash', 'Bank Transfer', 'Cheque']);
const VALID_VIEWS = new Set<ViewId>([
  'dashboard',
  'inventory',
  'sales',
  'purchases',
  'accounts',
  'reports',
  'tracking',
  'chat',
  'billPhotos',
  'orderSlips',
]);

function isIsoDate(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim());
}

function inDateRange(dateIso: string, fromDate?: string, toDate?: string): boolean {
  if (fromDate && dateIso < fromDate) return false;
  if (toDate && dateIso > toDate) return false;
  return true;
}

function normalizePaymentMode(raw: unknown): PaymentMode {
  const str = String(raw ?? 'Cash').trim().toLowerCase();
  if (str.includes('bank') || str.includes('online') || str.includes('transfer')) {
    return 'Bank Transfer';
  }
  if (str.includes('cheque') || str.includes('check') || str.includes('chq')) {
    return 'Cheque';
  }
  return 'Cash';
}

function normalizeExpenseCategory(raw: unknown): ExpenseCategory {
  const str = String(raw ?? '').trim().toLowerCase();
  if (str.includes('freight') || str.includes('mazdoor') || str.includes('bilti')) {
    return 'Freight / Mazdoori';
  }
  if (str.includes('rent') || str.includes('kiraya')) return 'Shop Rent';
  if (str.includes('elec') || str.includes('bijli') || str.includes('util')) {
    return 'Electricity & Utilities';
  }
  if (str.includes('fuel') || str.includes('petrol') || str.includes('transport')) {
    return 'Fuel / Transport';
  }
  if (str.includes('tea') || str.includes('chai') || str.includes('refresh')) {
    return 'Tea & Hospitality';
  }
  if (str.includes('salar') || str.includes('tankhwa')) return 'Staff Salaries';
  if (str.includes('maint') || str.includes('repair')) return 'Maintenance';
  const exact = EXPENSE_CATEGORIES.find((c) => c.toLowerCase() === str);
  return exact ?? 'Miscellaneous';
}

function resolveCanonicalBrand(products: Product[], rawBrand: string): string {
  const needle = rawBrand.trim().toLowerCase();
  if (!needle || needle === 'all') return 'All';
  const hit = products.find((p) => (p.brand ?? '').trim().toLowerCase() === needle);
  return hit?.brand?.trim() || rawBrand.trim();
}

function resolveCanonicalCategory(products: Product[], rawCategory: string): string {
  const needle = rawCategory.trim().toLowerCase();
  if (!needle || needle === 'all') return 'All';
  const hit = products.find((p) => p.category.trim().toLowerCase() === needle);
  return hit?.category.trim() || rawCategory.trim();
}

// =========================================================================
// 7 NEW DETERMINISTIC READ TOOLS
// =========================================================================

export function findZeroPriceOrCostProductsTool(
  state: AppState,
  args: { brand?: string; limit?: number },
) {
  const brandNeedle = String(args.brand ?? '').trim().toLowerCase();
  const maxItems = Math.max(1, Math.min(20, Math.round(Number(args.limit) || 20)));

  const matched = state.products.filter((p) => {
    if (brandNeedle && !(p.brand ?? '').toLowerCase().includes(brandNeedle)) return false;
    return p.rate <= 0 || p.costPrice <= 0;
  });

  const zeroSaleCount = matched.filter((p) => p.rate <= 0).length;
  const zeroCostCount = matched.filter((p) => p.costPrice <= 0).length;

  return {
    totalFlaggedCount: matched.length,
    zeroSalePriceCount: zeroSaleCount,
    zeroCostPriceCount: zeroCostCount,
    items: matched.slice(0, maxItems).map((p) => ({
      id: p.id,
      code: p.code || p.sku,
      name: p.name,
      brand: p.brand ?? '',
      stockQty: roundMoney(p.stockQty),
      salePrice: roundMoney(p.rate),
      costPrice: roundMoney(p.costPrice),
    })),
  };
}

export function searchInvoicesAndReturnsTool(
  state: AppState,
  args: { query?: string; fromDate?: string; toDate?: string },
) {
  const q = String(args.query ?? '').trim().toLowerCase();
  const fromDate = isIsoDate(args.fromDate) ? args.fromDate.trim() : '';
  const toDate = isIsoDate(args.toDate) ? args.toDate.trim() : '';

  const invoices = state.invoices
    .filter((inv) => {
      if (!inDateRange(inv.date, fromDate, toDate)) return false;
      if (!q) return true;
      return (
        inv.invoiceNo.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.id.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const returns = state.salesReturns
    .filter((sr) => {
      if (!inDateRange(sr.date, fromDate, toDate)) return false;
      if (!q) return true;
      return (
        sr.returnNo.toLowerCase().includes(q) ||
        sr.invoiceNo.toLowerCase().includes(q) ||
        sr.customerName.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  return {
    invoiceCount: invoices.length,
    invoicesTotalPkr: roundMoney(invoices.reduce((s, i) => s + i.total, 0)),
    recentInvoices: invoices.slice(0, 12).map((i) => ({
      id: i.id,
      invoiceNo: i.invoiceNo,
      date: i.date,
      customerName: i.customerName,
      total: roundMoney(i.total),
      itemCount: i.items.length,
      approvalStatus: i.approvalStatus ?? 'approved',
    })),
    returnCount: returns.length,
    returnsTotalPkr: roundMoney(returns.reduce((s, r) => s + r.total, 0)),
    recentReturns: returns.slice(0, 8).map((r) => ({
      id: r.id,
      returnNo: r.returnNo,
      invoiceNo: r.invoiceNo,
      date: r.date,
      customerName: r.customerName,
      condition: r.condition ?? 'resellable',
      total: roundMoney(r.total),
    })),
  };
}

export function getPurchasesSummaryTool(
  state: AppState,
  args: { fromDate?: string; toDate?: string },
) {
  const fromDate = isIsoDate(args.fromDate) ? args.fromDate.trim() : '';
  const toDate = isIsoDate(args.toDate) ? args.toDate.trim() : '';

  const filtered = state.purchases
    .filter((p) => inDateRange(p.date, fromDate, toDate))
    .sort((a, b) => b.date.localeCompare(a.date));

  const bySupplier = new Map<string, { supplierName: string; billCount: number; totalPkr: number }>();
  for (const pur of filtered) {
    const key = pur.supplierId || pur.supplierName;
    const prev = bySupplier.get(key) ?? {
      supplierName: pur.supplierName,
      billCount: 0,
      totalPkr: 0,
    };
    prev.billCount += 1;
    prev.totalPkr = roundMoney(prev.totalPkr + pur.total);
    bySupplier.set(key, prev);
  }

  return {
    fromDate,
    toDate,
    purchaseCount: filtered.length,
    totalPurchasesPkr: roundMoney(filtered.reduce((s, p) => s + p.total, 0)),
    supplierBreakdown: Array.from(bySupplier.values())
      .sort((a, b) => b.totalPkr - a.totalPkr)
      .slice(0, 10),
    recentBills: filtered.slice(0, 10).map((p) => ({
      id: p.id,
      billNo: p.billNo,
      supplierName: p.supplierName,
      supplierRefNo: p.supplierRefNo,
      date: p.date,
      total: roundMoney(p.total),
      itemCount: p.items.length,
    })),
  };
}

export function getDailyCashBookTool(
  state: AppState,
  args: { date?: string },
  todayIso = getTodayIso(),
) {
  const targetDate = isIsoDate(args.date) ? args.date.trim() : todayIso;
  const closing = buildDailyClosingSummary(state, targetDate);
  const cashBook = buildDailyCashBook(state, targetDate);
  return {
    date: targetDate,
    invoiceCount: closing.invoiceCount,
    grossSales: closing.grossSales,
    totalDiscounts: closing.totalDiscounts,
    returnsTotal: closing.returnsTotal,
    netSalesAfterReturns: closing.netSalesAfterReturns,
    cashCollectedToday: closing.cashCollectedToday,
    bankCollectedToday: closing.bankCollectedToday,
    creditAddedToday: closing.creditAddedToday,
    openingCash: cashBook.openingCash,
    totalCashIn: cashBook.totalCashIn,
    totalCashOut: cashBook.totalCashOut,
    totalExpensesToday: cashBook.totalExpensesToday,
    closingCashInHand: cashBook.closingCash,
  };
}

export function getFieldVisitsSummaryTool(
  ctx: AdminAgentContextData,
  args: { staffName?: string; city?: string; days?: number },
  todayIso = getTodayIso(),
) {
  const visits = ctx.fieldVisits ?? [];
  const staffNeedle = String(args.staffName ?? '').trim().toLowerCase();
  const cityNeedle = String(args.city ?? '').trim().toLowerCase();
  const days = Math.max(1, Math.min(90, Math.round(Number(args.days) || 7)));
  const cutoffMs = Date.parse(`${todayIso}T23:59:59.999Z`) - days * 86_400_000;

  const filtered = visits
    .filter((v) => {
      if (staffNeedle && !v.staffName.toLowerCase().includes(staffNeedle)) return false;
      if (cityNeedle && !v.city.toLowerCase().includes(cityNeedle)) return false;
      const ts = Date.parse(v.timestamp || v.createdAt);
      if (Number.isFinite(ts) && ts < cutoffMs) return false;
      return true;
    })
    .sort((a, b) => (b.timestamp || b.createdAt).localeCompare(a.timestamp || a.createdAt));

  const latestByStaff = new Map<string, FieldVisit>();
  for (const v of filtered) {
    if (!latestByStaff.has(v.uid)) latestByStaff.set(v.uid, v);
  }

  return {
    daysLookback: days,
    totalVisits: filtered.length,
    latestLocations: Array.from(latestByStaff.values()).map((v) => ({
      staffName: v.staffName,
      role: v.role,
      city: v.city,
      partyName: v.partyName,
      areaNote: v.areaNote,
      timestamp: v.timestamp,
      mapsUrl: buildGoogleMapsUrl(v.lat, v.lng),
    })),
    recentTimeline: filtered.slice(0, 15).map((v) => ({
      staffName: v.staffName,
      city: v.city,
      partyName: v.partyName,
      areaNote: v.areaNote,
      timestamp: v.timestamp,
      mapsUrl: buildGoogleMapsUrl(v.lat, v.lng),
    })),
  };
}

export function getTeamChatDigestTool(
  ctx: AdminAgentContextData,
  args: { staffName?: string; role?: string },
) {
  const threads = buildStaffChatThreads(ctx.staffMessages ?? [], ctx.workspaceUsers ?? []);
  const staffNeedle = String(args.staffName ?? '').trim().toLowerCase();
  const roleNeedle = String(args.role ?? '').trim().toLowerCase();

  const filtered = threads.filter((t) => {
    if (staffNeedle && !t.staffName.toLowerCase().includes(staffNeedle)) return false;
    if (roleNeedle && t.role.toLowerCase() !== roleNeedle) return false;
    return true;
  });

  const totalUnreadForAdmin = filtered.reduce((s, t) => s + t.unreadForAdmin, 0);

  return {
    threadCount: filtered.length,
    totalUnreadForAdmin,
    threads: filtered.slice(0, 15).map((t) => ({
      staffUid: t.staffUid,
      staffName: t.staffName,
      role: t.role,
      active: t.active,
      unreadForAdmin: t.unreadForAdmin,
      lastMessageAt: t.lastMessageAt,
      lastMessages: t.messages.slice(-3).map((m) => ({
        senderName: m.senderName,
        senderRole: m.senderRole,
        text: m.text.slice(0, 180),
        createdAt: m.createdAt,
      })),
    })),
  };
}

export function getPendingSlipsAndBillPhotosTool(ctx: AdminAgentContextData) {
  const pendingSlips = (ctx.orderSlips ?? []).filter((s) => s.status === 'pending');
  const pendingPhotos = (ctx.billPhotoSubmissions ?? []).filter((p) => p.status === 'pending');

  return {
    pendingOrderSlipsCount: pendingSlips.length,
    pendingOrderSlips: pendingSlips.slice(0, 15).map((s) => ({
      id: s.id,
      staffName: s.staffName,
      staffRole: s.staffRole,
      partyName: s.partyName,
      note: s.note,
      createdAt: s.createdAt,
    })),
    pendingBillPhotosCount: pendingPhotos.length,
    pendingBillPhotos: pendingPhotos.slice(0, 15).map((p) => ({
      id: p.id,
      createdByName: p.createdByName,
      createdByRole: p.createdByRole,
      customerHint: p.customerHint ?? '',
      cityHint: p.cityHint ?? '',
      note: p.note ?? '',
      createdAt: p.createdAt,
    })),
  };
}

// =========================================================================
// 12 NEW APPROVAL-GATED PROPOSAL BUILDERS (ZERO DELETE TOOLS)
// =========================================================================

export function buildAddProductProposal(args: Record<string, unknown>): ToolExecutionOutcome {
  const name = String(args.name ?? '').trim().slice(0, 160);
  const salePrice = roundMoney(Math.max(0, Number(args.salePrice) || 0));
  if (!name) {
    return {
      observation: { ok: false, error: 'Product name is required.' },
      resultSummary: 'Missing product name',
    };
  }
  const costPrice = roundMoney(Math.max(0, Number(args.costPrice) || 0));
  const stockQty = roundMoney(Math.max(0, Number(args.stockQty) || 0));
  const brand = String(args.brand ?? '').trim().slice(0, 80);
  const category = String(args.category ?? 'Fittings').trim().slice(0, 80) || 'Fittings';
  const unit = String(args.unit ?? 'Pcs').trim().slice(0, 32) || 'Pcs';
  const code = String(args.code ?? '').trim().slice(0, 60);
  const urduName = String(args.urduName ?? '').trim().slice(0, 160);
  const lowStockThreshold = roundMoney(Math.max(0, Number(args.lowStockThreshold ?? 10)));
  const trackQuantity = args.trackQuantity !== false;

  const productInput: ProductInput = {
    code,
    sku: code,
    name,
    urduName,
    brand,
    category,
    unit,
    stockQty,
    costPrice,
    rate: salePrice,
    lowStockThreshold,
    trackQuantity,
  };

  return {
    proposal: {
      id: createId('prop'),
      kind: 'add_product',
      status: 'pending',
      data: {
        productInput,
        summaryName: name,
        brand,
        category,
        unit,
        salePrice,
        costPrice,
        stockQty,
        trackQuantity,
      },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      message: 'Add Product Confirmation Card shown. Admin must click "Approve & Save".',
    },
    resultSummary: `Proposed new product: ${name} (Rs. ${salePrice})`,
  };
}

export function buildUpdateProductProposal(
  state: AppState,
  args: Record<string, unknown>,
): ToolExecutionOutcome {
  const productId = String(args.productId ?? '').trim();
  const product = state.products.find(
    (p) =>
      p.id === productId ||
      p.code.toLowerCase() === productId.toLowerCase() ||
      p.sku.toLowerCase() === productId.toLowerCase(),
  );
  if (!product) {
    return {
      observation: { ok: false, error: `Product "${productId}" not found. Call search_products first.` },
      resultSummary: `Product not found: ${productId}`,
    };
  }

  const nextRate =
    args.salePrice !== undefined ? roundMoney(Math.max(0, Number(args.salePrice))) : product.rate;
  const nextCost =
    args.costPrice !== undefined
      ? roundMoney(Math.max(0, Number(args.costPrice)))
      : product.costPrice;
  const nextThreshold =
    args.lowStockThreshold !== undefined
      ? roundMoney(Math.max(0, Number(args.lowStockThreshold)))
      : product.lowStockThreshold;
  const nextBrand =
    args.brand !== undefined ? String(args.brand).trim().slice(0, 80) : product.brand ?? '';
  const nextCategory =
    args.category !== undefined
      ? String(args.category).trim().slice(0, 80) || product.category
      : product.category;
  const nextUnit =
    args.unit !== undefined ? String(args.unit).trim().slice(0, 32) || product.unit : product.unit;
  const nextTrack =
    args.trackQuantity !== undefined ? Boolean(args.trackQuantity) : product.trackQuantity !== false;
  const nextSaleDisc =
    args.defaultSaleDiscount !== undefined
      ? clampDiscountPercent(Number(args.defaultSaleDiscount))
      : clampDiscountPercent(product.defaultSaleDiscount);

  const diffs: Array<{ field: string; before: string; after: string }> = [];
  if (nextRate !== product.rate) {
    diffs.push({ field: 'Sale Price', before: `Rs. ${product.rate}`, after: `Rs. ${nextRate}` });
  }
  if (nextCost !== product.costPrice) {
    diffs.push({ field: 'Cost Price', before: `Rs. ${product.costPrice}`, after: `Rs. ${nextCost}` });
  }
  if (nextThreshold !== product.lowStockThreshold) {
    diffs.push({ field: 'Low Stock Alert', before: String(product.lowStockThreshold), after: String(nextThreshold) });
  }
  if (nextBrand !== (product.brand ?? '')) {
    diffs.push({ field: 'Brand', before: product.brand || '-', after: nextBrand || '-' });
  }
  if (nextCategory !== product.category) {
    diffs.push({ field: 'Category', before: product.category, after: nextCategory });
  }
  if (nextUnit !== product.unit) {
    diffs.push({ field: 'Unit', before: product.unit, after: nextUnit });
  }
  if (nextTrack !== (product.trackQuantity !== false)) {
    diffs.push({ field: 'Track Qty', before: String(product.trackQuantity !== false), after: String(nextTrack) });
  }
  if (nextSaleDisc !== clampDiscountPercent(product.defaultSaleDiscount)) {
    diffs.push({
      field: 'Default Sale Dis%',
      before: `${clampDiscountPercent(product.defaultSaleDiscount)}%`,
      after: `${nextSaleDisc}%`,
    });
  }

  if (diffs.length === 0) {
    return {
      observation: { ok: false, error: 'No fields changed compared to current product values.' },
      resultSummary: 'No changes detected',
    };
  }

  const productInput: ProductInput = {
    id: product.id,
    code: product.code || product.sku,
    sku: product.sku || product.code,
    name: product.name,
    urduName: product.urduName,
    brand: nextBrand,
    packing: product.packing,
    category: nextCategory,
    unit: nextUnit,
    stockQty: product.stockQty,
    costPrice: nextCost,
    rate: nextRate,
    lowStockThreshold: nextThreshold,
    trackQuantity: nextTrack,
    defaultSaleDiscount: nextSaleDisc,
    defaultPurchaseDiscount: product.defaultPurchaseDiscount,
    preferredSupplierId: product.preferredSupplierId,
    kgPerPcs: product.kgPerPcs,
  };

  return {
    proposal: {
      id: createId('prop'),
      kind: 'update_product',
      status: 'pending',
      data: {
        productId: product.id,
        productName: product.name,
        code: product.code || product.sku,
        diffs,
        productInput,
      },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      diffCount: diffs.length,
      message: 'Update Product Confirmation Card shown. Admin must click "Approve & Save".',
    },
    resultSummary: `Proposed update on ${product.name} (${diffs.length} field changes)`,
  };
}

export function buildBulkPriceUpdateProposal(
  state: AppState,
  args: Record<string, unknown>,
): ToolExecutionOutcome {
  const rawMode = String(args.mode ?? '').trim() as BulkPriceMode;
  if (!VALID_BULK_MODES.has(rawMode)) {
    return {
      observation: {
        ok: false,
        error: 'Invalid mode. Use percent_inc, percent_dec, fixed_inc, or fixed_dec.',
      },
      resultSummary: `Invalid bulk mode: ${rawMode}`,
    };
  }
  const amount = roundMoney(Math.max(0, Number(args.amount) || 0));
  if (amount <= 0) {
    return {
      observation: { ok: false, error: 'Amount must be greater than 0.' },
      resultSummary: 'Invalid bulk amount',
    };
  }
  const rawRounding = String(args.rounding ?? 'none').trim() as BulkPriceRounding;
  const rounding: BulkPriceRounding = VALID_ROUNDINGS.has(rawRounding) ? rawRounding : 'none';
  const brand = resolveCanonicalBrand(state.products, String(args.brand ?? 'All'));
  const category = resolveCanonicalCategory(state.products, String(args.category ?? 'All'));

  const previewRows = previewBulkPriceUpdate(state.products, category, rawMode, amount, rounding, brand);
  const changed = previewRows.filter((r) => r.diff !== 0);
  if (changed.length === 0) {
    return {
      observation: {
        ok: false,
        error: `No products matched brand="${brand}" / category="${category}" with a rate change.`,
      },
      resultSummary: '0 products affected',
    };
  }

  return {
    proposal: {
      id: createId('prop'),
      kind: 'bulk_price_update',
      status: 'pending',
      data: {
        brand,
        category,
        mode: rawMode,
        amount,
        rounding,
        affectedCount: changed.length,
        samples: changed.slice(0, 6).map((r) => ({
          name: r.product.name,
          oldRate: roundMoney(r.oldRate),
          newRate: roundMoney(r.newRate),
          diff: roundMoney(r.diff),
        })),
      },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      affectedCount: changed.length,
      message: `Bulk Price Update card shown for ${changed.length} products. Admin must click "Approve & Save".`,
    },
    resultSummary: `Proposed bulk price update: ${changed.length} products (${brand}/${category})`,
  };
}

export function buildToggleTrackQuantityProposal(
  state: AppState,
  args: Record<string, unknown>,
): ToolExecutionOutcome {
  if (typeof args.trackQuantity !== 'boolean') {
    return {
      observation: { ok: false, error: 'trackQuantity boolean (true/false) is required.' },
      resultSummary: 'Missing trackQuantity',
    };
  }
  const targetTrack = args.trackQuantity;
  const rawIds = Array.isArray(args.productIds)
    ? args.productIds.map((x) => String(x).trim()).filter(Boolean)
    : [];
  const brand = resolveCanonicalBrand(state.products, String(args.brand ?? 'All'));
  const category = resolveCanonicalCategory(state.products, String(args.category ?? 'All'));

  const targets =
    rawIds.length > 0
      ? state.products.filter((p) => rawIds.includes(p.id) || rawIds.includes(p.code))
      : state.products.filter((p) => matchesBulkPriceScope(p, category, brand));

  if (targets.length === 0) {
    return {
      observation: { ok: false, error: 'No products matched the specified scope.' },
      resultSummary: 'No matching products',
    };
  }

  const scopeLabel =
    rawIds.length > 0
      ? `${targets.length} selected SKU(s)`
      : `Brand: ${brand} · Category: ${category}`;

  return {
    proposal: {
      id: createId('prop'),
      kind: 'toggle_track_quantity',
      status: 'pending',
      data: {
        productIds: targets.map((p) => p.id),
        targetTrackQuantity: targetTrack,
        scopeLabel,
        affectedCount: targets.length,
        sampleNames: targets.slice(0, 6).map((p) => p.name),
      },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      affectedCount: targets.length,
      message: 'Track Quantity confirmation card shown. Admin must click "Approve & Save".',
    },
    resultSummary: `Proposed trackQuantity=${targetTrack} for ${targets.length} items`,
  };
}

export function buildSalesReturnProposal(
  state: AppState,
  args: Record<string, unknown>,
  todayIso = getTodayIso(),
): ToolExecutionOutcome {
  const ref = String(args.invoiceId ?? '').trim().toLowerCase();
  const invoice = state.invoices.find(
    (inv) =>
      inv.id.toLowerCase() === ref ||
      inv.invoiceNo.toLowerCase() === ref ||
      inv.customerName.toLowerCase().includes(ref),
  );
  if (!invoice) {
    return {
      observation: { ok: false, error: `Invoice "${args.invoiceId}" not found. Call search_invoices_and_returns first.` },
      resultSummary: `Invoice not found: ${args.invoiceId}`,
    };
  }
  const rawItems = Array.isArray(args.items) ? args.items : [];
  if (rawItems.length === 0) {
    return {
      observation: { ok: false, error: 'At least one return item is required.' },
      resultSummary: 'Missing return items',
    };
  }
  const condition = String(args.condition ?? 'resellable').toLowerCase() === 'damaged'
    ? 'damaged'
    : 'resellable';
  const date = isIsoDate(args.date) ? args.date.trim() : todayIso;
  const reason = String(args.reason ?? 'Customer return').trim().slice(0, 200);

  const builtDrafts = [];
  for (const r of rawItems) {
    if (!r || typeof r !== 'object') continue;
    const item = r as Record<string, unknown>;
    const qty = roundMoney(Math.max(0, Number(item.quantity ?? 0)));
    if (qty <= 0) continue;
    const prodId = String(item.productId ?? '').trim();
    const prodName = String(item.productName ?? '').trim();
    const matchedInvLine =
      invoice.items.find((li) => prodId && li.productId === prodId) ??
      invoice.items.find((li) => prodName && li.productName.toLowerCase().includes(prodName.toLowerCase())) ??
      invoice.items[0];
    const rate =
      Number(item.rate) > 0 ? roundMoney(Number(item.rate)) : matchedInvLine?.rate ?? 0;
    builtDrafts.push({
      id: createId('li'),
      productId: matchedInvLine?.productId || prodId,
      productName: matchedInvLine?.productName || prodName || 'Returned item',
      urduName: matchedInvLine?.urduName ?? '',
      unit: matchedInvLine?.unit || 'Pcs',
      quantity: qty,
      rate,
      taxPercent: 0,
      discountPercent: 0,
      discount: 0,
    });
  }

  if (builtDrafts.length === 0) {
    return {
      observation: { ok: false, error: 'No valid return line items with quantity > 0.' },
      resultSummary: 'No valid return items',
    };
  }

  const totals = calculateDocumentTotals(builtDrafts);
  const returnInput: CreateSalesReturnInput = {
    invoiceId: invoice.id,
    date,
    reason,
    condition,
    items: builtDrafts,
  };

  return {
    proposal: {
      id: createId('prop'),
      kind: 'sales_return',
      status: 'pending',
      data: {
        invoiceId: invoice.id,
        invoiceNo: invoice.invoiceNo,
        customerName: invoice.customerName,
        condition,
        reason,
        date,
        total: totals.total,
        itemCount: builtDrafts.length,
        returnInput,
      },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      total: totals.total,
      message: 'Sales Return Confirmation Card shown. Admin must click "Approve & Save".',
    },
    resultSummary: `Proposed sales return on Inv #${invoice.invoiceNo}: Rs. ${totals.total}`,
  };
}

export function buildPurchaseStockInProposal(
  state: AppState,
  args: Record<string, unknown>,
  todayIso = getTodayIso(),
): ToolExecutionOutcome {
  const reqSupId = String(args.supplierId ?? '').trim();
  const reqSupName = String(args.supplierName ?? '').trim();
  let supplier = reqSupId
    ? state.parties.find((p) => p.type === 'supplier' && p.id === reqSupId) ?? null
    : null;
  if (!supplier && reqSupName) {
    const fuzzy = fuzzyMatchParty(reqSupName, state.parties, 'supplier');
    if (fuzzy.party) supplier = fuzzy.party;
  }
  if (!supplier) {
    return {
      observation: {
        ok: false,
        error: 'Supplier not found. Call search_customers(partyType="supplier") first or add supplier.',
      },
      resultSummary: 'Supplier not found',
    };
  }

  const rawItems = Array.isArray(args.items) ? args.items : [];
  const lineDrafts = [];
  for (const r of rawItems) {
    if (!r || typeof r !== 'object') continue;
    const item = r as Record<string, unknown>;
    const reqProdId = String(item.productId ?? '').trim();
    const reqProdName = String(item.productName ?? '').trim();
    let product = reqProdId
      ? state.products.find((p) => p.id === reqProdId || p.code === reqProdId) ?? null
      : null;
    if (!product && reqProdName) {
      const m = fuzzyMatchProduct(
        { rawName: reqProdName, urduName: '', brand: '', productCode: reqProdId },
        state.products,
      );
      product = m.product;
    }
    if (!product) {
      return {
        observation: { ok: false, error: `Product "${reqProdName || reqProdId}" not found.` },
        resultSummary: `Product not found: ${reqProdName || reqProdId}`,
      };
    }
    const qty = roundMoney(Math.max(0, Number(item.quantity ?? 0)));
    const rate = roundMoney(Math.max(0, Number(item.rate ?? product.costPrice ?? 0)));
    if (qty <= 0 || rate <= 0) {
      return {
        observation: { ok: false, error: `Invalid qty/cost rate for "${product.name}".` },
        resultSummary: `Invalid qty/rate for ${product.name}`,
      };
    }
    const disPct = clampDiscountPercent(Number(item.discountPercent ?? 0));
    const disAmt = roundMoney((qty * rate * disPct) / 100);
    lineDrafts.push({
      id: createId('li'),
      productId: product.id,
      productName: product.name,
      urduName: product.urduName,
      unit: product.unit || 'Pcs',
      quantity: qty,
      rate,
      taxPercent: 0,
      discountPercent: disPct,
      discount: disAmt,
    });
  }

  if (lineDrafts.length === 0) {
    return {
      observation: { ok: false, error: 'At least one purchase item is required.' },
      resultSummary: 'Missing purchase items',
    };
  }

  const totals = calculateDocumentTotals(lineDrafts);
  const date = isIsoDate(args.date) ? args.date.trim() : todayIso;
  const supplierRefNo = String(args.supplierRefNo ?? '').trim().slice(0, 80);
  const notes = String(args.notes ?? '').trim().slice(0, 300);

  const purchaseInput: CreatePurchaseInput = {
    supplierId: supplier.id,
    supplierRefNo,
    date,
    notes,
    items: lineDrafts,
    canUpdateCostPrice: true,
  };

  return {
    proposal: {
      id: createId('prop'),
      kind: 'purchase_stock_in',
      status: 'pending',
      data: {
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierRefNo,
        date,
        total: totals.total,
        itemCount: lineDrafts.length,
        purchaseInput,
      },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      total: totals.total,
      message: 'Purchase (Stock In) Confirmation Card shown. Admin must click "Approve & Save".',
    },
    resultSummary: `Proposed purchase from ${supplier.name}: Rs. ${totals.total}`,
  };
}

export function buildAddPartyProposal(args: Record<string, unknown>): ToolExecutionOutcome {
  const type: PartyType = String(args.type ?? 'customer').toLowerCase() === 'supplier' ? 'supplier' : 'customer';
  const name = String(args.name ?? '').trim().slice(0, 160);
  if (!name) {
    return {
      observation: { ok: false, error: 'Party name is required.' },
      resultSummary: 'Missing party name',
    };
  }
  const urduName = String(args.urduName ?? '').trim().slice(0, 160);
  const phone = String(args.phone ?? '').trim().slice(0, 40);
  const city = String(args.city ?? '').trim().slice(0, 80);
  const address = String(args.address ?? '').trim().slice(0, 240);
  const openingBalance = roundMoney(Number(args.openingBalance ?? 0) || 0);
  const creditTermsDays = Math.max(0, Math.round(Number(args.creditTermsDays ?? 0) || 0));

  const partyInput: PartyInput = {
    type,
    name,
    urduName,
    phone,
    city,
    address,
    openingBalance,
    creditTermsDays,
  };

  return {
    proposal: {
      id: createId('prop'),
      kind: 'add_party',
      status: 'pending',
      data: { partyType: type, name, urduName, phone, city, openingBalance, partyInput },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      message: `Add ${type} Confirmation Card shown. Admin must click "Approve & Save".`,
    },
    resultSummary: `Proposed new ${type}: ${name}`,
  };
}

export function buildRecordPaymentProposal(
  state: AppState,
  args: Record<string, unknown>,
  todayIso = getTodayIso(),
): ToolExecutionOutcome {
  const reqId = String(args.partyId ?? '').trim();
  const reqName = String(args.partyName ?? '').trim();
  let party = reqId ? state.parties.find((p) => p.id === reqId) ?? null : null;
  if (!party && reqName) {
    const lc = reqName.toLowerCase();
    party = state.parties.find((p) => p.name.toLowerCase().includes(lc)) ?? null;
  }
  if (!party) {
    return {
      observation: { ok: false, error: 'Party not found. Call search_customers(partyType="all") first.' },
      resultSummary: 'Party not found',
    };
  }
  const amount = roundMoney(Math.max(0, Number(args.amount) || 0));
  if (amount <= 0) {
    return {
      observation: { ok: false, error: 'Payment amount must be greater than 0.' },
      resultSummary: 'Invalid payment amount',
    };
  }
  const mode = VALID_PAYMENT_MODES.has(args.mode as PaymentMode)
    ? (args.mode as PaymentMode)
    : normalizePaymentMode(args.mode);
  const date = isIsoDate(args.date) ? args.date.trim() : todayIso;
  const reference = String(args.reference ?? '').trim().slice(0, 120);
  const notes = String(args.notes ?? '').trim().slice(0, 300);

  const currentBalance = computePartyBalance(
    party,
    state.invoices,
    state.purchases,
    state.payments,
    state.salesReturns,
  );
  const projectedBalance = roundMoney(currentBalance - amount);

  const paymentInput: PaymentInput = {
    partyId: party.id,
    date,
    amount,
    mode,
    reference,
    notes,
  };

  return {
    proposal: {
      id: createId('prop'),
      kind: 'record_payment_or_receipt',
      status: 'pending',
      data: {
        partyId: party.id,
        partyName: party.name,
        partyType: party.type,
        partyPhone: party.phone,
        amount,
        mode,
        date,
        reference,
        currentBalance,
        projectedBalance,
        paymentInput,
      },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      currentBalance,
      projectedBalance,
      message: 'Payment/Receipt Confirmation Card shown. Admin must click "Approve & Save".',
    },
    resultSummary: `Proposed ${party.type === 'customer' ? 'receipt' : 'payment'}: ${party.name} Rs. ${amount}`,
  };
}

export function buildAddExpenseProposal(
  args: Record<string, unknown>,
  todayIso = getTodayIso(),
): ToolExecutionOutcome {
  const amount = roundMoney(Math.max(0, Number(args.amount) || 0));
  if (amount <= 0) {
    return {
      observation: { ok: false, error: 'Expense amount must be greater than 0.' },
      resultSummary: 'Invalid expense amount',
    };
  }
  const category = normalizeExpenseCategory(args.category || args.description);
  const mode = normalizePaymentMode(args.mode);
  const date = isIsoDate(args.date) ? args.date.trim() : todayIso;
  const description = String(args.description ?? category).trim().slice(0, 240) || category;

  const expenseInput: ExpenseInput = {
    date,
    category,
    amount,
    mode,
    description,
  };

  return {
    proposal: {
      id: createId('prop'),
      kind: 'add_shop_expense',
      status: 'pending',
      data: { category, amount, mode, date, description, expenseInput },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      message: 'Shop Expense Confirmation Card shown. Admin must click "Approve & Save".',
    },
    resultSummary: `Proposed expense: ${category} Rs. ${amount}`,
  };
}

export function buildManageChequeProposal(
  state: AppState,
  args: Record<string, unknown>,
  todayIso = getTodayIso(),
): ToolExecutionOutcome {
  const action = String(args.action ?? '').trim().toLowerCase();
  const cheques = state.cheques ?? [];

  if (action === 'clear' || action === 'bounce') {
    const ref = String(args.chequeId ?? args.chequeNo ?? '').trim().toLowerCase();
    const cheque = cheques.find(
      (c) => c.id.toLowerCase() === ref || c.chequeNo.toLowerCase() === ref,
    );
    if (!cheque) {
      return {
        observation: { ok: false, error: `Cheque "${ref}" not found. Call get_pdc_cash_forecast first.` },
        resultSummary: `Cheque not found: ${ref}`,
      };
    }
    if (cheque.status !== 'Pending') {
      return {
        observation: { ok: false, error: `Cheque #${cheque.chequeNo} is already ${cheque.status}.` },
        resultSummary: `Cheque already ${cheque.status}`,
      };
    }
    return {
      proposal: {
        id: createId('prop'),
        kind: 'manage_pdc_cheque',
        status: 'pending',
        data: {
          action,
          chequeId: cheque.id,
          chequeNo: cheque.chequeNo,
          bankName: cheque.bankName,
          partyName: cheque.partyName,
          direction: cheque.direction,
          amount: cheque.amount,
          dueDate: cheque.dueDate,
          bounceReason: String(args.bounceReason ?? '').trim().slice(0, 200),
        },
      },
      observation: {
        ok: true,
        proposalReady: true,
        saved: false,
        message: `Cheque ${action} Confirmation Card shown. Admin must click "Approve & Save".`,
      },
      resultSummary: `Proposed ${action} cheque #${cheque.chequeNo}`,
    };
  }

  if (action === 'add') {
    const reqPartyId = String(args.partyId ?? '').trim();
    const reqPartyName = String(args.partyName ?? '').trim();
    let party = reqPartyId ? state.parties.find((p) => p.id === reqPartyId) ?? null : null;
    if (!party && reqPartyName) {
      const lc = reqPartyName.toLowerCase();
      party = state.parties.find((p) => p.name.toLowerCase().includes(lc)) ?? null;
    }
    if (!party) {
      return {
        observation: { ok: false, error: 'Party not found for PDC cheque.' },
        resultSummary: 'Party not found',
      };
    }
    const chequeNo = String(args.chequeNo ?? '').trim();
    const bankName = String(args.bankName ?? '').trim();
    const amount = roundMoney(Math.max(0, Number(args.amount) || 0));
    if (!chequeNo || !bankName || amount <= 0) {
      return {
        observation: { ok: false, error: 'chequeNo, bankName, and positive amount are required.' },
        resultSummary: 'Missing cheque fields',
      };
    }
    const direction: ChequeDirection =
      String(args.direction ?? (party.type === 'supplier' ? 'issued' : 'received')).toLowerCase() === 'issued'
        ? 'issued'
        : 'received';
    const issueDate = isIsoDate(args.issueDate) ? args.issueDate.trim() : todayIso;
    const dueDate = isIsoDate(args.dueDate) ? args.dueDate.trim() : issueDate;
    const remarks = String(args.remarks ?? '').trim().slice(0, 240);

    const chequeInput: ChequeInput = {
      chequeNo,
      bankName,
      partyId: party.id,
      direction,
      amount,
      issueDate,
      dueDate,
      remarks,
    };

    return {
      proposal: {
        id: createId('prop'),
        kind: 'manage_pdc_cheque',
        status: 'pending',
        data: {
          action: 'add',
          chequeNo,
          bankName,
          partyName: party.name,
          direction,
          amount,
          dueDate,
          chequeInput,
        },
      },
      observation: {
        ok: true,
        proposalReady: true,
        saved: false,
        message: 'Add PDC Cheque Confirmation Card shown. Admin must click "Approve & Save".',
      },
      resultSummary: `Proposed PDC #${chequeNo} (${bankName}) Rs. ${amount}`,
    };
  }

  return {
    observation: { ok: false, error: 'action must be "add", "clear", or "bounce".' },
    resultSummary: `Invalid cheque action: ${action}`,
  };
}

export function buildSendTeamChatProposal(
  ctx: AdminAgentContextData,
  args: Record<string, unknown>,
): ToolExecutionOutcome {
  const text = String(args.text ?? '').trim().slice(0, 1000);
  if (!text) {
    return {
      observation: { ok: false, error: 'Message text is required.' },
      resultSummary: 'Empty chat text',
    };
  }
  const threads = buildStaffChatThreads(ctx.staffMessages ?? [], ctx.workspaceUsers ?? []);
  const reqUid = String(args.staffUid ?? '').trim();
  const reqName = String(args.staffName ?? '').trim().toLowerCase();

  let target = reqUid ? threads.find((t) => t.staffUid === reqUid) : undefined;
  if (!target && reqName) {
    target = threads.find((t) => t.staffName.toLowerCase().includes(reqName));
  }
  if (!target) {
    return {
      observation: {
        ok: false,
        error: 'Staff thread not found. Call get_team_chat_digest first to see exact staffUid/staffName.',
      },
      resultSummary: 'Staff thread not found',
    };
  }

  const linkedInvoiceId = args.linkedInvoiceId ? String(args.linkedInvoiceId).trim().slice(0, 128) : undefined;

  return {
    proposal: {
      id: createId('prop'),
      kind: 'send_team_chat_message',
      status: 'pending',
      data: {
        threadStaffUid: target.staffUid,
        threadStaffName: target.staffName,
        threadStaffRole: target.role,
        text,
        linkedInvoiceId,
      },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      message: `Team Chat message card ready for ${target.staffName}. Admin must click "Approve & Send".`,
    },
    resultSummary: `Proposed chat message to ${target.staffName}`,
  };
}

export function buildNavigateToItemProposal(args: Record<string, unknown>): ToolExecutionOutcome {
  const rawView = String(args.targetView ?? 'dashboard').trim() as ViewId;
  const targetView: ViewId = VALID_VIEWS.has(rawView) ? rawView : 'dashboard';
  const label = String(args.label ?? `Open ${targetView}`).trim().slice(0, 80);
  const description = String(args.description ?? '').trim().slice(0, 160);
  const rawTab = String(args.accountsTab ?? '').trim();
  const accountsTab =
    rawTab === 'directory' || rawTab === 'overdue' || rawTab === 'cheques' ? rawTab : undefined;

  return {
    proposal: {
      id: createId('prop'),
      kind: 'navigate_to_item',
      status: 'pending',
      data: {
        targetView,
        label,
        description,
        lowStockOnly: args.lowStockOnly === true,
        accountsTab,
        invoiceId: args.invoiceId ? String(args.invoiceId).trim() : undefined,
      },
    },
    observation: {
      ok: true,
      proposalReady: true,
      saved: false,
      message: `1-click navigation button "${label}" displayed in chat.`,
    },
    resultSummary: `Navigation button: ${label}`,
  };
}
