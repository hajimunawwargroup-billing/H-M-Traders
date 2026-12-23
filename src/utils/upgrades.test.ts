import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from '../store/seedData';
import {
  applyBulkPriceUpdate,
  createSalesReturn,
  deleteSalesReturn,
  recordExpense,
  saveProduct,
  updateInvoice,
} from '../store/stateActions';
import {
  computeAdjustedRate,
  getCustomerLastRates,
  previewBulkPriceUpdate,
} from './pricing';
import { buildDailyCashBook, buildProfitFinancialReport } from './reports';
import {
  buildProductsCsv,
  parseAndValidateBackup,
  serializeBackup,
} from './exportBackup';
import { buildPartyLedger, computePartyBalance } from './calculations';

describe('Bulk pricing & customer rate memory', () => {
  it('computes percentage and fixed adjustments with nearest Rs. 1 and Rs. 5 rounding', () => {
    assert.equal(computeAdjustedRate(411, 'percent_inc', 5, 'nearest_1'), 432);
    assert.equal(computeAdjustedRate(411, 'percent_inc', 5, 'nearest_5'), 430);
    assert.equal(computeAdjustedRate(411, 'fixed_inc', 19, 'none'), 430);
    assert.equal(computeAdjustedRate(100, 'fixed_dec', 150, 'none'), 0);
  });

  it('previews and applies bulk price update only to matching category', () => {
    const seed = createSeedState();
    const conduitBefore = seed.products.filter((p) => p.category === 'Conduit');
    const pipesBefore = seed.products.filter((p) => p.category === 'Pipes');

    const preview = previewBulkPriceUpdate(seed.products, 'Conduit', 'percent_inc', 10, 'nearest_1');
    assert.equal(preview.length, conduitBefore.length);

    const { state: next, updatedCount } = applyBulkPriceUpdate(
      seed,
      'Conduit',
      'percent_inc',
      10,
      'nearest_1',
    );
    assert.equal(updatedCount, conduitBefore.length);

    // Conduit updated
    for (const orig of conduitBefore) {
      const updated = next.products.find((p) => p.id === orig.id)!;
      assert.equal(updated.rate, Math.round(orig.rate * 1.1));
    }
    // Pipes untouched
    for (const orig of pipesBefore) {
      const untouched = next.products.find((p) => p.id === orig.id)!;
      assert.equal(untouched.rate, orig.rate);
    }
  });

  it('previews and applies bulk price update by Brand only and by Brand + Category together', () => {
    let state = createSeedState();
    // Add two PIPELAR products in different categories + another brand in PPR-C Fittings
    state = saveProduct(state, {
      code: 'PPL-F1',
      sku: 'PPL-F1',
      name: 'PIPELAR Elbow 25mm',
      urduName: '',
      brand: 'PIPELAR',
      packing: '50 Pcs/Bag',
      category: 'PPR-C Fittings',
      unit: 'Pcs',
      stockQty: 100,
      costPrice: 70,
      rate: 100,
      lowStockThreshold: 20,
    }).state;
    state = saveProduct(state, {
      code: 'PPL-P1',
      sku: 'PPL-P1',
      name: 'PIPELAR Pipe 25mm',
      urduName: '',
      brand: 'PIPELAR',
      packing: '20 Lengths/Bundle',
      category: 'Pipes',
      unit: 'Length',
      stockQty: 50,
      costPrice: 200,
      rate: 300,
      lowStockThreshold: 10,
    }).state;
    state = saveProduct(state, {
      code: 'IFN-F1',
      sku: 'IFN-F1',
      name: 'IFAN Elbow 25mm',
      urduName: '',
      brand: 'IFAN',
      packing: '50 Pcs/Bag',
      category: 'PPR-C Fittings',
      unit: 'Pcs',
      stockQty: 80,
      costPrice: 80,
      rate: 120,
      lowStockThreshold: 20,
    }).state;

    // 1. Brand + Category together: only "PIPELAR + PPR-C Fittings"
    const comboPreview = previewBulkPriceUpdate(
      state.products,
      'PPR-C Fittings',
      'percent_inc',
      10,
      'nearest_1',
      'PIPELAR',
    );
    assert.equal(comboPreview.length, 1);
    assert.equal(comboPreview[0].product.code, 'PPL-F1');
    assert.equal(comboPreview[0].newRate, 110);

    const afterCombo = applyBulkPriceUpdate(
      state,
      'PPR-C Fittings',
      'percent_inc',
      10,
      'nearest_1',
      'PIPELAR',
    );
    assert.equal(afterCombo.updatedCount, 1);
    assert.equal(afterCombo.state.products.find((p) => p.code === 'PPL-F1')!.rate, 110);
    // PIPELAR Pipe and IFAN Fitting remain untouched
    assert.equal(afterCombo.state.products.find((p) => p.code === 'PPL-P1')!.rate, 300);
    assert.equal(afterCombo.state.products.find((p) => p.code === 'IFN-F1')!.rate, 120);

    // 2. Brand only (All categories): updates all PIPELAR items across categories
    const pipelarBefore = afterCombo.state.products.filter(
      (p) => (p.brand ?? '').toLowerCase() === 'pipelar',
    );
    const afterBrandOnly = applyBulkPriceUpdate(
      afterCombo.state,
      'All',
      'fixed_inc',
      25,
      'none',
      'PIPELAR',
    );
    assert.equal(afterBrandOnly.updatedCount, pipelarBefore.length);
    assert.equal(afterBrandOnly.state.products.find((p) => p.code === 'PPL-F1')!.rate, 135);
    assert.equal(afterBrandOnly.state.products.find((p) => p.code === 'PPL-P1')!.rate, 325);
    assert.equal(afterBrandOnly.state.products.find((p) => p.code === 'IFN-F1')!.rate, 120);
  });

  it('remembers the most recent selling rate per customer and product', () => {
    const seed = createSeedState();
    const inv11 = seed.invoices.find((i) => i.invoiceNo === '11')!;
    const firstItem = inv11.items[0];
    const rates = getCustomerLastRates(inv11.customerId, seed.invoices);
    const remembered = rates[firstItem.productId];
    assert.ok(remembered);
    assert.equal(remembered.rate, firstItem.rate);
    assert.equal(remembered.invoiceNo, '11');

    // Different customer without that product does not inherit Raees Treaders rate
    const otherCustomer = seed.parties.find(
      (p) => p.type === 'customer' && p.id !== inv11.customerId,
    );
    if (otherCustomer) {
      const otherRates = getCustomerLastRates(otherCustomer.id, seed.invoices);
      assert.notEqual(otherRates[firstItem.productId]?.invoiceNo, '11');
    }
  });
});

