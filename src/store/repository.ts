import type { AppState } from '../types/models';
import { createSeedState, STATE_VERSION } from './seedData';

const STORAGE_KEY = 'hm_traders_state_v2';

/**
 * Storage contract kept clean and modular so localStorage can be swapped
 * for a Supabase-backed adapter without changing UI components.
 */
export interface StorageRepository {
  load(): AppState;
  save(state: AppState): void;
  reset(): AppState;
}

function isValidState(candidate: unknown): candidate is AppState {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Partial<AppState>;
  return (
    obj.version === STATE_VERSION &&
    Boolean(obj.company) &&
    Array.isArray(obj.products) &&
    Array.isArray(obj.parties) &&
    Array.isArray(obj.invoices) &&
    Array.isArray(obj.purchases) &&
    Array.isArray(obj.payments)
  );
}

export const localStorageRepository: StorageRepository = {
  load(): AppState {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = createSeedState();
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
        return seed;
      }
      const parsed: unknown = JSON.parse(raw);
      if (isValidState(parsed)) {
        return parsed;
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
