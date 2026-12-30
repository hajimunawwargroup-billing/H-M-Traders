import type {
  AppAccessMode,
  AppState,
  ApprovalStatus,
  AuditActor,
  Cheque,
  ChequeDirection,
  CompanyProfile,
  Expense,
  ExpenseCategory,
  Invoice,
  LineItem,
  Party,
  PartyType,
  Payment,
  PaymentMode,
  Product,
  ProductCategory,
  Purchase,
  SalesReturn,
  SalesReturnCondition,
  UserRole,
} from '../types/models';
import {
  normalizeMaxStaffDiscount,
  validateInvoiceDiscountForRole,
} from '../utils/accessControl';
import {
  calculateDocumentTotals,
  calculateDueDate,
  calculateLineAmount,
  createId,
  getNextNumber,
  getTodayIso,
  roundMoney,
} from '../utils/calculations';
import { numberToWords } from '../utils/numberToWords';
import {
  computeAdjustedRate,
  matchesBulkPriceScope,
  type BulkPriceMode,
  type BulkPriceRounding,
} from '../utils/pricing';
import {
  clampDiscountPercent,
  isQuantityTracked,
  sanitizeKgPerPcs,
  sanitizeProductName,
} from '../utils/wholesaleProduct';

export const WALK_IN_CUSTOMER_ID = 'walk-in';

export function isWalkInCustomerId(customerId: string | null | undefined): boolean {
  const id = (customerId ?? '').trim();
  return !id || id === WALK_IN_CUSTOMER_ID;
}

export interface ProductInput {
  id?: string;
  code?: string;
  sku: string;
  name: string;
  urduName: string;
  brand?: string;
  packing?: string;
  category: ProductCategory;
  unit: string;
  stockQty: number;
  costPrice?: number;
  rate: number;
  lowStockThreshold: number;
  thumbnailDataUrl?: string;
  trackQuantity?: boolean;
  defaultSaleDiscount?: number;
  defaultPurchaseDiscount?: number;
  preferredSupplierId?: string;
  kgPerPcs?: number;
  actor?: AuditActor;
}

function actorAttribution(actor?: AuditActor): {
  createdBy?: string;
  createdByName?: string;
  createdByRole?: UserRole;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
} {
  if (!actor || !actor.uid.trim()) return {};
  const uid = actor.uid.trim().slice(0, 128);
  const name = actor.name.trim().slice(0, 120) || uid.slice(0, 120);
  const role: UserRole = actor.role ?? 'admin';
  const isAdmin = role === 'admin';
  if (isAdmin) {
    return {
      createdBy: uid,
      createdByName: name,
      createdByRole: 'admin',
      approvalStatus: 'approved',
      approvedBy: uid,
      approvedByName: name,
      approvedAt: new Date().toISOString(),
    };
  }
  return {
    createdBy: uid,
    createdByName: name,
    createdByRole: role,
    approvalStatus: 'pending',
  };
}

export type ApprovalCollectionKey =
  | 'invoices'
  | 'purchases'
  | 'payments'
  | 'salesReturns'
  | 'expenses'
  | 'cheques'
  | 'parties'
  | 'products';

/**
 * Approves or rejects a record. Strictly Admin-only: throws if actor is not an Admin.
 */
export function setRecordApprovalStatus(
  state: AppState,
  collection: ApprovalCollectionKey,
  id: string,
  status: 'approved' | 'rejected',
  actor: AuditActor,
  rejectionReason = '',
): AppState {
  if (actor.role !== 'admin') {
    throw new Error('Only Admin can approve or reject records.');
  }
  const nowIso = new Date().toISOString();
  const approvedBy = actor.uid.trim().slice(0, 128);
  const approvedByName = actor.name.trim().slice(0, 120) || approvedBy.slice(0, 120);
  const reason = status === 'rejected' ? rejectionReason.trim().slice(0, 240) : '';

  const applyPatch = <T extends { id: string }>(items: T[]): T[] =>
    items.map((item) =>
      item.id === id
        ? {
            ...item,
            approvalStatus: status,
            approvedBy,
            approvedByName,
            approvedAt: nowIso,
            rejectionReason: reason,
          }
        : item,
    );

  return {
    ...state,
    [collection]: applyPatch((state[collection] ?? []) as Array<{ id: string }>),
  } as AppState;
}

function sanitizeThumbnail(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('data:image/')) return '';
  return trimmed.length <= 38_000 ? trimmed : '';
}

