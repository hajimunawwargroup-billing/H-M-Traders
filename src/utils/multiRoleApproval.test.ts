import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AppState,
  AuditActor,
  StaffDepartmentRole,
  UserProfile,
} from '../types/models';
import {
  canUserReadRecord,
  countPendingApprovals,
  DEFAULT_CEO_EMAIL,
  getEffectiveApprovalStatus,
  getRolePermissions,
  isCeoEmail,
  isCeoRole,
  resolveEffectiveAccessMode,
  resolveUserRole,
} from './rbac';
import { computeMinimalFirestoreUpdateFields } from './firestoreUpdateDiff';
import { createCleanInitialState } from '../store/seedData';
import {
  createInvoice,
  createPurchase,
  createSalesReturn,
  recordCheque,
  recordExpense,
  recordPayment,
  saveParty,
  saveProduct,
  setRecordApprovalStatus,
  type ApprovalCollectionKey,
} from '../store/stateActions';

const ALL_COLLECTIONS: readonly ApprovalCollectionKey[] = [
  'invoices',
  'purchases',
  'payments',
  'salesReturns',
  'expenses',
  'cheques',
  'parties',
  'products',
];

const APPROVAL_META_KEY_SET = new Set([
  'approvalStatus',
  'approvedBy',
  'approvedByName',
  'approvedAt',
  'rejectionReason',
]);

const STAFF_ROLES: readonly StaffDepartmentRole[] = ['market', 'office', 'shop', 'staff'];

const ADMIN_ACTOR: AuditActor = {
  uid: 'admin_uid_1',
  name: 'Mian Anas',
  role: 'admin',
};

function makeStaffActor(role: StaffDepartmentRole): AuditActor {
  return {
    uid: `uid_${role}_1`,
    name: `${role.toUpperCase()} User`,
    role,
  };
}

function makeProfile(role: UserProfile['role'], active = true): UserProfile {
  return {
    uid: `uid_${role}_profile`,
    name: `${role.toUpperCase()} Member`,
    email:
      role === 'admin'
        ? 'hajimunawwargroup@gmail.com'
        : `${role}@hmtraders.pk`,
    role,
    workspaceId: 'admin_uid_1',
    active,
    canViewAllRecords: role === 'admin',
  };
}

