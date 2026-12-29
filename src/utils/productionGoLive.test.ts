import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { UserProfile } from '../types/models';
import {
  canUserReadRecord,
  countPendingApprovals,
  extractDistinctCreators,
  getEffectiveApprovalStatus,
  getRolePermissions,
  resolveEffectiveAccessMode,
} from './accessControl';
import {
  getRoleDisplayLabel,
  isStaffRole,
  isSubAdminEmail,
  isWhitelistedAdminEmail,
  resolveUserRole,
} from './adminWhitelist';
import { resolveGuardedRoute, type AppRoute } from './appRouter';
import {
  formatLastSyncedLabel,
  parseSyncErrorMessage,
  resolveConnectivityStatus,
} from './networkStatus';
import { createCleanInitialState } from '../store/seedData';
import { localStorageRepository } from '../store/repository';
import {
  createInvoice,
  createPurchase,
  markChequeCleared,
  recordCheque,
  recordPayment,
  saveParty,
  saveProduct,
  setRecordApprovalStatus,
} from '../store/stateActions';

const ADMIN_ACTOR = { uid: 'admin_uid_1', name: 'Mian Anas' };
const STAFF_A_ACTOR = { uid: 'staff_uid_a', name: 'Ali Raza' };
const STAFF_B_ACTOR = { uid: 'staff_uid_b', name: 'Hamza Khan' };

const ACTIVE_ADMIN: UserProfile = {
  uid: 'admin_uid_1',
  name: 'Mian Anas',
  email: 'hajimunawwargroup@gmail.com',
  role: 'admin',
  workspaceId: 'admin_uid_1',
  active: true,
  canViewAllRecords: true,
};

const STAFF_ISOLATED: UserProfile = {
  uid: 'staff_uid_a',
  name: 'Ali Raza',
  email: 'ali@hmtraders.pk',
  role: 'staff',
  workspaceId: 'admin_uid_1',
  active: true,
  canViewAllRecords: false,
};

const STAFF_VIEW_ALL: UserProfile = {
  ...STAFF_ISOLATED,
  uid: 'staff_uid_b',
  name: 'Hamza Khan',
  email: 'hamza@hmtraders.pk',
  canViewAllRecords: true,
};

test('Go-Live QA 1: Unauthenticated route guard redirects all protected routes to / and locks effective access mode to staff', () => {
  const routes: AppRoute[] = [
    '/',
    '/dashboard',
    '/inventory',
    '/sales',
    '/purchases',
    '/ledger',
    '/reports',
    '/settings',
  ];

  for (const requested of routes) {
    const res = resolveGuardedRoute(requested, false, null);
    assert.equal(res.route, '/', `Expected ${requested} to redirect unauthenticated user to /`);
    assert.equal(res.redirect, requested !== '/');
    assert.equal(res.openSettings, false);
    assert.equal(res.deniedSettings, false);
  }

  assert.equal(resolveEffectiveAccessMode('owner', null), 'staff');
  assert.equal(resolveEffectiveAccessMode('staff', null), 'staff');

  // Authenticated non-admin blocked from /settings
  const staffSettings = resolveGuardedRoute('/settings', true, 'staff');
  assert.equal(staffSettings.route, '/dashboard');
  assert.equal(staffSettings.redirect, true);
  assert.equal(staffSettings.deniedSettings, true);
  assert.equal(staffSettings.openSettings, false);

  // Authenticated admin allowed on /settings and redirected from / -> /dashboard
  const adminRoot = resolveGuardedRoute('/', true, 'admin');
  assert.equal(adminRoot.route, '/dashboard');
  assert.equal(adminRoot.redirect, true);

  const adminSettings = resolveGuardedRoute('/settings', true, 'admin');
  assert.equal(adminSettings.route, '/settings');
  assert.equal(adminSettings.openSettings, true);
  assert.equal(adminSettings.deniedSettings, false);
});

