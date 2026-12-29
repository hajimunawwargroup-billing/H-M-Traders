import * as XLSX from 'xlsx';
import type { Party, Product } from '../types/models';
import { roundMoney } from './calculations';
import { clampDiscountPercent, sanitizeKgPerPcs, sanitizeProductName } from './wholesaleProduct';

export interface ParsedProductImportRow {
  rowNumber: number;
  code: string;
  name: string;
  urduName?: string;
  brand?: string;
  packing?: string;
  category: string;
  unit?: string;
  rate: number;
  costPrice?: number;
  stockQty?: number;
  lowStockThreshold?: number;
  trackQuantity?: boolean;
  defaultSaleDiscount?: number;
  defaultPurchaseDiscount?: number;
  preferredSupplierId?: string;
  kgPerPcs?: number;
  action: 'new' | 'update';
  existingProductId?: string;
}

export interface SkippedImportRow {
  rowNumber: number;
  reason: string;
}

export interface ProductImportPreview {
  ok: boolean;
  error?: string;
  fileName: string;
  sheetName: string;
  rows: ParsedProductImportRow[];
  newCount: number;
  updatedCount: number;
  skippedRows: SkippedImportRow[];
  duplicateInFileCount: number;
  summaryText: string;
  detectedColumns: string[];
}

export function normalizeProductCode(code: string): string {
  return code.trim().toLowerCase();
}

function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[_\-./%]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

type ColumnKey =
  | 'code'
  | 'name'
  | 'urduName'
  | 'brand'
  | 'packing'
  | 'category'
  | 'unit'
  | 'rate'
  | 'costPrice'
  | 'stockQty'
  | 'lowStockThreshold'
  | 'trackQuantity'
  | 'defaultSaleDiscount'
  | 'defaultPurchaseDiscount'
  | 'preferredSupplier'
  | 'kgPerPcs';

const HEADER_ALIASES: Record<ColumnKey, string[]> = {
  code: [
    'product code',
    'code',
    'item code',
    'sku',
    'product sku',
    'item sku',
    'part code',
    'part no',
    'product id',
  ],
  name: [
    'product name',
    'name',
    'item name',
    'product',
    'item',
    'description',
    'product title',
    'title',
  ],
  urduName: [
    'urdu name',
    'urdu',
    'name urdu',
    'product urdu',
    'urdu title',
  ],
  brand: [
    'brand',
    'brand name',
    'company',
    'company name',
    'make',
    'manufacturer',
  ],
  packing: [
    'packing',
    'pack',
    'pack size',
    'packing size',
    'packing details',
    'box packing',
    'carton packing',
    'pkg',
  ],
  category: [
    'category',
    'product category',
    'group',
    'item group',
    'type',
    'department',
  ],
  unit: [
    'unit',
    'uom',
    'unit of measure',
    'measurement',
  ],
  rate: [
    'sale price',
    'selling price',
    'selling rate',
    'sale rate',
    'rate',
    'price',
    'unit price',
    'retail price',
    'mrp',
  ],
  costPrice: [
    'cost price',
    'cost',
    'purchase price',
    'purchase rate',
    'buying price',
    'buying rate',
    'cost rate',
  ],
  stockQty: [
    'stock qty',
    'stock',
    'qty',
    'quantity',
    'current stock',
    'opening stock',
    'stock quantity',
    'in stock',
    'available qty',
  ],
  lowStockThreshold: [
    'low stock threshold',
    'low stock',
    'threshold',
    'min stock',
    'min qty',
    'minimum stock',
    'reorder level',
    'reorder qty',
    'alert qty',
    'low stock alert',
  ],
  trackQuantity: [
    'track quantity',
    'track qty',
    'track stock',
    'stock tracking',
    'tracked',
  ],
  defaultSaleDiscount: [
    'default sale discount',
    'sale discount',
    'sale dis',
    'sales discount',
    'default discount',
    'dis',
  ],
  defaultPurchaseDiscount: [
    'default purchase discount',
    'purchase discount',
    'purchase dis',
    'buying discount',
  ],
  preferredSupplier: [
    'preferred supplier',
    'preferred supplier id',
    'supplier',
    'supplier name',
    'supplier id',
    'vendor',
  ],
  kgPerPcs: [
    'kgs per pcs',
    'kg per pcs',
    'kg per pc',
    'kgs per pc',
    'kg per unit',
    'weight',
    'weight kg',
    'unit weight',
    'unit weight kg',
    'kgs',
  ],
};

