import type { AppAccessMode } from '../types/models';

export const DEFAULT_OWNER_PIN = '1234';

export interface RolePermissions {
  isOwner: boolean;
  isStaff: boolean;
  canViewProfit: boolean;
  canViewCostPrice: boolean;
  canBulkUpdatePrices: boolean;
  canOpenSettings: boolean;
  canBackupRestore: boolean;
  canEditSavedInvoice: boolean;
  canDeleteRecords: boolean;
  canEditOpeningCash: boolean;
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

export function getRolePermissions(mode: AppAccessMode): RolePermissions {
  const isOwner = mode === 'owner';
  return {
    isOwner,
    isStaff: !isOwner,
    canViewProfit: isOwner,
    canViewCostPrice: isOwner,
    canBulkUpdatePrices: isOwner,
    canOpenSettings: isOwner,
    canBackupRestore: isOwner,
    canEditSavedInvoice: isOwner,
    canDeleteRecords: isOwner,
    canEditOpeningCash: isOwner,
    // Daily counter operations always accessible in both Owner & Staff modes
    canCreateInvoice: true,
    canRecordReceipt: true,
    canRecordCheque: true,
  };
}
