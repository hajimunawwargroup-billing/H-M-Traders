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
import type { FieldVisit, StaffMessage, UserRole } from '../types/models';

const VALID_ROLES = new Set<UserRole>(['admin', 'ceo', 'market', 'office', 'shop', 'staff']);

function isoFromField(val: unknown, fallback = new Date().toISOString()): string {
  if (val && typeof val === 'object' && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) return val.trim();
  return fallback;
}

function mapDocToFieldVisit(id: string, d: DocumentData): FieldVisit {
  const role: UserRole =
    typeof d.role === 'string' && VALID_ROLES.has(d.role as UserRole)
      ? (d.role as UserRole)
      : 'market';
  const createdAt = isoFromField(d.createdAt, String(d.timestamp ?? new Date().toISOString()));
  const visit: FieldVisit = {
    id,
    uid: String(d.uid ?? d.createdBy ?? ''),
    staffName: String(d.staffName ?? 'Staff'),
    role,
    partyName: String(d.partyName ?? ''),
    city: String(d.city ?? ''),
    areaNote: String(d.areaNote ?? ''),
    timestamp: String(d.timestamp ?? createdAt),
    createdBy: String(d.createdBy ?? d.uid ?? ''),
    createdAt,
  };
  if (typeof d.partyId === 'string' && d.partyId.trim()) visit.partyId = d.partyId.trim();
  if (typeof d.linkedInvoiceId === 'string' && d.linkedInvoiceId.trim()) {
    visit.linkedInvoiceId = d.linkedInvoiceId.trim();
  }
  if (typeof d.lat === 'number' && Number.isFinite(d.lat)) visit.lat = d.lat;
  if (typeof d.lng === 'number' && Number.isFinite(d.lng)) visit.lng = d.lng;
  if (typeof d.accuracyMeters === 'number' && Number.isFinite(d.accuracyMeters)) {
    visit.accuracyMeters = d.accuracyMeters;
  }
  return visit;
}

function mapDocToStaffMessage(id: string, d: DocumentData): StaffMessage {
  const senderRole: UserRole =
    typeof d.senderRole === 'string' && VALID_ROLES.has(d.senderRole as UserRole)
      ? (d.senderRole as UserRole)
      : 'staff';
  const msg: StaffMessage = {
    id,
    threadStaffUid: String(d.threadStaffUid ?? ''),
    threadStaffName: String(d.threadStaffName ?? 'Staff'),
    senderUid: String(d.senderUid ?? ''),
    senderName: String(d.senderName ?? 'User'),
    senderRole,
    text: String(d.text ?? ''),
    createdAt: isoFromField(d.createdAt),
    readByAdmin: d.readByAdmin === true,
    readByStaff: d.readByStaff === true,
  };
  if (typeof d.linkedInvoiceId === 'string' && d.linkedInvoiceId.trim()) {
    msg.linkedInvoiceId = d.linkedInvoiceId.trim();
  }
  return msg;
}

export function subscribeFieldVisits(
  workspaceId: string,
  role: UserRole,
  viewerUid: string,
  onUpdate: (visits: FieldVisit[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const colPath = `workspaces/${workspaceId}/fieldVisits`;
  const canReadAll = role === 'admin' || role === 'ceo';
  const q = canReadAll
    ? query(
        collection(db, 'workspaces', workspaceId, 'fieldVisits'),
        where('ownerId', '==', workspaceId),
        limit(500),
      )
    : query(
        collection(db, 'workspaces', workspaceId, 'fieldVisits'),
        where('ownerId', '==', workspaceId),
        where('createdBy', '==', viewerUid),
        limit(200),
      );

  return onSnapshot(
    q,
    (snap) => {
      const list: FieldVisit[] = [];
      snap.forEach((docSnap) => {
        list.push(mapDocToFieldVisit(docSnap.id, docSnap.data()));
      });
      list.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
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

export async function createFieldVisitDoc(
  workspaceId: string,
  visit: FieldVisit,
): Promise<void> {
  const path = `workspaces/${workspaceId}/fieldVisits/${visit.id}`;
  const payload: Record<string, unknown> = {
    ownerId: workspaceId,
    uid: visit.uid,
    staffName: visit.staffName,
    role: visit.role,
    partyName: visit.partyName,
    city: visit.city,
    areaNote: visit.areaNote,
    timestamp: visit.timestamp,
    createdBy: visit.createdBy,
    createdAt: serverTimestamp(),
  };
  if (visit.partyId) payload.partyId = visit.partyId;
  if (visit.linkedInvoiceId) payload.linkedInvoiceId = visit.linkedInvoiceId;
  if (typeof visit.lat === 'number' && Number.isFinite(visit.lat)) payload.lat = visit.lat;
  if (typeof visit.lng === 'number' && Number.isFinite(visit.lng)) payload.lng = visit.lng;
  if (typeof visit.accuracyMeters === 'number' && Number.isFinite(visit.accuracyMeters)) {
    payload.accuracyMeters = visit.accuracyMeters;
  }

  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'fieldVisits', visit.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeStaffMessages(
  workspaceId: string,
  role: UserRole,
  viewerUid: string,
  onUpdate: (messages: StaffMessage[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const colPath = `workspaces/${workspaceId}/staffMessages`;
  const canReadAll = role === 'admin' || role === 'ceo';
  const q = canReadAll
    ? query(
        collection(db, 'workspaces', workspaceId, 'staffMessages'),
        where('ownerId', '==', workspaceId),
        limit(500),
      )
    : query(
        collection(db, 'workspaces', workspaceId, 'staffMessages'),
        where('ownerId', '==', workspaceId),
        where('threadStaffUid', '==', viewerUid),
        limit(250),
      );

  return onSnapshot(
    q,
    (snap) => {
      const list: StaffMessage[] = [];
      snap.forEach((docSnap) => {
        list.push(mapDocToStaffMessage(docSnap.id, docSnap.data()));
      });
      list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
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

export async function sendStaffMessageDoc(
  workspaceId: string,
  message: StaffMessage,
): Promise<void> {
  const path = `workspaces/${workspaceId}/staffMessages/${message.id}`;
  const payload: Record<string, unknown> = {
    ownerId: workspaceId,
    threadStaffUid: message.threadStaffUid,
    threadStaffName: message.threadStaffName,
    senderUid: message.senderUid,
    senderName: message.senderName,
    senderRole: message.senderRole,
    text: message.text,
    readByAdmin: message.readByAdmin,
    readByStaff: message.readByStaff,
    createdAt: serverTimestamp(),
  };
  if (message.linkedInvoiceId) {
    payload.linkedInvoiceId = message.linkedInvoiceId;
  }

  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'staffMessages', message.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markStaffMessagesRead(
  workspaceId: string,
  messageIds: string[],
  reader: 'admin' | 'staff',
): Promise<void> {
  if (messageIds.length === 0) return;
  const fieldPatch = reader === 'admin' ? { readByAdmin: true } : { readByStaff: true };
  await Promise.all(
    messageIds.slice(0, 30).map((id) =>
      updateDoc(doc(db, 'workspaces', workspaceId, 'staffMessages', id), fieldPatch).catch(() => undefined),
    ),
  );
}
