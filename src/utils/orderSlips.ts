import type {
  AuditActor,
  OrderSlip,
  OrderSlipConfidence,
  OrderSlipExtractedItem,
  OrderSlipExtractionResult,
  Party,
  Product,
  UserRole,
} from '../types/models';
import {
  validateStockForInvoice,
  type LineItemDraft,
  type StockValidationError,
} from '../store/stateActions';
import { fuzzyMatchParty, fuzzyMatchProduct } from './aiBillMatcher';
import { validateOrderSlipDataUrl } from './billPhotoCompress';
import { createId, roundMoney } from './calculations';
import { clampDiscountPercent } from './wholesaleProduct';

export interface CreateOrderSlipInput {
  actor: AuditActor;
  imageDataUrl: string;
  partyId?: string;
  partyName?: string;
  note?: string;
  createdAt?: string;
}

export interface OrderSlipSkuCandidate {
  productId: string;
  code: string;
  name: string;
  urduName: string;
  brand: string;
  unit: string;
  salePrice: number;
  stockQty: number;
  trackQuantity: boolean;
  defaultSaleDiscount: number;
  score: number;
}

export interface OrderSlipReviewRow {
  id: string;
  rawText: string;
  matchedQuery: string;
  confidence: OrderSlipConfidence;
  ambiguityQuestion: string;
  candidates: OrderSlipSkuCandidate[];
  selectedProductId: string;
  productName: string;
  urduName: string;
  unit: string;
  qty: number;
  rate: number;
  discountPercent: number;
  needsConfirmation: boolean;
  confirmedByAdmin: boolean;
}

export interface OrderSlipReviewDraft {
  matchedCustomerId: string;
  customerName: string;
  customerPhone: string;
  overallQuestions: string[];
  rows: OrderSlipReviewRow[];
}

export interface OrderSlipGateEvaluation {
  canConfirmAndGenerate: boolean;
  unconfirmedCount: number;
  stockErrors: StockValidationError[];
  blockingReasons: string[];
}

const SLIP_CREATOR_ROLES = new Set<UserRole>(['market', 'office', 'admin']);
const VALID_CONFIDENCES = new Set<OrderSlipConfidence>(['high', 'medium', 'low']);

export function canRoleSubmitOrderSlip(role: UserRole | null | undefined): boolean {
  return Boolean(role && SLIP_CREATOR_ROLES.has(role));
}

export function buildOrderSlipPayload(input: CreateOrderSlipInput): OrderSlip {
  const role: UserRole = input.actor.role ?? 'staff';
  if (!canRoleSubmitOrderSlip(role)) {
    throw new Error('Only Market, Office, or Admin accounts can submit order slips.');
  }
  const cleanDataUrl = input.imageDataUrl.trim();
  if (!validateOrderSlipDataUrl(cleanDataUrl)) {
    throw new Error(
      'Order slip image must be a compressed JPEG data URL strictly under 450 KB.',
    );
  }
  const nowIso =
    input.createdAt && input.createdAt.trim() ? input.createdAt.trim() : new Date().toISOString();

  const slip: OrderSlip = {
    id: createId('oslip'),
    staffUid: input.actor.uid.trim().slice(0, 128),
    staffName: (input.actor.name || 'Staff').trim().slice(0, 120),
    staffRole: role,
    partyName: (input.partyName ?? '').trim().slice(0, 160),
    note: (input.note ?? '').trim().slice(0, 300),
    imageDataUrl: cleanDataUrl,
    status: 'pending',
    createdAt: nowIso,
  };
  if (input.partyId && input.partyId.trim()) {
    slip.partyId = input.partyId.trim().slice(0, 128);
  }
  return slip;
}

