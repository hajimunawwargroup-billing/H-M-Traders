import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { OrderSlip, UserRole } from '../types/models';
import { computeMinimalFirestoreUpdateFields } from '../utils/firestoreUpdateDiff';

const VALID_ROLES = new Set<UserRole>(['admin', 'ceo', 'market', 'office', 'shop', 'staff']);

function isoFromDoc(val: unknown, fallbackField: unknown): string {
  if (typeof fallbackField === 'string' && fallbackField.trim()) {
    return fallbackField.trim();
  }
  if (
    val &&
    typeof val === 'object' &&
    typeof (val as { toDate?: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function mapDocToOrderSlip(id: string, d: DocumentData): OrderSlip {
  const role: UserRole =
    typeof d.staffRole === 'string' && VALID_ROLES.has(d.staffRole as UserRole)
      ? (d.staffRole as UserRole)
      : 'market';
  const slip: OrderSlip = {
    id,
    staffUid: String(d.staffUid ?? ''),
    staffName: String(d.staffName ?? 'Staff'),
    staffRole: role,
    partyName: String(d.partyName ?? ''),
    note: String(d.note ?? ''),
    imageDataUrl: String(d.imageDataUrl ?? ''),
    status: d.status === 'processed' ? 'processed' : 'pending',
    createdAt: isoFromDoc(d.createdAt, d.createdAtIso),
  };
  if (typeof d.partyId === 'string' && d.partyId.trim()) slip.partyId = d.partyId.trim();
  if (typeof d.linkedInvoiceId === 'string' && d.linkedInvoiceId.trim()) {
    slip.linkedInvoiceId = d.linkedInvoiceId.trim();
  }
  if (typeof d.linkedInvoiceNo === 'string' && d.linkedInvoiceNo.trim()) {
    slip.linkedInvoiceNo = d.linkedInvoiceNo.trim();
  }
  if (typeof d.processedBy === 'string' && d.processedBy.trim()) {
    slip.processedBy = d.processedBy.trim();
  }
  if (typeof d.processedByName === 'string' && d.processedByName.trim()) {
    slip.processedByName = d.processedByName.trim();
  }
  if (typeof d.processedAt === 'string' && d.processedAt.trim()) {
    slip.processedAt = d.processedAt.trim();
  }
  return slip;
}

/**
 * Subscribes to `workspaces/{workspaceId}/orderSlips`:
 * - `admin` / `ceo`: all slips (max 150)
 * - `market` / `office`: strictly own submitted slips (`staffUid == viewerUid`)
 * - `shop` / `staff`: no subscription (empty list)
 */
export function subscribeOrderSlips(
  workspaceId: string,
  role: UserRole,
  viewerUid: string,
  onUpdate: (slips: OrderSlip[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  if (role === 'shop' || role === 'staff') {
    onUpdate([]);
    return () => undefined;
  }

  const colPath = `workspaces/${workspaceId}/orderSlips`;
  const q =
    role === 'admin' || role === 'ceo'
      ? query(
          collection(db, 'workspaces', workspaceId, 'orderSlips'),
          where('ownerId', '==', workspaceId),
          limit(150),
        )
      : query(
          collection(db, 'workspaces', workspaceId, 'orderSlips'),
          where('ownerId', '==', workspaceId),
          where('staffUid', '==', viewerUid),
          limit(80),
        );

  return onSnapshot(
    q,
    (snap) => {
      const list: OrderSlip[] = [];
      snap.forEach((docSnap) => {
        list.push(mapDocToOrderSlip(docSnap.id, docSnap.data()));
      });
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdate(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, colPath);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    },
  );
}

/**
 * Creates a pending `orderSlips` document. Supports offline queuing via Firestore
 * `persistentLocalCache` so field `market` staff can submit slips with zero signal.
 */
export async function createOrderSlipDoc(
  workspaceId: string,
  slip: OrderSlip,
): Promise<{ queuedOffline: boolean }> {
  const path = `workspaces/${workspaceId}/orderSlips/${slip.id}`;
  const payload: Record<string, unknown> = {
    ownerId: workspaceId,
    staffUid: slip.staffUid,
    staffName: slip.staffName,
    staffRole: slip.staffRole,
    partyName: slip.partyName,
    note: slip.note,
    imageDataUrl: slip.imageDataUrl,
    status: 'pending',
    createdAtIso: slip.createdAt,
    createdAt: serverTimestamp(),
  };
  if (slip.partyId) payload.partyId = slip.partyId;

  const ref = doc(db, 'workspaces', workspaceId, 'orderSlips', slip.id);
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isOffline) {
    // Queue in Firestore offline IndexedDB cache without hanging the UI promise
    void setDoc(ref, payload).catch((err) => {
      console.error('[OrderSlip offline queue error]', path, err);
    });
    return { queuedOffline: true };
  }

  try {
    await setDoc(ref, payload);
    return { queuedOffline: false };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

/**
 * Marks a pending order slip as `processed` using minimal Firestore update diffs.
 * Strictly Admin-only.
 */
export async function updateOrderSlipProcessedDoc(
  workspaceId: string,
  prev: OrderSlip,
  next: OrderSlip,
  isAdmin: boolean,
): Promise<void> {
  const path = `workspaces/${workspaceId}/orderSlips/${prev.id}`;
  const minimal = computeMinimalFirestoreUpdateFields(
    'orderSlips',
    prev as unknown as Record<string, unknown>,
    next as unknown as Record<string, unknown>,
    isAdmin,
  );
  if (!minimal) return;

  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'orderSlips', prev.id), minimal);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
