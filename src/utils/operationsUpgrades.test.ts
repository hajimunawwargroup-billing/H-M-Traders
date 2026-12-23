import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { createSeedState } from '../store/seedData';
import {
  markChequeBounced,
  markChequeCleared,
  recordCheque,
  updateCompanyProfile,
} from '../store/stateActions';
import {
  DEFAULT_OWNER_PIN,
  getRolePermissions,
  isValidPin,
  normalizeOwnerPin,
  verifyOwnerPin,
} from './accessControl';
import {
  computeOverdueAging,
  formatBouncedChequeMessage,
  formatOverdueReminderMessage,
  getAgingBucket,
  getUpcomingDueCheques,
} from './aging';
import { buildPartyLedger, computePartyBalance } from './calculations';
import {
  buildInvoiceEmailUrl,
  getSelectedInvoices,
  toggleSelectAllIds,
  toggleSelectionId,
} from './customerSend';
import {
  buildCashBookWorkbook,
  buildChequesWorkbook,
  buildFullBusinessWorkbook,
  buildInventoryWorkbook,
  buildLedgerWorkbook,
  buildSalesWorkbook,
  buildSingleInvoiceWorkbook,
} from './excelExport';
import { buildLedgerStatement } from './ledgerReport';
import { buildPdfFilename } from './pdfExport';
import { buildDailyCashBook } from './reports';
import type { Invoice, Party, Payment } from '../types/models';

test('PIN validation, normalization, verification, and role permissions', () => {
  assert.equal(isValidPin('1234'), true);
  assert.equal(isValidPin('0000'), true);
  assert.equal(isValidPin('123'), false);
  assert.equal(isValidPin('12a4'), false);
  assert.equal(isValidPin('12345'), false);

  assert.equal(normalizeOwnerPin(undefined), DEFAULT_OWNER_PIN);
  assert.equal(normalizeOwnerPin('bad'), DEFAULT_OWNER_PIN);
  assert.equal(normalizeOwnerPin(' 9876 '), '9876');

  assert.equal(verifyOwnerPin('1234', undefined), true);
  assert.equal(verifyOwnerPin('4321', '4321'), true);
  assert.equal(verifyOwnerPin('1234', '4321'), false);

  const ownerPerms = getRolePermissions('owner');
  assert.equal(ownerPerms.isOwner, true);
  assert.equal(ownerPerms.isStaff, false);
  assert.equal(ownerPerms.canViewProfit, true);
  assert.equal(ownerPerms.canViewCostPrice, true);
  assert.equal(ownerPerms.canBulkUpdatePrices, true);
  assert.equal(ownerPerms.canOpenSettings, true);
  assert.equal(ownerPerms.canBackupRestore, true);
  assert.equal(ownerPerms.canEditSavedInvoice, true);
  assert.equal(ownerPerms.canDeleteRecords, true);
  assert.equal(ownerPerms.canCreateInvoice, true);
  assert.equal(ownerPerms.canRecordReceipt, true);

  const staffPerms = getRolePermissions('staff');
  assert.equal(staffPerms.isOwner, false);
  assert.equal(staffPerms.isStaff, true);
  assert.equal(staffPerms.canViewProfit, false);
  assert.equal(staffPerms.canViewCostPrice, false);
  assert.equal(staffPerms.canBulkUpdatePrices, false);
  assert.equal(staffPerms.canOpenSettings, false);
  assert.equal(staffPerms.canBackupRestore, false);
  assert.equal(staffPerms.canEditSavedInvoice, false);
  assert.equal(staffPerms.canDeleteRecords, false);
  assert.equal(staffPerms.canCreateInvoice, true);
  assert.equal(staffPerms.canRecordReceipt, true);
  assert.equal(staffPerms.canRecordCheque, true);

  // Company profile PIN update keeps valid 4-digit PIN and rejects invalid input
  const initial = createSeedState();
  const updated = updateCompanyProfile(initial, { ...initial.company, ownerPin: '5678' });
  assert.equal(updated.company.ownerPin, '5678');
  const rejected = updateCompanyProfile(updated, { ...updated.company, ownerPin: 'abc' });
  assert.equal(rejected.company.ownerPin, '5678');
});