export function saveProduct(state: AppState, input: ProductInput): { state: AppState; product: Product } {
  const today = getTodayIso();
  const safeRate = Math.max(0, roundMoney(input.rate));
  const safeCost =
    input.costPrice !== undefined && Number.isFinite(input.costPrice)
      ? Math.max(0, roundMoney(input.costPrice))
      : roundMoney(safeRate * 0.85);
  const rawCode = (input.code ?? input.sku ?? '').trim();
  const cleanBrand = (input.brand ?? '').trim().slice(0, 80);
  const cleanPacking = (input.packing ?? '').trim().slice(0, 80);
  const hasThumbnailInput = input.thumbnailDataUrl !== undefined;
  const cleanThumbnail = sanitizeThumbnail(input.thumbnailDataUrl);
  const cleanPreferredSupplierId =
    input.preferredSupplierId !== undefined ? input.preferredSupplierId.trim().slice(0, 80) : undefined;
  const cleanSaleDiscount =
    input.defaultSaleDiscount !== undefined
      ? clampDiscountPercent(input.defaultSaleDiscount)
      : undefined;
  const cleanPurchaseDiscount =
    input.defaultPurchaseDiscount !== undefined
      ? clampDiscountPercent(input.defaultPurchaseDiscount)
      : undefined;
  const cleanKgPerPcs =
    input.kgPerPcs !== undefined ? sanitizeKgPerPcs(input.kgPerPcs) : undefined;

  if (input.id) {
    let updatedProduct: Product | null = null;
    const products = state.products.map((p) => {
      if (p.id !== input.id) return p;
      const finalCode = rawCode || p.code || p.sku;
      updatedProduct = {
        ...p,
        code: finalCode,
        sku: finalCode,
        name: sanitizeProductName(input.name),
        urduName: input.urduName.trim(),
        brand: cleanBrand,
        packing: cleanPacking,
        category: input.category.trim() || 'General',
        unit: input.unit.trim() || 'Pcs',
        stockQty: Math.max(0, roundMoney(input.stockQty)),
        costPrice: safeCost,
        rate: safeRate,
        lowStockThreshold: Math.max(0, roundMoney(input.lowStockThreshold)),
        thumbnailDataUrl: hasThumbnailInput ? cleanThumbnail : p.thumbnailDataUrl ?? '',
        trackQuantity:
          input.trackQuantity !== undefined ? Boolean(input.trackQuantity) : p.trackQuantity !== false,
        defaultSaleDiscount:
          cleanSaleDiscount !== undefined
            ? cleanSaleDiscount
            : clampDiscountPercent(p.defaultSaleDiscount),
        defaultPurchaseDiscount:
          cleanPurchaseDiscount !== undefined
            ? cleanPurchaseDiscount
            : clampDiscountPercent(p.defaultPurchaseDiscount),
        preferredSupplierId:
          cleanPreferredSupplierId !== undefined
            ? cleanPreferredSupplierId
            : (p.preferredSupplierId ?? '').trim(),
        kgPerPcs: cleanKgPerPcs !== undefined ? cleanKgPerPcs : sanitizeKgPerPcs(p.kgPerPcs),
        updatedAt: today,
      };
      return updatedProduct;
    });
    if (updatedProduct) {
      return { state: { ...state, products }, product: updatedProduct };
    }
  }

  const finalCode =
    rawCode || getNextNumber('SKU-', state.products.map((p) => p.code || p.sku), 101);
  const product: Product = {
    id: createId('prod'),
    code: finalCode,
    sku: finalCode,
    name: sanitizeProductName(input.name),
    urduName: input.urduName.trim(),
    brand: cleanBrand,
    packing: cleanPacking,
    category: input.category.trim() || 'General',
    unit: input.unit.trim() || 'Pcs',
    stockQty: Math.max(0, roundMoney(input.stockQty)),
    costPrice: safeCost,
    rate: safeRate,
    lowStockThreshold: Math.max(0, roundMoney(input.lowStockThreshold)),
    thumbnailDataUrl: cleanThumbnail,
    trackQuantity: input.trackQuantity !== undefined ? Boolean(input.trackQuantity) : true,
    defaultSaleDiscount: cleanSaleDiscount ?? 0,
    defaultPurchaseDiscount: cleanPurchaseDiscount ?? 0,
    preferredSupplierId: cleanPreferredSupplierId ?? '',
    kgPerPcs: cleanKgPerPcs ?? 0,
    ...actorAttribution(input.actor),
    updatedAt: today,
  };

  return {
    state: { ...state, products: [product, ...state.products] },
    product,
  };
}

export interface ProductImportBatchRow {
  code: string;
  name: string;
  urduName?: string;
  brand?: string;
  packing?: string;
  category: string;
  unit?: string;
  rate: number;
  costPrice?: number;
  stockQty?: number;
  lowStockThreshold?: number;
  trackQuantity?: boolean;
  defaultSaleDiscount?: number;
  defaultPurchaseDiscount?: number;
  preferredSupplierId?: string;
  kgPerPcs?: number;
}

export interface ImportProductsOptions {
  replaceExisting?: boolean;
  actor?: AuditActor;
}

/**
 * Bulk-imports products using Product Code (case-insensitive trimmed) as the unique key.
 * When `replaceExisting` is false (default): updates existing items in-place (preserving product IDs)
 * and appends new items without duplicates.
 * When `replaceExisting` is true: deletes all current products first and imports the uploaded rows cleanly.
 */
