const APPROVAL_META_KEYS = [
  'approvalStatus',
  'approvedBy',
  'approvedByName',
  'approvedAt',
  'rejectionReason',
] as const;

const CEO_DIRECTIVE_UPDATE_KEYS = [
  'status',
  'adminReply',
  'resolvedBy',
  'resolvedByName',
  'resolvedAt',
] as const;

const BILL_PHOTO_UPDATE_KEYS = [
  'status',
  'linkedInvoiceId',
  'processedBy',
  'processedAt',
] as const;

const ORDER_SLIP_UPDATE_KEYS = [
  'status',
  'linkedInvoiceId',
  'linkedInvoiceNo',
  'processedBy',
  'processedByName',
  'processedAt',
] as const;

const APPROVAL_META_KEY_SET = new Set<string>(APPROVAL_META_KEYS);

/**
 * Computes the minimal Firestore `update()` field map so writes strictly satisfy
 * `affectedKeys().hasOnly(...)` security rules on legacy and current documents.
 *
 * Returns `null` when the write must be skipped (e.g., non-admin trying to edit an invoice).
 */
export function computeMinimalFirestoreUpdateFields(
  sub: string,
  prevFields: Record<string, unknown> | undefined,
  nextFields: Record<string, unknown>,
  isAdmin: boolean,
): Record<string, unknown> | null {
  if (!isAdmin && sub === 'products') {
    // Staff updates to products are strictly limited to stockQty + updatedDate + updatedAt
    return {
      stockQty: nextFields.stockQty,
      updatedDate: nextFields.updatedDate,
    };
  }

  if (!isAdmin && sub === 'invoices') {
    // Staff cannot edit saved invoices
    return null;
  }

  if (sub === 'ceoDirectives') {
    if (!isAdmin) return null;
    const payload: Record<string, unknown> = {};
    for (const key of CEO_DIRECTIVE_UPDATE_KEYS) {
      if (key in nextFields && nextFields[key] !== undefined) {
        payload[key] = nextFields[key];
      } else if (key === 'adminReply') {
        payload[key] = '';
      }
    }
    return payload;
  }

  if (sub === 'billPhotoSubmissions') {
    if (!isAdmin) return null;
    const payload: Record<string, unknown> = {};
    for (const key of BILL_PHOTO_UPDATE_KEYS) {
      if (key in nextFields && nextFields[key] !== undefined) {
        payload[key] = nextFields[key];
      }
    }
    return payload;
  }

  if (sub === 'orderSlips') {
    if (!isAdmin) return null;
    const payload: Record<string, unknown> = {};
    for (const key of ORDER_SLIP_UPDATE_KEYS) {
      if (key in nextFields && nextFields[key] !== undefined) {
        payload[key] = nextFields[key];
      }
    }
    return payload;
  }

  if (isAdmin && prevFields) {
    const allKeys = new Set([...Object.keys(prevFields), ...Object.keys(nextFields)]);
    const changedKeys: string[] = [];
    for (const key of allKeys) {
      if (JSON.stringify(prevFields[key]) !== JSON.stringify(nextFields[key])) {
        changedKeys.push(key);
      }
    }

    // 1. Minimal Admin stock-only adjustment on products (matches firestore.rules stockQty rule)
    if (
      sub === 'products' &&
      changedKeys.length > 0 &&
      changedKeys.every((key) => key === 'stockQty' || key === 'updatedDate')
    ) {
      return {
        stockQty: nextFields.stockQty,
        updatedDate: nextFields.updatedDate,
      };
    }

    // 2. Approval-only updates across ALL 8 operational collections
    if (
      changedKeys.length > 0 &&
      changedKeys.every((key) => APPROVAL_META_KEY_SET.has(key))
    ) {
      const payload: Record<string, unknown> = {};
      for (const key of APPROVAL_META_KEYS) {
        if (key in nextFields) {
          payload[key] = nextFields[key];
        } else if (key === 'rejectionReason') {
          payload[key] = '';
        }
      }
      return payload;
    }

    // 3. Cheque Pending -> Cleared / Bounced strict rule transitions
    if (sub === 'cheques' && prevFields.status === 'Pending') {
      if (
        nextFields.status === 'Cleared' &&
        typeof nextFields.clearedPaymentId === 'string' &&
        nextFields.clearedPaymentId.trim() !== ''
      ) {
        return {
          status: 'Cleared',
          clearedPaymentId: nextFields.clearedPaymentId,
        };
      }
      if (nextFields.status === 'Bounced') {
        return {
          status: 'Bounced',
          bounceReason:
            typeof nextFields.bounceReason === 'string' ? nextFields.bounceReason : '',
        };
      }
    }
  }

  return { ...nextFields };
}
