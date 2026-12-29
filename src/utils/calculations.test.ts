import test from 'node:test';
import assert from 'node:assert/strict';
import { numberToWords } from './numberToWords';
import { buildStandaloneInvoiceSheetHtml } from './pdfExport';
import {
  clampInvoiceFontSize,
  resolveInvoiceFontStack,
} from './invoiceTypography';
import { sanitizeProductName } from './wholesaleProduct';
import { computeMinimalFirestoreUpdateFields } from './firestoreUpdateDiff';
import {
  buildPartyLedger,
  calculateDiscountAmount,
  calculateDocumentTotals,
  calculateDueDate,
  calculateLineAmount,
  computeDashboardMetrics,
  computePartyBalance,
  containsUrdu,
  formatCurrency,
  formatFixedAmount,
  formatInvoiceDate,
  getNextNumber,
  getStockStatus,
} from './calculations';
import { createSeedState } from '../store/seedData';
import {
  createInvoice,
  createPurchase,
  deleteInvoice,
  deletePurchase,
  quickUpdateProductRate,
  recordPayment,
  saveProduct,
  updateInvoice,
  WALK_IN_CUSTOMER_ID,
} from '../store/stateActions';

test('numberToWords outputs Pakistani currency Title Case wording', () => {
  assert.equal(
    numberToWords(16357.5),
    'Sixteen Thousand Three Hundred Fifty-Seven Rupees and Fifty Paisa Only.',
  );
  assert.equal(
    numberToWords(113592.5),
    'One Hundred Thirteen Thousand Five Hundred Ninety-Two Rupees and Fifty Paisa Only.',
  );
  assert.equal(numberToWords(0), 'Zero Rupees Only.');
  assert.equal(numberToWords(1), 'One Rupee Only.');
  assert.equal(numberToWords(19), 'Nineteen Rupees Only.');
  assert.equal(numberToWords(100), 'One Hundred Rupees Only.');
  assert.equal(numberToWords(1005), 'One Thousand Five Rupees Only.');
  assert.equal(numberToWords(2500000), 'Two Million Five Hundred Thousand Rupees Only.');
  assert.equal(
    numberToWords(125.25),
    'One Hundred Twenty-Five Rupees and Twenty-Five Paisa Only.',
  );
});

test('calculateLineAmount and calculateDiscountAmount compute exact totals', () => {
  const dis = calculateDiscountAmount(80, 411, 5);
  assert.equal(dis, 1644);
  const res = calculateLineAmount(80, 411, 0, dis);
  assert.equal(res.gross, 32880);
  assert.equal(res.discount, 1644);
  assert.equal(res.amount, 31236);

  // Discount cannot exceed gross amount
  const clamped = calculateLineAmount(2, 100, 0, 500);
  assert.equal(clamped.discount, 200);
  assert.equal(clamped.amount, 0);
});

test('calculateDocumentTotals matches exact 7-item PDF invoice Rs. 113,592.50', () => {
  const totals = calculateDocumentTotals([
    { quantity: 80, rate: 411, taxPercent: 0, discount: 0 },
    { quantity: 70, rate: 411, taxPercent: 0, discount: 0 },
    { quantity: 17.5, rate: 311, taxPercent: 0, discount: 0 },
    { quantity: 25, rate: 330, taxPercent: 0, discount: 0 },
    { quantity: 50, rate: 420, taxPercent: 0, discount: 0 },
    { quantity: 17.5, rate: 420, taxPercent: 0, discount: 0 },
    { quantity: 30, rate: 330, taxPercent: 0, discount: 0 },
  ]);
  assert.equal(totals.subTotal, 113592.5);
  assert.equal(totals.totalDiscount, 0);
  assert.equal(totals.total, 113592.5);
});

test('date formatting, fixed amount, and numeric auto-increment', () => {
  assert.equal(formatInvoiceDate('2026-12-19'), '19/12/2026');
  assert.equal(formatFixedAmount(113592.5), '113,592.50');
  assert.equal(formatFixedAmount(0), '0.00');
  assert.equal(calculateDueDate('2026-12-19', 0), '2026-12-19');
  assert.equal(getNextNumber('', ['10', '11', '12'], 11), '13');
  assert.equal(getNextNumber('PUR-', [], 2001), 'PUR-2001');
});