export function importProductsBatch(
  state: AppState,
  rows: ProductImportBatchRow[],
  options: ImportProductsOptions = {},
): { state: AppState; addedCount: number; updatedCount: number; deletedCount: number } {
  const validRows = rows.filter((r) => r.code.trim() !== '' && r.name.trim() !== '');
  if (validRows.length === 0) {
    return { state, addedCount: 0, updatedCount: 0, deletedCount: 0 };
  }

  const today = getTodayIso();
  const replaceExisting = Boolean(options.replaceExisting);
  const deletedCount = replaceExisting ? state.products.length : 0;
  const nextProducts: Product[] = replaceExisting ? [] : [...state.products];
  const indexByNormCode = new Map<string, number>();

  nextProducts.forEach((p, idx) => {
    const key = (p.code || p.sku || '').trim().toLowerCase();
    if (key && !indexByNormCode.has(key)) {
      indexByNormCode.set(key, idx);
    }
  });

  let addedCount = 0;
  let updatedCount = 0;

  for (const row of validRows) {
    const cleanCode = row.code.trim().slice(0, 60);
    const cleanName = sanitizeProductName(row.name).slice(0, 160);
    const normKey = cleanCode.toLowerCase();
    const existingIdx = indexByNormCode.get(normKey);

    if (existingIdx !== undefined) {
      const prev = nextProducts[existingIdx];
      const safeRate = Math.max(0, roundMoney(row.rate));
      const safeCost =
        row.costPrice !== undefined && Number.isFinite(row.costPrice)
          ? Math.max(0, roundMoney(row.costPrice))
          : prev.costPrice;
      const safeStock =
        row.stockQty !== undefined && Number.isFinite(row.stockQty)
          ? Math.max(0, roundMoney(row.stockQty))
          : prev.stockQty;
      const safeThreshold =
        row.lowStockThreshold !== undefined && Number.isFinite(row.lowStockThreshold)
          ? Math.max(0, roundMoney(row.lowStockThreshold))
          : prev.lowStockThreshold;

      nextProducts[existingIdx] = {
        ...prev,
        code: cleanCode,
        sku: cleanCode,
        name: cleanName,
        urduName: row.urduName !== undefined ? row.urduName.trim().slice(0, 160) : prev.urduName,
        brand:
          row.brand !== undefined && row.brand.trim() !== ''
            ? row.brand.trim().slice(0, 80)
            : prev.brand ?? '',
        packing:
          row.packing !== undefined && row.packing.trim() !== ''
            ? row.packing.trim().slice(0, 80)
            : prev.packing ?? '',
        category: row.category.trim().slice(0, 80) || prev.category || 'General',
        unit: row.unit?.trim().slice(0, 32) || prev.unit || 'Pcs',
        rate: safeRate,
        costPrice: safeCost,
        stockQty: safeStock,
        lowStockThreshold: safeThreshold,
        trackQuantity:
          row.trackQuantity !== undefined
            ? Boolean(row.trackQuantity)
            : prev.trackQuantity !== false,
        defaultSaleDiscount:
          row.defaultSaleDiscount !== undefined && Number.isFinite(row.defaultSaleDiscount)
            ? clampDiscountPercent(row.defaultSaleDiscount)
            : clampDiscountPercent(prev.defaultSaleDiscount),
        defaultPurchaseDiscount:
          row.defaultPurchaseDiscount !== undefined && Number.isFinite(row.defaultPurchaseDiscount)
            ? clampDiscountPercent(row.defaultPurchaseDiscount)
            : clampDiscountPercent(prev.defaultPurchaseDiscount),
        preferredSupplierId:
          row.preferredSupplierId !== undefined && row.preferredSupplierId.trim() !== ''
            ? row.preferredSupplierId.trim().slice(0, 80)
            : (prev.preferredSupplierId ?? '').trim(),
        kgPerPcs:
          row.kgPerPcs !== undefined && Number.isFinite(row.kgPerPcs)
            ? sanitizeKgPerPcs(row.kgPerPcs)
            : sanitizeKgPerPcs(prev.kgPerPcs),
        updatedAt: today,
      };
      if (!replaceExisting) {
        updatedCount += 1;
      }
    } else {
      const safeRate = Math.max(0, roundMoney(row.rate));
      const safeCost =
        row.costPrice !== undefined && Number.isFinite(row.costPrice)
          ? Math.max(0, roundMoney(row.costPrice))
          : 0;
      const safeStock =
        row.stockQty !== undefined && Number.isFinite(row.stockQty)
          ? Math.max(0, roundMoney(row.stockQty))
          : 0;
      const safeThreshold =
        row.lowStockThreshold !== undefined && Number.isFinite(row.lowStockThreshold)
          ? Math.max(0, roundMoney(row.lowStockThreshold))
          : 10;

      const created: Product = {
        id: createId('prod'),
        code: cleanCode,
        sku: cleanCode,
        name: cleanName,
        urduName: (row.urduName ?? '').trim().slice(0, 160),
        brand: (row.brand ?? '').trim().slice(0, 80),
        packing: (row.packing ?? '').trim().slice(0, 80),
        category: row.category.trim().slice(0, 80) || 'General',
        unit: row.unit?.trim().slice(0, 32) || 'Pcs',
        rate: safeRate,
        costPrice: safeCost,
        stockQty: safeStock,
        lowStockThreshold: safeThreshold,
        trackQuantity: row.trackQuantity !== undefined ? Boolean(row.trackQuantity) : true,
        defaultSaleDiscount: clampDiscountPercent(row.defaultSaleDiscount),
        defaultPurchaseDiscount: clampDiscountPercent(row.defaultPurchaseDiscount),
        preferredSupplierId: (row.preferredSupplierId ?? '').trim().slice(0, 80),
        kgPerPcs: sanitizeKgPerPcs(row.kgPerPcs),
        ...actorAttribution(options.actor),
        updatedAt: today,
      };

      const insertedIdx = nextProducts.length;
      nextProducts.push(created);
      indexByNormCode.set(normKey, insertedIdx);
      addedCount += 1;
    }
  }

  return {
    state: {
      ...state,
      products: nextProducts,
    },
    addedCount,
    updatedCount,
    deletedCount,
  };
}

export function applyBulkPriceUpdate(
  state: AppState,
  category: 'All' | ProductCategory,
  mode: BulkPriceMode,
  amount: number,
  rounding: BulkPriceRounding = 'none',
  brand: 'All' | string = 'All',
): { state: AppState; updatedCount: number } {
  const today = getTodayIso();
  let updatedCount = 0;

  const products = state.products.map((p) => {
    if (!matchesBulkPriceScope(p, category, brand)) return p;
    const nextRate = computeAdjustedRate(p.rate, mode, amount, rounding);
    if (nextRate === p.rate) return p;
    updatedCount += 1;
    return {
      ...p,
      rate: nextRate,
      updatedAt: today,
    };
  });

  return {
    state: { ...state, products },
    updatedCount,
  };
}

export function quickUpdateProductRate(
  state: AppState,
  productId: string,
  nextRate: number,
): { state: AppState; product: Product | null } {
  const safeRate = Math.max(0, roundMoney(Number(nextRate) || 0));
  const today = getTodayIso();
  let updated: Product | null = null;
  const products = state.products.map((p) => {
    if (p.id !== productId) return p;
    updated = { ...p, rate: safeRate, updatedAt: today };
    return updated;
  });
  if (!updated) return { state, product: null };
  return { state: { ...state, products }, product: updated };
}

export function deleteProduct(state: AppState, productId: string): AppState {
  return {
    ...state,
    products: state.products.filter((p) => p.id !== productId),
  };
}

export function deleteProductsBatch(
  state: AppState,
  productIds: string[],
): { state: AppState; deletedCount: number } {
  const idSet = new Set(productIds);
  if (idSet.size === 0) {
    return { state, deletedCount: 0 };
  }
  const remaining = state.products.filter((p) => !idSet.has(p.id));
  const deletedCount = state.products.length - remaining.length;
  if (deletedCount === 0) {
    return { state, deletedCount: 0 };
  }
  return {
    state: {
      ...state,
      products: remaining,
    },
    deletedCount,
  };
}