export function buildOrderSlipProcessedNext(
  prev: OrderSlip,
  adminActor: AuditActor,
  linkedInvoiceId: string,
  linkedInvoiceNo: string,
  processedAt = new Date().toISOString(),
): OrderSlip {
  if (adminActor.role !== 'admin') {
    throw new Error('Only Admin can mark order slips as processed.');
  }
  if (prev.status === 'processed') {
    throw new Error(
      `Order slip is already processed${prev.linkedInvoiceNo ? ` (Inv #${prev.linkedInvoiceNo})` : ''}. Duplicate billing blocked.`,
    );
  }
  if (!linkedInvoiceId.trim()) {
    throw new Error('A valid linked invoice ID is required.');
  }
  return {
    ...prev,
    status: 'processed',
    linkedInvoiceId: linkedInvoiceId.trim().slice(0, 128),
    linkedInvoiceNo: linkedInvoiceNo.trim().slice(0, 40),
    processedBy: adminActor.uid.trim().slice(0, 128),
    processedByName: (adminActor.name || 'Admin').trim().slice(0, 120),
    processedAt,
  };
}

export function countPendingOrderSlips(slips: OrderSlip[]): number {
  let count = 0;
  for (const s of slips) {
    if (s.status === 'pending') count += 1;
  }
  return count;
}

export function normalizeOrderSlipExtraction(raw: unknown): OrderSlipExtractionResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawItems = Array.isArray(obj.items) ? obj.items : [];

  const items: OrderSlipExtractedItem[] = rawItems
    .map((item) => {
      const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const rawText = String(rec.rawText ?? '').trim().slice(0, 200);
      const matchedQuery = String(rec.matchedQuery ?? rawText).trim().slice(0, 180);
      const qtyNum = Number(rec.qty);
      const qty = Number.isFinite(qtyNum) && qtyNum > 0 ? roundMoney(qtyNum) : 0;
      const rateNum = Number(rec.rate);
      const rate = Number.isFinite(rateNum) && rateNum >= 0 ? roundMoney(rateNum) : 0;
      const rawConf = String(rec.confidence ?? 'low').trim().toLowerCase() as OrderSlipConfidence;
      const confidence: OrderSlipConfidence = VALID_CONFIDENCES.has(rawConf) ? rawConf : 'low';
      const ambiguityQuestion = String(rec.ambiguityQuestion ?? '').trim().slice(0, 240);
      const unit = String(rec.unit ?? 'Pcs').trim().slice(0, 32) || 'Pcs';

      const normalized: OrderSlipExtractedItem = {
        rawText: rawText || matchedQuery,
        matchedQuery: matchedQuery || rawText,
        qty,
        unit,
        rate,
        confidence,
      };
      if (ambiguityQuestion) normalized.ambiguityQuestion = ambiguityQuestion;
      return normalized;
    })
    .filter((i) => i.rawText.length > 0 || i.matchedQuery.length > 0);

  const overallQuestions = Array.isArray(obj.overallQuestions)
    ? obj.overallQuestions
        .map((q) => String(q ?? '').trim().slice(0, 240))
        .filter((q) => q.length > 0)
        .slice(0, 10)
    : [];

  return {
    partyName: String(obj.partyName ?? '').trim().slice(0, 160),
    phone: String(obj.phone ?? '').trim().slice(0, 40),
    items,
    overallQuestions,
  };
}

function normalizeSearchText(raw: string | undefined | null): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/["'“”″]/g, ' inch ')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}/]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSizeTokens(raw: string | undefined | null): string[] {
  const norm = normalizeSearchText(raw);
  if (!norm) return [];
  const matches = norm.match(/\b\d+(?:\.\d+)?(?:\/\d+)?(?:mm|cm|m|ft|inch)?\b/g);
  return matches ? Array.from(new Set(matches)) : [];
}

/**
 * Matches a slip item's `matchedQuery` & `rawText` against the live H.M TRADERS catalog
 * and returns up to `maxCandidates` (default 3) top candidate SKUs with exact price & stock.
 */
