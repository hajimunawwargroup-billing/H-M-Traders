import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from '../store/seedData';
import {
  createInvoice,
  createPurchase,
  createSalesReturn,
  deleteSalesReturn,
  validateStockForInvoice,
} from '../store/stateActions';
import {
  resolveEffectiveAccessMode,
  validateInvoiceDiscountForRole,
} from './accessControl';
import { buildDailyClosingSummary } from './reports';
import {
  chunkArray,
  deserializeFirestoreValue,
  FIRESTORE_BACKUP_FORMAT,
  FIRESTORE_BACKUP_SCHEMA_VERSION,
  serializeFirestoreValue,
  validateFirestoreBackupJson,
} from './firestoreBackupCodec';
import { computePartyBalance } from './calculations';
import type { UserProfile } from '../types/models';

test('Oversell protection: blocks tracked products exceeding available stock (including split rows) while allowing untracked products', () => {
  const base = createSeedState();
  const customer = base.parties.find((p) => p.type === 'customer')!;
  const trackedProd = { ...base.products[0], id: 'p_track', stockQty: 5, trackQuantity: true };
  const untrackedProd = { ...base.products[1], id: 'p_untrack', stockQty: 0, trackQuantity: false };
  const state = { ...base, products: [trackedProd, untrackedProd] };

  // Single row exceeding stock
  const singleErrors = validateStockForInvoice(state.products, [
    { productId: 'p_track', productName: trackedProd.name, quantity: 6 },
  ]);
  assert.equal(singleErrors.length, 1);
  assert.equal(singleErrors[0].requestedQty, 6);
  assert.equal(singleErrors[0].availableQty, 5);

  // Split across two rows totaling 6 (> 5)
  assert.throws(
    () =>
      createInvoice(state, {
        customerId: customer.id,
        date: '2026-06-15',
        termsDays: 0,
        notes: '',
        items: [
          {
            productId: 'p_track',
            productName: trackedProd.name,
            urduName: '',
            unit: 'Pcs',
            quantity: 3,
            rate: 100,
            taxPercent: 0,
            discount: 0,
          },
          {
            productId: 'p_track',
            productName: trackedProd.name,
            urduName: '',
            unit: 'Pcs',
            quantity: 3,
            rate: 100,
            taxPercent: 0,
            discount: 0,
          },
        ],
      }),
    /Insufficient stock/,
  );

  // Untracked product with 0 stock is allowed
  const ok = createInvoice(state, {
    customerId: customer.id,
    date: '2026-06-15',
    termsDays: 0,
    notes: '',
    items: [
      {
        productId: 'p_untrack',
        productName: untrackedProd.name,
        urduName: '',
        unit: 'Pcs',
        quantity: 12,
        rate: 250,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  assert.equal(ok.invoice.total, 3000);
});

test('RBAC Staff discount cap & Firebase Staff role lock', () => {
  const base = createSeedState();
  const customer = base.parties.find((p) => p.type === 'customer')!;
  const prod = { ...base.products[0], id: 'p_disc', stockQty: 50, trackQuantity: true };
  const state = {
    ...base,
    company: { ...base.company, maxStaffDiscountPercent: 10 },
    products: [prod],
  };

  // Staff role lock cannot be elevated by local 'owner' state
  const staffProfile: UserProfile = {
    uid: 'staff_1',
    name: 'Counter Staff',
    email: 'staff@hmtraders.pk',
    role: 'staff',
    workspaceId: 'admin_1',
    active: true,
  };
  assert.equal(resolveEffectiveAccessMode('owner', staffProfile), 'staff');
  assert.equal(resolveEffectiveAccessMode('owner', null), 'staff');

  const activeAdminProfile: UserProfile = {
    uid: 'admin_1',
    name: 'H.M Traders Admin',
    email: 'hajimunawwargroup@gmail.com',
    role: 'admin',
    workspaceId: 'admin_1',
    active: true,
    canViewAllRecords: true,
  };
  const inactiveAdminProfile: UserProfile = {
    ...activeAdminProfile,
    active: false,
  };
  assert.equal(resolveEffectiveAccessMode('staff', activeAdminProfile), 'owner');
  assert.equal(resolveEffectiveAccessMode('owner', inactiveAdminProfile), 'staff');

  // Direct discount helper checks
  assert.equal(validateInvoiceDiscountForRole(1000, 100, 'staff', 10).ok, true);
  assert.equal(validateInvoiceDiscountForRole(1000, 150, 'staff', 10).ok, false);
  assert.equal(validateInvoiceDiscountForRole(1000, 250, 'owner', 10).ok, true);

  // createInvoice enforces Staff limit
  assert.throws(
    () =>
      createInvoice(state, {
        customerId: customer.id,
        date: '2026-06-15',
        termsDays: 0,
        notes: '',
        accessMode: 'staff',
        items: [
          {
            productId: prod.id,
            productName: prod.name,
            urduName: '',
            unit: 'Pcs',
            quantity: 10,
            rate: 100,
            taxPercent: 0,
            discountPercent: 15,
            discount: 150,
          },
        ],
      }),
    /Staff discount limit is 10%/,
  );

  // Owner can apply 25% discount
  const ownerRes = createInvoice(state, {
    customerId: customer.id,
    date: '2026-06-15',
    termsDays: 0,
    notes: '',
    accessMode: 'owner',
    items: [
      {
        productId: prod.id,
        productName: prod.name,
        urduName: '',
        unit: 'Pcs',
        quantity: 10,
        rate: 100,
        taxPercent: 0,
        discountPercent: 25,
        discount: 250,
      },
    ],
  });
  assert.equal(ownerRes.invoice.total, 750);
});

test('Partial payment on invoice creates linked customer receipt and accurate Udhaar balance', () => {
  const base = createSeedState();
  const customer = {
    ...base.parties.find((p) => p.type === 'customer')!,
    id: 'cust_udhaar',
    openingBalance: 0,
  };
  const prod = { ...base.products[0], id: 'p_cash', stockQty: 20, trackQuantity: true };
  const state = {
    ...base,
    parties: [customer],
    products: [prod],
    invoices: [],
    salesReturns: [],
    purchases: [],
    payments: [],
    expenses: [],
    cheques: [],
  };

  const { state: next, invoice, payment } = createInvoice(state, {
    customerId: customer.id,
    date: '2026-06-20',
    termsDays: 15,
    notes: 'Partial cash sale',
    cashReceivedNow: 4000,
    paymentMode: 'Cash',
    items: [
      {
        productId: prod.id,
        productName: prod.name,
        urduName: '',
        unit: 'Pcs',
        quantity: 10,
        rate: 1000,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });

  assert.equal(invoice.total, 10000);
  assert.ok(payment);
  assert.equal(payment.amount, 4000);
  assert.equal(payment.mode, 'Cash');
  assert.equal(next.payments.length, 1);

  const balance = computePartyBalance(
    customer,
    next.invoices,
    next.purchases,
    next.payments,
    next.salesReturns,
  );
  assert.equal(balance, 6000); // 10,000 invoice - 4,000 cash received = 6,000 Udhaar
});

test('Sales Returns: Resellable restores stock, Damaged credits customer without changing stock, and delete reverses accurately', () => {
  const base = createSeedState();
  const customer = {
    ...base.parties.find((p) => p.type === 'customer')!,
    id: 'cust_ret',
    openingBalance: 0,
  };
  const prod = { ...base.products[0], id: 'p_ret', stockQty: 20, trackQuantity: true };
  const state = {
    ...base,
    parties: [customer],
    products: [prod],
    invoices: [],
    salesReturns: [],
    purchases: [],
    payments: [],
    expenses: [],
    cheques: [],
  };

  // Create invoice for 10 units -> stock drops to 10
  const invRes = createInvoice(state, {
    customerId: customer.id,
    date: '2026-06-21',
    termsDays: 0,
    notes: '',
    items: [
      {
        productId: prod.id,
        productName: prod.name,
        urduName: '',
        unit: 'Pcs',
        quantity: 10,
        rate: 500,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  assert.equal(invRes.state.products[0].stockQty, 10);

  // Resellable return of 3 units -> stock becomes 13, customer balance drops by 1500
  const resellRes = createSalesReturn(invRes.state, {
    invoiceId: invRes.invoice.id,
    date: '2026-06-21',
    reason: 'Extra material returned sealed',
    condition: 'resellable',
    items: [
      {
        productId: prod.id,
        productName: prod.name,
        urduName: '',
        unit: 'Pcs',
        quantity: 3,
        rate: 500,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  assert.equal(resellRes.salesReturn.condition, 'resellable');
  assert.equal(resellRes.state.products[0].stockQty, 13);

  // Damaged return of 2 units -> stock STAYS 13, customer balance drops another 1000
  const dmgRes = createSalesReturn(resellRes.state, {
    invoiceId: invRes.invoice.id,
    date: '2026-06-21',
    reason: 'Cracked elbow in transit',
    condition: 'damaged',
    items: [
      {
        productId: prod.id,
        productName: prod.name,
        urduName: '',
        unit: 'Pcs',
        quantity: 2,
        rate: 500,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  assert.equal(dmgRes.salesReturn.condition, 'damaged');
  assert.equal(dmgRes.state.products[0].stockQty, 13);

  const balanceAfterBoth = computePartyBalance(
    customer,
    dmgRes.state.invoices,
    dmgRes.state.purchases,
    dmgRes.state.payments,
    dmgRes.state.salesReturns,
  );
  assert.equal(balanceAfterBoth, 2500); // 5000 - 1500 - 1000

  // Deleting damaged return must NOT deduct stock; deleting resellable return MUST deduct stock
  const afterDelDmg = deleteSalesReturn(dmgRes.state, dmgRes.salesReturn.id);
  assert.equal(afterDelDmg.products[0].stockQty, 13);

  const afterDelResell = deleteSalesReturn(afterDelDmg, resellRes.salesReturn.id);
  assert.equal(afterDelResell.products[0].stockQty, 10);
});

test('Stock-In Purchase validation rejects non-positive qty and negative rates', () => {
  const base = createSeedState();
  const supplier = base.parties.find((p) => p.type === 'supplier')!;
  const prod = base.products[0];

  assert.throws(
    () =>
      createPurchase(base, {
        supplierId: supplier.id,
        supplierRefNo: 'SUP-1',
        date: '2026-06-21',
        notes: '',
        items: [
          {
            productId: prod.id,
            productName: prod.name,
            urduName: '',
            unit: 'Pcs',
            quantity: 0,
            rate: 100,
            taxPercent: 0,
            discount: 0,
          },
        ],
      }),
    /must be greater than 0/i,
  );

  assert.throws(
    () =>
      createPurchase(base, {
        supplierId: supplier.id,
        supplierRefNo: 'SUP-2',
        date: '2026-06-21',
        notes: '',
        items: [
          {
            productId: prod.id,
            productName: prod.name,
            urduName: '',
            unit: 'Pcs',
            quantity: 5,
            rate: -50,
            taxPercent: 0,
            discount: 0,
          },
        ],
      }),
    /cannot be negative/i,
  );
});

test('Daily Closing Summary calculates Gross Sales, Discounts, Resellable/Damaged Returns, Net Sales, Cash Collected & Credit/Udhaar', () => {
  const base = createSeedState();
  const customer = {
    ...base.parties.find((p) => p.type === 'customer')!,
    id: 'cust_close',
    openingBalance: 0,
  };
  const prod = { ...base.products[0], id: 'p_close', stockQty: 100, trackQuantity: true };
  const clean = {
    ...base,
    parties: [customer],
    products: [prod],
    invoices: [],
    salesReturns: [],
    purchases: [],
    payments: [],
    expenses: [],
    cheques: [],
  };

  // Bill: 10 x 1000 = 10,000 gross, 500 discount -> 9,500 invoice total; 3,500 cash collected immediately
  const r1 = createInvoice(clean, {
    customerId: customer.id,
    date: '2026-06-22',
    termsDays: 0,
    notes: '',
    cashReceivedNow: 3500,
    paymentMode: 'Cash',
    items: [
      {
        productId: prod.id,
        productName: prod.name,
        urduName: '',
        unit: 'Pcs',
        quantity: 10,
        rate: 1000,
        taxPercent: 0,
        discountPercent: 5,
        discount: 500,
      },
    ],
  });

  // Damaged return of 1 unit (950)
  const r2 = createSalesReturn(r1.state, {
    invoiceId: r1.invoice.id,
    date: '2026-06-22',
    reason: 'Broken',
    condition: 'damaged',
    items: [
      {
        productId: prod.id,
        productName: prod.name,
        urduName: '',
        unit: 'Pcs',
        quantity: 1,
        rate: 950,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });

  const closing = buildDailyClosingSummary(r2.state, '2026-06-22');
  assert.equal(closing.invoiceCount, 1);
  assert.equal(closing.grossSales, 10000);
  assert.equal(closing.totalDiscounts, 500);
  assert.equal(closing.returnsTotal, 950);
  assert.equal(closing.damagedReturnsTotal, 950);
  assert.equal(closing.resellableReturnsTotal, 0);
  assert.equal(closing.netSalesAfterReturns, 8550); // 9500 - 950
  assert.equal(closing.cashCollectedToday, 3500);
  assert.equal(closing.creditAddedToday, 5050); // 8550 - 3500
});

test('Firestore Backup Codec: Timestamp serialization round-trip, batch chunking <= 350, and strict JSON validation', () => {
  const sampleDate = new Date('2026-06-22T12:30:00.000Z');
  const fakeFirestoreTimestamp = { toDate: () => sampleDate };
  const serialized = serializeFirestoreValue({
    name: 'Test',
    createdAt: fakeFirestoreTimestamp,
    nested: [{ updatedAt: { seconds: 1782131400, nanoseconds: 0 } }],
  }) as Record<string, unknown>;

  assert.deepEqual(serialized.createdAt, { __firestoreTimestamp: '2026-06-22T12:30:00.000Z' });

  const restored = deserializeFirestoreValue(serialized, (dt) => ({
    iso: dt.toISOString(),
  })) as { createdAt: { iso: string }; nested: { updatedAt: { iso: string } }[] };
  assert.equal(restored.createdAt.iso, '2026-06-22T12:30:00.000Z');
  assert.equal(typeof restored.nested[0].updatedAt.iso, 'string');

  // Chunking stays strictly <= 350
  const big = Array.from({ length: 1000 }, (_, i) => i);
  const chunks = chunkArray(big, 350);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 350);
  assert.equal(chunks[1].length, 350);
  assert.equal(chunks[2].length, 300);

  // Validation rejects invalid JSON and missing collections
  assert.equal(validateFirestoreBackupJson('not json').ok, false);
  assert.equal(
    validateFirestoreBackupJson(JSON.stringify({ format: FIRESTORE_BACKUP_FORMAT, collections: {} }))
      .ok,
    false,
  );

  // Validation accepts valid Firestore envelope
  const validEnvelope = {
    format: FIRESTORE_BACKUP_FORMAT,
    schemaVersion: FIRESTORE_BACKUP_SCHEMA_VERSION,
    exportedAt: '2026-06-22T12:30:00.000Z',
    projectId: 'gen-lang-client-0957663697',
    databaseId: 'ai-studio-hmtradersinvento-34ec143c-517d-4086-bfc0-e21e0c06d1b3',
    workspaceId: 'owner_1',
    workspace: { companyName: 'H.M TRADERS' },
    collections: {
      products: [{ id: 'prod_1', data: { name: 'Elbow' } }],
      parties: [],
      invoices: [],
      salesReturns: [],
      purchases: [],
      payments: [],
      expenses: [],
      cheques: [],
    },
  };
  const validRes = validateFirestoreBackupJson(JSON.stringify(validEnvelope));
  assert.equal(validRes.ok, true);
  if (validRes.ok) {
    assert.equal(validRes.kind, 'firestore');
    assert.equal(validRes.totalDocs, 1);
    assert.equal(validRes.counts.products, 1);
  }
});