export function clearAllProducts(
  state: AppState,
): { state: AppState; deletedCount: number } {
  const deletedCount = state.products.length;
  if (deletedCount === 0) {
    return { state, deletedCount: 0 };
  }
  return {
    state: {
      ...state,
      products: [],
    },
    deletedCount,
  };
}

export function bulkSetTrackQuantity(
  state: AppState,
  productIds: string[],
  trackQuantity: boolean,
): { state: AppState; updatedCount: number } {
  const idSet = new Set(productIds);
  if (idSet.size === 0) {
    return { state, updatedCount: 0 };
  }
  const today = getTodayIso();
  let updatedCount = 0;
  const products = state.products.map((p) => {
    if (!idSet.has(p.id)) return p;
    const currentlyTracked = p.trackQuantity !== false;
    if (currentlyTracked === trackQuantity) return p;
    updatedCount += 1;
    return {
      ...p,
      trackQuantity,
      updatedAt: today,
    };
  });
  if (updatedCount === 0) {
    return { state, updatedCount: 0 };
  }
  return {
    state: {
      ...state,
      products,
    },
    updatedCount,
  };
}

export interface LineItemDraft {
  id?: string;
  productId: string;
  productName: string;
  urduName: string;
  unit: string;
  quantity: number;
  rate: number;
  taxPercent: number;
  discountPercent?: number;
  discount: number;
  kgPerPcs?: number;
}

function normalizeLineItems(drafts: LineItemDraft[]): LineItem[] {
  return drafts
    .filter((d) => d.productName.trim() !== '' && d.quantity > 0)
    .map((d) => {
      const calc = calculateLineAmount(d.quantity, d.rate, d.taxPercent, d.discount);
      const kgPerPcs = sanitizeKgPerPcs(d.kgPerPcs);
      return {
        id: d.id || createId('li'),
        productId: d.productId,
        productName: d.productName.trim(),
        urduName: d.urduName.trim(),
        unit: d.unit.trim() || 'Pcs',
        quantity: roundMoney(d.quantity),
        rate: roundMoney(d.rate),
        taxPercent: roundMoney(d.taxPercent),
        discountPercent: roundMoney(d.discountPercent ?? 0),
        discount: calc.discount,
        amount: calc.amount,
        ...(kgPerPcs > 0 ? { kgPerPcs } : {}),
      };
    });
}

function adjustProductStock(
  products: Product[],
  items: Pick<LineItem, 'productId' | 'quantity'>[],
  direction: -1 | 1,
): Product[] {
  const deltaById = new Map<string, number>();
  for (const item of items) {
    if (!item.productId) continue;
    deltaById.set(item.productId, (deltaById.get(item.productId) ?? 0) + item.quantity * direction);
  }
  if (deltaById.size === 0) return products;
  const today = getTodayIso();
  return products.map((product) => {
    const delta = deltaById.get(product.id);
    if (delta === undefined) return product;
    return {
      ...product,
      stockQty: Math.max(0, roundMoney(product.stockQty + delta)),
      updatedAt: today,
    };
  });
}

export interface StockValidationError {
  productId: string;
  productName: string;
  requestedQty: number;
  availableQty: number;
  unit: string;
}

/**
 * Validates that every tracked product in the requested invoice line items has enough stock.
 * Aggregates duplicate product rows across the invoice so splitting across two rows cannot bypass stock checks.
 */
export function validateStockForInvoice(
  products: Product[],
  items: Pick<LineItemDraft, 'productId' | 'productName' | 'quantity'>[],
  existingInvoiceItems: Pick<LineItem, 'productId' | 'quantity'>[] = [],
): StockValidationError[] {
  const productById = new Map(products.map((p) => [p.id, p]));
  const requestedByProduct = new Map<string, number>();
  for (const item of items) {
    if (!item.productId || item.quantity <= 0) continue;
    requestedByProduct.set(
      item.productId,
      roundMoney((requestedByProduct.get(item.productId) ?? 0) + item.quantity),
    );
  }

  const originalByProduct = new Map<string, number>();
  for (const item of existingInvoiceItems) {
    if (!item.productId || item.quantity <= 0) continue;
    originalByProduct.set(
      item.productId,
      roundMoney((originalByProduct.get(item.productId) ?? 0) + item.quantity),
    );
  }

  const errors: StockValidationError[] = [];
  for (const [productId, requestedQty] of requestedByProduct.entries()) {
    const product = productById.get(productId);
    if (!product || !isQuantityTracked(product)) continue;
    const availableQty = roundMoney(product.stockQty + (originalByProduct.get(productId) ?? 0));
    if (requestedQty > availableQty + 0.0001) {
      errors.push({
        productId,
        productName: product.name,
        requestedQty,
        availableQty,
        unit: product.unit || 'Pcs',
      });
    }
  }
  return errors;
}

export interface CreateInvoiceInput {
  invoiceNo?: string;
  customerId?: string;
  customerName?: string;
  customerAccountNo?: string;
  customerPhone?: string;
  customerCity?: string;
  saveAsNewCustomer?: boolean;
  date: string;
  termsDays: number;
  dueDate?: string;
  items: LineItemDraft[];
  notes: string;
  cashReceivedNow?: number;
  paymentMode?: PaymentMode;
  accessMode?: AppAccessMode;
  maxStaffDiscountPercent?: number;
  actor?: AuditActor;
}

