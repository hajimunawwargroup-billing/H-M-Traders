import type { UserRole } from '../types/models';

const DEFAULT_ADMIN_EMAIL_WHITELIST: readonly string[] = [
  'hajimunawwargroup@gmail.com',
];

export const SUB_ADMIN_EMAIL = 'mustafaischoolpakistan@gmail.com';

export function isSubAdminEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === SUB_ADMIN_EMAIL;
}

export function resolveUserRole(role: unknown, email: string | null | undefined): UserRole {
  if (isSubAdminEmail(email)) return 'admin';
  return role === 'staff' ? 'staff' : 'admin';
}

function readRawAdminWhitelistEnv(): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const raw = env?.VITE_ADMIN_EMAIL_WHITELIST;
  return typeof raw === 'string' ? raw : '';
}

function parseEmailList(raw: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(/[,;\s]+/)) {
    const normalized = part.trim().toLowerCase().replace(/^["']+|["']+$/g, '');
    if (normalized) {
      seen.add(normalized);
    }
  }
  return Array.from(seen);
}

/**
 * Returns true when `VITE_ADMIN_EMAIL_WHITELIST` is explicitly configured
 * with at least one non-empty email entry.
 */
export function hasExplicitAdminWhitelistEnv(): boolean {
  return parseEmailList(readRawAdminWhitelistEnv()).length > 0;
}

/**
 * Returns normalized, deduplicated Owner/Admin whitelisted email addresses.
 * Falls back to `['hajimunawwargroup@gmail.com']` when `VITE_ADMIN_EMAIL_WHITELIST` is empty or unset.
 */
export function getWhitelistedAdminEmails(): string[] {
  const parsed = parseEmailList(readRawAdminWhitelistEnv());
  return parsed.length > 0 ? parsed : [...DEFAULT_ADMIN_EMAIL_WHITELIST];
}

/**
 * Case-insensitive check for whether the provided email is authorized for Admin bootstrap
 * and Google Admin Sign-In.
 */
export function isWhitelistedAdminEmail(email: string | null | undefined): boolean {
  if (!email || typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return false;
  return getWhitelistedAdminEmails().includes(normalized);
}
