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
import type {
  BillPhotoStatus,
  BillPhotoSubmission,
  CeoDirective,
  CeoDirectiveTargetType,
  UserRole,
} from '../types/models';
import { computeMinimalFirestoreUpdateFields } from '../utils/firestoreUpdateDiff';

const VALID_ROLES = new Set<UserRole>(['admin', 'ceo', 'market', 'office', 'shop', 'staff']);
const VALID_TARGET_TYPES = new Set<CeoDirectiveTargetType>([
  'invoice',
  'employee',
  'visit',
  'billPhoto',
  'general',
]);
const VALID_PHOTO_STATUSES = new Set<BillPhotoStatus>(['pending', 'invoiced', 'rejected']);

function isoFromField(val: unknown, fallback = new Date().toISOString()): string {
  if (val && typeof val === 'object' && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) return val.trim();
  return fallback;
}

function mapDocToCeoDirective(id: string, d: DocumentData): CeoDirective {
  const targetType: CeoDirectiveTargetType =
    typeof d.targetType === 'string' && VALID_TARGET_TYPES.has(d.targetType as CeoDirectiveTargetType)
      ? (d.targetType as CeoDirectiveTargetType)
      : 'general';
  const out: CeoDirective = {
    id,
    targetType,
    targetLabel: String(d.targetLabel ?? 'General'),
    message: String(d.message ?? ''),
    status: d.status === 'resolved' ? 'resolved' : 'open',
    createdBy: String(d.createdBy ?? ''),
    createdByName: String(d.createdByName ?? 'CEO'),
    createdAt: isoFromField(d.createdAt),
  };
  if (typeof d.targetId === 'string' && d.targetId.trim()) out.targetId = d.targetId.trim();
  if (typeof d.assignedStaffUid === 'string' && d.assignedStaffUid.trim()) {
    out.assignedStaffUid = d.assignedStaffUid.trim();
  }
  if (typeof d.resolvedBy === 'string' && d.resolvedBy.trim()) out.resolvedBy = d.resolvedBy.trim();
  if (typeof d.resolvedByName === 'string' && d.resolvedByName.trim()) {
    out.resolvedByName = d.resolvedByName.trim();
  }
  if (typeof d.resolvedAt === 'string' && d.resolvedAt.trim()) out.resolvedAt = d.resolvedAt.trim();
  if (typeof d.adminReply === 'string' && d.adminReply.trim()) out.adminReply = d.adminReply.trim();
  return out;
}

function mapDocToBillPhotoSubmission(id: string, d: DocumentData): BillPhotoSubmission {
  const role: UserRole =
    typeof d.createdByRole === 'string' && VALID_ROLES.has(d.createdByRole as UserRole)
      ? (d.createdByRole as UserRole)
      : 'staff';
  const status: BillPhotoStatus =
    typeof d.status === 'string' && VALID_PHOTO_STATUSES.has(d.status as BillPhotoStatus)
      ? (d.status as BillPhotoStatus)
      : 'pending';
  const out: BillPhotoSubmission = {
    id,
    imageDataUrl: String(d.imageDataUrl ?? ''),
    status,
    createdBy: String(d.createdBy ?? ''),
    createdByName: String(d.createdByName ?? 'Staff'),
    createdByRole: role,
    createdAt: isoFromField(d.createdAt),
  };
  if (typeof d.customerHint === 'string' && d.customerHint.trim()) {
    out.customerHint = d.customerHint.trim();
  }
  if (typeof d.cityHint === 'string' && d.cityHint.trim()) out.cityHint = d.cityHint.trim();
  if (typeof d.note === 'string' && d.note.trim()) out.note = d.note.trim();
  if (typeof d.linkedInvoiceId === 'string' && d.linkedInvoiceId.trim()) {
    out.linkedInvoiceId = d.linkedInvoiceId.trim();
  }
  if (typeof d.processedBy === 'string' && d.processedBy.trim()) {
    out.processedBy = d.processedBy.trim();
  }
  if (typeof d.processedAt === 'string' && d.processedAt.trim()) {
    out.processedAt = d.processedAt.trim();
  }
  return out;
}