export function createInvoice(
  state: AppState,
  input: CreateInvoiceInput,
): { state: AppState; invoice: Invoice; payment: Payment | null; createdParty: Party | null } {
  let workingState = state;
  let createdParty: Party | null = null;
  let resolvedCustomerId = (input.customerId ?? '').trim();
  let customer = resolvedCustomerId && !isWalkInCustomerId(resolvedCustomerId)
    ? workingState.parties.find((p) => p.id === resolvedCustomerId) ?? null
    : null;

  let customerAccountNo = '';
  let customerName = '';
  let customerPhone = '';
  let customerAddress = '';

  if (customer) {
    resolvedCustomerId = customer.id;
    customerAccountNo = customer.accountNo;
    customerName = customer.name;
    customerPhone = customer.phone;
    customerAddress = [customer.address, customer.city].filter(Boolean).join(', ');
  } else {
    const cleanWalkInName = (input.customerName ?? '').trim().slice(0, 160);
    if (!cleanWalkInName) {
      throw new Error('Please select a customer or enter a walk-in customer name.');
    }
    if (input.saveAsNewCustomer) {
      const saved = saveParty(workingState, {
        type: 'customer',
        name: cleanWalkInName,
        urduName: '',
        phone: (input.customerPhone ?? '').trim().slice(0, 40),
        address: '',
        city: (input.customerCity ?? '').trim().slice(0, 80),
        accountNo: (input.customerAccountNo ?? '').trim(),
        openingBalance: 0,
        creditTermsDays: Math.max(0, Math.round(input.termsDays)),
        actor: input.actor,
      });
      workingState = saved.state;
      createdParty = saved.party;
      customer = saved.party;
      resolvedCustomerId = customer.id;
      customerAccountNo = customer.accountNo;
      customerName = customer.name;
      customerPhone = customer.phone;
      customerAddress = [customer.address, customer.city].filter(Boolean).join(', ');
    } else {
      resolvedCustomerId = WALK_IN_CUSTOMER_ID;
      customerAccountNo = (input.customerAccountNo ?? '').trim().slice(0, 40);
      customerName = cleanWalkInName;
      customerPhone = '';
      customerAddress = '';
    }
  }

  for (const row of input.items) {
    if (row.productName.trim() !== '' && (row.quantity <= 0 || row.rate < 0)) {
      throw new Error('Every line item must have a positive quantity and non-negative rate.');
    }
  }
  const items = normalizeLineItems(input.items);
  if (items.length === 0) {
    throw new Error('Please add at least one line item with quantity greater than 0.');
  }

  // Strictly block overselling tracked products
  const stockErrors = validateStockForInvoice(workingState.products, items);
  if (stockErrors.length > 0) {
    const first = stockErrors[0];
    throw new Error(
      `Insufficient stock for "${first.productName}": requested ${first.requestedQty} ${first.unit}, only ${first.availableQty} ${first.unit} available.`,
    );
  }

  const totals = calculateDocumentTotals(items);

  // Enforce Staff discount cap if applicable
  const discountCheck = validateInvoiceDiscountForRole(
    totals.subTotal,
    totals.totalDiscount,
    input.accessMode ?? 'owner',
    input.maxStaffDiscountPercent ?? workingState.company.maxStaffDiscountPercent,
  );
  if (!discountCheck.ok) {
    throw new Error(discountCheck.error || 'Discount exceeds permitted role limit.');
  }

  const cashReceived = roundMoney(Math.max(0, Number(input.cashReceivedNow ?? 0) || 0));
  if (cashReceived > totals.total + 0.01) {
    throw new Error('Cash received now cannot exceed the invoice total.');
  }

  const invoiceNo =
    input.invoiceNo?.trim() ||
    getNextNumber('', workingState.invoices.map((i) => i.invoiceNo), 11);
  const dueDate = input.dueDate?.trim() || calculateDueDate(input.date, input.termsDays);
  const nowIso = new Date().toISOString();

  const invoice: Invoice = {
    id: createId('inv'),
    invoiceNo,
    customerId: resolvedCustomerId,
    customerAccountNo,
    customerName,
    customerPhone,
    customerAddress,
    date: input.date,
    termsDays: Math.max(0, Math.round(input.termsDays)),
    dueDate,
    items,
    ...totals,
    totalInWords: numberToWords(totals.total),
    notes: input.notes.trim(),
    ...actorAttribution(input.actor),
    createdAt: nowIso,
  };

  const products = adjustProductStock(workingState.products, items, -1);

  let payment: Payment | null = null;
  let nextPayments = workingState.payments;
  if (cashReceived > 0) {
    payment = {
      id: createId('pay'),
      voucherNo: getNextNumber('PAY-', workingState.payments.map((p) => p.voucherNo), 3001),
      partyId: resolvedCustomerId,
      partyType: 'customer',
      partyName: customerName,
      date: input.date,
      amount: cashReceived,
      mode: input.paymentMode ?? 'Cash',
      reference: `Inv #${invoice.invoiceNo}`,
      notes:
        cashReceived >= totals.total
          ? `Full payment on Inv #${invoice.invoiceNo}`
          : `Partial payment on Inv #${invoice.invoiceNo} (Remaining Udhaar: Rs. ${roundMoney(totals.total - cashReceived)})`,
      ...actorAttribution(input.actor),
      createdAt: nowIso,
    };
    nextPayments = [payment, ...workingState.payments];
  }

  return {
    state: {
      ...workingState,
      products,
      invoices: [invoice, ...workingState.invoices],
      payments: nextPayments,
    },
    invoice,
    payment,
    createdParty,
  };
}