test('containsUrdu, formatCurrency, and getStockStatus', () => {
  assert.equal(containsUrdu('پائپ'), true);
  assert.equal(containsUrdu('HM CONDIUT 4"'), false);
  assert.equal(formatCurrency(113592.5), 'Rs. 113,592.50');
  assert.equal(getStockStatus({ stockQty: 0, lowStockThreshold: 10 }), 'out');
  assert.equal(getStockStatus({ stockQty: 10, lowStockThreshold: 10 }), 'low');
  assert.equal(getStockStatus({ stockQty: 11, lowStockThreshold: 10 }), 'ok');
});

test('seed data includes exact Inv No. 11 for Raees Treaders totaling 113,592.50', () => {
  const seed = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const inv = seed.invoices.find((i) => i.invoiceNo === '11');
  assert.ok(inv);
  assert.equal(inv.customerName, 'Raees Treaders');
  assert.equal(inv.customerAccountNo, '1006');
  assert.equal(inv.items.length, 7);
  assert.equal(inv.total, 113592.5);
  assert.equal(
    inv.totalInWords,
    'One Hundred Thirteen Thousand Five Hundred Ninety-Two Rupees and Fifty Paisa Only.',
  );
  assert.equal(seed.company.preparedByName, 'MIAN ANAS SHAHBAZ MUNAWAR');
});

test('A4 invoice PDF HTML matches reference layout for 8-item (Inv #5950) and 25-item invoices', () => {
  const seed = createSeedState(new Date('2026-12-29T10:00:00Z'));
  const cleanCompany = {
    ...seed.company,
    preparedByName: 'FAIZAN GILLANI',
    approvedByName: 'MIAN ANAS SHAHBAZ MUNAWAR',
    preparedByLabel: 'PREPARED BY',
    approvedByLabel: 'APPROVED BY (CEO)',
  };

  const eightItems = [
    { name: 'ELBOW REDUCER 50x32 (32)', urdu: 'ایلبو', qty: 75, rate: 36.9 },
    { name: 'DOUBLE ELBOW 25x½" (25)', urdu: 'ایلبو ڈبل ایلبو', qty: 100, rate: 21.78 },
    { name: 'SOCKET 40mm (32)', urdu: 'ساکٹ', qty: 50, rate: 27.06 },
    { name: 'SOCKET 40mm (25)', urdu: 'ساکٹ', qty: 50, rate: 17.82 },
    { name: 'SOCKET 40mm (40)', urdu: 'ساکٹ', qty: 12, rate: 60 },
    { name: 'PVC Elbow 1" × 1/2" (25x1/2)', urdu: 'ایلبو', qty: 50, rate: 116.82 },
    { name: 'TEE 25mm (32)', urdu: 'ٹی', qty: 25, rate: 40.92 },
    { name: 'TEE REDUCER 25x32 (25)', urdu: 'براس ٹی', qty: 25, rate: 63.36 },
  ].map((row, idx) => ({
    id: `li_${idx + 1}`,
    productId: `p_${idx + 1}`,
    productName: row.name,
    urduName: row.urdu,
    unit: 'Pcs',
    quantity: row.qty,
    rate: row.rate,
    taxPercent: 0,
    discountPercent: 0,
    discount: 0,
    amount: Math.round(row.qty * row.rate * 100) / 100,
  }));

  const inv8Total = eightItems.reduce((sum, i) => sum + i.amount, 0);
  assert.equal(inv8Total, 16357.5);

  const html8 = buildStandaloneInvoiceSheetHtml(
    {
      id: 'inv_5950',
      invoiceNo: '5950',
      customerId: 'cust_002',
      customerAccountNo: '002',
      customerName: 'Sher-e-Rabani Sanitary Store',
      customerPhone: '',
      customerAddress: '',
      date: '2026-12-29',
      termsDays: 0,
      dueDate: '2026-12-29',
      items: eightItems,
      subTotal: inv8Total,
      totalDiscount: 0,
      totalTax: 0,
      total: inv8Total,
      totalInWords: 'stale legacy text should be ignored',
      notes: '',
      createdAt: '2026-12-29T10:00:00.000Z',
    },
    cleanCompany,
  );

  // Column widths, header/total theme, metadata badge, 2-decimal rates, 0% discount, words, signatures
  for (const w of ['5.5%', '47.5%', '10.5%', '9.5%', '6.5%', '8.5%', '12%']) {
    assert.ok(html8.includes(`width:${w};`), `Missing column width ${w}`);
  }
  assert.ok(html8.includes('Account No: 002'));
  assert.ok(html8.includes('max-height:46mm'));
  assert.ok(html8.includes('background:#1e293b'));
  assert.ok(html8.includes('overflow:visible'));
  assert.ok(html8.includes('>36.90<'));
  assert.ok(html8.includes('>60.00<'));
  assert.ok(html8.includes('>0%<'));
  assert.ok(html8.includes('16,357.50'));
  assert.ok(
    html8.includes('Sixteen Thousand Three Hundred Fifty-Seven Rupees and Fifty Paisa Only.'),
  );
  assert.ok(html8.includes('FAIZAN GILLANI'));
  assert.ok(html8.includes('APPROVED BY (CEO)'));
  assert.ok(!html8.includes('A4 Compact Layout'));
  assert.equal((html8.match(/<tr style="[^"]*break-inside:avoid/g) ?? []).length, 8);

  // 25-item single-page check
  const items25 = Array.from({ length: 25 }, (_, idx) => ({
    ...eightItems[idx % eightItems.length],
    id: `li25_${idx + 1}`,
  }));
  const total25 = Math.round(items25.reduce((sum, i) => sum + i.amount, 0) * 100) / 100;
  const html25 = buildStandaloneInvoiceSheetHtml(
    {
      id: 'inv_25',
      invoiceNo: '5951',
      customerId: 'cust_002',
      customerAccountNo: '002',
      customerName: 'Sher-e-Rabani Sanitary Store',
      customerPhone: '',
      customerAddress: '',
      date: '2026-12-29',
      termsDays: 0,
      dueDate: '2026-12-29',
      items: items25,
      subTotal: total25,
      totalDiscount: 0,
      totalTax: 0,
      total: total25,
      totalInWords: numberToWords(total25),
      notes: '',
      createdAt: '2026-12-29T10:00:00.000Z',
    },
    cleanCompany,
  );
  assert.equal((html25.match(/<tr style="[^"]*break-inside:avoid/g) ?? []).length, 25);
  assert.ok(html25.includes('white-space:nowrap;overflow:hidden') || html25.includes('overflow:hidden;text-overflow:ellipsis;white-space:nowrap'));
  assert.ok(!html25.includes('A4 Compact Layout'));
});

