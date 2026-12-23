import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import type { AppState, LineItem, Party, Product } from '../types/models';
import { createSeedState } from '../store/seedData';
import { bulkSetTrackQuantity, importProductsBatch, saveProduct } from '../store/stateActions';
import { computeDashboardMetrics, getStockStatus } from './calculations';
import { buildInventoryWorkbook } from './excelExport';
import { buildProductsCsv, parseAndValidateBackup } from './exportBackup';
import { buildSampleImportWorkbook, parseProductImportBuffer } from './productImport';
import {
  calculateShipmentWeight,
  clampDiscountPercent,
  formatWeightKg,
  isQuantityTracked,
  resolvePreferredSupplierIdForRestock,
  resolvePurchaseLineDefaults,
  resolveSaleLineDefaults,
  sanitizeKgPerPcs,
} from './wholesaleProduct';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod_test_1',
    code: 'HM-400',
    sku: 'HM-400',
    name: 'HM Conduit 4"',
    urduName: 'ایچ ایم کنڈیوٹ 4 انچ',
    brand: 'HM',
    packing: '10 Lengths/Bundle',
    category: 'Conduit',
    unit: 'Length',
    stockQty: 5,
    costPrice: 350,
    rate: 420,
    lowStockThreshold: 20,
    updatedAt: '2026-04-01',
    ...overrides,
  };
}