describe('Invoice editing & Sales Returns stock/ledger reconciliation', () => {
  it('reconciles stock delta cleanly when editing an existing invoice without double-deducting', () => {
    const seed = createSeedState();
    const inv11 = seed.invoices.find((i) => i.invoiceNo === '11')!;
    const firstItem = inv11.items[0];
    const prodBefore = seed.products.find((p) => p.id === firstItem.productId)!;
    const editedItems = inv11.items.map((item) =>
      item.productId === firstItem.productId
        ? { ...item, quantity: item.quantity + 10 }
        : item,
    );

    const { state: next, invoice: updated } = updateInvoice(seed, inv11.id, {
      customerId: inv11.customerId,
      invoiceNo: inv11.invoiceNo,
      date: inv11.date,
      termsDays: inv11.termsDays,
      notes: inv11.notes,
      items: editedItems,
    });

    const prodAfter = next.products.find((p) => p.id === firstItem.productId)!;
    assert.equal(prodAfter.stockQty, prodBefore.stockQty - 10);
    assert.equal(updated.total, inv11.total + 10 * firstItem.rate);
  });

  it('restores stock and credits customer ledger on sales return, and reverses on delete', () => {
    const seed = createSeedState();
    const inv11 = seed.invoices.find((i) => i.invoiceNo === '11')!;
    const firstItem = inv11.items[0];
    const raees = seed.parties.find((p) => p.id === inv11.customerId)!;
    const stockBefore = seed.products.find((p) => p.id === firstItem.productId)!.stockQty;
    const balanceBefore = computePartyBalance(
      raees,
      seed.invoices,
      seed.purchases,
      seed.payments,
      seed.salesReturns,
    );

    const { state: afterReturn, salesReturn } = createSalesReturn(seed, {
      invoiceId: inv11.id,
      date: '2026-12-20',
      reason: 'Damaged pipes returned',
      items: [
        {
          productId: firstItem.productId,
          productName: firstItem.productName,
          urduName: firstItem.urduName,
          unit: firstItem.unit,
          quantity: 5,
          rate: firstItem.rate,
          taxPercent: 0,
          discountPercent: 0,
          discount: 0,
        },
      ],
    });

    const expectedCredit = 5 * firstItem.rate;
    assert.equal(salesReturn.total, expectedCredit);
    assert.equal(
      afterReturn.products.find((p) => p.id === firstItem.productId)!.stockQty,
      stockBefore + 5,
    );
    const balanceAfter = computePartyBalance(
      raees,
      afterReturn.invoices,
      afterReturn.purchases,
      afterReturn.payments,
      afterReturn.salesReturns,
    );
    assert.equal(balanceAfter, balanceBefore - expectedCredit);

    const ledger = buildPartyLedger(
      raees,
      afterReturn.invoices,
      afterReturn.purchases,
      afterReturn.payments,
      afterReturn.salesReturns,
    );
    assert.ok(ledger.some((e) => e.kind === 'return' && e.credit === expectedCredit));

    // Deleting the return reverses stock back
    const afterDelete = deleteSalesReturn(afterReturn, salesReturn.id);
    assert.equal(
      afterDelete.products.find((p) => p.id === firstItem.productId)!.stockQty,
      stockBefore,
    );
  });
});