function matchHeaderKey(normalized: string): ColumnKey | null {
  if (!normalized) return null;
  for (const [key, aliases] of Object.entries(HEADER_ALIASES) as [ColumnKey, string[]][]) {
    if (aliases.includes(normalized)) {
      return key;
    }
  }
  return null;
}

function parseCellString(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/^\uFEFF/, '').trim();
}

function parseOptionalNonNegNumber(
  val: unknown,
): { provided: boolean; valid: boolean; value: number } {
  if (val === null || val === undefined) {
    return { provided: false, valid: true, value: 0 };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val < 0) {
      return { provided: true, valid: false, value: 0 };
    }
    return { provided: true, valid: true, value: roundMoney(val) };
  }
  const raw = String(val).trim();
  if (!raw || raw === '-' || raw === '—') {
    return { provided: false, valid: true, value: 0 };
  }
  const cleaned = raw.replace(/^(rs\.?|pkr)\s*/i, '').replace(/[% ,]+/g, '').replace(/kg$/i, '').trim();
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { provided: true, valid: false, value: 0 };
  }
  return { provided: true, valid: true, value: Math.round(parsed * 1000) / 1000 };
}

function parseOptionalBoolean(val: unknown): { provided: boolean; value: boolean } {
  if (val === null || val === undefined) return { provided: false, value: true };
  if (typeof val === 'boolean') return { provided: true, value: val };
  if (typeof val === 'number') return { provided: true, value: val !== 0 };
  const raw = String(val).trim().toLowerCase();
  if (!raw || raw === '-' || raw === '—') return { provided: false, value: true };
  if (['no', 'false', '0', 'off', 'n', 'untracked', 'not tracked'].includes(raw)) {
    return { provided: true, value: false };
  }
  if (['yes', 'true', '1', 'on', 'y', 'tracked'].includes(raw)) {
    return { provided: true, value: true };
  }
  return { provided: false, value: true };
}

function findHeaderRow(matrix: unknown[][]): {
  headerRowIndex: number;
  columnMap: Partial<Record<ColumnKey, number>>;
  detectedColumns: string[];
} | null {
  const maxScan = Math.min(matrix.length, 6);
  let best: {
    headerRowIndex: number;
    columnMap: Partial<Record<ColumnKey, number>>;
    detectedColumns: string[];
    score: number;
  } | null = null;

  for (let r = 0; r < maxScan; r += 1) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    const columnMap: Partial<Record<ColumnKey, number>> = {};
    const detectedColumns: string[] = [];

    row.forEach((cell, idx) => {
      const key = matchHeaderKey(normalizeHeader(cell));
      if (key && columnMap[key] === undefined) {
        columnMap[key] = idx;
        detectedColumns.push(parseCellString(cell));
      }
    });

    const score = Object.keys(columnMap).length;
    if (score >= 2 && (!best || score > best.score)) {
      best = { headerRowIndex: r, columnMap, detectedColumns, score };
    }
  }

  if (!best) return null;
  return {
    headerRowIndex: best.headerRowIndex,
    columnMap: best.columnMap,
    detectedColumns: best.detectedColumns,
  };
}

export function buildImportSummaryText(total: number, newCount: number, updatedCount: number): string {
  const itemLabel = total === 1 ? 'item' : 'items';
  return `${total} ${itemLabel} ready to import: ${newCount} new, ${updatedCount} updated`;
}

/**
 * Parses an uploaded `.xlsx`, `.xls`, or UTF-8 `.csv` file buffer into a deduplicated,
 * validated product import preview matched against existing products by `Product Code`.
 */
const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

