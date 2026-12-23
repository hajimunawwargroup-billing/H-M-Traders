import type { Party, Product } from '../types/models';
import { createId, roundMoney } from './calculations';

export type BillScanMode = 'purchase' | 'sale';

export interface ScannedBillLineItem {
  rawName: string;
  urduName: string;
  brand: string;
  productCode: string;
  unit: string;
  quantity: number;
  rate: number;
  discount: number;
}

export interface ScannedBillResult {
  partyName: string;
  date: string;
  invoiceNo: string;
  notes: string;
  items: ScannedBillLineItem[];
}

export interface DetectedProductSuggestion {
  name: string;
  urduName: string;
  brand: string;
  category: string;
  packing: string;
  unit: string;
  confidenceNote: string;
}

export type MatchConfidence = 'high' | 'medium' | 'none';

export interface ProductMatchResult {
  product: Product | null;
  confidence: MatchConfidence;
  score: number;
  reason: string;
}

export interface PartyMatchResult {
  party: Party | null;
  confidence: MatchConfidence;
  score: number;
}

export interface MatchedBillLineItem {
  id: string;
  rawName: string;
  urduName: string;
  brand: string;
  productCode: string;
  category: string;
  unit: string;
  quantity: number;
  rate: number;
  discount: number;
  matchedProductId: string;
  matchedProductName: string;
  matchConfidence: MatchConfidence;
  matchScore: number;
  matchReason: string;
  createAsNew: boolean;
}

export interface MatchedScannedBill {
  extractedPartyName: string;
  matchedPartyId: string;
  partyMatchConfidence: MatchConfidence;
  date: string;
  invoiceNo: string;
  notes: string;
  items: MatchedBillLineItem[];
}

function normalizeCode(raw: string | undefined | null): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_\-./]+/g, '');
}

