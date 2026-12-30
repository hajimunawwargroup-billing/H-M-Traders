import type {
  AuditActor,
  BillPhotoStatus,
  BillPhotoSubmission,
  CeoDirective,
  CeoDirectiveTargetType,
  UserRole,
} from '../types/models';
import { validateFirestoreBillPhotoDataUrl } from './billPhotoCompress';
import { createId } from './calculations';

export interface CreateCeoDirectiveInput {
  actor: AuditActor;
  targetType: CeoDirectiveTargetType;
  targetId?: string;
  targetLabel: string;
  assignedStaffUid?: string;
  message: string;
  createdAt?: string;
}

const VALID_DIRECTIVE_TARGETS = new Set<CeoDirectiveTargetType>([
  'invoice',
  'employee',
  'visit',
  'billPhoto',
  'general',
]);

/**
 * Builds a validated `CeoDirective` payload. Strictly restricted to the `'ceo'` role
 * with initial status `'open'`.
 */
export function buildCeoDirectivePayload(input: CreateCeoDirectiveInput): CeoDirective {
  if (input.actor.role !== 'ceo') {
    throw new Error('Only CEO Watch account can create CEO change requests.');
  }
  if (!VALID_DIRECTIVE_TARGETS.has(input.targetType)) {
    throw new Error('Invalid CEO directive target type.');
  }
  const cleanMessage = input.message.trim().slice(0, 800);
  if (!cleanMessage) {
    throw new Error('Please write a short note or requested change.');
  }
  const cleanLabel = input.targetLabel.trim().slice(0, 160) || 'General Overview';
  const nowIso =
    input.createdAt && input.createdAt.trim() ? input.createdAt.trim() : new Date().toISOString();

  const directive: CeoDirective = {
    id: createId('dir'),
    targetType: input.targetType,
    targetLabel: cleanLabel,
    message: cleanMessage,
    status: 'open',
    createdBy: input.actor.uid,
    createdByName: (input.actor.name || 'CEO').trim().slice(0, 120),
    createdAt: nowIso,
  };
  if (input.targetId && input.targetId.trim()) {
    directive.targetId = input.targetId.trim().slice(0, 128);
  }
  if (input.assignedStaffUid && input.assignedStaffUid.trim()) {
    directive.assignedStaffUid = input.assignedStaffUid.trim().slice(0, 128);
  }
  return directive;
}

/**
 * Marks a CEO directive as `'resolved'` with an optional reply. Strictly Admin-only.
 */
export function buildCeoDirectiveResolveNext(
  prev: CeoDirective,
  adminActor: AuditActor,
  adminReply = '',
  resolvedAt = new Date().toISOString(),
): CeoDirective {
  if (adminActor.role !== 'admin') {
    throw new Error('Only Admin can resolve CEO directives.');
  }
  return {
    ...prev,
    status: 'resolved',
    adminReply: adminReply.trim().slice(0, 500),
    resolvedBy: adminActor.uid,
    resolvedByName: (adminActor.name || 'Admin').trim().slice(0, 120),
    resolvedAt,
  };
}

export function countOpenCeoDirectives(directives: CeoDirective[]): number {
  return directives.filter((d) => d.status === 'open').length;
}

export interface CreateBillPhotoSubmissionInput {
  actor: AuditActor;
  imageDataUrl: string;
  customerHint?: string;
  cityHint?: string;
  note?: string;
  createdAt?: string;
}

/**
 * Builds a validated `BillPhotoSubmission` payload capped strictly under 300 KB base64
 * for Firestore Spark free-tier. Blocked for read-only `'ceo'`.
 */
export function buildBillPhotoSubmissionPayload(
  input: CreateBillPhotoSubmissionInput,
): BillPhotoSubmission {
  const role: UserRole = input.actor.role ?? 'staff';
  if (role === 'ceo') {
    throw new Error('CEO Watch role is read-only and cannot upload bill photos.');
  }
  const cleanDataUrl = input.imageDataUrl.trim();
  if (!validateFirestoreBillPhotoDataUrl(cleanDataUrl)) {
    throw new Error(
      'Bill photo must be a compressed JPEG data URL strictly under 300 KB.',
    );
  }
  const nowIso =
    input.createdAt && input.createdAt.trim() ? input.createdAt.trim() : new Date().toISOString();

  const submission: BillPhotoSubmission = {
    id: createId('bphoto'),
    imageDataUrl: cleanDataUrl,
    status: 'pending',
    createdBy: input.actor.uid,
    createdByName: (input.actor.name || 'Staff').trim().slice(0, 120),
    createdByRole: role,
    createdAt: nowIso,
  };
  if (input.customerHint && input.customerHint.trim()) {
    submission.customerHint = input.customerHint.trim().slice(0, 160);
  }
  if (input.cityHint && input.cityHint.trim()) {
    submission.cityHint = input.cityHint.trim().slice(0, 100);
  }
  if (input.note && input.note.trim()) {
    submission.note = input.note.trim().slice(0, 300);
  }
  return submission;
}

/**
 * Updates a bill photo submission status (`'invoiced'` or `'rejected'`). Strictly Admin-only.
 */
export function buildBillPhotoStatusNext(
  prev: BillPhotoSubmission,
  adminActor: AuditActor,
  status: Exclude<BillPhotoStatus, 'pending'>,
  linkedInvoiceId?: string,
  processedAt = new Date().toISOString(),
): BillPhotoSubmission {
  if (adminActor.role !== 'admin') {
    throw new Error('Only Admin can update bill photo submission status.');
  }
  const next: BillPhotoSubmission = {
    ...prev,
    status,
    processedBy: adminActor.uid,
    processedAt,
  };
  if (linkedInvoiceId && linkedInvoiceId.trim()) {
    next.linkedInvoiceId = linkedInvoiceId.trim().slice(0, 128);
  }
  return next;
}

export function countPendingBillPhotos(submissions: BillPhotoSubmission[]): number {
  return submissions.filter((s) => s.status === 'pending').length;
}