export function parseProductImportBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
  existingProducts: Product[],
  suppliers: Party[] = [],
): ProductImportPreview {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength > MAX_IMPORT_FILE_BYTES) {
    return {
      ok: false,
      error: 'The selected file is too large (limit 10 MB). Please split it into smaller files.',
      fileName,
      sheetName: '',
      rows: [],
      newCount: 0,
      updatedCount: 0,
      skippedRows: [],
      duplicateInFileCount: 0,
      summaryText: '',
      detectedColumns: [],
    };
  }
  const lowerName = fileName.toLowerCase();

  let wb: XLSX.WorkBook;
  try {
    if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.txt')) {
      const decoded = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
      wb = XLSX.read(decoded, { type: 'string', raw: false });
    } else {
      wb = XLSX.read(bytes, { type: 'array' });
    }
  } catch {
    return {
      ok: false,
      error: 'Could not read the selected file. Please upload a valid .xlsx or .csv file.',
      fileName,
      sheetName: '',
      rows: [],
      newCount: 0,
      updatedCount: 0,
      skippedRows: [],
      duplicateInFileCount: 0,
      summaryText: '',
      detectedColumns: [],
    };
  }

  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return {
      ok: false,
      error: 'The uploaded workbook has no sheets.',
      fileName,
      sheetName: '',
      rows: [],
      newCount: 0,
      updatedCount: 0,
      skippedRows: [],
      duplicateInFileCount: 0,
      summaryText: '',
      detectedColumns: [],
    };
  }

  const sheet = wb.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length === 0) {
    return {
      ok: false,
      error: 'The selected file is empty.',
      fileName,
      sheetName,
      rows: [],
      newCount: 0,
      updatedCount: 0,
      skippedRows: [],
      duplicateInFileCount: 0,
      summaryText: '',
      detectedColumns: [],
    };
  }

  const headerMatch = findHeaderRow(matrix);
  const codeCol = headerMatch?.columnMap.code;
  const nameCol = headerMatch?.columnMap.name;
  if (!headerMatch || codeCol === undefined || nameCol === undefined) {
    return {
      ok: false,
      error:
        'Missing required columns. Ensure your file includes "Product Code" and "Product Name" headers (along with Category, Sale Price, Cost Price, Stock Qty, Low Stock Threshold).',
      fileName,
      sheetName,
      rows: [],
      newCount: 0,
      updatedCount: 0,
      skippedRows: [],
      duplicateInFileCount: 0,
      summaryText: '',
      detectedColumns: headerMatch?.detectedColumns ?? [],
    };
  }

  const { headerRowIndex, columnMap, detectedColumns } = headerMatch;

  const existingByCode = new Map<string, Product>();
  for (const prod of existingProducts) {
    const key = normalizeProductCode(prod.code || prod.sku);
    if (key && !existingByCode.has(key)) {
      existingByCode.set(key, prod);
    }
  }

  const supplierLookup = new Map<string, string>();
  for (const sup of suppliers) {
    if (sup.type !== 'supplier') continue;
    supplierLookup.set(sup.id.trim().toLowerCase(), sup.id);
    if (sup.name.trim()) supplierLookup.set(sup.name.trim().toLowerCase(), sup.id);
    if (sup.accountNo.trim()) supplierLookup.set(sup.accountNo.trim().toLowerCase(), sup.id);
  }

  const dedupedByCode = new Map<string, ParsedProductImportRow>();
  const skippedRows: SkippedImportRow[] = [];
  let duplicateInFileCount = 0;

  for (let r = headerRowIndex + 1; r < matrix.length; r += 1) {
    const rawRow = matrix[r];
    if (!Array.isArray(rawRow)) continue;

    // Skip completely blank lines
    const hasAnyValue = rawRow.some((cell) => parseCellString(cell) !== '');
    if (!hasAnyValue) continue;

    const rowNumber = r + 1;
    const code = parseCellString(rawRow[codeCol]).slice(0, 60);
    const name = sanitizeProductName(parseCellString(rawRow[nameCol])).slice(0, 160);

    if (!code) {
      skippedRows.push({ rowNumber, reason: 'Missing Product Code' });
      continue;
    }
    if (!name) {
      skippedRows.push({ rowNumber, reason: `Missing Product Name for code "${code}"` });
      continue;
    }

    const rateParsed =
      columnMap.rate !== undefined
        ? parseOptionalNonNegNumber(rawRow[columnMap.rate])
        : { provided: false, valid: true, value: 0 };
    if (!rateParsed.valid) {
      skippedRows.push({ rowNumber, reason: `Invalid Sale Price for "${code}"` });
      continue;
    }

    const costParsed =
      columnMap.costPrice !== undefined
        ? parseOptionalNonNegNumber(rawRow[columnMap.costPrice])
        : { provided: false, valid: true, value: 0 };
    if (!costParsed.valid) {
      skippedRows.push({ rowNumber, reason: `Invalid Cost Price for "${code}"` });
      continue;
    }

    const stockParsed =
      columnMap.stockQty !== undefined
        ? parseOptionalNonNegNumber(rawRow[columnMap.stockQty])
        : { provided: false, valid: true, value: 0 };
    if (!stockParsed.valid) {
      skippedRows.push({ rowNumber, reason: `Invalid Stock Qty for "${code}"` });
      continue;
    }

    const thresholdParsed =
      columnMap.lowStockThreshold !== undefined
        ? parseOptionalNonNegNumber(rawRow[columnMap.lowStockThreshold])
        : { provided: false, valid: true, value: 0 };
    if (!thresholdParsed.valid) {
      skippedRows.push({ rowNumber, reason: `Invalid Low Stock Threshold for "${code}"` });
      continue;
    }

    const saleDisParsed =
      columnMap.defaultSaleDiscount !== undefined
        ? parseOptionalNonNegNumber(rawRow[columnMap.defaultSaleDiscount])
        : { provided: false, valid: true, value: 0 };
    if (!saleDisParsed.valid) {
      skippedRows.push({ rowNumber, reason: `Invalid Default Sale Discount for "${code}"` });
      continue;
    }

    const purchaseDisParsed =
      columnMap.defaultPurchaseDiscount !== undefined
        ? parseOptionalNonNegNumber(rawRow[columnMap.defaultPurchaseDiscount])
        : { provided: false, valid: true, value: 0 };
    if (!purchaseDisParsed.valid) {
      skippedRows.push({ rowNumber, reason: `Invalid Default Purchase Discount for "${code}"` });
      continue;
    }

    const kgParsed =
      columnMap.kgPerPcs !== undefined
        ? parseOptionalNonNegNumber(rawRow[columnMap.kgPerPcs])
        : { provided: false, valid: true, value: 0 };
    if (!kgParsed.valid) {
      skippedRows.push({ rowNumber, reason: `Invalid KGs Per Pcs for "${code}"` });
      continue;
    }

    const trackQtyParsed =
      columnMap.trackQuantity !== undefined
        ? parseOptionalBoolean(rawRow[columnMap.trackQuantity])
        : { provided: false, value: true };

    const normCode = normalizeProductCode(code);
    const existing = existingByCode.get(normCode);

    const rawCategory =
      columnMap.category !== undefined ? parseCellString(rawRow[columnMap.category]).slice(0, 80) : '';
    const category = rawCategory || existing?.category || 'General';

    const rawUrdu =
      columnMap.urduName !== undefined ? parseCellString(rawRow[columnMap.urduName]).slice(0, 160) : undefined;
    const rawBrand =
      columnMap.brand !== undefined ? parseCellString(rawRow[columnMap.brand]).slice(0, 80) : undefined;
    const rawPacking =
      columnMap.packing !== undefined ? parseCellString(rawRow[columnMap.packing]).slice(0, 80) : undefined;
    const rawUnit =
      columnMap.unit !== undefined ? parseCellString(rawRow[columnMap.unit]).slice(0, 32) : undefined;
    const rawSupplier =
      columnMap.preferredSupplier !== undefined
        ? parseCellString(rawRow[columnMap.preferredSupplier]).slice(0, 120)
        : '';
    const resolvedSupplierId = rawSupplier
      ? supplierLookup.get(rawSupplier.toLowerCase()) ??
        (rawSupplier.startsWith('party_') ? rawSupplier : '')
      : '';

    if (dedupedByCode.has(normCode)) {
      duplicateInFileCount += 1;
    }

    const parsedRow: ParsedProductImportRow = {
      rowNumber,
      code,
      name,
      urduName: rawUrdu && rawUrdu.length > 0 ? rawUrdu : existing?.urduName,
      brand: rawBrand && rawBrand.length > 0 ? rawBrand : existing?.brand,
      packing: rawPacking && rawPacking.length > 0 ? rawPacking : existing?.packing,
      category,
      unit: rawUnit && rawUnit.length > 0 ? rawUnit : existing?.unit || 'Pcs',
      rate: rateParsed.provided ? roundMoney(rateParsed.value) : existing?.rate ?? 0,
      costPrice: costParsed.provided ? roundMoney(costParsed.value) : existing?.costPrice,
      stockQty: stockParsed.provided ? roundMoney(stockParsed.value) : existing?.stockQty,
      lowStockThreshold: thresholdParsed.provided
        ? roundMoney(thresholdParsed.value)
        : existing?.lowStockThreshold,
      trackQuantity: trackQtyParsed.provided
        ? trackQtyParsed.value
        : existing?.trackQuantity,
      defaultSaleDiscount: saleDisParsed.provided
        ? clampDiscountPercent(saleDisParsed.value)
        : existing?.defaultSaleDiscount,
      defaultPurchaseDiscount: purchaseDisParsed.provided
        ? clampDiscountPercent(purchaseDisParsed.value)
        : existing?.defaultPurchaseDiscount,
      preferredSupplierId:
        resolvedSupplierId || existing?.preferredSupplierId,
      kgPerPcs: kgParsed.provided
        ? sanitizeKgPerPcs(kgParsed.value)
        : existing?.kgPerPcs,
      action: existing ? 'update' : 'new',
      existingProductId: existing?.id,
    };

    dedupedByCode.set(normCode, parsedRow);
  }

  const rows = Array.from(dedupedByCode.values());
  if (rows.length === 0) {
    return {
      ok: false,
      error:
        skippedRows.length > 0
          ? `No valid product rows found (${skippedRows.length} rows skipped). Check that Product Code and Product Name are filled in.`
          : 'No product rows were found beneath the header row.',
      fileName,
      sheetName,
      rows: [],
      newCount: 0,
      updatedCount: 0,
      skippedRows,
      duplicateInFileCount,
      summaryText: '',
      detectedColumns,
    };
  }

  let newCount = 0;
  let updatedCount = 0;
  for (const row of rows) {
    if (row.action === 'update') updatedCount += 1;
    else newCount += 1;
  }

  return {
    ok: true,
    fileName,
    sheetName,
    rows,
    newCount,
    updatedCount,
    skippedRows,
    duplicateInFileCount,
    summaryText: buildImportSummaryText(rows.length, newCount, updatedCount),
    detectedColumns,
  };
}