test('creating and deleting invoice deducts and restores stock accurately', () => {
  const initial = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const product = initial.products.find((p) => p.id === 'prod_hm_conduit_4')!;
  const beforeQty = product.stockQty;

  const { state: afterCreate, invoice } = createInvoice(initial, {
    customerId: 'party_raees',
    date: '2026-12-22',
    termsDays: 0,
    items: [
      {
        productId: product.id,
        productName: product.name,
        urduName: product.urduName,
        unit: product.unit,
        quantity: 10,
        rate: product.rate,
        taxPercent: 0,
        discountPercent: 0,
        discount: 0,
      },
    ],
    notes: '',
  });

  assert.equal(invoice.invoiceNo, '13');
  assert.equal(invoice.customerAccountNo, '1006');
  assert.equal(invoice.total, 4110);
  const afterQty = afterCreate.products.find((p) => p.id === product.id)!.stockQty;
  assert.equal(afterQty, beforeQty - 10);

  const afterDelete = deleteInvoice(afterCreate, invoice.id);
  const restoredQty = afterDelete.products.find((p) => p.id === product.id)!.stockQty;
  assert.equal(restoredQty, beforeQty);
});

test('creating and deleting purchase adds and reverses stock accurately', () => {
  const initial = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const product = initial.products.find((p) => p.id === 'prod_hm_conduit_4')!;
  const beforeQty = product.stockQty;

  const { state: afterPurchase, purchase } = createPurchase(initial, {
    supplierId: 'party_shahbaz',
    supplierRefNo: 'ASI-9999',
    date: '2026-12-22',
    items: [
      {
        productId: product.id,
        productName: product.name,
        urduName: product.urduName,
        unit: product.unit,
        quantity: 25,
        rate: 350,
        taxPercent: 0,
        discount: 0,
      },
    ],
    notes: '',
  });

  assert.equal(purchase.billNo, 'PUR-2003');
  assert.equal(afterPurchase.products.find((p) => p.id === product.id)!.stockQty, beforeQty + 25);

  const afterDelete = deletePurchase(afterPurchase, purchase.id);
  assert.equal(afterDelete.products.find((p) => p.id === product.id)!.stockQty, beforeQty);
});