export function rankTopCatalogCandidates(
  matchedQuery: string,
  rawText: string,
  products: Product[],
  maxCandidates = 3,
): OrderSlipSkuCandidate[] {
  if (products.length === 0) return [];
  const queryText = `${matchedQuery} ${rawText}`.trim();
  const normQuery = normalizeSearchText(matchedQuery || rawText);
  const tokens = normQuery ? normQuery.split(' ').filter((t) => t.length >= 2) : [];
  const querySizes = extractSizeTokens(queryText);

  const scored: OrderSlipSkuCandidate[] = [];

  for (const product of products) {
    const fuzzy = fuzzyMatchProduct(
      {
        rawName: matchedQuery || rawText,
        urduName: /[\u0600-\u06FF]/.test(queryText) ? queryText : '',
        brand: '',
        productCode: matchedQuery,
      },
      [product],
    );

    let score = fuzzy.score;
    const pHaystack = normalizeSearchText(
      `${product.code} ${product.sku} ${product.brand ?? ''} ${product.name} ${product.urduName}`,
    );

    if (normQuery && pHaystack.includes(normQuery)) {
      score = Math.max(score, 82);
    }

    if (tokens.length > 0) {
      let hits = 0;
      for (const tok of tokens) {
        if (pHaystack.includes(tok)) hits += 1;
      }
      const tokenScore = Math.round((hits / tokens.length) * 72);
      if (tokenScore > score) score = tokenScore;
    }

    const pSizes = extractSizeTokens(`${product.name} ${product.packing ?? ''}`);
    if (querySizes.length > 0 && pSizes.length > 0) {
      const sizeHit = querySizes.some((sz) => pSizes.includes(sz));
      score += sizeHit ? 10 : -15;
    }

    const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
    if (clampedScore >= 25) {
      scored.push({
        productId: product.id,
        code: product.code || product.sku,
        name: product.name,
        urduName: product.urduName,
        brand: product.brand ?? '',
        unit: product.unit || 'Pcs',
        salePrice: roundMoney(product.rate),
        stockQty: roundMoney(product.stockQty),
        trackQuantity: product.trackQuantity !== false,
        defaultSaleDiscount: clampDiscountPercent(product.defaultSaleDiscount),
        score: clampedScore,
      });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.stockQty - a.stockQty;
  });

  return scored.slice(0, maxCandidates);
}

/**
 * Builds the Admin side-by-side review draft with STRICT Human-in-the-Loop flagging.
 * Any uncertain confidence, ambiguity question, weak/close SKU match, missing rate/qty,
 * or insufficient stock forces `needsConfirmation: true` and `confirmedByAdmin: false`.
 */
export function buildOrderSlipReviewDraft(
  slip: OrderSlip,
  extraction: OrderSlipExtractionResult,
  products: Product[],
  customers: Party[],
): OrderSlipReviewDraft {
  let matchedCustomer = slip.partyId
    ? customers.find((c) => c.id === slip.partyId && c.type === 'customer') ?? null
    : null;
  const partyQuery = extraction.partyName || slip.partyName;
  if (!matchedCustomer && partyQuery) {
    const partyMatch = fuzzyMatchParty(partyQuery, customers, 'customer');
    if (partyMatch.party && partyMatch.confidence === 'high') {
      matchedCustomer = partyMatch.party;
    }
  }

  const rows: OrderSlipReviewRow[] = extraction.items.map((item) => {
    const candidates = rankTopCatalogCandidates(item.matchedQuery, item.rawText, products, 3);
    const best = candidates[0] ?? null;
    const second = candidates[1] ?? null;
    const hasCloseAmbiguity = Boolean(best && second && best.score - second.score <= 10);

    const resolvedQty = item.qty > 0 ? roundMoney(item.qty) : 0;
    const resolvedRate =
      item.rate > 0
        ? roundMoney(item.rate)
        : best && best.salePrice > 0
          ? roundMoney(best.salePrice)
          : 0;
    const stockInsufficient = Boolean(
      best && best.trackQuantity && resolvedQty > best.stockQty + 0.0001,
    );

    const isUnambiguousAutoMatch =
      item.confidence === 'high' &&
      !item.ambiguityQuestion &&
      Boolean(best) &&
      (best?.score ?? 0) >= 68 &&
      !hasCloseAmbiguity &&
      resolvedQty > 0 &&
      resolvedRate > 0 &&
      !stockInsufficient;

    const autoQuestionParts: string[] = [];
    if (item.ambiguityQuestion) autoQuestionParts.push(item.ambiguityQuestion);
    if (!best) autoQuestionParts.push('No close catalog SKU found — pick product manually.');
    else if (hasCloseAmbiguity) {
      autoQuestionParts.push(
        `Multiple close SKUs (${best.name} vs ${second?.name}) — confirm exact brand/size.`,
      );
    }
    if (resolvedRate <= 0) autoQuestionParts.push('Unit rate is missing/0 — enter rate.');
    if (resolvedQty <= 0) autoQuestionParts.push('Quantity is unclear — enter quantity.');
    if (stockInsufficient && best) {
      autoQuestionParts.push(
        `Only ${best.stockQty} ${best.unit} in stock (requested ${resolvedQty}).`,
      );
    }

    return {
      id: createId('srow'),
      rawText: item.rawText,
      matchedQuery: item.matchedQuery,
      confidence: item.confidence,
      ambiguityQuestion: autoQuestionParts.join(' '),
      candidates,
      selectedProductId: best?.productId ?? '',
      productName: best?.name ?? (item.matchedQuery || item.rawText),
      urduName: best?.urduName ?? '',
      unit: best?.unit ?? (item.unit || 'Pcs'),
      qty: resolvedQty > 0 ? resolvedQty : 1,
      rate: resolvedRate,
      discountPercent: best?.defaultSaleDiscount ?? 0,
      needsConfirmation: !isUnambiguousAutoMatch,
      confirmedByAdmin: isUnambiguousAutoMatch,
    };
  });

  return {
    matchedCustomerId: matchedCustomer?.id ?? '',
    customerName: matchedCustomer?.name || partyQuery,
    customerPhone: matchedCustomer?.phone || extraction.phone,
    overallQuestions: extraction.overallQuestions,
    rows,
  };
}

