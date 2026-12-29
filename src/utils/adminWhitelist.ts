import type { StaffDepartmentRole, UserRole } from '../types/models';

const DEFAULT_ADMIN_EMAIL_WHITELIST: readonly string[] = [
  'hajimunawwargroup@gmail.com',
];

export const SUB_ADMIN_EMAIL = 'mustafaischoolpakistan@gmail.com';

export const DEFAULT_CEO_EMAIL = 'sathanasshahbaz@gmail.com';

export const STAFF_DEPARTMENT_ROLES: readonly StaffDepartmentRole[] = [
  'market',
  'office',
  'shop',
  'staff',
];

function readRawCeoEmailEnv(): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const raw = env?.VITE_CEO_EMAIL;
  return typeof raw === 'string' ? raw.trim().toLowerCase().replace(/^["']+|["']+$/g, '') : '';
}

export function getCeoEmail(): string {
  const envEmail = readRawCeoEmailEnv();
  return envEmail && envEmail.includes('@') ? envEmail : DEFAULT_CEO_EMAIL;
}

export function isCeoEmail(email: string | null | undefined): boolean {
  if (!email || typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return false;
  return normalized === getCeoEmail();
}

export function isSubAdminEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === SUB_ADMIN_EMAIL;
}

export function isCeoRole(role: UserRole | null | undefined): boolean {
  return role === 'ceo';
}

export function isAdminRole(role: UserRole | null | undefined): boolean {
  return role === 'admin';
}

export function isStaffRole(role: UserRole | null | undefined): boolean {
  return role === 'market' || role === 'office' || role === 'shop' || role === 'staff';
}

export function resolveUserRole(role: unknown, email: string | null | undefined): UserRole {
  if (isCeoEmail(email)) return 'ceo';
  if (isSubAdminEmail(email)) return 'admin';
  if (role === 'ceo') return 'ceo';
  if (role === 'market' || role === 'office' || role === 'shop' || role === 'staff') {
    return role;
  }
  return 'admin';
}

export function getRoleDisplayLabel(role: UserRole | null | undefined): string {
  switch (role) {
    case 'admin':
      return 'Admin';
    case 'ceo':
      return 'CEO (Watch)';
    case 'market':
      return 'Market Staff';
    case 'office':
      return 'Office Staff';
    case 'shop':
    case 'staff':
      return 'Shop Staff';
    default:
      return 'Staff';
  }
}

export function getRoleShortLabel(role: UserRole | null | undefined): string {
  switch (role) {
    case 'admin':
      return 'Admin';
    case 'ceo':
      return 'CEO';
    case 'market':
      return 'Market';
    case 'office':
      return 'Office';
    case 'shop':
    case 'staff':
      return 'Shop';
    default:
      return 'Staff';
  }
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