test('Overdue aging FIFO bucketing across 1-15, 16-30, 31-60, and 60+ days', () => {
  assert.equal(getAgingBucket(1), '1-15');
  assert.equal(getAgingBucket(15), '1-15');
  assert.equal(getAgingBucket(16), '16-30');
  assert.equal(getAgingBucket(30), '16-30');
  assert.equal(getAgingBucket(31), '31-60');
  assert.equal(getAgingBucket(60), '31-60');
  assert.equal(getAgingBucket(61), '60+');

  const today = '2026-06-30';
  const parties: Party[] = [
    {
      id: 'c1',
      accountNo: '1001',
      type: 'customer',
      name: 'Alpha Sanitary',
      urduName: 'الفا سینیٹری',
      contactPerson: 'Haji Bilal',
      phone: '0300-1112233',
      email: 'alpha@example.com',
      address: 'Lahore',
      city: 'Lahore',
      openingBalance: 1000,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'c2',
      accountNo: '1002',
      type: 'customer',
      name: 'Beta Hardware',
      urduName: 'بیٹا ہارڈویئر',
      phone: '0321-4445566',
      address: 'Gujranwala',
      city: 'Gujranwala',
      openingBalance: 0,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ];

  const makeInv = (
    id: string,
    invoiceNo: string,
    customerId: string,
    date: string,
    dueDate: string,
    total: number,
  ): Invoice => ({
    id,
    invoiceNo,
    customerId,
    customerAccountNo: '1001',
    customerName: customerId === 'c1' ? 'Alpha Sanitary' : 'Beta Hardware',
    customerPhone: '0300-1112233',
    customerAddress: 'Lahore',
    date,
    termsDays: 0,
    dueDate,
    items: [],
    subTotal: total,
    totalTax: 0,
    totalDiscount: 0,
    total,
    totalInWords: '',
    notes: '',
    createdAt: `${date}T10:00:00Z`,
  });

  const invoices: Invoice[] = [
    // c1: opening 1000 + inv1 (75d overdue, 5000) + inv2 (40d overdue, 4000) + inv3 (20d overdue, 3000) + inv4 (10d overdue, 2000) + inv5 (future due, 1500)
    makeInv('i1', '101', 'c1', '2026-04-10', '2026-04-16', 5000), // 75d overdue -> 60+
    makeInv('i2', '102', 'c1', '2026-05-15', '2026-05-21', 4000), // 40d overdue -> 31-60
    makeInv('i3', '103', 'c1', '2026-06-05', '2026-06-10', 3000), // 20d overdue -> 16-30
    makeInv('i4', '104', 'c1', '2026-06-15', '2026-06-20', 2000), // 10d overdue -> 1-15
    makeInv('i5', '105', 'c1', '2026-06-28', '2026-07-10', 1500), // Not yet due
    // c2: completely paid
    makeInv('i6', '106', 'c2', '2026-05-01', '2026-05-10', 2500),
  ];

  // Payments: c1 paid 3000 (clears 1000 opening + 2000 of i1, leaving 3000 on i1); c2 paid 2500
  const payments: Payment[] = [
    {
      id: 'p1',
      voucherNo: 'PAY-1',
      partyId: 'c1',
      partyType: 'customer',
      partyName: 'Alpha Sanitary',
      date: '2026-05-01',
      amount: 3000,
      mode: 'Cash',
      reference: '',
      notes: '',
      createdAt: '2026-05-01T10:00:00Z',
    },
    {
      id: 'p2',
      voucherNo: 'PAY-2',
      partyId: 'c2',
      partyType: 'customer',
      partyName: 'Beta Hardware',
      date: '2026-05-05',
      amount: 2500,
      mode: 'Cash',
      reference: '',
      notes: '',
      createdAt: '2026-05-05T10:00:00Z',
    },
  ];

  const summary = computeOverdueAging(parties, invoices, [], payments, today);
  assert.equal(summary.overdueCustomerCount, 1);
  assert.equal(summary.rows[0].party.id, 'c1');
  assert.equal(summary.bucketTotals['60+'], 3000);
  assert.equal(summary.bucketTotals['31-60'], 4000);
  assert.equal(summary.bucketTotals['16-30'], 3000);
  assert.equal(summary.bucketTotals['1-15'], 2000);
  assert.equal(summary.totalOverdue, 12000);
  assert.equal(summary.rows[0].notYetDueAmount, 1500);
  assert.equal(summary.rows[0].totalOutstanding, 13500);

  // Check English and Roman Urdu WhatsApp reminder messages
  const company = createSeedState().company;
  const enMsg = formatOverdueReminderMessage(summary.rows[0], company, 'en');
  assert.ok(enMsg.includes('Haji Bilal'));
  assert.ok(enMsg.includes('Inv #101'));
  assert.ok(enMsg.includes('H.M TRADERS'));
  assert.ok(enMsg.includes('12,000.00'));

  const urMsg = formatOverdueReminderMessage(summary.rows[0], company, 'roman_ur');
  assert.ok(urMsg.includes('yaad-dihani'));
  assert.ok(urMsg.includes('Kul Outstanding Balance'));
  assert.ok(urMsg.includes('H.M TRADERS'));
});

test('Post-dated cheques (PDC): pending isolation, idempotent clearing, bouncing, and upcoming alerts', () => {
  const state0 = createSeedState();
  const customer = state0.parties.find((p) => p.type === 'customer')!;
  const initialBalance = computePartyBalance(
    customer,
    state0.invoices,
    state0.purchases,
    state0.payments,
    state0.salesReturns,
  );

  // 1. Record a Pending Received Cheque -> does NOT reduce cleared ledger balance yet
  const rec = recordCheque(state0, {
    chequeNo: '998877',
    bankName: 'HBL',
    partyId: customer.id,
    direction: 'received',
    amount: 25000,
    issueDate: '2026-06-20',
    dueDate: '2026-06-22',
    remarks: 'Against Inv #11',
  });
  const pendingBalance = computePartyBalance(
    customer,
    rec.state.invoices,
    rec.state.purchases,
    rec.state.payments,
    rec.state.salesReturns,
  );
  assert.equal(pendingBalance, initialBalance);
  assert.equal(rec.cheque.status, 'Pending');

  // Upcoming due cheques within 3 days
  const upcoming = getUpcomingDueCheques(rec.state.cheques, '2026-06-20', 3);
  assert.ok(upcoming.some((u) => u.cheque.id === rec.cheque.id && u.daysUntilDue === 2));

  // 2. Mark Cleared -> creates exactly 1 Cheque payment & reduces customer balance by 25,000
  const cleared1 = markChequeCleared(rec.state, rec.cheque.id, '2026-06-22');
  assert.equal(cleared1.alreadyCleared, false);
  assert.equal(cleared1.cheque.status, 'Cleared');
  assert.ok(cleared1.payment);
  assert.equal(cleared1.payment?.mode, 'Cheque');
  assert.equal(cleared1.state.payments.length, rec.state.payments.length + 1);

  const clearedBalance = computePartyBalance(
    customer,
    cleared1.state.invoices,
    cleared1.state.purchases,
    cleared1.state.payments,
    cleared1.state.salesReturns,
  );
  assert.equal(clearedBalance, initialBalance - 25000);

  // Verify it appears in Daily Cash/Bank Book on clearing date
  const cashBook = buildDailyCashBook(cleared1.state, '2026-06-22');
  assert.ok(cashBook.entries.some((e) => e.voucherNo === cleared1.payment?.voucherNo));

  // 3. Idempotency: calling markChequeCleared a second time must NOT duplicate payment
  const cleared2 = markChequeCleared(cleared1.state, rec.cheque.id, '2026-06-22');
  assert.equal(cleared2.alreadyCleared, true);
  assert.equal(cleared2.state.payments.length, cleared1.state.payments.length);

  // 4. Mark Bounced on a fresh pending cheque -> balance unchanged, reason stored, WhatsApp alert formatted
  const rec2 = recordCheque(cleared1.state, {
    chequeNo: '445566',
    bankName: 'MCB',
    partyId: customer.id,
    direction: 'received',
    amount: 12000,
    issueDate: '2026-06-20',
    dueDate: '2026-06-25',
    remarks: 'Part payment',
  });
  const bounced = markChequeBounced(rec2.state, rec2.cheque.id, 'Insufficient funds');
  assert.equal(bounced.cheque.status, 'Bounced');
  assert.equal(bounced.cheque.bounceReason, 'Insufficient funds');
  assert.equal(bounced.state.payments.length, rec2.state.payments.length);
  assert.throws(() => markChequeCleared(bounced.state, rec2.cheque.id, '2026-06-25'));

  const bounceMsg = formatBouncedChequeMessage(
    bounced.cheque,
    customer,
    bounced.state.company,
    'roman_ur',
  );
  assert.ok(bounceMsg.includes('445566'));
  assert.ok(bounceMsg.includes('Insufficient funds'));
  assert.ok(bounceMsg.includes('H.M TRADERS'));
});

test('SheetJS Excel (.xlsx) workbook builders preserve multi-sheets and Urdu UTF-8 text', () => {
  const state = createSeedState();
  const invoice = state.invoices[0];
  const party = state.parties[0];

  const roundTrip = (wb: XLSX.WorkBook) => {
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' });
    return XLSX.read(buf, { type: 'buffer' });
  };

  // Single invoice workbook
  const singleWb = roundTrip(buildSingleInvoiceWorkbook(invoice, state.company));
  assert.equal(singleWb.SheetNames.length, 1);
  const singleRows = XLSX.utils.sheet_to_json<string[]>(singleWb.Sheets[singleWb.SheetNames[0]], {
    header: 1,
  });
  const flatSingle = singleRows.flat().map(String).join(' | ');
  assert.ok(flatSingle.includes('H.M TRADERS'));
  assert.ok(flatSingle.includes(invoice.customerName));
  assert.ok(flatSingle.includes('پیتل') || flatSingle.includes(invoice.items[0].urduName));

  // Sales multi-sheet workbook
  const salesWb = roundTrip(buildSalesWorkbook(state.invoices, state.company));
  assert.deepEqual(salesWb.SheetNames, ['Sales Summary', 'Line Items']);

  // Inventory workbook respects includeCostPrice for Owner vs Staff
  const ownerInvWb = roundTrip(buildInventoryWorkbook(state.products, true));
  const ownerHeaders = XLSX.utils.sheet_to_json<string[]>(ownerInvWb.Sheets['Inventory'], {
    header: 1,
  })[0];
  assert.ok(ownerHeaders.includes('Cost Price (Rs.)'));

  const staffInvWb = roundTrip(buildInventoryWorkbook(state.products, false));
  const staffHeaders = XLSX.utils.sheet_to_json<string[]>(staffInvWb.Sheets['Inventory'], {
    header: 1,
  })[0];
  assert.ok(!staffHeaders.includes('Cost Price (Rs.)'));

  // Party ledger workbook
  const ledgerEntries = buildPartyLedger(
    party,
    state.invoices,
    state.purchases,
    state.payments,
    state.salesReturns,
  );
  const report = buildLedgerStatement(party, ledgerEntries);
  const ledgerWb = roundTrip(buildLedgerWorkbook(party, report, state.company));
  assert.deepEqual(ledgerWb.SheetNames, ['Party Ledger']);

  // Daily Cash Book workbook
  const cashBook = buildDailyCashBook(state, '2026-06-20');
  const cashWb = roundTrip(buildCashBookWorkbook(cashBook, '2026-06-20', state.company));
  assert.deepEqual(cashWb.SheetNames, ['Daily Cash Book']);

  // Cheques workbook
  const chqWb = roundTrip(buildChequesWorkbook(state.cheques));
  assert.deepEqual(chqWb.SheetNames, ['Cheques PDC']);

  // Full Business multi-tab workbook
  const fullWb = roundTrip(buildFullBusinessWorkbook(state, '2026-06-20'));
  assert.deepEqual(fullWb.SheetNames, [
    'Products',
    'Invoices',
    'Customers & Suppliers',
    'Ledger',
    'Cash Book',
    'Cheques',
  ]);
  // Check Urdu text survived round-trip in Products sheet
  const prodRows = XLSX.utils.sheet_to_json<string[]>(fullWb.Sheets['Products'], { header: 1 });
  const prodText = prodRows.flat().map(String).join(' ');
  assert.ok(prodText.includes(state.products[0].urduName));
});

test('PDF filenames, email links, and bulk invoice selection helpers', () => {
  assert.equal(
    buildPdfFilename('invoice', '11', 'Raees Traders (Lhr)'),
    'HM-Traders-Inv-11-Raees-Traders-Lhr.pdf',
  );
  assert.equal(
    buildPdfFilename('challan', '11', 'Raees Traders'),
    'HM-Traders-Challan-DC-11-Raees-Traders.pdf',
  );
  assert.equal(
    buildPdfFilename('statement', '2026-06-20', 'Raees Traders'),
    'HM-Traders-Statement-Raees-Traders-2026-06-20.pdf',
  );
  assert.equal(
    buildPdfFilename('bulk-invoices', 'Selected-3'),
    'HM-Traders-Invoices-Selected-3.pdf',
  );

  // Bulk selection helpers
  let sel: string[] = [];
  sel = toggleSelectionId(sel, 'inv_1');
  assert.deepEqual(sel, ['inv_1']);
  sel = toggleSelectionId(sel, 'inv_2');
  assert.deepEqual(sel, ['inv_1', 'inv_2']);
  sel = toggleSelectionId(sel, 'inv_1');
  assert.deepEqual(sel, ['inv_2']);

  sel = toggleSelectAllIds(sel, ['inv_1', 'inv_2', 'inv_3']);
  assert.deepEqual(sel.sort(), ['inv_1', 'inv_2', 'inv_3']);
  sel = toggleSelectAllIds(sel, ['inv_1', 'inv_2', 'inv_3']);
  assert.deepEqual(sel, []);

  const state = createSeedState();
  const picked = getSelectedInvoices(state.invoices, [state.invoices[0].id]);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].id, state.invoices[0].id);

  // Email mailto URL
  const mailto = buildInvoiceEmailUrl('raees@example.com', state.invoices[0], state.company);
  assert.ok(mailto.startsWith('mailto:raees%40example.com?subject='));
  assert.ok(decodeURIComponent(mailto).includes(state.invoices[0].invoiceNo));
  assert.ok(decodeURIComponent(mailto).includes('H.M TRADERS'));
});