/**
 * HARD CONFIRMATION GATE:
 * Returns `canConfirmAndGenerate: true` ONLY when every row is explicitly confirmed
 * by Admin, has a valid SKU, positive qty & rate, zero stock violations, and the slip
 * has not already been processed.
 */
export function evaluateOrderSlipConfirmationGate(params: {
  slip: Pick<OrderSlip, 'status' | 'linkedInvoiceNo'>;
  customerName: string;
  rows: OrderSlipReviewRow[];
  products: Product[];
}): OrderSlipGateEvaluation {
  const blockingReasons: string[] = [];

  if (params.slip.status === 'processed') {
    blockingReasons.push(
      `Slip already processed${params.slip.linkedInvoiceNo ? ` (Inv #${params.slip.linkedInvoiceNo})` : ''}.`,
    );
  }
  if (!params.customerName.trim()) {
    blockingReasons.push('Enter or select a Customer / Party Name.');
  }
  if (params.rows.length === 0) {
    blockingReasons.push('Add or extract at least one line item.');
  }

  let unconfirmedCount = 0;
  let missingProductCount = 0;
  let invalidQtyOrRateCount = 0;
  const lineDrafts: LineItemDraft[] = [];

  for (const row of params.rows) {
    if (!row.confirmedByAdmin) unconfirmedCount += 1;
    if (!row.selectedProductId.trim()) missingProductCount += 1;
    if (row.qty <= 0 || row.rate <= 0) invalidQtyOrRateCount += 1;

    if (row.selectedProductId.trim() && row.qty > 0) {
      const discountAmt = roundMoney((row.qty * Math.max(0, row.rate) * clampDiscountPercent(row.discountPercent)) / 100);
      lineDrafts.push({
        id: row.id,
        productId: row.selectedProductId,
        productName: row.productName,
        urduName: row.urduName,
        unit: row.unit || 'Pcs',
        quantity: row.qty,
        rate: row.rate,
        taxPercent: 0,
        discountPercent: clampDiscountPercent(row.discountPercent),
        discount: discountAmt,
      });
    }
  }

  if (unconfirmedCount > 0) {
    blockingReasons.push(
      `${unconfirmedCount} flagged ${unconfirmedCount === 1 ? 'row needs' : 'rows need'} Admin confirmation.`,
    );
  }
  if (missingProductCount > 0) {
    blockingReasons.push(
      `${missingProductCount} ${missingProductCount === 1 ? 'row is' : 'rows are'} missing a matched catalog SKU.`,
    );
  }
  if (invalidQtyOrRateCount > 0) {
    blockingReasons.push(
      `${invalidQtyOrRateCount} ${invalidQtyOrRateCount === 1 ? 'row needs' : 'rows need'} a valid Qty & Rate (> 0).`,
    );
  }

  const stockErrors = validateStockForInvoice(params.products, lineDrafts);
  if (stockErrors.length > 0) {
    const first = stockErrors[0];
    blockingReasons.push(
      `Insufficient stock for "${first.productName}" (avail ${first.availableQty}, req ${first.requestedQty}).`,
    );
  }

  return {
    canConfirmAndGenerate: blockingReasons.length === 0,
    unconfirmedCount,
    stockErrors,
    blockingReasons,
  };
}
