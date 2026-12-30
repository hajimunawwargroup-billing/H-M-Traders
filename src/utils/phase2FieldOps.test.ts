import test from 'node:test';
import assert from 'node:assert/strict';
import type { AuditActor, Party, Product, StaffMessage, UserProfile } from '../types/models';
import {
  matchScannedBillToDraft,
  parseManualBillScanResult,
} from './billScanClient';
import {
  buildFieldVisitPayload,
  buildGoogleMapsUrl,
  buildStaffChatThreads,
  buildStaffMessagePayload,
  countUnreadStaffMessages,
} from './fieldOps';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'prod_1',
    code: 'HMC-400',
    sku: 'HMC-400',
    name: 'HM CONDUIT 4" Heavy',
    urduName: 'ایچ ایم کنڈیوٹ 4 انچ',
    brand: 'HM',
    category: 'Conduit',
    unit: 'Length',
    stockQty: 120,
    costPrice: 350,
    rate: 420,
    lowStockThreshold: 20,
    updatedAt: '2026-12-29',
  },
  {
    id: 'prod_2',
    code: 'PIP-ELB25',
    sku: 'PIP-ELB25',
    name: 'PIPELAR PPR-C Elbow 25mm',
    urduName: 'پائپ لر ایلبو 25 ایم ایم',
    brand: 'PIPELAR',
    category: 'Fittings',
    unit: 'Pcs',
    stockQty: 300,
    costPrice: 40,
    rate: 65,
    lowStockThreshold: 30,
    updatedAt: '2026-12-29',
  },
];

const SAMPLE_CUSTOMERS: Party[] = [
  {
    id: 'cust_1',
    accountNo: 'CUST-101',
    type: 'customer',
    name: 'Al-Madina Sanitary Store',
    urduName: 'المدینہ سینیٹری سٹور',
    phone: '0300-1234567',
    address: 'GT Road',
    city: 'Gujranwala',
    openingBalance: 0,
    createdAt: '2026-12-01',
  },
];

test('Phase 2.1: parseManualBillScanResult sanitizes missing/dirty OCR JSON and normalizes dates & totals', () => {
  const parsed = parseManualBillScanResult({
    customerName: '  Khan Sanitary House  ',
    customerPhone: '0321-9876543',
    city: 'Sialkot',
    invoiceDate: '29/12/2026',
    items: [
      { name: 'HM Conduit 4 inch Heavy', qty: 10, unitPrice: 410, total: 0 },
      { name: 'Pipelr Elbow 25mm', qty: 5, unitPrice: 0, total: 300 },
      { name: '   ', qty: 2, unitPrice: 50, total: 100 }, // blank item filtered out
    ],
    grandTotal: 0,
    notes: 'Bilti via Niazi Express',
  });

  assert.equal(parsed.customerName, 'Khan Sanitary House');
  assert.equal(parsed.customerPhone, '0321-9876543');
  assert.equal(parsed.city, 'Sialkot');
  assert.equal(parsed.invoiceDate, '2026-12-29');
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].total, 4100);
  assert.equal(parsed.items[1].unitPrice, 60);
  assert.equal(parsed.grandTotal, 4400);

  // Null/invalid payload returns safe empty defaults
  const empty = parseManualBillScanResult(null);
  assert.equal(empty.customerName, '');
  assert.equal(empty.items.length, 0);
  assert.equal(empty.grandTotal, 0);
});

test('Phase 2.2: matchScannedBillToDraft fuzzy-matches catalog products and handles new vs existing customers', () => {
  // New customer with city -> saveAsNewCustomer=true
  const scanNew = parseManualBillScanResult({
    customerName: 'Bismillah Pipe Traders',
    customerPhone: '0333-5556667',
    city: 'Wazirabad',
    invoiceDate: '2026-12-30',
    items: [
      { name: 'HM Conduit 4" Heavy', qty: 4, unitPrice: 420, total: 1680 },
      { name: 'Unknown Custom Valve 2 inch', qty: 2, unitPrice: 900, total: 1800 },
    ],
    grandTotal: 3480,
    notes: 'Market order',
  });

  const draftNew = matchScannedBillToDraft(scanNew, SAMPLE_PRODUCTS, SAMPLE_CUSTOMERS);
  assert.equal(draftNew.customerId, '');
  assert.equal(draftNew.customerName, 'Bismillah Pipe Traders');
  assert.equal(draftNew.city, 'Wazirabad');
  assert.equal(draftNew.saveAsNewCustomer, true);
  assert.equal(draftNew.matchedCount, 1);
  assert.equal(draftNew.rows[0].productId, 'prod_1');
  assert.equal(draftNew.rows[1].productId, '');

  // Existing customer matched by phone -> saveAsNewCustomer=false
  const scanExisting = parseManualBillScanResult({
    customerName: 'Al Madina',
    customerPhone: '+92 300 1234567',
    city: '',
    invoiceDate: '2026-12-30',
    items: [{ name: 'PIP-ELB25', qty: 10, unitPrice: 0, total: 0 }],
    grandTotal: 0,
    notes: '',
  });
  const draftExisting = matchScannedBillToDraft(scanExisting, SAMPLE_PRODUCTS, SAMPLE_CUSTOMERS);
  assert.equal(draftExisting.customerId, 'cust_1');
  assert.equal(draftExisting.saveAsNewCustomer, false);
  assert.equal(draftExisting.rows[0].productId, 'prod_2');
  assert.equal(draftExisting.rows[0].rate, 65);
});

