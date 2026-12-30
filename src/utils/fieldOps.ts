import type {
  AuditActor,
  FieldVisit,
  StaffMessage,
  UserProfile,
  UserRole,
} from '../types/models';
import { createId } from './calculations';

export interface GpsFix {
  lat: number;
  lng: number;
  accuracyMeters?: number;
}

export interface CreateFieldVisitInput {
  actor: AuditActor;
  partyId?: string;
  partyName?: string;
  city: string;
  areaNote?: string;
  gps?: GpsFix | null;
  linkedInvoiceId?: string;
  timestamp?: string;
}

/**
 * Validates coordinates and returns a clickable Google Maps URL (`https://www.google.com/maps?q=LAT,LNG`),
 * or `null` when coordinates are missing/invalid.
 */
export function buildGoogleMapsUrl(lat?: number, lng?: number): string | null {
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/**
 * Builds a clean, validated `FieldVisit` payload with either GPS coordinates or a graceful
 * manual `city` + `areaNote` fallback when GPS is unavailable/denied.
 */
export function buildFieldVisitPayload(input: CreateFieldVisitInput): FieldVisit {
  const cleanCity = input.city.trim().slice(0, 100);
  if (!cleanCity) {
    throw new Error('City is required for visit check-in.');
  }

  const nowIso = input.timestamp && input.timestamp.trim() ? input.timestamp.trim() : new Date().toISOString();
  const role: UserRole =
    input.actor.role && input.actor.role !== 'ceo' ? input.actor.role : 'market';

  const visit: FieldVisit = {
    id: createId('visit'),
    uid: input.actor.uid,
    staffName: (input.actor.name || 'Staff').trim().slice(0, 120),
    role,
    partyName: (input.partyName ?? '').trim().slice(0, 160),
    city: cleanCity,
    areaNote: (input.areaNote ?? '').trim().slice(0, 300),
    timestamp: nowIso,
    createdBy: input.actor.uid,
    createdAt: nowIso,
  };

  if (input.partyId && input.partyId.trim()) {
    visit.partyId = input.partyId.trim().slice(0, 128);
  }
  if (input.linkedInvoiceId && input.linkedInvoiceId.trim()) {
    visit.linkedInvoiceId = input.linkedInvoiceId.trim().slice(0, 128);
  }

  if (
    input.gps &&
    Number.isFinite(input.gps.lat) &&
    Number.isFinite(input.gps.lng) &&
    input.gps.lat >= -90 &&
    input.gps.lat <= 90 &&
    input.gps.lng >= -180 &&
    input.gps.lng <= 180
  ) {
    visit.lat = Math.round(input.gps.lat * 1_000_000) / 1_000_000;
    visit.lng = Math.round(input.gps.lng * 1_000_000) / 1_000_000;
    if (
      typeof input.gps.accuracyMeters === 'number' &&
      Number.isFinite(input.gps.accuracyMeters) &&
      input.gps.accuracyMeters >= 0
    ) {
      visit.accuracyMeters = Math.round(input.gps.accuracyMeters);
    }
  }

  return visit;
}

/**
 * Non-blocking geolocation capture helper. Never throws; resolves to `null` if denied,
 * unsupported, offline, or timed out.
 */
export function captureOptionalGpsPosition(timeoutMs = 5000): Promise<GpsFix | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: GpsFix | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = globalThis.setTimeout(() => finish(null), timeoutMs + 500);
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          globalThis.clearTimeout(timer);
          finish({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyMeters: Number.isFinite(pos.coords.accuracy)
              ? Math.round(pos.coords.accuracy)
              : undefined,
          });
        },
        () => {
          globalThis.clearTimeout(timer);
          finish(null);
        },
        {
          enableHighAccuracy: true,
          timeout: timeoutMs,
          maximumAge: 60_000,
        },
      );
    } catch {
      globalThis.clearTimeout(timer);
      finish(null);
    }
  });
}

export interface CreateStaffMessageInput {
  threadStaffUid: string;
  threadStaffName: string;
  sender: AuditActor;
  text: string;
  linkedInvoiceId?: string;
  createdAt?: string;
}

/**
 * Builds a validated `StaffMessage` with strict role/thread scoping.
 * CEO Watch users are blocked from sending messages.
 */