export function subscribeCeoDirectives(
  workspaceId: string,
  role: UserRole,
  onUpdate: (directives: CeoDirective[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  if (role !== 'admin' && role !== 'ceo') {
    onUpdate([]);
    return () => undefined;
  }
  const colPath = `workspaces/${workspaceId}/ceoDirectives`;
  const q = query(
    collection(db, 'workspaces', workspaceId, 'ceoDirectives'),
    where('ownerId', '==', workspaceId),
    limit(200),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: CeoDirective[] = [];
      snap.forEach((docSnap) => {
        list.push(mapDocToCeoDirective(docSnap.id, docSnap.data()));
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

export async function createCeoDirectiveDoc(
  workspaceId: string,
  directive: CeoDirective,
): Promise<void> {
  const path = `workspaces/${workspaceId}/ceoDirectives/${directive.id}`;
  const payload: Record<string, unknown> = {
    ownerId: workspaceId,
    targetType: directive.targetType,
    targetLabel: directive.targetLabel,
    message: directive.message,
    status: 'open',
    createdBy: directive.createdBy,
    createdByName: directive.createdByName,
    createdAt: serverTimestamp(),
  };
  if (directive.targetId) payload.targetId = directive.targetId;
  if (directive.assignedStaffUid) payload.assignedStaffUid = directive.assignedStaffUid;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'ceoDirectives', directive.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function resolveCeoDirectiveDoc(
  workspaceId: string,
  prev: CeoDirective,
  next: CeoDirective,
  isAdmin: boolean,
): Promise<void> {
  const path = `workspaces/${workspaceId}/ceoDirectives/${prev.id}`;
  const minimal = computeMinimalFirestoreUpdateFields(
    'ceoDirectives',
    prev as unknown as Record<string, unknown>,
    next as unknown as Record<string, unknown>,
    isAdmin,
  );
  if (!minimal) return;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'ceoDirectives', prev.id), minimal);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeBillPhotoSubmissions(
  workspaceId: string,
  role: UserRole,
  viewerUid: string,
  canViewAllRecords: boolean,
  onUpdate: (submissions: BillPhotoSubmission[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const colPath = `workspaces/${workspaceId}/billPhotoSubmissions`;
  const canReadAll =
    role === 'admin' || role === 'ceo' || (role === 'office' && canViewAllRecords);
  const q = canReadAll
    ? query(
        collection(db, 'workspaces', workspaceId, 'billPhotoSubmissions'),
        where('ownerId', '==', workspaceId),
        limit(120),
      )
    : query(
        collection(db, 'workspaces', workspaceId, 'billPhotoSubmissions'),
        where('ownerId', '==', workspaceId),
        where('createdBy', '==', viewerUid),
        limit(60),
      );
  return onSnapshot(
    q,
    (snap) => {
      const list: BillPhotoSubmission[] = [];
      snap.forEach((docSnap) => {
        list.push(mapDocToBillPhotoSubmission(docSnap.id, docSnap.data()));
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

export async function createBillPhotoSubmissionDoc(
  workspaceId: string,
  submission: BillPhotoSubmission,
): Promise<void> {
  const path = `workspaces/${workspaceId}/billPhotoSubmissions/${submission.id}`;
  const payload: Record<string, unknown> = {
    ownerId: workspaceId,
    imageDataUrl: submission.imageDataUrl,
    status: 'pending',
    createdBy: submission.createdBy,
    createdByName: submission.createdByName,
    createdByRole: submission.createdByRole,
    createdAt: serverTimestamp(),
  };
  if (submission.customerHint) payload.customerHint = submission.customerHint;
  if (submission.cityHint) payload.cityHint = submission.cityHint;
  if (submission.note) payload.note = submission.note;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'billPhotoSubmissions', submission.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBillPhotoSubmissionStatusDoc(
  workspaceId: string,
  prev: BillPhotoSubmission,
  next: BillPhotoSubmission,
  isAdmin: boolean,
): Promise<void> {
  const path = `workspaces/${workspaceId}/billPhotoSubmissions/${prev.id}`;
  const minimal = computeMinimalFirestoreUpdateFields(
    'billPhotoSubmissions',
    prev as unknown as Record<string, unknown>,
    next as unknown as Record<string, unknown>,
    isAdmin,
  );
  if (!minimal) return;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'billPhotoSubmissions', prev.id), minimal);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