test('Phase 2.3: FieldVisit payload creation with GPS coordinates and graceful manual fallback', () => {
  const marketActor: AuditActor = { uid: 'uid_m1', name: 'Bilal Market', role: 'market' };

  const withGps = buildFieldVisitPayload({
    actor: marketActor,
    partyId: 'cust_1',
    partyName: 'Al-Madina Sanitary Store',
    city: 'Gujranwala',
    areaNote: 'Gondlanwala Road',
    gps: { lat: 32.1617, lng: 74.1883, accuracyMeters: 18.4 },
    linkedInvoiceId: 'inv_55',
  });
  assert.equal(withGps.createdBy, 'uid_m1');
  assert.equal(withGps.uid, 'uid_m1');
  assert.equal(withGps.lat, 32.1617);
  assert.equal(withGps.lng, 74.1883);
  assert.equal(withGps.accuracyMeters, 18);
  assert.equal(
    buildGoogleMapsUrl(withGps.lat, withGps.lng),
    'https://www.google.com/maps?q=32.161700,74.188300',
  );

  // Manual fallback when GPS is null/denied
  const manual = buildFieldVisitPayload({
    actor: marketActor,
    city: 'Hafizabad',
    areaNote: 'Main Bazaar Sanitary Market',
    gps: null,
  });
  assert.equal(manual.city, 'Hafizabad');
  assert.equal(manual.lat, undefined);
  assert.equal(manual.lng, undefined);
  assert.equal(buildGoogleMapsUrl(manual.lat, manual.lng), null);

  assert.throws(
    () => buildFieldVisitPayload({ actor: marketActor, city: '   ' }),
    /City is required/,
  );
});

test('Phase 2.4: StaffMessage thread scoping, unread counts, newly assigned staff visibility, and CEO read-only guard', () => {
  const marketActor: AuditActor = { uid: 'uid_m1', name: 'Bilal Market', role: 'market' };
  const adminActor: AuditActor = { uid: 'uid_admin', name: 'Office Admin', role: 'admin' };
  const ceoActor: AuditActor = { uid: 'uid_ceo', name: 'CEO Watch', role: 'ceo' };

  // CEO cannot send messages
  assert.throws(
    () =>
      buildStaffMessagePayload({
        threadStaffUid: 'uid_m1',
        threadStaffName: 'Bilal Market',
        sender: ceoActor,
        text: 'Checking in',
      }),
    /CEO Watch role is read-only/,
  );

  // Staff cannot post into another staff member's thread
  assert.throws(
    () =>
      buildStaffMessagePayload({
        threadStaffUid: 'uid_m2',
        threadStaffName: 'Other Staff',
        sender: marketActor,
        text: 'Cross-thread attempt',
      }),
    /own coordination thread/,
  );

  const m1 = buildStaffMessagePayload({
    threadStaffUid: 'uid_m1',
    threadStaffName: 'Bilal Market',
    sender: marketActor,
    text: 'Please confirm 4 inch pipe rate for Sialkot party',
    linkedInvoiceId: 'inv_10',
    createdAt: '2026-12-30T08:00:00.000Z',
  });
  assert.equal(m1.readByStaff, true);
  assert.equal(m1.readByAdmin, false);

  const m2 = buildStaffMessagePayload({
    threadStaffUid: 'uid_m1',
    threadStaffName: 'Bilal Market',
    sender: adminActor,
    text: 'Approved at Rs. 410 per length',
    createdAt: '2026-12-30T08:05:00.000Z',
  });
  assert.equal(m2.readByAdmin, true);
  assert.equal(m2.readByStaff, false);

  const messages: StaffMessage[] = [m1, m2];
  assert.equal(countUnreadStaffMessages(messages, 'admin', 'uid_admin'), 1);
  assert.equal(countUnreadStaffMessages(messages, 'market', 'uid_m1'), 1);
  assert.equal(countUnreadStaffMessages(messages, 'ceo', 'uid_ceo'), 0);

  const users: UserProfile[] = [
    { uid: 'uid_admin', name: 'Office Admin', email: 'admin@hm.pk', role: 'admin', workspaceId: 'ws1', active: true },
    { uid: 'uid_ceo', name: 'CEO', email: 'sathanasshahbaz@gmail.com', role: 'ceo', workspaceId: 'ws1', active: true },
    { uid: 'uid_m1', name: 'Bilal Market', email: 'bilal@hm.pk', role: 'market', workspaceId: 'ws1', active: true },
    { uid: 'uid_m2', name: 'New Market Staff', email: 'new@hm.pk', role: 'market', workspaceId: 'ws1', active: true },
  ];

  const threads = buildStaffChatThreads(messages, users);
  assert.equal(threads.length, 2); // excludes admin & ceo; includes newly assigned uid_m2 with 0 messages
  assert.equal(threads[0].staffUid, 'uid_m1');
  assert.equal(threads[0].unreadForAdmin, 1);
  assert.equal(threads[1].staffUid, 'uid_m2');
  assert.equal(threads[1].messages.length, 0);
});
