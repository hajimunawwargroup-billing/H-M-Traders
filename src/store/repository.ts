import type { AppState, Product } from '../types/models';
import { roundMoney } from '../utils/calculations';
import { clampDiscountPercent, sanitizeKgPerPcs } from '../utils/wholesaleProduct';
import {
  createSeedState,
  DEFAULT_LETTERHEAD_PATH,
  DEFAULT_LOGO_PATH,
  LEGACY_DEFAULT_LETTERHEAD_PATH,
  STATE_VERSION,
} from './seedData';

const STORAGE_KEY = 'hm_traders_state_v3';
const LEGACY_STORAGE_KEY = 'hm_traders_state_v2';

export interface StorageRepository {
  load(): AppState;
  save(state: AppState): void;
  reset(): AppState;
}

function normalizeState(candidate: unknown): AppState | null {
  if (!candidate || typeof candidate !== 'object') return null;
  const obj = candidate as Partial<AppState>;
  if (
    !obj.company ||
    !Array.isArray(obj.products) ||
    !Array.isArray(obj.parties) ||
    !Array.isArray(obj.invoices) ||
    !Array.isArray(obj.purchases) ||
    !Array.isArray(obj.payments)
  ) {
    return null;
  }

  const products: Product[] = obj.products.map((p) => {
    const code = String(p.code || p.sku || '').trim();
    return {
      ...p,
      code,
      sku: code,
      brand: String(p.brand ?? '').trim(),
      packing: String(p.packing ?? '').trim(),
      thumbnailDataUrl:
        typeof p.thumbnailDataUrl === 'string' && p.thumbnailDataUrl.startsWith('data:image/')
          ? p.thumbnailDataUrl.slice(0, 38_000)
          : '',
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

  const rawPin = typeof obj.company.ownerPin === 'string' ? obj.company.ownerPin.trim() : '';
  const ownerPin = /^\d{4}$/.test(rawPin) ? rawPin : '1234';

  return {
    version: STATE_VERSION,
    company: {
      name: obj.company.name || 'H.M TRADERS',
      tagline: obj.company.tagline ?? 'Deals In Asli Shahbaz Industry',
      address: obj.company.address ?? '',
      phones: obj.company.phones ?? '',
      email: obj.company.email ?? '',
      defaultTermsDays: Number(obj.company.defaultTermsDays ?? 0),
      openingCashBalance:
        typeof obj.company.openingCashBalance === 'number' && Number.isFinite(obj.company.openingCashBalance)
          ? obj.company.openingCashBalance
          : 45000,
      ownerPin,
      maxStaffDiscountPercent:
        typeof obj.company.maxStaffDiscountPercent === 'number' &&
        Number.isFinite(obj.company.maxStaffDiscountPercent)
          ? Math.max(0, Math.min(100, Math.round(obj.company.maxStaffDiscountPercent * 100) / 100))
          : 10,
      preparedByName: obj.company.preparedByName ?? '',
      approvedByName: obj.company.approvedByName ?? '',
      preparedByLabel: obj.company.preparedByLabel ?? 'Prepared By',
      approvedByLabel: obj.company.approvedByLabel ?? 'Approved By',
      logoDataUrl: obj.company.logoDataUrl || DEFAULT_LOGO_PATH,
      letterheadDataUrl:
        !obj.company.letterheadDataUrl ||
        obj.company.letterheadDataUrl === LEGACY_DEFAULT_LETTERHEAD_PATH
          ? DEFAULT_LETTERHEAD_PATH
          : obj.company.letterheadDataUrl,
    },
    products,
    parties: obj.parties.map((p) => ({
      ...p,
      email: p.email ?? '',
    })),
    invoices: obj.invoices,
    salesReturns: Array.isArray(obj.salesReturns) ? obj.salesReturns : [],
    purchases: obj.purchases,
    payments: obj.payments,
    expenses: Array.isArray(obj.expenses) ? obj.expenses : [],
    cheques: Array.isArray(obj.cheques) ? obj.cheques : [],
  };
}

export const localStorageRepository: StorageRepository = {
  load(): AppState {
    try {
      const raw =
        window.localStorage.getItem(STORAGE_KEY) ??
        window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        const normalized = normalizeState(JSON.parse(raw));
        if (normalized) {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
          return normalized;
        }
      }
    } catch {
      // Fall back to fresh seed data if storage is unavailable or corrupted.
    }
    const seed = createSeedState();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    } catch {
      // Ignore quota errors in restricted contexts.
    }
    return seed;
  },

  save(state: AppState): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota issues without crashing UI.
    }
  },

  reset(): AppState {
    const seed = createSeedState();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    } catch {
      // Ignore storage write errors.
    }
    return seed;
  },
};
