import type { AppAccessMode, AppState, ApprovalStatus, UserProfile, UserRole } from '../types/models';

export const DEFAULT_OWNER_PIN = '1234';
export const DEFAULT_MAX_STAFF_DISCOUNT_PERCENT = 10;

export interface RolePermissions {
  isOwner: boolean;
  isCeo: boolean;
  isStaff: boolean;
  userRole: UserRole;
  canApproveRecords: boolean;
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
  canCreatePurchase: boolean;
  canCreateProduct: boolean;
  canCreateParty: boolean;
  canRecordReturn: boolean;
  canRecordExpense: boolean;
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
 * Returns 'owner' ONLY when signed in with an active Firebase Admin profile.
 * Unauthenticated, inactive, or Staff users are strictly locked to 'staff' mode.
 */
export function resolveEffectiveAccessMode(
  _localMode: AppAccessMode,
  cloudProfile: UserProfile | null | undefined,
): AppAccessMode {
  return cloudProfile && cloudProfile.active && cloudProfile.role === 'admin'
    ? 'owner'
    : 'staff';
}

export function canUserReadRecord(
  record: { createdBy?: string },
  profile: UserProfile | null,
  options?: { alwaysAdminOnlyAll?: boolean },
): boolean {
  if (!profile || !profile.active) return false;
  if (profile.role === 'admin' || profile.role === 'ceo') return true;
  if (!options?.alwaysAdminOnlyAll && profile.canViewAllRecords === true) return true;
  return Boolean(record.createdBy && record.createdBy === profile.uid);
}

export function extractDistinctCreators<
  T extends { createdBy?: string; createdByName?: string },
>(items: T[]): Array<{ uid: string; name: string }> {
  const byUid = new Map<string, string>();
  for (const item of items) {
    const uid = (item.createdBy ?? '').trim();
    if (!uid) continue;
    const name = (item.createdByName ?? '').trim() || uid;
    if (!byUid.has(uid) || byUid.get(uid) === uid) {
      byUid.set(uid, name);
    }
  }
  return Array.from(byUid.entries())
    .map(([uid, name]) => ({ uid, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getEffectiveApprovalStatus(record: {
  approvalStatus?: ApprovalStatus;
}): ApprovalStatus {
  return record.approvalStatus ?? 'approved';
}

export function countPendingApprovals(state: AppState): number {
  let count = 0;
  const lists: Array<Array<{ approvalStatus?: ApprovalStatus }>> = [
    state.invoices,
    state.purchases,
    state.payments,
    state.salesReturns,
    state.expenses,
    state.cheques ?? [],
    state.parties,
    state.products,
  ];
  for (const list of lists) {
    for (const item of list) {
      if (item.approvalStatus === 'pending') count += 1;
    }
  }
  return count;
}

export function getRolePermissions(
  mode: AppAccessMode,
  maxStaffDiscountPercent?: number | null,
  userRole?: UserRole | null,
): RolePermissions {
  const isCeo = userRole === 'ceo';
  const isOwner = !isCeo && mode === 'owner';
  const effectiveRole: UserRole = isCeo
    ? 'ceo'
    : isOwner
      ? 'admin'
      : userRole && userRole !== 'admin'
        ? userRole
        : 'staff';
  const staffLimit = normalizeMaxStaffDiscount(maxStaffDiscountPercent);

  if (isCeo) {
    // Executive Watch / Read-Only Oversight: full visibility (including profit & cost), zero mutations
    return {
      isOwner: false,
      isCeo: true,
      isStaff: false,
      userRole: 'ceo',
      canApproveRecords: false,
      canViewProfit: true,
      canViewCostPrice: true,
      canBulkUpdatePrices: false,
      canOpenSettings: false,
      canBackupRestore: false,
      canWipeDemoData: false,
      canManageUsers: false,
      canEditSavedInvoice: false,
      canDeleteRecords: false,
      canEditOpeningCash: false,
      canOverrideDiscount: false,
      maxDiscountPercent: 0,
      canCreateInvoice: false,
      canCreatePurchase: false,
      canCreateProduct: false,
      canCreateParty: false,
      canRecordReturn: false,
      canRecordExpense: false,
      canRecordReceipt: false,
      canRecordCheque: false,
    };
  }

  const isOffice = !isOwner && effectiveRole === 'office';
  const isMarket = !isOwner && effectiveRole === 'market';
  const isShop = !isOwner && (effectiveRole === 'shop' || effectiveRole === 'staff');

  return {
    isOwner,
    isCeo: false,
    isStaff: !isOwner,
    userRole: effectiveRole,
    // Strictly Admin-only approvals & deletions — NO non-admin role can ever approve or delete
    canApproveRecords: isOwner,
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
    // Department-level operational creation permissions:
    // - admin: all true
    // - office: all creation flags true (pending Admin approval)
    // - shop / legacy staff: invoice, party, return, expense, receipt, cheque = true; purchase & product = false
    // - market: invoice, party, expense, receipt, cheque = true; purchase, product, return = false
    canCreateInvoice: true,
    canCreatePurchase: isOwner || isOffice,
    canCreateProduct: isOwner || isOffice,
    canCreateParty: true,
    canRecordReturn: isOwner || isOffice || isShop,
    canRecordExpense: true,
    canRecordReceipt: true,
    canRecordCheque: !isMarket ? true : true,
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