function makeSupplier(overrides: Partial<Party> = {}): Party {
  return {
    id: 'sup_shahbaz',
    accountNo: 'SUP-01',
    type: 'supplier',
    name: 'Asli Shahbaz Industry (Factory)',
    urduName: '',
    contactPerson: 'Mian Tariq',
    phone: '0300-1112233',
    email: '',
    address: 'Industrial Estate',
    city: 'Lahore',
    openingBalance: 0,
    creditLimit: 0,
    creditTermsDays: 0,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('trackQuantity defaults to true for legacy products and suppresses low/out-of-stock alerts when false', () => {
  const legacyZeroStock = makeProduct({ stockQty: 0, lowStockThreshold: 10 });
  assert.equal(isQuantityTracked(legacyZeroStock), true);
  assert.equal(getStockStatus(legacyZeroStock), 'out');

  const trackedLow = makeProduct({ stockQty: 5, lowStockThreshold: 20, trackQuantity: true });
  assert.equal(isQuantityTracked(trackedLow), true);
  assert.equal(getStockStatus(trackedLow), 'low');

  const untrackedZero = makeProduct({ stockQty: 0, lowStockThreshold: 20, trackQuantity: false });
  assert.equal(isQuantityTracked(untrackedZero), false);
  assert.equal(getStockStatus(untrackedZero), 'ok');

  const untrackedLow = makeProduct({ stockQty: 3, lowStockThreshold: 50, trackQuantity: false });
  assert.equal(getStockStatus(untrackedLow), 'ok');
});

test('computeDashboardMetrics excludes untracked products from lowStockCount and outOfStockCount', () => {
  const base = createSeedState();
  const state: AppState = {
    ...base,
    products: [
      makeProduct({ id: 'p1', stockQty: 0, lowStockThreshold: 10, trackQuantity: true }),
      makeProduct({ id: 'p2', stockQty: 4, lowStockThreshold: 10, trackQuantity: true }),
      makeProduct({ id: 'p3', stockQty: 0, lowStockThreshold: 10, trackQuantity: false }),
      makeProduct({ id: 'p4', stockQty: 2, lowStockThreshold: 25, trackQuantity: false }),
      makeProduct({ id: 'p5', stockQty: 50, lowStockThreshold: 10 }), // legacy omitted -> tracked & ok
    ],
  };

  const metrics = computeDashboardMetrics(state, '2026-04-01');
  assert.equal(metrics.outOfStockCount, 1);
  assert.equal(metrics.lowStockCount, 2); // p1 (out) + p2 (low) only; p3 & p4 excluded
});

test('bulkSetTrackQuantity toggles trackQuantity on selected products without touching others', () => {
  const base = createSeedState();
  const state: AppState = {
    ...base,
    products: [
      makeProduct({ id: 'p1', trackQuantity: true }),
      makeProduct({ id: 'p2', trackQuantity: true }),
      makeProduct({ id: 'p3', trackQuantity: false }),
    ],
  };

  const resOff = bulkSetTrackQuantity(state, ['p1', 'p2'], false);
  assert.equal(resOff.updatedCount, 2);
  assert.equal(resOff.state.products.find((p) => p.id === 'p1')?.trackQuantity, false);
  assert.equal(resOff.state.products.find((p) => p.id === 'p2')?.trackQuantity, false);
  assert.equal(resOff.state.products.find((p) => p.id === 'p3')?.trackQuantity, false);

  const resOn = bulkSetTrackQuantity(resOff.state, ['p2', 'p3'], true);
  assert.equal(resOn.updatedCount, 2);
  assert.equal(resOn.state.products.find((p) => p.id === 'p1')?.trackQuantity, false);
  assert.equal(resOn.state.products.find((p) => p.id === 'p2')?.trackQuantity, true);
  assert.equal(resOn.state.products.find((p) => p.id === 'p3')?.trackQuantity, true);
});

test('resolveSaleLineDefaults auto-fills defaultSaleDiscount and respects customer rate memory', () => {
  const prod = makeProduct({ rate: 500, defaultSaleDiscount: 7.5 });

  // No customer rate history -> auto-fill defaultSaleDiscount
  const catalogDefault = resolveSaleLineDefaults(prod, 10);
  assert.equal(catalogDefault.source, 'catalog');
  assert.equal(catalogDefault.rate, 500);
  assert.equal(catalogDefault.discountPercent, 7.5);
  assert.equal(catalogDefault.discount, 375);

  // Customer rate memory overrides catalog rate & avoids double-discounting
  const remembered = resolveSaleLineDefaults(prod, 10, {
    rate: 460,
    discountPercent: 2,
    invoiceNo: '1042',
    date: '2026-03-15',
  });
  assert.equal(remembered.source, 'customer_history');
  assert.equal(remembered.rate, 460);
  assert.equal(remembered.discountPercent, 2);
  assert.equal(remembered.discount, 92);

  // Customer rate memory with 0% discount defaults to 0% (no double discount)
  const rememberedNet = resolveSaleLineDefaults(prod, 4, {
    rate: 450,
    discountPercent: 0,
    invoiceNo: '1043',
    date: '2026-03-20',
  });
  assert.equal(rememberedNet.discountPercent, 0);
  assert.equal(rememberedNet.discount, 0);
});

test('resolvePurchaseLineDefaults auto-fills costPrice and defaultPurchaseDiscount', () => {
  const prod = makeProduct({ costPrice: 300, rate: 400, defaultPurchaseDiscount: 12 });
  const res = resolvePurchaseLineDefaults(prod, 20);
  assert.equal(res.rate, 300);
  assert.equal(res.discountPercent, 12);
  assert.equal(res.discount, 720);

  // Falls back to sale rate when costPrice is 0
  const zeroCost = makeProduct({ costPrice: 0, rate: 250, defaultPurchaseDiscount: 5 });
  const fallback = resolvePurchaseLineDefaults(zeroCost, 4);
  assert.equal(fallback.rate, 250);
  assert.equal(fallback.discountPercent, 5);
  assert.equal(fallback.discount, 50);

  assert.equal(clampDiscountPercent(-5), 0);
  assert.equal(clampDiscountPercent(145), 100);
  assert.equal(sanitizeKgPerPcs(-2), 0);
  assert.equal(sanitizeKgPerPcs(2.4567), 2.457);
});

test('calculateShipmentWeight computes total Gate Pass weight from snapshots and catalog fallback', () => {
  const products = [
    makeProduct({ id: 'p_pipe', kgPerPcs: 2.5 }),
    makeProduct({ id: 'p_pump', kgPerPcs: 11.25 }),
    makeProduct({ id: 'p_misc', kgPerPcs: 0 }),
  ];

  const items: LineItem[] = [
    {
      id: 'li1',
      productId: 'p_pipe',
      productName: 'Pipe 4"',
      urduName: '',
      unit: 'Length',
      quantity: 20,
      rate: 420,
      taxPercent: 0,
      discountPercent: 0,
      discount: 0,
      amount: 8400,
      kgPerPcs: 2.75, // snapshot overrides catalog 2.5
    },
    {
      id: 'li2',
      productId: 'p_pump',
      productName: 'Pump 1HP',
      urduName: '',
      unit: 'Pcs',
      quantity: 2,
      rate: 18500,
      taxPercent: 0,
      discountPercent: 0,
      discount: 0,
      amount: 37000,
      // omitted kgPerPcs -> falls back to catalog 11.25
    },
    {
      id: 'li3',
      productId: 'p_misc',
      productName: 'Tape',
      urduName: '',
      unit: 'Pcs',
      quantity: 50,
      rate: 40,
      taxPercent: 0,
      discountPercent: 0,
      discount: 0,
      amount: 2000,
    },
  ];

  const summary = calculateShipmentWeight(items, products);
  // 20 * 2.75 = 55.00 + 2 * 11.25 = 22.50 -> 77.50 kg
  assert.equal(summary.hasWeight, true);
  assert.equal(summary.totalWeightKg, 77.5);
  assert.equal(summary.weightedLineCount, 2);
  assert.equal(formatWeightKg(summary.totalWeightKg), '77.50 kg');
  assert.equal(formatWeightKg(1250.5), '1,250.50 kg');

  // When no line item has weight > 0, hasWeight is false (footer hidden)
  const unweighted = calculateShipmentWeight([items[2]], products);
  assert.equal(unweighted.hasWeight, false);
  assert.equal(unweighted.totalWeightKg, 0);
});

test('resolvePreferredSupplierIdForRestock returns first valid supplier ID', () => {
  const validIds = new Set(['sup_a', 'sup_b']);
  assert.equal(
    resolvePreferredSupplierIdForRestock(
      [{ preferredSupplierId: '' }, { preferredSupplierId: 'sup_deleted' }, { preferredSupplierId: 'sup_b' }],
      validIds,
    ),
    'sup_b',
  );
  assert.equal(
    resolvePreferredSupplierIdForRestock([{ preferredSupplierId: 'sup_deleted' }], validIds),
    null,
  );
});

test('sample import workbook, legacy CSV import, exports, and backup preserve wholesale fields', () => {
  const supplier = makeSupplier();
  const sampleWb = buildSampleImportWorkbook();
  const sampleBuf = XLSX.write(sampleWb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const preview = parseProductImportBuffer(sampleBuf, 'sample.xlsx', [], [supplier]);
  assert.equal(preview.ok, true);
  assert.equal(preview.rows.length, 3);

  const first = preview.rows[0];
  assert.equal(first.code, 'HMC-400');
  assert.equal(first.unit, 'Length');
  assert.equal(first.trackQuantity, true);
  assert.equal(first.defaultSaleDiscount, 5);
  assert.equal(first.defaultPurchaseDiscount, 10);
  assert.equal(first.kgPerPcs, 2.4);
  assert.equal(first.preferredSupplierId, supplier.id);

  const third = preview.rows[2];
  assert.equal(third.code, 'FIT-B20');
  assert.equal(third.trackQuantity, false);
  assert.equal(third.kgPerPcs, 0.35);

  // Batch import applies all 5 fields cleanly
  const seed = createSeedState();
  const batchRes = importProductsBatch(seed, preview.rows);
  const importedFirst = batchRes.state.products.find((p) => p.code === 'HMC-400');
  assert.ok(importedFirst);
  assert.equal(importedFirst.defaultSaleDiscount, 5);
  assert.equal(importedFirst.defaultPurchaseDiscount, 10);
  assert.equal(importedFirst.kgPerPcs, 2.4);
  assert.equal(importedFirst.preferredSupplierId, supplier.id);
  assert.equal(importedFirst.trackQuantity, true);

  // Legacy CSV omitting wholesale columns still imports cleanly
  const legacyCsv = new TextEncoder().encode(
    'Product Code,Product Name,Category,Sale Price,Stock Qty\nLEG-01,Legacy Valve,Valves,450,15\n',
  );
  const legacyPreview = parseProductImportBuffer(legacyCsv, 'legacy.csv', []);
  assert.equal(legacyPreview.ok, true);
  assert.equal(legacyPreview.rows[0].code, 'LEG-01');
  assert.equal(legacyPreview.rows[0].unit, 'Pcs');
  assert.equal(legacyPreview.rows[0].trackQuantity, undefined);

  // Staff Mode exports hide Cost Price & Default Purchase Discount %
  const saved = saveProduct(seed, {
    sku: 'TST-900',
    code: 'TST-900',
    name: 'Test Pipe 3"',
    urduName: '',
    category: 'Pipes',
    unit: 'Length',
    stockQty: 10,
    costPrice: 200,
    rate: 300,
    lowStockThreshold: 5,
    trackQuantity: false,
    defaultSaleDiscount: 4,
    defaultPurchaseDiscount: 9,
    preferredSupplierId: supplier.id,
    kgPerPcs: 1.8,
  });

  const staffCsv = buildProductsCsv(saved.state.products, [supplier], false);
  assert.equal(staffCsv.includes('Default Purchase Discount'), false);
  assert.equal(staffCsv.includes('Default Sale Discount %'), true);
  assert.equal(staffCsv.includes('KGs Per Pcs'), true);
  assert.equal(staffCsv.includes(supplier.name), true);

  const ownerWb = buildInventoryWorkbook(saved.state.products, true, [supplier]);
  const ownerRows = XLSX.utils.sheet_to_json<unknown[]>(ownerWb.Sheets.Inventory, { header: 1 });
  const headerRow = ownerRows.find((r) => Array.isArray(r) && r.includes('Product Code')) as string[];
  assert.ok(headerRow.includes('Track Quantity'));
  assert.ok(headerRow.includes('Default Sale Discount %'));
  assert.ok(headerRow.includes('Default Purchase Discount %'));
  assert.ok(headerRow.includes('KGs Per Pcs'));
  assert.ok(headerRow.includes('Preferred Supplier'));

  // Backup validation normalizes wholesale fields backward-compatibly
  const backupRes = parseAndValidateBackup(JSON.stringify(saved.state));
  assert.equal(backupRes.ok, true);
  if (backupRes.ok) {
    const restored = backupRes.state.products.find((p) => p.code === 'TST-900');
    assert.ok(restored);
    assert.equal(restored.trackQuantity, false);
    assert.equal(restored.defaultSaleDiscount, 4);
    assert.equal(restored.defaultPurchaseDiscount, 9);
    assert.equal(restored.kgPerPcs, 1.8);
    assert.equal(restored.preferredSupplierId, supplier.id);
  }
});