test('recording payment updates running balance and matches ledger', () => {
  const initial = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const raees = initial.parties.find((p) => p.id === 'party_raees')!;
  const beforeBalance = computePartyBalance(raees, initial.invoices, initial.purchases, initial.payments);
  // Opening 18500 + Inv 11 113592.50 - PAY-3002 50000 = 82092.50
  assert.equal(beforeBalance, 82092.5);

  const { state: afterPay } = recordPayment(initial, {
    partyId: raees.id,
    date: '2026-12-22',
    amount: 10000,
    mode: 'Cash',
    reference: 'Slip-99',
    notes: '',
  });

  const afterBalance = computePartyBalance(raees, afterPay.invoices, afterPay.purchases, afterPay.payments);
  assert.equal(afterBalance, 72092.5);

  const ledger = buildPartyLedger(raees, afterPay.invoices, afterPay.purchases, afterPay.payments);
  assert.equal(ledger[ledger.length - 1].runningBalance, afterBalance);
});

test('saveProduct and dashboard metrics stay consistent', () => {
  const initial = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const { state } = saveProduct(initial, {
    sku: 'TEST-1',
    name: 'Test Pipe',
    urduName: 'ٹیسٹ پائپ',
    category: 'Pipes',
    unit: 'Length',
    stockQty: 5,
    rate: 1000,
    lowStockThreshold: 10,
  });

  const metrics = computeDashboardMetrics(state, '2026-12-22');
  assert.equal(metrics.totalProducts, initial.products.length + 1);
  assert.ok(metrics.lowStockProducts.some((p) => p.sku === 'TEST-1'));
  assert.ok(metrics.todaysSales > 0);
  assert.ok(metrics.pendingReceivables > 0);
});

test('sanitizeProductName strips stray quotes while preserving inch measurements', () => {
  assert.equal(sanitizeProductName('"SONEX FIT P/lug Elbow +'), 'SONEX FIT P/lug Elbow +');
  assert.equal(sanitizeProductName('  "HM Conduit 4"  '), 'HM Conduit 4"');
  assert.equal(sanitizeProductName('PVC Elbow 1/2"'), 'PVC Elbow 1/2"');
  assert.equal(sanitizeProductName('"Brass Tee"'), 'Brass Tee');
  assert.equal(sanitizeProductName('“Pipe Socket”'), 'Pipe Socket');
});

