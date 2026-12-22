import test from 'node:test';
import assert from 'node:assert/strict';
import { numberToWords } from './numberToWords';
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
  recordPayment,
  saveProduct,
} from '../store/stateActions';

test('numberToWords matches exact H.M TRADERS PDF format and edge cases', () => {
  assert.equal(
    numberToWords(113592.5),
    'One Hundred Thirteen Thousand Five Hundred Ninety-two Point Five Only.',
  );
  assert.equal(numberToWords(0), 'Zero Only.');
  assert.equal(numberToWords(19), 'Nineteen Only.');
  assert.equal(numberToWords(100), 'One Hundred Only.');
  assert.equal(numberToWords(1005), 'One Thousand Five Only.');
  assert.equal(numberToWords(2500000), 'Two Million Five Hundred Thousand Only.');
  assert.equal(numberToWords(125.25), 'One Hundred Twenty-five Point Two Five Only.');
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
    'One Hundred Thirteen Thousand Five Hundred Ninety-two Point Five Only.',
  );
  assert.equal(seed.company.preparedByName, 'MIAN ANAS SHAHBAZ MUNAWAR');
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
