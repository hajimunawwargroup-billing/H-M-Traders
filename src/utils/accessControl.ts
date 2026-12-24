import type { AppAccessMode, UserProfile } from '../types/models';

export const DEFAULT_OWNER_PIN = '1234';
export const DEFAULT_MAX_STAFF_DISCOUNT_PERCENT = 10;

export interface RolePermissions {
  isOwner: boolean;
  isStaff: boolean;
  canViewProfit: boolean;
  canViewCostPrice: boolean;
  canBulkUpdatePrices: boolean;
  canOpenSettings: boolean;
  canBackupRestore: boolean;
  canWipeDemoData: boolean;
  canManageUsers: boolean;
  canEditSavedInvoice: boolean;
  canDeleteRecords: boolean;
  canEditOpeningCash: boolean;
  canOverrideDiscount: boolean;
  maxDiscountPercent: number;
  canCreateInvoice: boolean;
  canRecordReceipt: boolean;
  canRecordCheque: boolean;
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin.trim());
}

export function normalizeOwnerPin(pin: string | undefined | null): string {
  const trimmed = (pin ?? '').trim();
  return isValidPin(trimmed) ? trimmed : DEFAULT_OWNER_PIN;
}

export function verifyOwnerPin(enteredPin: string, savedPin: string | undefined | null): boolean {
  const expected = normalizeOwnerPin(savedPin);
  return enteredPin.trim() === expected;
}

export function normalizeMaxStaffDiscount(value: number | undefined | null): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_MAX_STAFF_DISCOUNT_PERCENT;
  return Math.max(0, Math.min(100, Math.round(n * 100) / 100));
}

/**
 * Resolves the authoritative access mode.
 * When signed in with a Firebase Staff account (`role === 'staff'`), the user is
 * strictly locked to 'staff' mode and cannot elevate via local PIN toggle.
 */
export function resolveEffectiveAccessMode(
  localMode: AppAccessMode,
  cloudProfile: UserProfile | null | undefined,
): AppAccessMode {
  if (cloudProfile && cloudProfile.role === 'staff') {
    return 'staff';
  }
  return localMode;
}

export function getRolePermissions(
  mode: AppAccessMode,
  maxStaffDiscountPercent?: number | null,
): RolePermissions {
  const isOwner = mode === 'owner';
  const staffLimit = normalizeMaxStaffDiscount(maxStaffDiscountPercent);
  return {
    isOwner,
    isStaff: !isOwner,
    canViewProfit: isOwner,
    canViewCostPrice: isOwner,
    canBulkUpdatePrices: isOwner,
    canOpenSettings: isOwner,
    canBackupRestore: isOwner,
    canWipeDemoData: isOwner,
    canManageUsers: isOwner,
    canEditSavedInvoice: isOwner,
    canDeleteRecords: isOwner,
    canEditOpeningCash: isOwner,
    canOverrideDiscount: isOwner,
    maxDiscountPercent: isOwner ? 100 : staffLimit,
    // Daily counter operations always accessible in both Owner & Staff modes
    canCreateInvoice: true,
    canRecordReceipt: true,
    canRecordCheque: true,
  };
}

export interface DiscountValidationResult {
  ok: boolean;
  effectivePercent: number;
  maxAllowedPercent: number;
  error?: string;
}

export function validateInvoiceDiscountForRole(
  subTotal: number,
  totalDiscount: number,
  mode: AppAccessMode,
  maxStaffDiscountPercent?: number | null,
): DiscountValidationResult {
  const safeSub = Math.max(0, Number(subTotal) || 0);
  const safeDisc = Math.max(0, Number(totalDiscount) || 0);
  const effectivePercent = safeSub > 0 ? Math.round((safeDisc / safeSub) * 10000) / 100 : 0;

  if (safeDisc > safeSub && safeSub > 0) {
    return {
      ok: false,
      effectivePercent,
      maxAllowedPercent: mode === 'owner' ? 100 : normalizeMaxStaffDiscount(maxStaffDiscountPercent),
      error: 'Total discount cannot exceed invoice subtotal.',
    };
  }

  if (mode === 'owner') {
    return { ok: true, effectivePercent, maxAllowedPercent: 100 };
  }

  const maxAllowedPercent = normalizeMaxStaffDiscount(maxStaffDiscountPercent);
  if (effectivePercent > maxAllowedPercent + 0.01) {
    return {
      ok: false,
      effectivePercent,
      maxAllowedPercent,
      error: `Staff discount limit is ${maxAllowedPercent}%. Current bill discount is ${effectivePercent.toFixed(1)}%. Ask Admin to approve higher discounts.`,
    };
  }

  return { ok: true, effectivePercent, maxAllowedPercent };
}