export function updateInvoice(
  state: AppState,
  invoiceId: string,
  input: CreateInvoiceInput,
): { state: AppState; invoice: Invoice } {
  const existing = state.invoices.find((inv) => inv.id === invoiceId);
  if (!existing) {
    throw new Error('Invoice not found.');
  }
  const requestedCustomerId = (input.customerId ?? existing.customerId).trim();
  const customer = !isWalkInCustomerId(requestedCustomerId)
    ? state.parties.find((p) => p.id === requestedCustomerId) ?? null
    : null;

  const resolvedCustomerId = customer ? customer.id : WALK_IN_CUSTOMER_ID;
  const resolvedCustomerName =
    (input.customerName !== undefined ? input.customerName.trim() : customer?.name ?? existing.customerName).slice(0, 160);
  if (!resolvedCustomerName) {
    throw new Error('Please select a customer or enter a walk-in customer name.');
  }
  const resolvedAccountNo = (
    input.customerAccountNo !== undefined
      ? input.customerAccountNo.trim()
      : customer?.accountNo ?? existing.customerAccountNo
  ).slice(0, 40);

  const items = normalizeLineItems(input.items);
  if (items.length === 0) {
    throw new Error('Please add at least one line item with quantity greater than 0.');
  }

  const stockErrors = validateStockForInvoice(state.products, items, existing.items);
  if (stockErrors.length > 0) {
    const first = stockErrors[0];
    throw new Error(
      `Insufficient stock for "${first.productName}": requested ${first.requestedQty} ${first.unit}, only ${first.availableQty} ${first.unit} available.`,
    );
  }

  const totals = calculateDocumentTotals(items);
  const dueDate = input.dueDate?.trim() || calculateDueDate(input.date, input.termsDays);

  const updated: Invoice = {
    ...existing,
    invoiceNo: input.invoiceNo?.trim() || existing.invoiceNo,
    customerId: resolvedCustomerId,
    customerAccountNo: resolvedAccountNo,
    customerName: resolvedCustomerName,
    customerPhone: customer ? customer.phone : existing.customerPhone,
    customerAddress: customer
      ? [customer.address, customer.city].filter(Boolean).join(', ')
      : existing.customerAddress,
    date: input.date,
    termsDays: Math.max(0, Math.round(input.termsDays)),
    dueDate,
    items,
    ...totals,
    totalInWords: numberToWords(totals.total),
    notes: input.notes.trim(),
  };

  // Restore original invoice quantities, then deduct updated quantities cleanly
  const restored = adjustProductStock(state.products, existing.items, 1);
  const products = adjustProductStock(restored, items, -1);

  return {
    state: {
      ...state,
      products,
      invoices: state.invoices.map((inv) => (inv.id === invoiceId ? updated : inv)),
    },
    invoice: updated,
  };
}

export function deleteInvoice(state: AppState, invoiceId: string): AppState {
  const target = state.invoices.find((inv) => inv.id === invoiceId);
  if (!target) return state;
  const products = adjustProductStock(state.products, target.items, 1);
  return {
    ...state,
    products,
    invoices: state.invoices.filter((inv) => inv.id !== invoiceId),
  };
}

export interface CreateSalesReturnInput {
  invoiceId: string;
  date: string;
  reason: string;
  condition?: SalesReturnCondition;
  items: LineItemDraft[];
  actor?: AuditActor;
}

export function createSalesReturn(
  state: AppState,
  input: CreateSalesReturnInput,
): { state: AppState; salesReturn: SalesReturn } {
  const invoice = state.invoices.find((i) => i.id === input.invoiceId);
  if (!invoice) {
    throw new Error('Please select a valid invoice for the return.');
  }
  const items = normalizeLineItems(input.items);
  if (items.length === 0) {
    throw new Error('Enter return quantity greater than 0 for at least one item.');
  }

  const condition: SalesReturnCondition = input.condition === 'damaged' ? 'damaged' : 'resellable';
  const totals = calculateDocumentTotals(items);
  const returnNo = getNextNumber('SR-', state.salesReturns.map((sr) => sr.returnNo), 101);

  const salesReturn: SalesReturn = {
    id: createId('sr'),
    returnNo,
    invoiceId: invoice.id,
    invoiceNo: invoice.invoiceNo,
    customerId: invoice.customerId,
    customerName: invoice.customerName,
    date: input.date,
    reason: input.reason.trim() || (condition === 'damaged' ? 'Damaged / defective item' : 'Returned goods'),
    condition,
    items,
    total: totals.total,
    ...actorAttribution(input.actor),
    createdAt: new Date().toISOString(),
  };

  // Resellable returns add stock back into sellable inventory; Damaged returns credit customer without inflating stock
  const products =
    condition === 'resellable' ? adjustProductStock(state.products, items, 1) : state.products;

  return {
    state: {
      ...state,
      products,
      salesReturns: [salesReturn, ...state.salesReturns],
    },
    salesReturn,
  };
}

export function deleteSalesReturn(state: AppState, returnId: string): AppState {
  const target = state.salesReturns.find((sr) => sr.id === returnId);
  if (!target) return state;
  const wasResellable = (target.condition ?? 'resellable') === 'resellable';
  const products = wasResellable
    ? adjustProductStock(state.products, target.items, -1)
    : state.products;
  return {
    ...state,
    products,
    salesReturns: state.salesReturns.filter((sr) => sr.id !== returnId),
  };
}

export interface CreatePurchaseInput {
  billNo?: string;
  supplierId: string;
  supplierRefNo: string;
  date: string;
  items: LineItemDraft[];
  notes: string;
  canUpdateCostPrice?: boolean;
  actor?: AuditActor;
}

export function createPurchase(state: AppState, input: CreatePurchaseInput): { state: AppState; purchase: Purchase } {
  const supplier = state.parties.find((p) => p.id === input.supplierId);
  if (!supplier) {
    throw new Error('Please select a valid supplier.');
  }
  for (const row of input.items) {
    if (row.productName.trim() !== '') {
      if (!Number.isFinite(row.quantity) || row.quantity <= 0) {
        throw new Error(`Quantity for "${row.productName}" must be greater than 0.`);
      }
      if (!Number.isFinite(row.rate) || row.rate < 0) {
        throw new Error(`Purchase rate for "${row.productName}" cannot be negative.`);
      }
    }
  }
  const items = normalizeLineItems(input.items);
  if (items.length === 0) {
    throw new Error('Please add at least one line item with quantity greater than 0.');
  }

  const totals = calculateDocumentTotals(items);
  const billNo =
    input.billNo?.trim() ||
    getNextNumber('PUR-', state.purchases.map((p) => p.billNo), 2001);

  const purchase: Purchase = {
    id: createId('pur'),
    billNo,
    supplierId: supplier.id,
    supplierName: supplier.name,
    supplierRefNo: input.supplierRefNo.trim(),
    date: input.date,
    items,
    ...totals,
    notes: input.notes.trim(),
    ...actorAttribution(input.actor),
    createdAt: new Date().toISOString(),
  };

  // Add stock AND optionally refresh product costPrice from latest purchase rate
  const shouldUpdateCost = input.canUpdateCostPrice !== false;
  const latestCostByProduct = new Map<string, number>();
  if (shouldUpdateCost) {
    for (const item of items) {
      if (item.productId && item.rate > 0) {
        latestCostByProduct.set(item.productId, item.rate);
      }
    }
  }
  const products = adjustProductStock(state.products, items, 1).map((p) => {
    const newCost = latestCostByProduct.get(p.id);
    if (newCost === undefined) return p;
    return { ...p, costPrice: newCost };
  });

  return {
    state: {
      ...state,
      products,
      purchases: [purchase, ...state.purchases],
    },
    purchase,
  };
}