describe('Daily Cash Book & Profit Reports', () => {
  it('calculates prior-day carry-forward opening cash and separates Cash from Bank Transfer', () => {
    const seed = createSeedState();
    const targetDate = '2026-12-21';
    const { state: withExp } = recordExpense(seed, {
      date: targetDate,
      category: 'Fuel / Transport',
      amount: 1200,
      mode: 'Cash',
      description: 'Rickshaw delivery',
    });

    const book = buildDailyCashBook(withExp, targetDate);
    // Opening cash carried forward + cash in - cash out == closing cash
    assert.equal(
      Math.round((book.openingCash + book.totalCashIn - book.totalCashOut) * 100) / 100,
      book.closingCash,
    );
    assert.ok(book.totalExpensesToday >= 1200);
    assert.ok(book.entries.some((e) => e.kind === 'expense' && e.cashOut === 1200));
  });

  it('computes Net Sales, COGS, Gross Profit, Net Profit, and Monthly rows', () => {
    const seed = createSeedState();
    const report = buildProfitFinancialReport(seed, '', '', '2026-12-22');
    assert.ok(report.netSales > 0);
    assert.ok(report.estimatedCogs > 0);
    assert.equal(
      Math.round((report.netSales - report.estimatedCogs) * 100) / 100,
      report.grossProfit,
    );
    assert.equal(
      Math.round((report.grossProfit - report.totalExpenses) * 100) / 100,
      report.netProfit,
    );
    assert.ok(report.monthlyRows.length >= 1);
    assert.ok(report.topProducts.length >= 1);
    assert.ok(report.brandSummary.length >= 1);

    // Verify Brand-wise Sales & Stock Value totals reconcile with inventory & sales
    const totalBrandItems = report.brandSummary.reduce((sum, r) => sum + r.productCount, 0);
    assert.equal(totalBrandItems, seed.products.length);
    const expectedStockValue = seed.products.reduce(
      (sum, p) => sum + Math.max(0, p.stockQty) * p.rate,
      0,
    );
    const actualBrandStockValue = report.brandSummary.reduce((sum, r) => sum + r.stockValue, 0);
    assert.equal(Math.round(actualBrandStockValue * 100) / 100, Math.round(expectedStockValue * 100) / 100);

    const hmRow = report.brandSummary.find((b) => b.brand === 'HM');
    assert.ok(hmRow);
    assert.ok(hmRow.productCount >= 1);
    assert.ok(hmRow.stockValue > 0);
    assert.ok(hmRow.netSales > 0);
  });
});

describe('Excel/CSV exports & JSON backup/restore', () => {
  it('prepends UTF-8 BOM to CSV and preserves Urdu characters cleanly', () => {
    const seed = createSeedState();
    const csv = buildProductsCsv(seed.products);
    assert.equal(csv.startsWith('\uFEFF'), true);
    assert.ok(csv.includes('پائپ'));
    assert.ok(csv.includes('Cost Price (Rs.)'));
  });

  it('round-trips a full JSON backup and rejects malformed input', () => {
    const seed = createSeedState();
    const json = serializeBackup(seed);
    const parsed = parseAndValidateBackup(json);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.state.products.length, seed.products.length);
      assert.equal(parsed.state.invoices.length, seed.invoices.length);
      assert.equal(parsed.state.expenses.length, seed.expenses.length);
    }

    const invalid = parseAndValidateBackup('{not valid json');
    assert.equal(invalid.ok, false);
  });
});