test('Go-Live QA 2: Admin email whitelist, Admin permissions, and extractDistinctCreators', () => {
  assert.equal(isWhitelistedAdminEmail('hajimunawwargroup@gmail.com'), true);
  assert.equal(isWhitelistedAdminEmail('  HajiMunawwarGroup@GMAIL.COM  '), true);
  assert.equal(isWhitelistedAdminEmail('asi@industry.com'), false);
  assert.equal(isWhitelistedAdminEmail('ASI@industry.com'), false);
  assert.equal(isWhitelistedAdminEmail('unauthorized.user@gmail.com'), false);
  assert.equal(isWhitelistedAdminEmail(''), false);
  assert.equal(isWhitelistedAdminEmail(null), false);
  assert.equal(isSubAdminEmail('mustafaischoolpakistan@gmail.com'), true);
  assert.equal(isSubAdminEmail('  MustafaIschoolPakistan@GMAIL.COM  '), true);
  assert.equal(isSubAdminEmail('other@hmtraders.pk'), false);
  assert.equal(resolveUserRole('staff', 'mustafaischoolpakistan@gmail.com'), 'admin');
  assert.equal(resolveUserRole('staff', 'staff@hmtraders.pk'), 'staff');
  const subAdminProfile: UserProfile = {
    ...STAFF_ISOLATED,
    email: 'mustafaischoolpakistan@gmail.com',
    role: resolveUserRole('staff', 'mustafaischoolpakistan@gmail.com'),
  };
  assert.equal(resolveEffectiveAccessMode('staff', subAdminProfile), 'owner');
  assert.equal(canUserReadRecord({ createdBy: 'another_staff_uid' }, subAdminProfile), true);

  const adminPerms = getRolePermissions('owner');
  assert.equal(adminPerms.canOpenSettings, true);
  assert.equal(adminPerms.canViewCostPrice, true);
  assert.equal(adminPerms.canViewProfit, true);
  assert.equal(adminPerms.canDeleteRecords, true);
  assert.equal(adminPerms.canWipeDemoData, true);
  assert.equal(adminPerms.canBackupRestore, true);
  assert.equal(adminPerms.canManageUsers, true);

  const creators = extractDistinctCreators([
    { createdBy: 'staff_uid_a', createdByName: 'Ali Raza' },
    { createdBy: 'staff_uid_b', createdByName: 'Hamza Khan' },
    { createdBy: 'staff_uid_a', createdByName: 'Ali Raza' },
    { createdBy: undefined, createdByName: undefined },
    { createdBy: 'admin_uid_1', createdByName: 'Mian Anas' },
  ]);
  assert.deepEqual(creators, [
    { uid: 'staff_uid_a', name: 'Ali Raza' },
    { uid: 'staff_uid_b', name: 'Hamza Khan' },
    { uid: 'admin_uid_1', name: 'Mian Anas' },
  ]);
});

