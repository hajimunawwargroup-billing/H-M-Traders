import test from 'node:test';
import assert from 'node:assert/strict';
import type { AuditActor, BillPhotoSubmission, CeoDirective } from '../types/models';
import {
  FIRESTORE_BILL_PHOTO_MAX_CHARS,
  validateFirestoreBillPhotoDataUrl,
} from './billPhotoCompress';
import {
  buildBillPhotoStatusNext,
  buildBillPhotoSubmissionPayload,
  buildCeoDirectivePayload,
  buildCeoDirectiveResolveNext,
  countOpenCeoDirectives,
  countPendingBillPhotos,
} from './ceoDirectivesAndPhotos';
import { computeMinimalFirestoreUpdateFields } from './firestoreUpdateDiff';

const CEO_ACTOR: AuditActor = { uid: 'uid_ceo', name: 'CEO Executive', role: 'ceo' };
const ADMIN_ACTOR: AuditActor = { uid: 'uid_admin', name: 'Office Admin', role: 'admin' };
const MARKET_ACTOR: AuditActor = { uid: 'uid_m1', name: 'Bilal Market', role: 'market' };
const VALID_JPEG_URL = `data:image/jpeg;base64,${'A'.repeat(120)}`;

test('ceoDirectives: only CEO can create open directives; only Admin can resolve with minimal diff', () => {
  // Admin and staff cannot impersonate CEO directives
  assert.throws(
    () =>
      buildCeoDirectivePayload({
        actor: ADMIN_ACTOR,
        targetType: 'general',
        targetLabel: 'Overview',
        message: 'Check billing',
      }),
    /Only CEO Watch account/,
  );
  assert.throws(
    () =>
      buildCeoDirectivePayload({
        actor: MARKET_ACTOR,
        targetType: 'invoice',
        targetLabel: 'Inv #12',
        message: 'Fix rate',
      }),
    /Only CEO Watch account/,
  );
  assert.throws(
    () =>
      buildCeoDirectivePayload({
        actor: CEO_ACTOR,
        targetType: 'general',
        targetLabel: 'Overview',
        message: '   ',
      }),
    /short note/,
  );

  const directive = buildCeoDirectivePayload({
    actor: CEO_ACTOR,
    targetType: 'invoice',
    targetId: 'inv_12',
    targetLabel: 'Invoice #12 — Al-Madina',
    assignedStaffUid: 'uid_m1',
    message: 'Please verify discount percentage before dispatch.',
    createdAt: '2026-12-30T10:00:00.000Z',
  });
  assert.equal(directive.status, 'open');
  assert.equal(directive.createdBy, 'uid_ceo');
  assert.equal(directive.targetId, 'inv_12');
  assert.equal(countOpenCeoDirectives([directive]), 1);

  // CEO cannot resolve their own directive
  assert.throws(
    () => buildCeoDirectiveResolveNext(directive, CEO_ACTOR, 'Self resolve'),
    /Only Admin can resolve/,
  );

  const resolved: CeoDirective = buildCeoDirectiveResolveNext(
    directive,
    ADMIN_ACTOR,
    'Verified with market staff — discount matches approved slab.',
    '2026-12-30T10:20:00.000Z',
  );
  assert.equal(resolved.status, 'resolved');
  assert.equal(countOpenCeoDirectives([resolved]), 0);

  // Minimal Firestore diff check (non-admin blocked; admin strictly limited to 5 rule keys)
  assert.equal(
    computeMinimalFirestoreUpdateFields(
      'ceoDirectives',
      directive as unknown as Record<string, unknown>,
      resolved as unknown as Record<string, unknown>,
      false,
    ),
    null,
  );
  const diff = computeMinimalFirestoreUpdateFields(
    'ceoDirectives',
    directive as unknown as Record<string, unknown>,
    resolved as unknown as Record<string, unknown>,
    true,
  );
  assert.deepEqual(Object.keys(diff ?? {}).sort(), [
    'adminReply',
    'resolvedAt',
    'resolvedBy',
    'resolvedByName',
    'status',
  ]);
});

test('billPhotoSubmissions: enforces < 300 KB JPEG cap, blocks CEO upload, and uses minimal admin diff', () => {
  assert.equal(validateFirestoreBillPhotoDataUrl(VALID_JPEG_URL), true);
  assert.equal(validateFirestoreBillPhotoDataUrl('data:image/png;base64,' + 'A'.repeat(120)), false);
  assert.equal(validateFirestoreBillPhotoDataUrl('data:image/jpeg;base64,short'), false);
  assert.equal(
    validateFirestoreBillPhotoDataUrl(
      `data:image/jpeg;base64,${'A'.repeat(FIRESTORE_BILL_PHOTO_MAX_CHARS)}`,
    ),
    false,
  );

  // CEO is strictly read-only
  assert.throws(
    () =>
      buildBillPhotoSubmissionPayload({
        actor: CEO_ACTOR,
        imageDataUrl: VALID_JPEG_URL,
      }),
    /CEO Watch role is read-only/,
  );

  const sub = buildBillPhotoSubmissionPayload({
    actor: MARKET_ACTOR,
    imageDataUrl: VALID_JPEG_URL,
    customerHint: 'Khan Sanitary',
    cityHint: 'Sialkot',
    note: 'Urgent morning order',
    createdAt: '2026-12-30T10:05:00.000Z',
  });
  assert.equal(sub.status, 'pending');
  assert.equal(sub.createdBy, 'uid_m1');
  assert.equal(sub.createdByRole, 'market');
  assert.equal(countPendingBillPhotos([sub]), 1);

  // Non-admin cannot change status
  assert.throws(
    () => buildBillPhotoStatusNext(sub, MARKET_ACTOR, 'invoiced', 'inv_99'),
    /Only Admin can update/,
  );

  const invoiced: BillPhotoSubmission = buildBillPhotoStatusNext(
    sub,
    ADMIN_ACTOR,
    'invoiced',
    'inv_99',
    '2026-12-30T10:30:00.000Z',
  );
  assert.equal(invoiced.status, 'invoiced');
  assert.equal(invoiced.linkedInvoiceId, 'inv_99');
  assert.equal(countPendingBillPhotos([invoiced]), 0);

  // Minimal Firestore diff check (non-admin blocked; admin strictly limited to 4 rule keys)
  assert.equal(
    computeMinimalFirestoreUpdateFields(
      'billPhotoSubmissions',
      sub as unknown as Record<string, unknown>,
      invoiced as unknown as Record<string, unknown>,
      false,
    ),
    null,
  );
  const diff = computeMinimalFirestoreUpdateFields(
    'billPhotoSubmissions',
    sub as unknown as Record<string, unknown>,
    invoiced as unknown as Record<string, unknown>,
    true,
  );
  assert.deepEqual(Object.keys(diff ?? {}).sort(), [
    'linkedInvoiceId',
    'processedAt',
    'processedBy',
    'status',
  ]);
});