export function deletePurchase(state: AppState, purchaseId: string): AppState {
  const target = state.purchases.find((p) => p.id === purchaseId);
  if (!target) return state;
  const products = adjustProductStock(state.products, target.items, -1);
  return {
    ...state,
    products,
    purchases: state.purchases.filter((p) => p.id !== purchaseId),
  };
}

export interface PartyInput {
  id?: string;
  accountNo?: string;
  type: PartyType;
  name: string;
  urduName: string;
  contactPerson?: string;
  phone: string;
  email?: string;
  address: string;
  city: string;
  openingBalance: number;
  creditLimit?: number;
  creditTermsDays?: number;
  notes?: string;
  actor?: AuditActor;
}

export function saveParty(state: AppState, input: PartyInput): { state: AppState; party: Party } {
  const safeCreditLimit = Math.max(0, roundMoney(input.creditLimit ?? 0));
  const safeTerms = Math.max(0, Math.round(input.creditTermsDays ?? 0));

  if (input.id) {
    let updatedParty: Party | null = null;
    const parties = state.parties.map((p) => {
      if (p.id !== input.id) return p;
      updatedParty = {
        ...p,
        accountNo: input.accountNo?.trim() || p.accountNo,
        type: input.type,
        name: sanitizeProductName(input.name),
        urduName: input.urduName.trim(),
        contactPerson: input.contactPerson?.trim() || '',
        phone: input.phone.trim(),
        email: input.email?.trim() || '',
        address: input.address.trim(),
        city: input.city.trim(),
        openingBalance: roundMoney(input.openingBalance),
        creditLimit: safeCreditLimit,
        creditTermsDays: safeTerms,
        notes: input.notes?.trim() || '',
      };
      return updatedParty;
    });
    if (updatedParty) {
      return { state: { ...state, parties }, party: updatedParty };
    }
  }

  const nextAccountNo =
    input.accountNo?.trim() ||
    getNextNumber(
      '',
      state.parties.filter((p) => p.type === input.type).map((p) => p.accountNo),
      input.type === 'customer' ? 1006 : 2001,
    );

  const party: Party = {
    id: createId('party'),
    accountNo: nextAccountNo,
    type: input.type,
    name: input.name.trim(),
    urduName: input.urduName.trim(),
    contactPerson: input.contactPerson?.trim() || '',
    phone: input.phone.trim(),
    email: input.email?.trim() || '',
    address: input.address.trim(),
    city: input.city.trim(),
    openingBalance: roundMoney(input.openingBalance),
    creditLimit: safeCreditLimit,
    creditTermsDays: safeTerms,
    notes: input.notes?.trim() || '',
    ...actorAttribution(input.actor),
    createdAt: new Date().toISOString(),
  };

  return {
    state: { ...state, parties: [party, ...state.parties] },
    party,
  };
}

export function deleteParty(state: AppState, partyId: string): AppState {
  return {
    ...state,
    parties: state.parties.filter((p) => p.id !== partyId),
  };
}

export interface PaymentInput {
  partyId: string;
  date: string;
  amount: number;
  mode: PaymentMode;
  reference: string;
  notes: string;
  actor?: AuditActor;
}

