import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { createSeedState } from '../store/seedData';
import {
  clearAllProducts,
  deleteProductsBatch,
  importProductsBatch,
} from '../store/stateActions';
import { buildInventoryWorkbook } from './excelExport';
import {
  buildSampleImportWorkbook,
  parseProductImportBuffer,
} from './productImport';

function workbookToBytes(wb: XLSX.WorkBook): Uint8Array {
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(buf);
}

describe('Product Excel / CSV Import Engine', () => {
  it('parses .xlsx with requested columns, Urdu text, and matches existing Product Code case-insensitively', () => {
    const state = createSeedState();
    const existingHmc = state.products.find((p) => p.code === 'HMC-400');
    assert.ok(existingHmc);

    const rows = [
      [
        'Product Code',
        'Product Name',
        'Category',
        'Sale Price',
        'Cost Price',
        'Stock Qty',
        'Low Stock Threshold',
      ],
      ['hmc-400', 'HM CONDIUT 4" (Updated)', 'Conduit', 435, 370, 225, 45],
      ['ASI-P101', 'شہباز سبمرسیبل پمپ 1HP', 'Pumps', '18,500', 'Rs. 15,200', 14, 5],
      ['NEW-202', 'PVC Socket 4"', 'Fittings', 180, 140, 90, 20],
    ];

    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Catalog');

    const preview = parseProductImportBuffer(workbookToBytes(wb), 'catalog.xlsx', state.products);
    assert.equal(preview.ok, true);
    assert.equal(preview.rows.length, 3);
    assert.equal(preview.newCount, 2);
    assert.equal(preview.updatedCount, 1);
    assert.equal(preview.summaryText, '3 items ready to import: 2 new, 1 updated');

    const updatedRow = preview.rows.find((r) => r.code.toLowerCase() === 'hmc-400');
    assert.ok(updatedRow);
    assert.equal(updatedRow.action, 'update');
    assert.equal(updatedRow.existingProductId, existingHmc.id);

    const urduRow = preview.rows.find((r) => r.code === 'ASI-P101');
    assert.ok(urduRow);
    assert.equal(urduRow.name, 'شہباز سبمرسیبل پمپ 1HP');
    assert.equal(urduRow.rate, 18500);
    assert.equal(urduRow.costPrice, 15200);
    assert.equal(urduRow.category, 'Pumps');

    const { state: next, addedCount, updatedCount } = importProductsBatch(state, preview.rows);
    assert.equal(addedCount, 2);
    assert.equal(updatedCount, 1);
    assert.equal(next.products.length, state.products.length + 2);

    // Existing product ID preserved and values updated cleanly without duplicate
    const hmcMatches = next.products.filter((p) => p.code.toLowerCase() === 'hmc-400');
    assert.equal(hmcMatches.length, 1);
    assert.equal(hmcMatches[0].id, existingHmc.id);
    assert.equal(hmcMatches[0].rate, 435);
    assert.equal(hmcMatches[0].costPrice, 370);
    assert.equal(hmcMatches[0].stockQty, 225);
    assert.equal(hmcMatches[0].lowStockThreshold, 45);
  });

  it('parses UTF-8 CSV with BOM and preserves Urdu product names cleanly', () => {
    const state = createSeedState();
    const csv =
      '\uFEFFProduct Code,Product Name,Urdu Name,Category,Sale Price,Cost Price,Stock Qty,Low Stock Threshold\r\n' +
      'CSV-101,"Shahbaz Monoblock 1HP","شہباز مونو بلاک پمپ",Pumps,24500,20500,8,3\r\n' +
      'SHN-400,"SHAN 4"" Pipe","شان پائپ 4 انچ",Pipes,425,360,160,35\r\n';
    const bytes = new TextEncoder().encode(csv);

    const preview = parseProductImportBuffer(bytes, 'hm-products.csv', state.products);
    assert.equal(preview.ok, true);
    assert.equal(preview.newCount, 1);
    assert.equal(preview.updatedCount, 1);
    assert.equal(preview.summaryText, '2 items ready to import: 1 new, 1 updated');

    const pump = preview.rows.find((r) => r.code === 'CSV-101');
    assert.ok(pump);
    assert.equal(pump.urduName, 'شہباز مونو بلاک پمپ');
    assert.equal(pump.rate, 24500);
  });

  it('imports a full 339-item catalog (12 updated + 327 new) without duplicates and is idempotent on re-import', () => {
    const state = createSeedState();
    const sheetRows: (string | number)[][] = [
      [
        'Product Code',
        'Product Name',
        'Category',
        'Sale Price',
        'Cost Price',
        'Stock Qty',
        'Low Stock Threshold',
      ],
    ];

    // All 12 existing products
    state.products.forEach((p, idx) => {
      sheetRows.push([p.code, p.name, p.category, p.rate + 10, p.costPrice + 5, p.stockQty + idx, p.lowStockThreshold]);
    });

    // 327 brand-new products = 339 total rows
    for (let i = 1; i <= 327; i += 1) {
      sheetRows.push([
        `CAT-${String(i).padStart(4, '0')}`,
        `Shahbaz Item #${i}`,
        i % 2 === 0 ? 'Pumps' : 'Sanitary Fittings',
        500 + i * 5,
        400 + i * 4,
        25,
        5,
      ]);
    }

    const ws = XLSX.utils.aoa_to_sheet(sheetRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'MasterList');
    const bytes = workbookToBytes(wb);

    const preview1 = parseProductImportBuffer(bytes, '339-items.xlsx', state.products);
    assert.equal(preview1.ok, true);
    assert.equal(preview1.rows.length, 339);
    assert.equal(preview1.newCount, 327);
    assert.equal(preview1.updatedCount, 12);
    assert.equal(preview1.summaryText, '339 items ready to import: 327 new, 12 updated');

    const firstPass = importProductsBatch(state, preview1.rows);
    assert.equal(firstPass.addedCount, 327);
    assert.equal(firstPass.updatedCount, 12);
    assert.equal(firstPass.state.products.length, 339);

    // Re-importing the exact same 339-row file updates all 339 and adds 0 duplicates
    const preview2 = parseProductImportBuffer(bytes, '339-items.xlsx', firstPass.state.products);
    assert.equal(preview2.ok, true);
    assert.equal(preview2.newCount, 0);
    assert.equal(preview2.updatedCount, 339);
    assert.equal(preview2.summaryText, '339 items ready to import: 0 new, 339 updated');

    const secondPass = importProductsBatch(firstPass.state, preview2.rows);
    assert.equal(secondPass.addedCount, 0);
    assert.equal(secondPass.updatedCount, 339);
    assert.equal(secondPass.state.products.length, 339);
  });

  it('deduplicates duplicate codes inside the uploaded file and reports invalid rows cleanly', () => {
    const state = createSeedState();
    const rows = [
      ['Product Code', 'Product Name', 'Category', 'Sale Price', 'Cost Price', 'Stock Qty', 'Low Stock Threshold'],
      ['DUP-01', 'First Version', 'Pipes', 100, 80, 10, 5],
      ['DUP-01', 'Latest Version', 'Pipes', 150, 110, 20, 5],
      ['', 'Missing Code Item', 'Pipes', 100, 80, 10, 5],
      ['BAD-PRICE', 'Invalid Price Item', 'Pipes', -50, 80, 10, 5],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');

    const preview = parseProductImportBuffer(workbookToBytes(wb), 'dirty.xlsx', state.products);
    assert.equal(preview.ok, true);
    assert.equal(preview.rows.length, 1);
    assert.equal(preview.rows[0].name, 'Latest Version');
    assert.equal(preview.rows[0].rate, 150);
    assert.equal(preview.duplicateInFileCount, 1);
    assert.equal(preview.skippedRows.length, 2);
  });

  it('supports round-trip import of exported inventory Excel and sample template', () => {
    const state = createSeedState();

    // Round-trip existing inventory export
    const exportedWb = buildInventoryWorkbook(state.products, true);
    const exportedPreview = parseProductImportBuffer(
      workbookToBytes(exportedWb),
      'hm-traders-inventory.xlsx',
      state.products,
    );
    assert.equal(exportedPreview.ok, true);
    assert.equal(exportedPreview.newCount, 0);
    assert.equal(exportedPreview.updatedCount, state.products.length);

    // Sample template parses cleanly
    const sampleWb = buildSampleImportWorkbook();
    const samplePreview = parseProductImportBuffer(
      workbookToBytes(sampleWb),
      'hm-traders-product-import-template.xlsx',
      state.products,
    );
    assert.equal(samplePreview.ok, true);
    assert.equal(samplePreview.rows.length, 3);
    assert.equal(samplePreview.updatedCount, 1);
    assert.equal(samplePreview.newCount, 2);
  });

  it('replaces entire existing catalog cleanly when replaceExisting is true without losing invoices', () => {
    const state = createSeedState();
    const originalCount = state.products.length;
    const originalInvoicesCount = state.invoices.length;

    const sampleWb = buildSampleImportWorkbook();
    const preview = parseProductImportBuffer(
      workbookToBytes(sampleWb),
      'master-catalog.xlsx',
      state.products,
    );
    assert.equal(preview.ok, true);

    const replaced = importProductsBatch(state, preview.rows, { replaceExisting: true });
    assert.equal(replaced.deletedCount, originalCount);
    assert.equal(replaced.addedCount, 3);
    assert.equal(replaced.updatedCount, 0);
    assert.equal(replaced.state.products.length, 3);
    assert.deepEqual(
      replaced.state.products.map((p) => p.code),
      ['HMC-400', 'ASI-P101', 'FIT-B20'],
    );
    // Invoices stay intact
    assert.equal(replaced.state.invoices.length, originalInvoicesCount);

    // Guard: empty rows never wipe catalog even with replaceExisting: true
    const emptyGuard = importProductsBatch(state, [], { replaceExisting: true });
    assert.equal(emptyGuard.deletedCount, 0);
    assert.equal(emptyGuard.state.products.length, originalCount);
  });

  it('deletes selected products in batch and clears all products cleanly', () => {
    const state = createSeedState();
    const targetIds = [state.products[0].id, state.products[2].id, 'nonexistent_id'];

    const batchRes = deleteProductsBatch(state, targetIds);
    assert.equal(batchRes.deletedCount, 2);
    assert.equal(batchRes.state.products.length, state.products.length - 2);
    assert.equal(
      batchRes.state.products.some((p) => p.id === state.products[0].id || p.id === state.products[2].id),
      false,
    );

    const clearRes = clearAllProducts(batchRes.state);
    assert.equal(clearRes.deletedCount, state.products.length - 2);
    assert.equal(clearRes.state.products.length, 0);
    assert.equal(clearRes.state.invoices.length, state.invoices.length);

    // Clearing an already-empty catalog is a no-op
    const secondClear = clearAllProducts(clearRes.state);
    assert.equal(secondClear.deletedCount, 0);
    assert.equal(secondClear.state.products.length, 0);
  });

  it('imports Brand and Packing columns without overwriting Unit, and preserves existing Brand/Packing when omitted', () => {
    const state = createSeedState();
    const existingHmc = state.products.find((p) => p.code === 'HMC-400')!;
    assert.equal(existingHmc.brand, 'HM');
    assert.ok(existingHmc.packing);

    // 1. Import file WITH Brand and Packing columns (plus Unit)
    const rowsWithBrand = [
      [
        'Product Code',
        'Product Name',
        'Brand',
        'Category',
        'Packing',
        'Unit',
        'Sale Price',
        'Cost Price',
        'Stock Qty',
        'Low Stock Threshold',
      ],
      ['PPL-E25', 'PPR-C Elbow 25mm', 'PIPELAR', 'PPR-C Fittings', '50 Pcs/Bag', 'Pcs', 95, 72, 180, 40],
      ['PPL-T25', 'PPR-C Tee 25mm', 'PIPELAR', 'PPR-C Fittings', '40 Pcs/Bag', 'Pcs', 120, 92, 150, 30],
    ];
    const ws1 = XLSX.utils.aoa_to_sheet(rowsWithBrand);
    const wb1 = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb1, ws1, 'Brands');

    const preview1 = parseProductImportBuffer(workbookToBytes(wb1), 'brands.xlsx', state.products);
    assert.equal(preview1.ok, true);
    assert.equal(preview1.rows.length, 2);
    assert.equal(preview1.rows[0].brand, 'PIPELAR');
    assert.equal(preview1.rows[0].packing, '50 Pcs/Bag');
    assert.equal(preview1.rows[0].unit, 'Pcs');

    const afterImport = importProductsBatch(state, preview1.rows);
    const elbow = afterImport.state.products.find((p) => p.code === 'PPL-E25')!;
    assert.equal(elbow.brand, 'PIPELAR');
    assert.equal(elbow.packing, '50 Pcs/Bag');
    assert.equal(elbow.unit, 'Pcs');

    // 2. Backward-compatible file WITHOUT Brand or Packing columns updates price while preserving existing Brand & Packing
    const legacyCsv =
      '\uFEFFProduct Code,Product Name,Category,Sale Price,Cost Price,Stock Qty,Low Stock Threshold\r\n' +
      'PPL-E25,PPR-C Elbow 25mm,PPR-C Fittings,105,78,200,40\r\n' +
      'HMC-400,HM CONDIUT 4",Conduit,430,360,150,40\r\n';
    const preview2 = parseProductImportBuffer(
      new TextEncoder().encode(legacyCsv),
      'legacy.csv',
      afterImport.state.products,
    );
    assert.equal(preview2.ok, true);
    assert.equal(preview2.updatedCount, 2);
    const afterLegacy = importProductsBatch(afterImport.state, preview2.rows);
    const elbowAfterLegacy = afterLegacy.state.products.find((p) => p.code === 'PPL-E25')!;
    assert.equal(elbowAfterLegacy.rate, 105);
    assert.equal(elbowAfterLegacy.brand, 'PIPELAR');
    assert.equal(elbowAfterLegacy.packing, '50 Pcs/Bag');

    const hmcAfterLegacy = afterLegacy.state.products.find((p) => p.code === 'HMC-400')!;
    assert.equal(hmcAfterLegacy.brand, 'HM');
    assert.equal(hmcAfterLegacy.packing, existingHmc.packing);

    // 3. Exported inventory workbook and sample template preserve Brand and Packing
    const exportedWb = buildInventoryWorkbook(afterLegacy.state.products, true);
    const exportedPreview = parseProductImportBuffer(
      workbookToBytes(exportedWb),
      'inventory.xlsx',
      afterLegacy.state.products,
    );
    assert.equal(exportedPreview.ok, true);
    const roundTrippedElbow = exportedPreview.rows.find((r) => r.code === 'PPL-E25')!;
    assert.equal(roundTrippedElbow.brand, 'PIPELAR');
    assert.equal(roundTrippedElbow.packing, '50 Pcs/Bag');

    const sampleWb = buildSampleImportWorkbook();
    const samplePreview = parseProductImportBuffer(
      workbookToBytes(sampleWb),
      'sample.xlsx',
      afterLegacy.state.products,
    );
    assert.equal(samplePreview.ok, true);
    assert.ok(samplePreview.rows.every((r) => Boolean(r.brand) && Boolean(r.packing)));
  });
});