function normalizeText(raw: string | undefined | null): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/["'“”″]/g, ' inch ')
    .replace(/[’']/g, '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip Urdu diacritics & tatweel
    .replace(/[^\p{L}\p{N}/]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'pcs',
  'pc',
  'nos',
  'no',
  'box',
  'pack',
  'pkt',
  'size',
  'item',
  'pipe',
  'fitting',
]);

function tokenize(raw: string | undefined | null): string[] {
  const norm = normalizeText(raw);
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((tok) => tok.length > 0 && !STOP_WORDS.has(tok));
}

function extractSizeTokens(raw: string | undefined | null): string[] {
  const norm = normalizeText(raw);
  if (!norm) return [];
  const matches = norm.match(/\b\d+(?:\.\d+)?(?:\/\d+)?(?:mm|cm|m|ft|inch)?\b/g);
  return matches ? Array.from(new Set(matches)) : [];
}

function diceTokenOverlap(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const bSet = new Set(bTokens);
  let exactHits = 0;
  let partialHits = 0;

  for (const tok of aTokens) {
    if (bSet.has(tok)) {
      exactHits += 1;
    } else if (
      tok.length >= 3 &&
      bTokens.some((bt) => bt.length >= 3 && (bt.includes(tok) || tok.includes(bt)))
    ) {
      partialHits += 0.65;
    }
  }

  const hits = exactHits + partialHits;
  const dice = (2 * hits) / (aTokens.length + bTokens.length);
  const containment = hits / Math.min(aTokens.length, bTokens.length);
  return Math.min(1, dice * 0.65 + containment * 0.35);
}

/**
 * Deterministically fuzzy-matches an AI-extracted bill line item against the H.M TRADERS catalog
 * using Product Code/SKU, Brand, English product name, and Urdu product name.
 */
export function fuzzyMatchProduct(
  item: Pick<ScannedBillLineItem, 'rawName' | 'urduName' | 'brand' | 'productCode'>,
  products: Product[],
): ProductMatchResult {
  if (products.length === 0) {
    return { product: null, confidence: 'none', score: 0, reason: 'Catalog is empty' };
  }

  const queryCode = normalizeCode(item.productCode);
  const queryBrand = normalizeText(item.brand);
  const queryEnNorm = normalizeText(item.rawName);
  const queryUrNorm = normalizeText(item.urduName);
  const queryCombined = `${item.brand} ${item.rawName}`.trim();
  const queryTokens = tokenize(queryCombined);
  const queryUrTokens = tokenize(item.urduName);
  const querySizes = extractSizeTokens(queryCombined);

  // 1. Exact Product Code / SKU match first
  if (queryCode.length >= 2) {
    const exactCodeMatch = products.find((p) => {
      const pCode = normalizeCode(p.code);
      const pSku = normalizeCode(p.sku);
      return (pCode && pCode === queryCode) || (pSku && pSku === queryCode);
    });
    if (exactCodeMatch) {
      return {
        product: exactCodeMatch,
        confidence: 'high',
        score: 100,
        reason: `Exact Product Code match (${exactCodeMatch.code || exactCodeMatch.sku})`,
      };
    }
  }

  let bestProduct: Product | null = null;
  let bestScore = 0;
  let bestReason = 'No close catalog match';

  for (const product of products) {
    let score = 0;
    const reasons: string[] = [];

    const pCode = normalizeCode(product.code || product.sku);
    const pBrand = normalizeText(product.brand);
    const pEnNorm = normalizeText(product.name);
    const pUrNorm = normalizeText(product.urduName);
    const pTokens = tokenize(`${product.brand ?? ''} ${product.name}`);
    const pUrTokens = tokenize(product.urduName);
    const pSizes = extractSizeTokens(`${product.name} ${product.packing ?? ''}`);

    // Code partial match or code embedded inside rawName
    if (pCode.length >= 3) {
      if (queryCode && (pCode.includes(queryCode) || queryCode.includes(pCode))) {
        score += 38;
        reasons.push('Code match');
      } else if (normalizeCode(item.rawName).includes(pCode)) {
        score += 30;
        reasons.push('Code in description');
      }
    }

    // Brand scoring
    if (pBrand) {
      if (queryBrand && (queryBrand === pBrand || queryBrand.includes(pBrand) || pBrand.includes(queryBrand))) {
        score += 24;
        reasons.push(`Brand ${product.brand}`);
      } else if (!queryBrand && queryEnNorm.includes(pBrand)) {
        score += 20;
        reasons.push(`Brand ${product.brand}`);
      } else if (queryBrand && queryBrand !== pBrand) {
        score -= 12;
      }
    }

    // English name exact / substring / token overlap
    if (queryEnNorm && pEnNorm) {
      if (queryEnNorm === pEnNorm) {
        score += 72;
        reasons.push('Exact English name');
      } else if (
        queryEnNorm.length >= 5 &&
        pEnNorm.length >= 5 &&
        (pEnNorm.includes(queryEnNorm) || queryEnNorm.includes(pEnNorm))
      ) {
        score += 56;
        reasons.push('English name match');
      } else {
        const overlap = diceTokenOverlap(queryTokens, pTokens);
        if (overlap > 0) {
          score += Math.round(overlap * 62);
          if (overlap >= 0.45) reasons.push('Name similarity');
        }
      }
    }

    // Urdu name matching (when extracted Urdu text or Urdu inside rawName is present)
    const effectiveQueryUrdu = queryUrNorm || (/[\u0600-\u06FF]/.test(item.rawName) ? queryEnNorm : '');
    const effectiveQueryUrTokens = queryUrTokens.length > 0 ? queryUrTokens : tokenize(effectiveQueryUrdu);
    if (effectiveQueryUrdu && pUrNorm) {
      if (effectiveQueryUrdu === pUrNorm) {
        score += 72;
        reasons.push('Exact Urdu name');
      } else if (
        effectiveQueryUrdu.length >= 4 &&
        pUrNorm.length >= 4 &&
        (pUrNorm.includes(effectiveQueryUrdu) || effectiveQueryUrdu.includes(pUrNorm))
      ) {
        score += 54;
        reasons.push('Urdu name match');
      } else {
        const urOverlap = diceTokenOverlap(effectiveQueryUrTokens, pUrTokens);
        if (urOverlap > 0) {
          score += Math.round(urOverlap * 60);
          if (urOverlap >= 0.45) reasons.push('Urdu similarity');
        }
      }
    }

    // Size/dimension consistency check (critical for pipes & fittings: 20mm vs 25mm vs 32mm)
    if (querySizes.length > 0 && pSizes.length > 0) {
      const sizeMatches = querySizes.filter((sz) => pSizes.includes(sz)).length;
      if (sizeMatches > 0) {
        score += 12;
      } else {
        score -= 18;
      }
    }

    const clampedScore = Math.max(0, Math.min(99, Math.round(score)));
    if (clampedScore > bestScore) {
      bestScore = clampedScore;
      bestProduct = product;
      bestReason = reasons.length > 0 ? reasons.join(' · ') : 'Fuzzy catalog match';
    }
  }

  if (bestProduct && bestScore >= 60) {
    return { product: bestProduct, confidence: 'high', score: bestScore, reason: bestReason };
  }
  if (bestProduct && bestScore >= 38) {
    return { product: bestProduct, confidence: 'medium', score: bestScore, reason: bestReason };
  }
  return {
    product: null,
    confidence: 'none',
    score: bestScore,
    reason: 'Unmatched — link manually or create as new product',
  };
}

/**
 * Matches an extracted supplier or customer name against existing H.M TRADERS parties.
 */
export function fuzzyMatchParty(
  extractedName: string,
  parties: Party[],
  targetType: 'customer' | 'supplier',
): PartyMatchResult {
  const candidates = parties.filter((p) => p.type === targetType);
  const queryNorm = normalizeText(extractedName);
  if (!queryNorm || candidates.length === 0) {
    return { party: null, confidence: 'none', score: 0 };
  }

  const queryTokens = tokenize(extractedName);
  let bestParty: Party | null = null;
  let bestScore = 0;

  for (const party of candidates) {
    const pName = normalizeText(party.name);
    const pUrdu = normalizeText(party.urduName);
    const pContact = normalizeText(party.contactPerson);
    let score = 0;

    if (queryNorm === pName || (pUrdu && queryNorm === pUrdu)) {
      score = 100;
    } else if (
      queryNorm.length >= 4 &&
      (pName.includes(queryNorm) || queryNorm.includes(pName))
    ) {
      score = 82;
    } else if (pContact && queryNorm.length >= 4 && (pContact.includes(queryNorm) || queryNorm.includes(pContact))) {
      score = 72;
    } else {
      const nameOverlap = diceTokenOverlap(queryTokens, tokenize(party.name));
      const urOverlap = pUrdu ? diceTokenOverlap(queryTokens, tokenize(party.urduName)) : 0;
      score = Math.round(Math.max(nameOverlap, urOverlap) * 85);
    }

    if (score > bestScore) {
      bestScore = score;
      bestParty = party;
    }
  }

  if (bestParty && bestScore >= 65) {
    return { party: bestParty, confidence: 'high', score: bestScore };
  }
  if (bestParty && bestScore >= 40) {
    return { party: bestParty, confidence: 'medium', score: bestScore };
  }
  return { party: null, confidence: 'none', score: bestScore };
}

/**
 * Converts raw Gemini bill scan output into an editable Review & Confirm draft
 * matched against existing products and parties.
 */
export function matchScannedBillToCatalog(
  scanned: ScannedBillResult,
  products: Product[],
  parties: Party[],
  mode: BillScanMode,
): MatchedScannedBill {
  const targetPartyType = mode === 'purchase' ? 'supplier' : 'customer';
  const partyMatch = fuzzyMatchParty(scanned.partyName, parties, targetPartyType);

  const items: MatchedBillLineItem[] = scanned.items.map((item) => {
    const match = fuzzyMatchProduct(item, products);
    const matched = match.product;
    const defaultRate =
      item.rate > 0
        ? roundMoney(item.rate)
        : matched
        ? mode === 'purchase'
          ? matched.costPrice || matched.rate
          : matched.rate
        : 0;

    return {
      id: createId('scan_li'),
      rawName: item.rawName || item.urduName,
      urduName: item.urduName || matched?.urduName || '',
      brand: item.brand || matched?.brand || '',
      productCode: item.productCode || matched?.code || matched?.sku || '',
      category: matched?.category || 'Fittings',
      unit: item.unit || matched?.unit || 'Pcs',
      quantity: Math.max(0.01, roundMoney(item.quantity || 1)),
      rate: Math.max(0, roundMoney(defaultRate)),
      discount: Math.max(0, roundMoney(item.discount || 0)),
      matchedProductId: matched?.id ?? '',
      matchedProductName: matched?.name ?? item.rawName,
      matchConfidence: match.confidence,
      matchScore: match.score,
      matchReason: match.reason,
      createAsNew: !matched,
    };
  });

  return {
    extractedPartyName: scanned.partyName,
    matchedPartyId: partyMatch.party?.id ?? '',
    partyMatchConfidence: partyMatch.confidence,
    date: scanned.date,
    invoiceNo: scanned.invoiceNo,
    notes: scanned.notes,
    items,
  };
}