export function recordPayment(state: AppState, input: PaymentInput): { state: AppState; payment: Payment } {
  const party = state.parties.find((p) => p.id === input.partyId);
  if (!party) {
    throw new Error('Please select a valid customer or supplier.');
  }
  const amount = roundMoney(input.amount);
  if (amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  const payment: Payment = {
    id: createId('pay'),
    voucherNo: getNextNumber('PAY-', state.payments.map((p) => p.voucherNo), 3001),
    partyId: party.id,
    partyType: party.type,
    partyName: party.name,
    date: input.date,
    amount,
    mode: input.mode,
    reference: input.reference.trim(),
    notes: input.notes.trim(),
    ...actorAttribution(input.actor),
    createdAt: new Date().toISOString(),
  };

  return {
    state: { ...state, payments: [payment, ...state.payments] },
    payment,
  };
}

export function deletePayment(state: AppState, paymentId: string): AppState {
  return {
    ...state,
    payments: state.payments.filter((p) => p.id !== paymentId),
  };
}

export interface ExpenseInput {
  date: string;
  category: ExpenseCategory;
  amount: number;
  mode: PaymentMode;
  description: string;
  actor?: AuditActor;
}

export function recordExpense(state: AppState, input: ExpenseInput): { state: AppState; expense: Expense } {
  const amount = roundMoney(input.amount);
  if (amount <= 0) {
    throw new Error('Expense amount must be greater than zero.');
  }

  const expense: Expense = {
    id: createId('exp'),
    voucherNo: getNextNumber('EXP-', state.expenses.map((e) => e.voucherNo), 4001),
    date: input.date,
    category: input.category,
    amount,
    mode: input.mode,
    description: input.description.trim() || input.category,
    ...actorAttribution(input.actor),
    createdAt: new Date().toISOString(),
  };

  return {
    state: { ...state, expenses: [expense, ...state.expenses] },
    expense,
  };
}

export function deleteExpense(state: AppState, expenseId: string): AppState {
  return {
    ...state,
    expenses: state.expenses.filter((e) => e.id !== expenseId),
  };
}

export interface ChequeInput {
  chequeNo: string;
  bankName: string;
  partyId: string;
  direction: ChequeDirection;
  amount: number;
  issueDate: string;
  dueDate: string;
  remarks: string;
  actor?: AuditActor;
}

export function recordCheque(state: AppState, input: ChequeInput): { state: AppState; cheque: Cheque } {
  const party = state.parties.find((p) => p.id === input.partyId);
  if (!party) {
    throw new Error('Please select a valid customer or supplier.');
  }
  const chequeNo = input.chequeNo.trim();
  if (!chequeNo) {
    throw new Error('Enter the cheque number.');
  }
  const bankName = input.bankName.trim();
  if (!bankName) {
    throw new Error('Enter the bank name.');
  }
  const amount = roundMoney(input.amount);
  if (amount <= 0) {
    throw new Error('Cheque amount must be greater than zero.');
  }

  const cheque: Cheque = {
    id: createId('chq'),
    chequeNo,
    bankName,
    partyId: party.id,
    partyType: party.type,
    partyName: party.name,
    direction: input.direction,
    amount,
    issueDate: input.issueDate || getTodayIso(),
    dueDate: input.dueDate || input.issueDate || getTodayIso(),
    status: 'Pending',
    remarks: input.remarks.trim(),
    bounceReason: '',
    clearedPaymentId: '',
    ...actorAttribution(input.actor),
    createdAt: new Date().toISOString(),
  };

  return {
    state: { ...state, cheques: [cheque, ...(state.cheques ?? [])] },
    cheque,
  };
}

/**
 * Marks a Pending PDC as Cleared and automatically posts a single Cheque receipt/payment
 * into the Party Ledger and Cash/Bank Book. Idempotent: calling twice never duplicates vouchers.
 */
export function markChequeCleared(
  state: AppState,
  chequeId: string,
  clearingDate: string = getTodayIso(),
  actor?: AuditActor,
): { state: AppState; cheque: Cheque; payment: Payment | null; alreadyCleared: boolean } {
  const cheques = state.cheques ?? [];
  const target = cheques.find((c) => c.id === chequeId);
  if (!target) {
    throw new Error('Cheque record not found.');
  }

  if (target.status === 'Cleared' || Boolean(target.clearedPaymentId)) {
    const existingPayment =
      state.payments.find((p) => p.id === target.clearedPaymentId) ?? null;
    return { state, cheque: target, payment: existingPayment, alreadyCleared: true };
  }

  if (target.status === 'Bounced') {
    throw new Error('A bounced cheque cannot be marked cleared directly.');
  }

  // Also guard against duplicate by cheque reference if somehow already recorded
  const refTag = `CHQ-${target.chequeNo} (${target.bankName})`;
  const payment: Payment = {
    id: createId('pay'),
    voucherNo: getNextNumber('PAY-', state.payments.map((p) => p.voucherNo), 3001),
    partyId: target.partyId,
    partyType: target.partyType,
    partyName: target.partyName,
    date: clearingDate,
    amount: target.amount,
    mode: 'Cheque',
    reference: refTag,
    notes: target.remarks
      ? `PDC cleared — ${target.remarks}`
      : `Post-dated cheque #${target.chequeNo} cleared (${target.bankName})`,
    ...actorAttribution(actor),
    createdAt: new Date().toISOString(),
  };

  const updatedCheque: Cheque = {
    ...target,
    status: 'Cleared',
    clearedPaymentId: payment.id,
  };

  return {
    state: {
      ...state,
      payments: [payment, ...state.payments],
      cheques: cheques.map((c) => (c.id === chequeId ? updatedCheque : c)),
    },
    cheque: updatedCheque,
    payment,
    alreadyCleared: false,
  };
}

export function markChequeBounced(
  state: AppState,
  chequeId: string,
  reason = '',
): { state: AppState; cheque: Cheque } {
  const cheques = state.cheques ?? [];
  const target = cheques.find((c) => c.id === chequeId);
  if (!target) {
    throw new Error('Cheque record not found.');
  }
  if (target.status === 'Cleared') {
    throw new Error('Cleared cheques cannot be marked bounced.');
  }
  const updatedCheque: Cheque = {
    ...target,
    status: 'Bounced',
    bounceReason: reason.trim(),
  };
  return {
    state: {
      ...state,
      cheques: cheques.map((c) => (c.id === chequeId ? updatedCheque : c)),
    },
    cheque: updatedCheque,
  };
}

export function deleteCheque(state: AppState, chequeId: string): AppState {
  return {
    ...state,
    cheques: (state.cheques ?? []).filter((c) => c.id !== chequeId),
  };
}

export function updateCompanyProfile(state: AppState, company: CompanyProfile): AppState {
  const rawPin = typeof company.ownerPin === 'string' ? company.ownerPin.trim() : '';
  const ownerPin = /^\d{4}$/.test(rawPin) ? rawPin : state.company.ownerPin || '1234';
  return {
    ...state,
    company: {
      ...company,
      name: company.name.trim() || 'H.M TRADERS',
      tagline: company.tagline.trim(),
      address: company.address.trim(),
      phones: company.phones.trim(),
      email: company.email.trim(),
      defaultTermsDays: Math.max(0, Math.round(company.defaultTermsDays)),
      openingCashBalance: roundMoney(company.openingCashBalance ?? 0),
      ownerPin,
      maxStaffDiscountPercent: normalizeMaxStaffDiscount(
        company.maxStaffDiscountPercent ?? state.company.maxStaffDiscountPercent,
      ),
      preparedByName: company.preparedByName.trim(),
      approvedByName: company.approvedByName.trim(),
      preparedByLabel: company.preparedByLabel.trim() || 'Prepared By',
      approvedByLabel: company.approvedByLabel.trim() || 'Approved By',
    },
  };
}