/**
 * Generates a ready-to-fill `.xlsx` sample template with full Urdu + English UTF-8 examples.
 */
export function buildSampleImportWorkbook(): XLSX.WorkBook {
  const rows: (string | number)[][] = [
    [
      'Product Code',
      'Product Name',
      'Urdu Name',
      'Brand',
      'Category',
      'Packing',
      'Unit',
      'Sale Price',
      'Cost Price',
      'Stock Qty',
      'Low Stock Threshold',
      'Track Quantity',
      'Default Sale Discount %',
      'Default Purchase Discount %',
      'KGs Per Pcs',
      'Preferred Supplier',
    ],
    [
      'HMC-400',
      'HM CONDIUT 4"',
      'ایچ ایم کنڈیوٹ 4 انچ پائپ',
      'HM',
      'Conduit',
      '10 Lengths/Bundle',
      'Length',
      415,
      355,
      200,
      40,
      'Yes',
      5,
      10,
      2.4,
      'Asli Shahbaz Industry (Factory)',
    ],
    [
      'ASI-P101',
      'Shahbaz Submersible Pump 1HP',
      'شہباز سبمرسیبل پمپ 1 ہارس پاور',
      'ASI',
      'Pumps',
      '1 Pc/Box',
      'Pcs',
      18500,
      15200,
      12,
      5,
      'Yes',
      3,
      8,
      11.5,
      'Asli Shahbaz Industry (Factory)',
    ],
    [
      'FIT-B20',
      'PVC Bend 4" Heavy',
      'پی وی سی بینڈ 4 انچ ہیوی',
      'PIPELAR',
      'Fittings',
      '20 Pcs/Box',
      'Pcs',
      290,
      235,
      85,
      20,
      'No',
      0,
      0,
      0.35,
      '',
    ],
  ];

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 30 },
    { wch: 30 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 20 },
    { wch: 15 },
    { wch: 22 },
    { wch: 24 },
    { wch: 14 },
    { wch: 28 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Products');
  return wb;
}