function seedFixtureForCreates(actor: AuditActor): {
  state: AppState;
  productId: string;
  productName: string;
  customerId: string;
  supplierId: string;
  invoiceId: string;
} {
  let state = createCleanInitialState();

  const prodRes = saveProduct(state, {
    sku: 'FIX-100',
    name: 'HM Conduit 4"',
    urduName: 'پائپ',
    category: 'Conduit',
    unit: 'Length',
    stockQty: 200,
    costPrice: 300,
    rate: 400,
    lowStockThreshold: 20,
    actor,
  });
  state = prodRes.state;

  const custRes = saveParty(state, {
    type: 'customer',
    name: 'Fixture Customer',
    urduName: 'گاہک',
    phone: '0300-1111111',
    address: 'Hafizabad Road',
    city: 'Gujranwala',
    openingBalance: 0,
    actor,
  });
  state = custRes.state;

  const supRes = saveParty(state, {
    type: 'supplier',
    name: 'Fixture Supplier',
    urduName: 'سپلائر',
    phone: '0300-2222222',
    address: 'Industrial Estate',
    city: 'Gujranwala',
    openingBalance: 0,
    actor,
  });
  state = supRes.state;

  const invRes = createInvoice(state, {
    customerId: custRes.party.id,
    date: '2026-12-29',
    termsDays: 0,
    notes: 'Fixture invoice',
    accessMode: actor.role === 'admin' ? 'owner' : 'staff',
    actor,
    items: [
      {
        productId: prodRes.product.id,
        productName: prodRes.product.name,
        urduName: prodRes.product.urduName,
        unit: prodRes.product.unit,
        quantity: 10,
        rate: 400,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  state = invRes.state;

  return {
    state,
    productId: prodRes.product.id,
    productName: prodRes.product.name,
    customerId: custRes.party.id,
    supplierId: supRes.party.id,
    invoiceId: invRes.invoice.id,
  };
}

function createAllEightRecords(actor: AuditActor): {
  state: AppState;
  ids: Record<ApprovalCollectionKey, string>;
} {
  const fixture = seedFixtureForCreates(actor);
  let state = fixture.state;

  const productRes = saveProduct(state, {
    sku: `SKU-${actor.uid}`,
    name: `Pipe ${actor.role}`,
    urduName: 'پائپ',
    category: 'Pipes',
    unit: 'Length',
    stockQty: 50,
    costPrice: 250,
    rate: 320,
    lowStockThreshold: 10,
    actor,
  });
  state = productRes.state;

  const partyRes = saveParty(state, {
    type: 'customer',
    name: `Party ${actor.role}`,
    urduName: 'پارٹی',
    phone: '0300-3333333',
    address: 'City Road',
    city: 'Gujranwala',
    openingBalance: 0,
    actor,
  });
  state = partyRes.state;

  const invoiceRes = createInvoice(state, {
    customerId: fixture.customerId,
    date: '2026-12-29',
    termsDays: 0,
    notes: 'Role test invoice',
    cashReceivedNow: 400,
    paymentMode: 'Cash',
    accessMode: actor.role === 'admin' ? 'owner' : 'staff',
    actor,
    items: [
      {
        productId: fixture.productId,
        productName: fixture.productName,
        urduName: 'پائپ',
        unit: 'Length',
        quantity: 2,
        rate: 400,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  state = invoiceRes.state;

  const purchaseRes = createPurchase(state, {
    supplierId: fixture.supplierId,
    supplierRefNo: `SUP-${actor.role}`,
    date: '2026-12-29',
    notes: 'Role test purchase',
    canUpdateCostPrice: actor.role === 'admin',
    actor,
    items: [
      {
        productId: fixture.productId,
        productName: fixture.productName,
        urduName: 'پائپ',
        unit: 'Length',
        quantity: 5,
        rate: 300,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  state = purchaseRes.state;

  const paymentRes = recordPayment(state, {
    partyId: fixture.customerId,
    date: '2026-12-29',
    amount: 500,
    mode: 'Cash',
    reference: `RCV-${actor.role}`,
    notes: 'Role test payment',
    actor,
  });
  state = paymentRes.state;

  const returnRes = createSalesReturn(state, {
    invoiceId: fixture.invoiceId,
    date: '2026-12-29',
    reason: 'Role test return',
    condition: 'resellable',
    actor,
    items: [
      {
        productId: fixture.productId,
        productName: fixture.productName,
        urduName: 'پائپ',
        unit: 'Length',
        quantity: 1,
        rate: 400,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  state = returnRes.state;

  const expenseRes = recordExpense(state, {
    date: '2026-12-29',
    category: 'Freight / Mazdoori',
    amount: 350,
    mode: 'Cash',
    description: 'Role test expense',
    actor,
  });
  state = expenseRes.state;

  const chequeRes = recordCheque(state, {
    chequeNo: `CHQ-${actor.role}-101`,
    bankName: 'Meezan Bank',
    partyId: fixture.customerId,
    direction: 'received',
    amount: 1200,
    issueDate: '2026-12-29',
    dueDate: '2027-01-05',
    remarks: 'Role test cheque',
    actor,
  });
  state = chequeRes.state;

  return {
    state,
    ids: {
      invoices: invoiceRes.invoice.id,
      purchases: purchaseRes.purchase.id,
      payments: paymentRes.payment.id,
      salesReturns: returnRes.salesReturn.id,
      expenses: expenseRes.expense.id,
      cheques: chequeRes.cheque.id,
      parties: partyRes.party.id,
      products: productRes.product.id,
    },
  };
}

function getRecord(
  state: AppState,
  collection: ApprovalCollectionKey,
  id: string,
): Record<string, unknown> {
  const list = state[collection] as Array<{ id: string }>;
  const found = list.find((item) => item.id === id);
  assert.ok(found, `Expected record ${id} in ${collection}`);
  return found as unknown as Record<string, unknown>;
}

test('RBAC Regression 1: Pending-by-default creates across all 8 collections for market, office, shop, staff; approved for admin', () => {
  for (const role of STAFF_ROLES) {
    const actor = makeStaffActor(role);
    const { state, ids } = createAllEightRecords(actor);

    for (const collection of ALL_COLLECTIONS) {
      const rec = getRecord(state, collection, ids[collection]);
      assert.equal(rec.createdBy, actor.uid, `${role}/${collection}: createdBy mismatch`);
      assert.equal(rec.createdByName, actor.name, `${role}/${collection}: createdByName mismatch`);
      assert.equal(rec.createdByRole, role, `${role}/${collection}: createdByRole mismatch`);
      assert.equal(
        rec.approvalStatus,
        'pending',
        `${role}/${collection}: expected pending approvalStatus`,
      );
      assert.equal(rec.approvedBy, undefined, `${role}/${collection}: should not be approvedBy`);
    }

    // Linked payment created during createInvoice must also inherit pending attribution
    const inv = getRecord(state, 'invoices', ids.invoices);
    const linkedPay = state.payments.find((p) => p.reference === `Inv #${String(inv.invoiceNo)}`);
    assert.ok(linkedPay, `${role}: expected linked payment for invoice`);
    assert.equal(linkedPay.createdBy, actor.uid);
    assert.equal(linkedPay.createdByName, actor.name);
    assert.equal(linkedPay.createdByRole, role);
    assert.equal(linkedPay.approvalStatus, 'pending');
  }

  // Admin creates must auto-approve across all 8 collections
  const { state: adminState, ids: adminIds } = createAllEightRecords(ADMIN_ACTOR);
  for (const collection of ALL_COLLECTIONS) {
    const rec = getRecord(adminState, collection, adminIds[collection]);
    assert.equal(rec.createdBy, ADMIN_ACTOR.uid, `admin/${collection}: createdBy mismatch`);
    assert.equal(rec.createdByName, ADMIN_ACTOR.name, `admin/${collection}: createdByName mismatch`);
    assert.equal(rec.createdByRole, 'admin', `admin/${collection}: createdByRole mismatch`);
    assert.equal(
      rec.approvalStatus,
      'approved',
      `admin/${collection}: expected approved approvalStatus`,
    );
    assert.equal(rec.approvedBy, ADMIN_ACTOR.uid, `admin/${collection}: approvedBy mismatch`);
    assert.equal(
      rec.approvedByName,
      ADMIN_ACTOR.name,
      `admin/${collection}: approvedByName mismatch`,
    );
    assert.equal(typeof rec.approvedAt, 'string', `admin/${collection}: expected approvedAt ISO`);
  }
  assert.equal(countPendingApprovals(adminState), 0);
});

test('RBAC Regression 2: Legacy approval defaults and pending approval counter across all 8 collections', () => {
  assert.equal(getEffectiveApprovalStatus({}), 'approved');
  assert.equal(getEffectiveApprovalStatus({ approvalStatus: undefined }), 'approved');
  assert.equal(getEffectiveApprovalStatus({ approvalStatus: 'pending' }), 'pending');
  assert.equal(getEffectiveApprovalStatus({ approvalStatus: 'approved' }), 'approved');
  assert.equal(getEffectiveApprovalStatus({ approvalStatus: 'rejected' }), 'rejected');

  // Fixture builds 4 approved baseline records (1 product, 2 parties, 1 invoice)
  const fixture = seedFixtureForCreates(ADMIN_ACTOR);
  const staffActor = makeStaffActor('office');
  let state = fixture.state;

  assert.equal(countPendingApprovals(state), 0);

  // Add exactly 1 pending record in each of the 8 collections (no linked cash payment on invoice)
  const createdIds: Record<ApprovalCollectionKey, string> = {
    products: '',
    parties: '',
    invoices: '',
    purchases: '',
    payments: '',
    salesReturns: '',
    expenses: '',
    cheques: '',
  };

  const pRes = saveProduct(state, {
    sku: 'PEND-1',
    name: 'Pending Pipe',
    urduName: 'پائپ',
    category: 'Pipes',
    unit: 'Length',
    stockQty: 15,
    costPrice: 100,
    rate: 150,
    lowStockThreshold: 5,
    actor: staffActor,
  });
  state = pRes.state;
  createdIds.products = pRes.product.id;
  assert.equal(countPendingApprovals(state), 1);

  const partyRes = saveParty(state, {
    type: 'customer',
    name: 'Pending Customer',
    urduName: 'گاہک',
    phone: '0300-4444444',
    address: 'GT Road',
    city: 'Gujranwala',
    openingBalance: 0,
    actor: staffActor,
  });
  state = partyRes.state;
  createdIds.parties = partyRes.party.id;
  assert.equal(countPendingApprovals(state), 2);

  const invRes = createInvoice(state, {
    customerId: fixture.customerId,
    date: '2026-12-29',
    termsDays: 0,
    notes: 'Pending invoice',
    accessMode: 'staff',
    actor: staffActor,
    items: [
      {
        productId: fixture.productId,
        productName: fixture.productName,
        urduName: 'پائپ',
        unit: 'Length',
        quantity: 1,
        rate: 400,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  state = invRes.state;
  createdIds.invoices = invRes.invoice.id;
  assert.equal(countPendingApprovals(state), 3);

  const purRes = createPurchase(state, {
    supplierId: fixture.supplierId,
    supplierRefNo: 'PEND-SUP',
    date: '2026-12-29',
    notes: 'Pending purchase',
    canUpdateCostPrice: false,
    actor: staffActor,
    items: [
      {
        productId: fixture.productId,
        productName: fixture.productName,
        urduName: 'پائپ',
        unit: 'Length',
        quantity: 2,
        rate: 300,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  state = purRes.state;
  createdIds.purchases = purRes.purchase.id;
  assert.equal(countPendingApprovals(state), 4);

  const payRes = recordPayment(state, {
    partyId: fixture.customerId,
    date: '2026-12-29',
    amount: 250,
    mode: 'Cash',
    reference: 'PEND-PAY',
    notes: 'Pending payment',
    actor: staffActor,
  });
  state = payRes.state;
  createdIds.payments = payRes.payment.id;
  assert.equal(countPendingApprovals(state), 5);

  const retRes = createSalesReturn(state, {
    invoiceId: fixture.invoiceId,
    date: '2026-12-29',
    reason: 'Pending return',
    condition: 'resellable',
    actor: staffActor,
    items: [
      {
        productId: fixture.productId,
        productName: fixture.productName,
        urduName: 'پائپ',
        unit: 'Length',
        quantity: 1,
        rate: 400,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  state = retRes.state;
  createdIds.salesReturns = retRes.salesReturn.id;
  assert.equal(countPendingApprovals(state), 6);

  const expRes = recordExpense(state, {
    date: '2026-12-29',
    category: 'Tea & Hospitality',
    amount: 120,
    mode: 'Cash',
    description: 'Pending expense',
    actor: staffActor,
  });
  state = expRes.state;
  createdIds.expenses = expRes.expense.id;
  assert.equal(countPendingApprovals(state), 7);

  const chqRes = recordCheque(state, {
    chequeNo: 'PEND-CHQ-9',
    bankName: 'HBL',
    partyId: fixture.customerId,
    direction: 'received',
    amount: 900,
    issueDate: '2026-12-29',
    dueDate: '2027-01-10',
    remarks: 'Pending cheque',
    actor: staffActor,
  });
  state = chqRes.state;
  createdIds.cheques = chqRes.cheque.id;
  assert.equal(countPendingApprovals(state), 8);

  // Decrement accurately as Admin approves half and rejects the other half
  let remaining = 8;
  ALL_COLLECTIONS.forEach((collection, idx) => {
    const status = idx % 2 === 0 ? 'approved' : 'rejected';
    state = setRecordApprovalStatus(
      state,
      collection,
      createdIds[collection],
      status,
      ADMIN_ACTOR,
      status === 'rejected' ? 'Needs correction' : '',
    );
    remaining -= 1;
    assert.equal(countPendingApprovals(state), remaining);
  });

  assert.equal(countPendingApprovals(state), 0);
});

test('RBAC Regression 3: Admin-only setRecordApprovalStatus enforcement across all 8 collections', () => {
  const staffActor = makeStaffActor('shop');
  let { state, ids } = createAllEightRecords(staffActor);

  for (const collection of ALL_COLLECTIONS) {
    // Every non-admin role (plus omitted role) must throw on both approve and reject
    for (const nonAdminRole of STAFF_ROLES) {
      const nonAdmin = makeStaffActor(nonAdminRole);
      assert.throws(
        () =>
          setRecordApprovalStatus(state, collection, ids[collection], 'approved', nonAdmin),
        /Only Admin can approve or reject records\./,
        `${nonAdminRole} must not approve ${collection}`,
      );
      assert.throws(
        () =>
          setRecordApprovalStatus(
            state,
            collection,
            ids[collection],
            'rejected',
            nonAdmin,
            'Unauthorized attempt',
          ),
        /Only Admin can approve or reject records\./,
        `${nonAdminRole} must not reject ${collection}`,
      );
    }

    // Actor with omitted role must also be blocked (actor.role !== 'admin')
    assert.throws(
      () =>
        setRecordApprovalStatus(state, collection, ids[collection], 'approved', {
          uid: 'no_role_uid',
          name: 'Unknown Role',
        }),
      /Only Admin can approve or reject records\./,
    );

    // Admin rejects with a reason
    state = setRecordApprovalStatus(
      state,
      collection,
      ids[collection],
      'rejected',
      ADMIN_ACTOR,
      `Missing slip for ${collection}`,
    );
    const rejected = getRecord(state, collection, ids[collection]);
    assert.equal(rejected.approvalStatus, 'rejected');
    assert.equal(rejected.approvedBy, ADMIN_ACTOR.uid);
    assert.equal(rejected.approvedByName, ADMIN_ACTOR.name);
    assert.equal(typeof rejected.approvedAt, 'string');
    assert.equal(rejected.rejectionReason, `Missing slip for ${collection}`);

    // Admin approves and clears rejectionReason
    state = setRecordApprovalStatus(
      state,
      collection,
      ids[collection],
      'approved',
      ADMIN_ACTOR,
      'Ignored reason on approval',
    );
    const approved = getRecord(state, collection, ids[collection]);
    assert.equal(approved.approvalStatus, 'approved');
    assert.equal(approved.approvedBy, ADMIN_ACTOR.uid);
    assert.equal(approved.approvedByName, ADMIN_ACTOR.name);
    assert.equal(typeof approved.approvedAt, 'string');
    assert.equal(approved.rejectionReason, '');
  }
});

test('RBAC Regression 4: Minimal Firestore diff payloads for approvals, cheques, and non-admin updates', () => {
  for (const collection of ALL_COLLECTIONS) {
    const prev: Record<string, unknown> = {
      id: `doc_${collection}`,
      amount: 1500,
      stockQty: 40,
      customerName: 'Legacy Buyer',
      notes: 'Do not leak this field',
      createdBy: 'uid_market_1',
      createdByName: 'MARKET User',
      createdByRole: 'market',
      approvalStatus: 'pending',
    };

    const nextApproved: Record<string, unknown> = {
      ...prev,
      approvalStatus: 'approved',
      approvedBy: ADMIN_ACTOR.uid,
      approvedByName: ADMIN_ACTOR.name,
      approvedAt: '2026-12-29T12:00:00.000Z',
      rejectionReason: '',
    };

    const approveDiff = computeMinimalFirestoreUpdateFields(
      collection,
      prev,
      nextApproved,
      true,
    );
    assert.ok(approveDiff, `${collection}: expected approval diff object`);
    for (const key of Object.keys(approveDiff)) {
      assert.equal(
        APPROVAL_META_KEY_SET.has(key),
        true,
        `${collection} approval diff leaked unexpected key: ${key}`,
      );
    }
    assert.equal(approveDiff.approvalStatus, 'approved');
    assert.equal(approveDiff.approvedBy, ADMIN_ACTOR.uid);
    assert.equal(approveDiff.approvedByName, ADMIN_ACTOR.name);
    assert.equal(approveDiff.approvedAt, '2026-12-29T12:00:00.000Z');
    assert.equal(approveDiff.rejectionReason, '');

    // Rejection-only diff must likewise contain strictly approval metadata keys
    const nextRejected: Record<string, unknown> = {
      ...prev,
      approvalStatus: 'rejected',
      approvedBy: ADMIN_ACTOR.uid,
      approvedByName: ADMIN_ACTOR.name,
      approvedAt: '2026-12-29T12:05:00.000Z',
      rejectionReason: 'Duplicate entry',
    };
    const rejectDiff = computeMinimalFirestoreUpdateFields(
      collection,
      prev,
      nextRejected,
      true,
    );
    assert.ok(rejectDiff, `${collection}: expected rejection diff object`);
    for (const key of Object.keys(rejectDiff)) {
      assert.equal(
        APPROVAL_META_KEY_SET.has(key),
        true,
        `${collection} rejection diff leaked unexpected key: ${key}`,
      );
    }
    assert.equal(rejectDiff.approvalStatus, 'rejected');
    assert.equal(rejectDiff.rejectionReason, 'Duplicate entry');

    // Approval-only update omitting rejectionReason defaults rejectionReason to '' without leaking doc fields
    const nextApprovedNoReason: Record<string, unknown> = {
      ...prev,
      approvalStatus: 'approved',
      approvedBy: ADMIN_ACTOR.uid,
      approvedByName: ADMIN_ACTOR.name,
      approvedAt: '2026-12-29T12:10:00.000Z',
    };
    const omitReasonDiff = computeMinimalFirestoreUpdateFields(
      collection,
      prev,
      nextApprovedNoReason,
      true,
    );
    assert.ok(omitReasonDiff);
    for (const key of Object.keys(omitReasonDiff)) {
      assert.equal(APPROVAL_META_KEY_SET.has(key), true);
    }
    assert.equal(omitReasonDiff.rejectionReason, '');
  }

  // Cheque Pending -> Cleared strict payload
  const pendingCheque: Record<string, unknown> = {
    id: 'chq_1',
    chequeNo: '4829103',
    bankName: 'Meezan Bank',
    amount: 35000,
    status: 'Pending',
    clearedPaymentId: '',
    bounceReason: '',
    remarks: 'PDC',
  };
  const clearedDiff = computeMinimalFirestoreUpdateFields(
    'cheques',
    pendingCheque,
    {
      ...pendingCheque,
      status: 'Cleared',
      clearedPaymentId: 'pay_9001',
      remarks: 'Should not appear',
    },
    true,
  );
  assert.deepEqual(clearedDiff, {
    status: 'Cleared',
    clearedPaymentId: 'pay_9001',
  });

  // Cheque Pending -> Bounced strict payload
  const bouncedDiff = computeMinimalFirestoreUpdateFields(
    'cheques',
    pendingCheque,
    {
      ...pendingCheque,
      status: 'Bounced',
      bounceReason: 'Insufficient funds',
      remarks: 'Should not appear',
    },
    true,
  );
  assert.deepEqual(bouncedDiff, {
    status: 'Bounced',
    bounceReason: 'Insufficient funds',
  });

  // Non-admin update to products -> strictly { stockQty, updatedDate }
  const staffProductDiff = computeMinimalFirestoreUpdateFields(
    'products',
    { id: 'p1', stockQty: 20, rate: 400, name: 'Pipe', updatedDate: '2026-12-28' },
    { id: 'p1', stockQty: 18, rate: 999, name: 'Tampered', updatedDate: '2026-12-29' },
    false,
  );
  assert.deepEqual(staffProductDiff, {
    stockQty: 18,
    updatedDate: '2026-12-29',
  });

  // Non-admin update to invoices -> strictly null (blocked)
  const staffInvoiceDiff = computeMinimalFirestoreUpdateFields(
    'invoices',
    { id: 'inv_1', total: 5000 },
    { id: 'inv_1', total: 100 },
    false,
  );
  assert.equal(staffInvoiceDiff, null);
});

test('RBAC Regression 5: Strict zero-delete, confidentiality, and department creation role matrix', () => {
  for (const role of STAFF_ROLES) {
    const profile = makeProfile(role, true);
    assert.equal(
      resolveEffectiveAccessMode('owner', profile),
      'staff',
      `${role} must not escalate to owner mode via localMode`,
    );

    const perms = getRolePermissions('staff', 10, role);
    assert.equal(perms.isOwner, false, `${role}: isOwner`);
    assert.equal(perms.isStaff, true, `${role}: isStaff`);
    assert.equal(perms.canDeleteRecords, false, `${role}: canDeleteRecords`);
    assert.equal(perms.canApproveRecords, false, `${role}: canApproveRecords`);
    assert.equal(perms.canViewCostPrice, false, `${role}: canViewCostPrice`);
    assert.equal(perms.canViewProfit, false, `${role}: canViewProfit`);
    assert.equal(perms.canOpenSettings, false, `${role}: canOpenSettings`);
    assert.equal(perms.canBackupRestore, false, `${role}: canBackupRestore`);
    assert.equal(perms.canWipeDemoData, false, `${role}: canWipeDemoData`);
    assert.equal(perms.canManageUsers, false, `${role}: canManageUsers`);
    assert.equal(perms.canEditSavedInvoice, false, `${role}: canEditSavedInvoice`);
  }

  // Inactive admin profile cannot escalate either
  assert.equal(resolveEffectiveAccessMode('owner', makeProfile('admin', false)), 'staff');

  // Department creation limits
  const marketPerms = getRolePermissions('staff', 10, 'market');
  assert.equal(marketPerms.canCreateInvoice, true);
  assert.equal(marketPerms.canCreateParty, true);
  assert.equal(marketPerms.canRecordExpense, true);
  assert.equal(marketPerms.canRecordReceipt, true);
  assert.equal(marketPerms.canRecordCheque, true);
  assert.equal(marketPerms.canCreatePurchase, false);
  assert.equal(marketPerms.canCreateProduct, false);
  assert.equal(marketPerms.canRecordReturn, false);

  const officePerms = getRolePermissions('staff', 10, 'office');
  assert.equal(officePerms.canCreateInvoice, true);
  assert.equal(officePerms.canCreateParty, true);
  assert.equal(officePerms.canCreatePurchase, true);
  assert.equal(officePerms.canCreateProduct, true);
  assert.equal(officePerms.canRecordReturn, true);
  assert.equal(officePerms.canRecordExpense, true);
  assert.equal(officePerms.canRecordReceipt, true);
  assert.equal(officePerms.canRecordCheque, true);

  const shopPerms = getRolePermissions('staff', 10, 'shop');
  assert.equal(shopPerms.canCreateInvoice, true);
  assert.equal(shopPerms.canCreateParty, true);
  assert.equal(shopPerms.canRecordReturn, true);
  assert.equal(shopPerms.canRecordExpense, true);
  assert.equal(shopPerms.canRecordReceipt, true);
  assert.equal(shopPerms.canRecordCheque, true);
  assert.equal(shopPerms.canCreatePurchase, false);
  assert.equal(shopPerms.canCreateProduct, false);

  // Admin ('owner') has full management, delete and approve privileges
  const adminProfile = makeProfile('admin', true);
  assert.equal(resolveEffectiveAccessMode('staff', adminProfile), 'owner');
  const adminPerms = getRolePermissions('owner', 10, 'admin');
  assert.equal(adminPerms.isOwner, true);
  assert.equal(adminPerms.isCeo, false);
  assert.equal(adminPerms.canDeleteRecords, true);
  assert.equal(adminPerms.canApproveRecords, true);
  assert.equal(adminPerms.canManageUsers, true);
  assert.equal(adminPerms.canOpenSettings, true);
  assert.equal(adminPerms.canViewProfit, true);
  assert.equal(adminPerms.canViewCostPrice, true);
});

test('RBAC Regression 6: CEO Watch role has full read-only visibility and zero operational mutation powers', () => {
  assert.equal(DEFAULT_CEO_EMAIL, 'sathanasshahbaz@gmail.com');
  assert.equal(isCeoEmail('sathanasshahbaz@gmail.com'), true);
  assert.equal(isCeoEmail('SATHANASSHAHBAZ@GMAIL.COM'), true);
  assert.equal(isCeoEmail('hajimunawwargroup@gmail.com'), false);
  assert.equal(resolveUserRole('staff', 'sathanasshahbaz@gmail.com'), 'ceo');
  assert.equal(resolveUserRole('ceo', 'other@example.com'), 'ceo');
  assert.equal(isCeoRole('ceo'), true);
  assert.equal(isCeoRole('admin'), false);

  const ceoProfile: UserProfile = {
    uid: 'uid_ceo',
    name: 'CEO Executive',
    email: 'sathanasshahbaz@gmail.com',
    role: 'ceo',
    workspaceId: 'ws_main',
    active: true,
    canViewAllRecords: true,
  };

  // CEO never escalates to 'owner' mode
  assert.equal(resolveEffectiveAccessMode('owner', ceoProfile), 'staff');

  // CEO has full read visibility across all records (including admin-only-all views)
  assert.equal(canUserReadRecord({ createdBy: 'uid_market_1' }, ceoProfile), true);
  assert.equal(
    canUserReadRecord({ createdBy: 'uid_shop_1' }, ceoProfile, { alwaysAdminOnlyAll: true }),
    true,
  );
  // Inactive CEO is blocked from reading
  assert.equal(
    canUserReadRecord({ createdBy: 'uid_shop_1' }, { ...ceoProfile, active: false }),
    false,
  );

  // Even if 'owner' mode is mistakenly passed alongside userRole='ceo', CEO stays strictly read-only
  const ceoPerms = getRolePermissions('owner', 10, 'ceo');
  assert.equal(ceoPerms.isCeo, true);
  assert.equal(ceoPerms.isOwner, false);
  assert.equal(ceoPerms.isStaff, false);
  assert.equal(ceoPerms.userRole, 'ceo');
  assert.equal(ceoPerms.canViewProfit, true);
  assert.equal(ceoPerms.canViewCostPrice, true);

  // Zero mutation / management / approval / delete powers
  assert.equal(ceoPerms.canApproveRecords, false);
  assert.equal(ceoPerms.canDeleteRecords, false);
  assert.equal(ceoPerms.canManageUsers, false);
  assert.equal(ceoPerms.canOpenSettings, false);
  assert.equal(ceoPerms.canBackupRestore, false);
  assert.equal(ceoPerms.canWipeDemoData, false);
  assert.equal(ceoPerms.canBulkUpdatePrices, false);
  assert.equal(ceoPerms.canEditSavedInvoice, false);
  assert.equal(ceoPerms.canEditOpeningCash, false);
  assert.equal(ceoPerms.canOverrideDiscount, false);
  assert.equal(ceoPerms.maxDiscountPercent, 0);
  assert.equal(ceoPerms.canCreateInvoice, false);
  assert.equal(ceoPerms.canCreatePurchase, false);
  assert.equal(ceoPerms.canCreateProduct, false);
  assert.equal(ceoPerms.canCreateParty, false);
  assert.equal(ceoPerms.canRecordReturn, false);
  assert.equal(ceoPerms.canRecordExpense, false);
  assert.equal(ceoPerms.canRecordReceipt, false);
  assert.equal(ceoPerms.canRecordCheque, false);

  // CEO cannot approve or reject records via setRecordApprovalStatus
  const fixture = seedFixtureForCreates(ADMIN_ACTOR);
  const ceoActor: AuditActor = { uid: 'uid_ceo', name: 'CEO Executive', role: 'ceo' };
  assert.throws(
    () => setRecordApprovalStatus(fixture.state, 'invoices', fixture.invoiceId, 'approved', ceoActor),
    /Only Admin can approve or reject records\./,
  );
});