test('walk-in invoices save cleanly without polluting Accounts Ledger, and saveAsNewCustomer creates profile', () => {
  const initial = createSeedState(new Date('2026-12-29T10:00:00Z'));
  const prod = initial.products[0];
  const partiesBefore = initial.parties.length;

  const metricsBefore = computeDashboardMetrics(initial, '2026-12-29');
  const { state: afterWalkIn, invoice: walkInInv, payment: walkInPay, createdParty: walkInCreatedParty } = createInvoice(initial, {
    customerName: 'Cash Buyer Gujranwala',
    customerAccountNo: 'Walk-in',
    date: '2026-12-29',
    termsDays: 0,
    notes: '',
    cashReceivedNow: prod.rate * 2,
    paymentMode: 'Cash',
    items: [
      {
        productId: prod.id,
        productName: prod.name,
        urduName: prod.urduName,
        unit: prod.unit,
        quantity: 2,
        rate: prod.rate,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });

  assert.equal(walkInInv.customerId, WALK_IN_CUSTOMER_ID);
  assert.equal(walkInCreatedParty, null);
  assert.equal(walkInInv.customerName, 'Cash Buyer Gujranwala');
  assert.equal(walkInInv.customerAccountNo, 'Walk-in');
  assert.equal(afterWalkIn.parties.length, partiesBefore);
  assert.ok(walkInPay && walkInPay.partyId === WALK_IN_CUSTOMER_ID);
  const metrics = computeDashboardMetrics(afterWalkIn, '2026-12-29');
  assert.equal(metrics.todaysSales, metricsBefore.todaysSales + walkInInv.total);

  // Inline update on walk-in invoice works cleanly
  const { state: afterInlineEdit, invoice: editedInv } = updateInvoice(afterWalkIn, walkInInv.id, {
    customerId: WALK_IN_CUSTOMER_ID,
    customerName: 'Cash Buyer Updated',
    customerAccountNo: 'W-01',
    date: '2026-12-29',
    termsDays: 0,
    notes: 'Updated inline',
    items: [
      {
        ...walkInInv.items[0],
        quantity: 3,
      },
    ],
  });
  assert.equal(editedInv.customerName, 'Cash Buyer Updated');
  assert.equal(editedInv.customerAccountNo, 'W-01');
  assert.equal(editedInv.total, prod.rate * 3);

  // saveAsNewCustomer creates a party profile and links invoice
  const { state: afterSaveParty, invoice: linkedInv, createdParty: newCustParty } = createInvoice(afterInlineEdit, {
    customerName: 'New Saved Shop',
    date: '2026-12-29',
    termsDays: 7,
    saveAsNewCustomer: true,
    notes: '',
    items: [
      {
        productId: prod.id,
        productName: prod.name,
        urduName: prod.urduName,
        unit: prod.unit,
        quantity: 1,
        rate: prod.rate,
        taxPercent: 0,
        discount: 0,
      },
    ],
  });
  assert.equal(afterSaveParty.parties.length, partiesBefore + 1);
  assert.ok(newCustParty);
  assert.equal(newCustParty.id, linkedInv.customerId);
  assert.notEqual(linkedInv.customerId, WALK_IN_CUSTOMER_ID);
});

test('computeMinimalFirestoreUpdateFields keeps approval and cheque diffs strictly within Firestore rules', () => {
  // Approval-only diff on immutable purchase bill
  const prevPur = {
    billNo: 'PUR-1',
    total: 5000,
    approvalStatus: 'pending',
  };
  const nextPur = {
    billNo: 'PUR-1',
    total: 5000,
    approvalStatus: 'approved',
    approvedBy: 'admin_1',
    approvedByName: 'Mian Anas',
    approvedAt: '2026-12-30T00:00:00.000Z',
    rejectionReason: '',
  };
  assert.deepEqual(computeMinimalFirestoreUpdateFields('purchases', prevPur, nextPur, true), {
    approvalStatus: 'approved',
    approvedBy: 'admin_1',
    approvedByName: 'Mian Anas',
    approvedAt: '2026-12-30T00:00:00.000Z',
    rejectionReason: '',
  });

  // Cheque Pending -> Cleared diff
  const prevChq = { chequeNo: '123', status: 'Pending', clearedPaymentId: '', bounceReason: '' };
  const clearedChq = { chequeNo: '123', status: 'Cleared', clearedPaymentId: 'pay_99', bounceReason: '' };
  assert.deepEqual(computeMinimalFirestoreUpdateFields('cheques', prevChq, clearedChq, true), {
    status: 'Cleared',
    clearedPaymentId: 'pay_99',
  });

  // Cheque Pending -> Bounced diff
  const bouncedChq = { chequeNo: '123', status: 'Bounced', clearedPaymentId: '', bounceReason: 'Insufficient funds' };
  assert.deepEqual(computeMinimalFirestoreUpdateFields('cheques', prevChq, bouncedChq, true), {
    status: 'Bounced',
    bounceReason: 'Insufficient funds',
  });

  // Staff cannot edit saved invoices; product update restricted to stockQty + updatedDate
  assert.equal(computeMinimalFirestoreUpdateFields('invoices', { total: 1 }, { total: 2 }, false), null);
  assert.deepEqual(
    computeMinimalFirestoreUpdateFields('products', { stockQty: 5, rate: 10 }, { stockQty: 4, rate: 99, updatedDate: '2026-12-30' }, false),
    { stockQty: 4, updatedDate: '2026-12-30' },
  );
});

test('quickUpdateProductRate and invoiceTypography apply custom font size and family', () => {
  const initial = createSeedState(new Date('2026-12-29T10:00:00Z'));
  const target = initial.products[0];
  const { state: updatedState, product: updatedProd } = quickUpdateProductRate(initial, target.id, 475);
  assert.ok(updatedProd);
  assert.equal(updatedProd.rate, 475);
  assert.equal(updatedState.products.find((p) => p.id === target.id)?.rate, 475);

  assert.equal(clampInvoiceFontSize(6), 8);
  assert.equal(clampInvoiceFontSize(18), 13);
  assert.equal(clampInvoiceFontSize(10.5), 10.5);
  assert.ok(resolveInvoiceFontStack('arial').includes('Arial'));
  assert.ok(resolveInvoiceFontStack('classic').includes('Times New Roman'));

  const html = buildStandaloneInvoiceSheetHtml(
    initial.invoices[0],
    initial.company,
    { fontSizePx: 11, fontFamily: 'classic' },
  );
  assert.ok(html.includes('font-size:11px'));
  assert.ok(html.includes('Times New Roman'));
});
