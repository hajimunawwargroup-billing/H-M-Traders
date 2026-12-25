import type { AppState, Product } from '../types/models';
import { roundMoney } from '../utils/calculations';
import { clampDiscountPercent, sanitizeKgPerPcs } from '../utils/wholesaleProduct';
import {
  createCleanInitialState,
  DEFAULT_LETTERHEAD_PATH,
  DEFAULT_LOGO_PATH,
  LEGACY_DEFAULT_LETTERHEAD_PATH,
  STATE_VERSION,
} from './seedData';

export const PROD_STORAGE_PREFIX = 'hm_traders_prod_v4';

export interface StorageRepository {
  load(): AppState;
  save(state: AppState): void;
  reset(): AppState;
  loadForUser(workspaceId: string, uid: string): AppState;
  saveForUser(workspaceId: string, uid: string, state: AppState): void;
  clearForUser(workspaceId: string, uid: string): void;
}

function getUserStorageKey(workspaceId: string, uid: string): string {
  const safeWs = workspaceId.trim();
  const safeUid = uid.trim();
  return `${PROD_STORAGE_PREFIX}_${safeWs}_${safeUid}`;
}

function preserveCreatorMeta<T extends { createdBy?: string; createdByName?: string }>(item: T): T {
  const next = { ...item };
  if (typeof item.createdBy === 'string' && item.createdBy.trim()) {
    next.createdBy = item.createdBy.trim();
  }
  if (typeof item.createdByName === 'string' && item.createdByName.trim()) {
    next.createdByName = item.createdByName.trim();
  }
  return next;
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
    return preserveCreatorMeta({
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
          : 0,
      trackQuantity: p.trackQuantity !== false,
      defaultSaleDiscount: clampDiscountPercent(p.defaultSaleDiscount),
      defaultPurchaseDiscount: clampDiscountPercent(p.defaultPurchaseDiscount),
      preferredSupplierId: String(p.preferredSupplierId ?? '').trim().slice(0, 80),
      kgPerPcs: sanitizeKgPerPcs(p.kgPerPcs),
    });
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
          : 0,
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
    parties: obj.parties.map((p) =>
      preserveCreatorMeta({
        ...p,
        email: p.email ?? '',
      }),
    ),
    invoices: obj.invoices.map((item) => preserveCreatorMeta(item)),
    salesReturns: Array.isArray(obj.salesReturns)
      ? obj.salesReturns.map((item) => preserveCreatorMeta(item))
      : [],
    purchases: obj.purchases.map((item) => preserveCreatorMeta(item)),
    payments: obj.payments.map((item) => preserveCreatorMeta(item)),
    expenses: Array.isArray(obj.expenses)
      ? obj.expenses.map((item) => preserveCreatorMeta(item))
      : [],
    cheques: Array.isArray(obj.cheques)
      ? obj.cheques.map((item) => preserveCreatorMeta(item))
      : [],
  };
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return null;
}

export const localStorageRepository: StorageRepository = {
  load(): AppState {
    const clean = createCleanInitialState();
    const storage = getStorage();
    if (!storage) return clean;
    try {
      const raw = storage.getItem(PROD_STORAGE_PREFIX);
      if (raw) {
        const normalized = normalizeState(JSON.parse(raw));
        if (normalized) {
          return normalized;
        }
      }
    } catch {
      // Fall back to clean initial state if storage is unavailable or corrupted.
    }
    return clean;
  },

  save(state: AppState): void {
    const storage = getStorage();
    if (!storage) return;
    try {
      storage.setItem(PROD_STORAGE_PREFIX, JSON.stringify(state));
    } catch {
      // Ignore storage quota issues without crashing UI.
    }
  },

  reset(): AppState {
    const clean = createCleanInitialState();
    const storage = getStorage();
    if (storage) {
      try {
        storage.removeItem(PROD_STORAGE_PREFIX);
      } catch {
        // Ignore storage errors.
      }
    }
    return clean;
  },

  loadForUser(workspaceId: string, uid: string): AppState {
    const clean = createCleanInitialState();
    if (!workspaceId.trim() || !uid.trim()) return clean;
    const storage = getStorage();
    if (!storage) return clean;
    const key = getUserStorageKey(workspaceId, uid);
    try {
      const raw = storage.getItem(key);
      if (raw) {
        const normalized = normalizeState(JSON.parse(raw));
        if (normalized) {
          return normalized;
        }
      }
    } catch {
      // Fall back to clean state if user cache is unavailable or corrupted.
    }
    return clean;
  },

  saveForUser(workspaceId: string, uid: string, state: AppState): void {
    if (!workspaceId.trim() || !uid.trim()) return;
    const storage = getStorage();
    if (!storage) return;
    const key = getUserStorageKey(workspaceId, uid);
    try {
      storage.setItem(key, JSON.stringify(state));
    } catch {
      // Ignore storage quota issues without crashing UI.
    }
  },

  clearForUser(workspaceId: string, uid: string): void {
    if (!workspaceId.trim() || !uid.trim()) return;
    const storage = getStorage();
    if (!storage) return;
    const key = getUserStorageKey(workspaceId, uid);
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage errors.
    }
  },
};

export const loadForUser = (workspaceId: string, uid: string): AppState =>
  localStorageRepository.loadForUser(workspaceId, uid);
export const saveForUser = (workspaceId: string, uid: string, state: AppState): void =>
  localStorageRepository.saveForUser(workspaceId, uid, state);
export const clearForUser = (workspaceId: string, uid: string): void =>
  localStorageRepository.clearForUser(workspaceId, uid);