export function buildStaffMessagePayload(input: CreateStaffMessageInput): StaffMessage {
  const senderRole = input.sender.role ?? 'staff';
  if (senderRole === 'ceo') {
    throw new Error('CEO Watch role is read-only and cannot send chat messages.');
  }
  const cleanText = input.text.trim().slice(0, 1000);
  if (!cleanText) {
    throw new Error('Message text cannot be empty.');
  }
  const threadUid = input.threadStaffUid.trim();
  if (!threadUid) {
    throw new Error('Target staff thread is required.');
  }
  if (senderRole !== 'admin' && threadUid !== input.sender.uid) {
    throw new Error('Staff members can only send messages in their own coordination thread.');
  }

  const isAdminSender = senderRole === 'admin';
  const nowIso = input.createdAt && input.createdAt.trim() ? input.createdAt.trim() : new Date().toISOString();

  const message: StaffMessage = {
    id: createId('msg'),
    threadStaffUid: threadUid,
    threadStaffName: (input.threadStaffName || 'Staff').trim().slice(0, 120),
    senderUid: input.sender.uid,
    senderName: (input.sender.name || (isAdminSender ? 'Office Admin' : 'Staff')).trim().slice(0, 120),
    senderRole,
    text: cleanText,
    createdAt: nowIso,
    readByAdmin: isAdminSender,
    readByStaff: !isAdminSender,
  };

  if (input.linkedInvoiceId && input.linkedInvoiceId.trim()) {
    message.linkedInvoiceId = input.linkedInvoiceId.trim().slice(0, 128);
  }

  return message;
}

export interface StaffChatThreadSummary {
  staffUid: string;
  staffName: string;
  email: string;
  role: UserRole;
  active: boolean;
  messages: StaffMessage[];
  lastMessageAt: string | null;
  lastMessagePreview: string;
  unreadForAdmin: number;
  unreadForStaff: number;
}

/**
 * Groups coordination messages by `threadStaffUid`, including all active staff accounts
 * (market, shop, office, staff) even before their first message so Admin can initiate chat.
 */
export function buildStaffChatThreads(
  messages: StaffMessage[],
  workspaceUsers: UserProfile[],
): StaffChatThreadSummary[] {
  const map = new Map<string, StaffChatThreadSummary>();

  for (const user of workspaceUsers) {
    if (user.role === 'admin' || user.role === 'ceo') continue;
    map.set(user.uid, {
      staffUid: user.uid,
      staffName: user.name,
      email: user.email,
      role: user.role,
      active: user.active,
      messages: [],
      lastMessageAt: null,
      lastMessagePreview: '',
      unreadForAdmin: 0,
      unreadForStaff: 0,
    });
  }

  const sorted = [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const msg of sorted) {
    let thread = map.get(msg.threadStaffUid);
    if (!thread) {
      thread = {
        staffUid: msg.threadStaffUid,
        staffName: msg.threadStaffName || 'Staff Member',
        email: '',
        role: msg.senderRole !== 'admin' ? msg.senderRole : 'staff',
        active: true,
        messages: [],
        lastMessageAt: null,
        lastMessagePreview: '',
        unreadForAdmin: 0,
        unreadForStaff: 0,
      };
      map.set(msg.threadStaffUid, thread);
    }
    thread.messages.push(msg);
    thread.lastMessageAt = msg.createdAt;
    thread.lastMessagePreview = msg.text;
    if (!msg.readByAdmin && msg.senderRole !== 'admin') {
      thread.unreadForAdmin += 1;
    }
    if (!msg.readByStaff && msg.senderRole === 'admin') {
      thread.unreadForStaff += 1;
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.unreadForAdmin !== a.unreadForAdmin) return b.unreadForAdmin - a.unreadForAdmin;
    if (a.lastMessageAt && b.lastMessageAt && a.lastMessageAt !== b.lastMessageAt) {
      return b.lastMessageAt.localeCompare(a.lastMessageAt);
    }
    if (a.lastMessageAt && !b.lastMessageAt) return -1;
    if (!a.lastMessageAt && b.lastMessageAt) return 1;
    return a.staffName.localeCompare(b.staffName);
  });
}

export function countUnreadStaffMessages(
  messages: StaffMessage[],
  role: UserRole | null | undefined,
  viewerUid: string | null | undefined,
): number {
  if (!role || role === 'ceo' || !viewerUid) return 0;
  if (role === 'admin') {
    return messages.filter((m) => !m.readByAdmin && m.senderRole !== 'admin').length;
  }
  return messages.filter(
    (m) => m.threadStaffUid === viewerUid && !m.readByStaff && m.senderRole === 'admin',
  ).length;
}
