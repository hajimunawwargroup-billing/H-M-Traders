import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import type { Party, Product } from '../types/models';
import { containsUrdu, formatCurrency } from '../utils/calculations';
import type { ParsedProductImportRow, ProductImportPreview } from '../utils/productImport';
import { UrduText } from './UrduText';

interface ProductImportModalProps {
  open: boolean;
  existingProducts: Product[];
  suppliers?: Party[];
  onClose: () => void;
  onConfirmImport: (
    rows: ParsedProductImportRow[],
    options: { replaceExisting: boolean },
  ) => void;
}

type PreviewTab = 'all' | 'new' | 'update';

const MAX_PREVIEW_ROWS = 100;

export function ProductImportModal({
  open,
  existingProducts,
  suppliers = [],
  onClose,
  onConfirmImport,
}: ProductImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ProductImportPreview | null>(null);
  const [parseError, setParseError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [tab, setTab] = useState<PreviewTab>('all');
  const [replaceExisting, setReplaceExisting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPreview(null);
    setParseError('');
    setIsDragging(false);
    setIsReading(false);
    setTab('all');
    setReplaceExisting(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filteredPreviewRows = useMemo(() => {
    if (!preview?.ok) return [];
    if (tab === 'all') return preview.rows;
    return preview.rows.filter((r) => r.action === tab);
  }, [preview, tab]);

  if (!open) return null;

  const processFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls') && !lower.endsWith('.csv')) {
      setPreview(null);
      setParseError('Please select a valid .xlsx, .xls, or .csv spreadsheet file.');
      return;
    }

    setIsReading(true);
    setParseError('');
    try {
      const buffer = await file.arrayBuffer();
      const { parseProductImportBuffer } = await import('../utils/productImport');
      const result = parseProductImportBuffer(buffer, file.name, existingProducts, suppliers);
      if (!result.ok) {
        setPreview(null);
        setReplaceExisting(false);
        setParseError(result.error || 'Could not parse the selected file.');
      } else {
        setPreview(result);
        setReplaceExisting(false);
        setTab('all');
      }
    } catch {
      setPreview(null);
      setParseError('Failed to read the selected file. Please try again.');
    } finally {
      setIsReading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const visibleRows = filteredPreviewRows.slice(0, MAX_PREVIEW_ROWS);

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-products-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <div>
              <h2
                id="import-products-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Import Products (Excel / CSV)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Upload .xlsx or .csv with Urdu &amp; English product names. Matches existing items by Product Code.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import products modal"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
          {/* Supported columns & sample template bar */}
          <div className="flex flex-col gap-3 rounded-md border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Expected Columns (UTF-8 Urdu + English supported)
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                <span className="font-mono font-medium text-slate-800 dark:text-slate-200">Product Code</span>,{' '}
                <span className="font-mono font-medium text-slate-800 dark:text-slate-200">Product Name</span>,{' '}
                Brand, Category, Packing, Sale Price, Cost Price, Stock Qty, Low Stock Threshold{' '}
                <span className="text-slate-500 dark:text-slate-400">
                  (Optional: Brand, Packing, Urdu Name, Unit, Track Quantity, Default Sale/Purchase Discount %, KGs Per Pcs, Preferred Supplier)
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  const [{ buildSampleImportWorkbook }, { downloadWorkbook }] = await Promise.all([
                    import('../utils/productImport'),
                    import('../utils/excelExport'),
                  ]);
                  const wb = buildSampleImportWorkbook();
                  downloadWorkbook(wb, 'hm-traders-product-import-template.xlsx');
                } catch {
                  setParseError('Could not generate the sample Excel template. Please try again.');
                }
              }}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              Sample Template (.xlsx)
            </button>
          </div>

          {/* Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-lg border-2 border-dashed px-6 py-7 text-center transition-colors ${
              isDragging
                ? 'border-blue-600 bg-blue-50/60 dark:border-blue-500 dark:bg-blue-950/30'
                : 'border-slate-300 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950/40 dark:hover:border-slate-600'
            }`}
          >
            <input
              ref={fileInputRef}
              id="product-import-file-input"
              type="file"
              accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              aria-label="Choose Excel or CSV file"
              onChange={handleFileChange}
              className="sr-only"
            />
            <Upload className="mx-auto h-7 w-7 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            <div className="mt-2.5 text-sm font-medium text-slate-900 dark:text-slate-100">
              {isReading
                ? 'Reading spreadsheet...'
                : preview?.ok
                ? `Loaded: ${preview.fileName}`
                : 'Drag and drop your Excel (.xlsx) or CSV file here'}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Existing items with matching Product Code update cleanly without duplicates.
            </p>
            <div className="mt-4">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {preview?.ok ? 'Choose Another File' : 'Select Excel / CSV File'}
              </button>
            </div>
          </div>

          {/* Parse Error */}
          {parseError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Preview Summary & Table */}
          {preview?.ok && (
            <div className="space-y-4">
              <div
                role="status"
                data-testid="import-preview-summary"
                className={`flex flex-col gap-3 rounded-md border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between ${
                  replaceExisting
                    ? 'border-red-200 bg-red-50/75 dark:border-red-900/70 dark:bg-red-950/35'
                    : 'border-emerald-200 bg-emerald-50/75 dark:border-emerald-900/70 dark:bg-emerald-950/35'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {replaceExisting ? (
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                  )}
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {replaceExisting
                        ? `Replace mode: ${preview.rows.length} ${
                            preview.rows.length === 1 ? 'item' : 'items'
                          } will replace all ${existingProducts.length} current products`
                        : preview.summaryText}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                      Sheet: <span className="font-medium">{preview.sheetName}</span>
                      {preview.duplicateInFileCount > 0 && (
                        <>
                          {' · '}
                          {preview.duplicateInFileCount} duplicate{' '}
                          {preview.duplicateInFileCount === 1 ? 'code' : 'codes'} in file merged
                          (latest row kept)
                        </>
                      )}
                      {preview.skippedRows.length > 0 && (
                        <>
                          {' · '}
                          <span className="font-medium text-amber-800 dark:text-amber-400">
                            {preview.skippedRows.length} invalid{' '}
                            {preview.skippedRows.length === 1 ? 'row' : 'rows'} skipped
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {!replaceExisting && (
                  <div
                    className="inline-flex shrink-0 rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                    role="tablist"
                    aria-label="Filter import preview rows"
                  >
                    {(
                      [
                        { id: 'all', label: `All (${preview.rows.length})` },
                        { id: 'new', label: `New (${preview.newCount})` },
                        { id: 'update', label: `Updated (${preview.updatedCount})` },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={tab === item.id}
                        onClick={() => setTab(item.id)}
                        className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                          tab === item.id
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Replace existing catalog checkbox (unchecked by default) */}
              <div
                className={`rounded-md border px-4 py-3 transition-colors ${
                  replaceExisting
                    ? 'border-red-300 bg-red-50/60 dark:border-red-900/70 dark:bg-red-950/30'
                    : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40'
                }`}
              >
                <label
                  htmlFor="import-replace-catalog"
                  className="flex cursor-pointer items-start gap-2.5 text-xs font-medium text-slate-800 dark:text-slate-200"
                >
                  <input
                    id="import-replace-catalog"
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={(e) => {
                      setReplaceExisting(e.target.checked);
                      if (e.target.checked) setTab('all');
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-700 focus:ring-red-600 dark:border-slate-600 dark:bg-slate-900"
                  />
                  <span>
                    Replace existing catalog (delete all current products before importing)
                  </span>
                </label>
                {replaceExisting && (
                  <p className="mt-1.5 pl-6 text-xs text-red-700 dark:text-red-300">
                    Warning: All {existingProducts.length} current products will be permanently
                    deleted before importing these {preview.rows.length} items. You will be asked
                    to confirm before anything is deleted.
                  </p>
                )}
              </div>

              {preview.skippedRows.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-300">
                  <span className="font-semibold">Skipped rows:</span>{' '}
                  {preview.skippedRows
                    .slice(0, 5)
                    .map((s) => `Row ${s.rowNumber} (${s.reason})`)
                    .join('; ')}
                  {preview.skippedRows.length > 5 &&
                    ` + ${preview.skippedRows.length - 5} more`}
                </div>
              )}

              <div className="max-h-72 overflow-auto rounded-md border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800">
                    <tr className="border-b border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300">
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Product Code</th>
                      <th className="px-3 py-2 font-medium">Product Name / Brand</th>
                      <th className="px-3 py-2 font-medium">Category / Packing</th>
                      <th className="px-3 py-2 text-right font-medium">Sale Price</th>
                      <th className="px-3 py-2 text-right font-medium">Cost Price</th>
                      <th className="px-3 py-2 text-right font-medium">Stock Qty</th>
                      <th className="px-3 py-2 text-right font-medium">Low Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleRows.map((row) => (
                      <tr
                        key={`${row.code}-${row.rowNumber}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-3 py-2 whitespace-nowrap">
                          {replaceExisting ? (
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              New
                            </span>
                          ) : row.action === 'update' ? (
                            <span className="font-semibold text-blue-700 dark:text-blue-400">
                              Update
                            </span>
                          ) : (
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              New
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono font-medium text-slate-800 whitespace-nowrap dark:text-slate-200">
                          {row.code}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              dir={containsUrdu(row.name) ? 'rtl' : 'ltr'}
                              className={`font-medium text-slate-900 dark:text-slate-100 ${
                                containsUrdu(row.name) ? 'font-urdu' : ''
                              }`}
                            >
                              {row.name}
                            </span>
                            {row.brand && (
                              <span className="inline-block shrink-0 rounded border border-blue-200 bg-blue-50/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-blue-800 dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-blue-300">
                                {row.brand}
                              </span>
                            )}
                          </div>
                          {row.urduName && (
                            <UrduText
                              text={row.urduName}
                              className="text-[11px] text-slate-500 dark:text-slate-400"
                            />
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                          <div>{row.category}</div>
                          {row.packing && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.packing}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                          {formatCurrency(row.rate)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap dark:text-slate-300">
                          {row.costPrice !== undefined ? formatCurrency(row.costPrice) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap dark:text-slate-200">
                          {row.stockQty !== undefined ? row.stockQty : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap dark:text-slate-400">
                          {row.lowStockThreshold !== undefined ? row.lowStockThreshold : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filteredPreviewRows.length > MAX_PREVIEW_ROWS && (
                  <div className="border-t border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                    Showing first {MAX_PREVIEW_ROWS} of {filteredPreviewRows.length} items — all{' '}
                    {preview.rows.length} items will be imported on confirm.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-6 py-4 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Imported catalog automatically saves locally and syncs to Cloud Sync if connected.
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!preview?.ok}
              onClick={() => {
                if (preview?.ok) {
                  onConfirmImport(preview.rows, { replaceExisting });
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap ${
                replaceExisting
                  ? 'bg-red-700 hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-500'
                  : 'bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500'
              }`}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              {preview?.ok
                ? replaceExisting
                  ? `Replace Catalog (${preview.rows.length} ${
                      preview.rows.length === 1 ? 'Product' : 'Products'
                    })`
                  : `Import ${preview.rows.length} ${
                      preview.rows.length === 1 ? 'Product' : 'Products'
                    }`
                : 'Confirm Import'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