test('Go-Live QA 3: Staff RBAC restrictions, creator attribution tagging, cost-price protection, and record isolation', () => {
  const staffPerms = getRolePermissions('staff');
  assert.equal(staffPerms.canOpenSettings, false);
  assert.equal(staffPerms.canViewCostPrice, false);
  assert.equal(staffPerms.canViewProfit, false);
  assert.equal(staffPerms.canDeleteRecords, false);
  assert.equal(staffPerms.canWipeDemoData, false);
  assert.equal(staffPerms.canBackupRestore, false);

  let state = createCleanInitialState();

  const pRes = saveProduct(state, {
    sku: 'TEST-100',
    name: 'HM Pipe 4"',
    urduName: 'پائپ',
    category: 'Pipes',
    unit: 'Length',
    stockQty: 50,
    costPrice: 350,
    rate: 420,
    lowStockThreshold: 10,
    actor: ADMIN_ACTOR,
  });
  state = pRes.state;
  assert.equal(pRes.product.createdBy, ADMIN_ACTOR.uid);
  assert.equal(pRes.product.createdByName, ADMIN_ACTOR.name);

  const custRes = saveParty(state, {
    type: 'customer',
    name: 'Test Hardware',
    urduName: 'ٹیسٹ ہارڈویئر',
    phone: '0300-1112233',
    address: 'Main Bazaar',
    city: 'Gujranwala',
    openingBalance: 0,
    actor: STAFF_A_ACTOR,
  });
  state = custRes.state;
  assert.equal(custRes.party.createdBy, STAFF_A_ACTOR.uid);

  const supRes = saveParty(state, {
    type: 'supplier',
    name: 'Factory Supplier',
    urduName: 'فیکٹری',
    phone: '0300-9998877',
    address: 'Industrial Estate',
    city: 'Gujranwala',
    openingBalance: 0,
    actor: ADMIN_ACTOR,
  });
  state = supRes.state;

  // Invoice + linked payment attributed to Staff A
  const invRes = createInvoice(state, {
    customerId: custRes.party.id,
    date: '2026-12-25',
    termsDays: 0,
    notes: '',
    cashReceivedNow: 1000,
    paymentMode: 'Cash',
    accessMode: 'staff',
    actor: STAFF_A_ACTOR,
    items: [
      {
        productId: pRes.product.id,
        productName: pRes.product.name,
        urduName: pRes.product.urduName,
        unit: pRes.product.unit,
        quantity: 5,
        rate: 420,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  state = invRes.state;
  assert.equal(invRes.invoice.createdBy, STAFF_A_ACTOR.uid);
  assert.equal(invRes.invoice.createdByName, STAFF_A_ACTOR.name);
  assert.ok(invRes.payment);
  assert.equal(invRes.payment.createdBy, STAFF_A_ACTOR.uid);
  assert.equal(invRes.payment.createdByName, STAFF_A_ACTOR.name);

  // Purchase by Staff with canUpdateCostPrice: false MUST NOT overwrite product costPrice!
  const purRes = createPurchase(state, {
    supplierId: supRes.party.id,
    supplierRefNo: 'SUP-99',
    date: '2026-12-25',
    notes: 'Counter stock-in',
    canUpdateCostPrice: false,
    actor: STAFF_B_ACTOR,
    items: [
      {
        productId: pRes.product.id,
        productName: pRes.product.name,
        urduName: pRes.product.urduName,
        unit: pRes.product.unit,
        quantity: 10,
        rate: 999, // Attempted different rate
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  state = purRes.state;
  assert.equal(purRes.purchase.createdBy, STAFF_B_ACTOR.uid);
  assert.equal(purRes.purchase.createdByName, STAFF_B_ACTOR.name);
  const updatedProduct = state.products.find((p) => p.id === pRes.product.id)!;
  assert.equal(updatedProduct.costPrice, 350, 'Staff purchase must NOT overwrite product costPrice');
  assert.equal(updatedProduct.stockQty, 55, 'Stock must still increment accurately');

  // Record payment attribution
  const payRes = recordPayment(state, {
    partyId: custRes.party.id,
    date: '2026-12-25',
    amount: 500,
    mode: 'Cash',
    reference: 'RCV-1',
    notes: '',
    actor: STAFF_B_ACTOR,
  });
  state = payRes.state;
  assert.equal(payRes.payment.createdBy, STAFF_B_ACTOR.uid);
  assert.equal(payRes.payment.createdByName, STAFF_B_ACTOR.name);

  // Record cheque + clear cheque attribution
  const chqRes = recordCheque(state, {
    chequeNo: '987654',
    bankName: 'Meezan Bank',
    partyId: custRes.party.id,
    direction: 'received',
    amount: 600,
    issueDate: '2026-12-25',
    dueDate: '2026-12-30',
    remarks: 'PDC',
    actor: STAFF_A_ACTOR,
  });
  state = chqRes.state;
  assert.equal(chqRes.cheque.createdBy, STAFF_A_ACTOR.uid);
  assert.equal(chqRes.cheque.createdByName, STAFF_A_ACTOR.name);

  const clrRes = markChequeCleared(state, chqRes.cheque.id, '2026-12-30', ADMIN_ACTOR);
  state = clrRes.state;
  assert.ok(clrRes.payment);
  assert.equal(clrRes.payment.createdBy, ADMIN_ACTOR.uid);
  assert.equal(clrRes.payment.createdByName, ADMIN_ACTOR.name);

  // Per-staff record isolation via canUserReadRecord
  assert.equal(canUserReadRecord(invRes.invoice, ACTIVE_ADMIN), true);
  assert.equal(canUserReadRecord(invRes.invoice, STAFF_ISOLATED), true);
  assert.equal(canUserReadRecord(payRes.payment, STAFF_ISOLATED), false);
  assert.equal(canUserReadRecord(payRes.payment, STAFF_VIEW_ALL), true);
  assert.equal(canUserReadRecord(invRes.invoice, STAFF_VIEW_ALL), true);

  // alwaysAdminOnlyAll strictly blocks Staff B from seeing Admin/other-staff purchases/expenses even if canViewAllRecords is true
  assert.equal(
    canUserReadRecord(purRes.purchase, STAFF_VIEW_ALL, { alwaysAdminOnlyAll: true }),
    true,
  );
  assert.equal(
    canUserReadRecord({ createdBy: ADMIN_ACTOR.uid }, STAFF_VIEW_ALL, {
      alwaysAdminOnlyAll: true,
    }),
    false,
  );
  assert.equal(
    canUserReadRecord(invRes.invoice, STAFF_VIEW_ALL, { alwaysAdminOnlyAll: true }),
    false,
  );
  assert.equal(
    canUserReadRecord(invRes.invoice, ACTIVE_ADMIN, { alwaysAdminOnlyAll: true }),
    true,
  );
  assert.equal(canUserReadRecord(invRes.invoice, null), false);
});

test('Go-Live QA 4: Manual Sync Control helpers (parseSyncErrorMessage, formatLastSyncedLabel, resolveConnectivityStatus)', () => {
  const firestorePermErr = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'list',
      path: 'workspaces/admin_1/productCosts',
    }),
  );
  const parsedPerm = parseSyncErrorMessage(firestorePermErr, 'sync');
  assert.equal(parsedPerm.operation, 'list');
  assert.equal(parsedPerm.path, 'workspaces/admin_1/productCosts');
  assert.match(parsedPerm.message, /Permission denied by Firestore Security Rules/i);
  assert.match(parsedPerm.message, /productCosts/);

  const parsedOffline = parseSyncErrorMessage(
    new Error('Failed to get document because the client is offline.'),
    'get',
  );
  assert.equal(parsedOffline.operation, 'get');
  assert.match(parsedOffline.message, /queued offline/i);

  assert.equal(formatLastSyncedLabel(null), 'Not synced yet');
  assert.equal(formatLastSyncedLabel('invalid-date'), 'Not synced yet');
  const nowLabel = formatLastSyncedLabel(new Date().toISOString());
  assert.match(nowLabel, /^Synced at \d{2}:\d{2} (AM|PM)$/);

  const offlineStatus = resolveConnectivityStatus({
    isOnline: false,
    cloudSignedIn: true,
    cloudSyncState: 'offline',
    hasPendingOfflineWrites: true,
  });
  assert.equal(offlineStatus.tone, 'amber');
  assert.equal(offlineStatus.isOffline, true);
  assert.match(offlineStatus.label, /Offline/i);

  const syncingStatus = resolveConnectivityStatus({
    isOnline: true,
    cloudSignedIn: true,
    cloudSyncState: 'syncing',
  });
  assert.equal(syncingStatus.tone, 'blue');
  assert.equal(syncingStatus.label, 'Syncing...');

  const syncedStatus = resolveConnectivityStatus({
    isOnline: true,
    cloudSignedIn: true,
    cloudSyncState: 'synced',
  });
  assert.equal(syncedStatus.tone, 'green');
  assert.equal(syncedStatus.label, 'Online · Synced');
});

test('Go-Live QA 5: Demo-data cleanup & firestore.rules security assertions', () => {
  const clean = createCleanInitialState();
  assert.equal(clean.company.openingCashBalance, 0);
  assert.equal(clean.products.length, 0);
  assert.equal(clean.parties.length, 0);
  assert.equal(clean.invoices.length, 0);
  assert.equal(clean.salesReturns.length, 0);
  assert.equal(clean.purchases.length, 0);
  assert.equal(clean.payments.length, 0);
  assert.equal(clean.expenses.length, 0);
  assert.equal(clean.cheques.length, 0);

  // Mock localStorage with legacy v2/v3 demo keys to prove repository ignores them completely
  const store = new Map<string, string>();
  store.set(
    'hm_traders_state_v3',
    JSON.stringify({ products: [{ id: 'legacy' }], parties: [], invoices: [] }),
  );
  store.set(
    'hm_traders_state_v2',
    JSON.stringify({ products: [{ id: 'legacy2' }], parties: [], invoices: [] }),
  );
  const originalWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
  };

  try {
    const loaded = localStorageRepository.load();
    assert.equal(loaded.products.length, 0);
    assert.equal(loaded.parties.length, 0);
    assert.equal(loaded.invoices.length, 0);
    assert.equal(loaded.purchases.length, 0);

    // User-scoped save/load/clear lifecycle
    localStorageRepository.saveForUser('ws_1', 'uid_a', {
      ...clean,
      products: [
        {
          id: 'p_scoped',
          code: 'SC-1',
          sku: 'SC-1',
          name: 'Scoped Pipe',
          urduName: 'پائپ',
          category: 'Pipes',
          unit: 'Length',
          stockQty: 4,
          costPrice: 0,
          rate: 250,
          lowStockThreshold: 2,
          createdBy: 'uid_a',
          createdByName: 'Ali',
          updatedAt: '2026-12-25',
        },
      ],
    });
    const scopedLoaded = localStorageRepository.loadForUser('ws_1', 'uid_a');
    assert.equal(scopedLoaded.products.length, 1);
    assert.equal(scopedLoaded.products[0].createdBy, 'uid_a');
    assert.equal(scopedLoaded.products[0].costPrice, 0);

    // Another user must NOT see uid_a cache
    assert.equal(localStorageRepository.loadForUser('ws_1', 'uid_b').products.length, 0);

    // Clear wipes user cache cleanly
    localStorageRepository.clearForUser('ws_1', 'uid_a');
    assert.equal(localStorageRepository.loadForUser('ws_1', 'uid_a').products.length, 0);

    // Reset returns completely clean state
    const reset = localStorageRepository.reset();
    assert.equal(reset.products.length, 0);
    assert.equal(reset.parties.length, 0);
    assert.equal(reset.invoices.length, 0);
    assert.equal(reset.purchases.length, 0);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }

  // Static security assertions on firestore.rules
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rulesText, /hajimunawwargroup@gmail\.com/);
  assert.doesNotMatch(rulesText, /asi@industry\.com/i);
  assert.match(rulesText, /match \/productCosts\/\{productId\}/);
  assert.match(rulesText, /function isWhitelistedAdminAuth\(\)/);
  assert.match(rulesText, /function hasValidCreatorAttribution\(data\)/);
  assert.match(rulesText, /'market', 'office', 'shop'/);
  assert.match(rulesText, /function isPendingOrUnset\(data\)/);
  assert.match(rulesText, /allow read, write: if false;/);
});

test('Go-Live QA 6: Market/Office/Shop department roles, Admin approval queue, and strict Admin-only delete', () => {
  assert.equal(resolveUserRole('market', 'm@hmtraders.pk'), 'market');
  assert.equal(resolveUserRole('office', 'o@hmtraders.pk'), 'office');
  assert.equal(resolveUserRole('shop', 's@hmtraders.pk'), 'shop');
  assert.equal(resolveUserRole('staff', 'legacy@hmtraders.pk'), 'staff');
  assert.equal(resolveUserRole('market', 'mustafaischoolpakistan@gmail.com'), 'admin');

  assert.equal(isStaffRole('market'), true);
  assert.equal(isStaffRole('office'), true);
  assert.equal(isStaffRole('shop'), true);
  assert.equal(isStaffRole('staff'), true);
  assert.equal(isStaffRole('admin'), false);

  assert.equal(getRoleDisplayLabel('market'), 'Market Staff');
  assert.equal(getRoleDisplayLabel('office'), 'Office Staff');
  assert.equal(getRoleDisplayLabel('shop'), 'Shop Staff');
  assert.equal(getRoleDisplayLabel('admin'), 'Admin');

  const marketPerms = getRolePermissions('staff', 10, 'market');
  const officePerms = getRolePermissions('staff', 10, 'office');
  const shopPerms = getRolePermissions('staff', 10, 'shop');
  const adminPerms = getRolePermissions('owner', 10, 'admin');

  // Strict zero-delete and Admin-only approval across ALL department roles
  for (const p of [marketPerms, officePerms, shopPerms]) {
    assert.equal(p.canDeleteRecords, false);
    assert.equal(p.canApproveRecords, false);
    assert.equal(p.canOpenSettings, false);
    assert.equal(p.canWipeDemoData, false);
    assert.equal(p.canBackupRestore, false);
    assert.equal(p.canViewCostPrice, false);
    assert.equal(p.canViewProfit, false);
  }
  assert.equal(adminPerms.canDeleteRecords, true);
  assert.equal(adminPerms.canApproveRecords, true);

  // Market staff restricted from Purchase/Product/Return; Shop restricted from Purchase/Product (Return allowed); Office allowed all
  assert.equal(marketPerms.canCreatePurchase, false);
  assert.equal(marketPerms.canCreateProduct, false);
  assert.equal(marketPerms.canRecordReturn, false);
  assert.equal(marketPerms.canCreateInvoice, true);
  assert.equal(marketPerms.canRecordReceipt, true);
  assert.equal(officePerms.canCreatePurchase, true);
  assert.equal(officePerms.canCreateProduct, true);
  assert.equal(shopPerms.canCreatePurchase, false);
  assert.equal(shopPerms.canCreateProduct, false);
  assert.equal(shopPerms.canRecordReturn, true);
  assert.equal(shopPerms.canCreateInvoice, true);

  // Legacy record without approvalStatus defaults to approved
  assert.equal(getEffectiveApprovalStatus({}), 'approved');

  let state = createCleanInitialState();
  const adminProd = saveProduct(state, {
    sku: 'ADM-1',
    name: 'Admin Pipe',
    urduName: 'پائپ',
    category: 'Pipes',
    unit: 'Length',
    stockQty: 20,
    costPrice: 100,
    rate: 150,
    lowStockThreshold: 5,
    actor: { ...ADMIN_ACTOR, role: 'admin' },
  });
  state = adminProd.state;
  assert.equal(adminProd.product.approvalStatus, 'approved');
  assert.equal(adminProd.product.createdByRole, 'admin');

  const marketParty = saveParty(state, {
    type: 'customer',
    name: 'Market Customer',
    urduName: 'گاہک',
    phone: '0300-1234567',
    address: 'City Road',
    city: 'Gujranwala',
    openingBalance: 0,
    actor: { uid: 'mkt_1', name: 'Usman', role: 'market' },
  });
  state = marketParty.state;
  assert.equal(marketParty.party.approvalStatus, 'pending');
  assert.equal(marketParty.party.createdByRole, 'market');
  assert.equal(countPendingApprovals(state), 1);

  // Non-admin CANNOT approve or reject records
  assert.throws(() =>
    setRecordApprovalStatus(state, 'parties', marketParty.party.id, 'approved', {
      uid: 'mkt_1',
      name: 'Usman',
      role: 'market',
    }),
  );

  // Admin approves cleanly
  state = setRecordApprovalStatus(state, 'parties', marketParty.party.id, 'approved', {
    ...ADMIN_ACTOR,
    role: 'admin',
  });
  assert.equal(state.parties[0].approvalStatus, 'approved');
  assert.equal(state.parties[0].approvedBy, ADMIN_ACTOR.uid);
  assert.equal(countPendingApprovals(state), 0);

  // Admin rejects with reason
  state = setRecordApprovalStatus(
    state,
    'parties',
    marketParty.party.id,
    'rejected',
    { ...ADMIN_ACTOR, role: 'admin' },
    'Duplicate phone number',
  );
  assert.equal(state.parties[0].approvalStatus, 'rejected');
  assert.equal(state.parties[0].rejectionReason, 'Duplicate phone number');
});
