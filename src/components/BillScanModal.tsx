import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  PlusCircle,
  RotateCcw,
  ScanLine,
  Sparkles,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  PRODUCT_BRANDS,
  PRODUCT_CATEGORIES,
  type Party,
  type Product,
} from '../types/models';
import type {
  CreateInvoiceInput,
  CreatePurchaseInput,
  LineItemDraft,
  ProductInput,
} from '../store/stateActions';
import {
  calculateDocumentTotals,
  calculateDueDate,
  calculateLineAmount,
  createId,
  formatCurrency,
  formatFixedAmount,
  getTodayIso,
  roundMoney,
} from '../utils/calculations';
import {
  matchScannedBillToCatalog,
  type BillScanMode,
  type MatchedBillLineItem,
} from '../utils/aiBillMatcher';
import { scanBillWithAi } from '../utils/aiClient';
import { prepareMediaForVision, type PreparedVisionMedia } from '../utils/imageCompress';
import { getAiOfflineMessage } from '../utils/networkStatus';
import { ProductCombobox } from './ProductCombobox';
import { UrduText } from './UrduText';

interface BillScanModalProps {
  open: boolean;
  isOnline: boolean;
  mode: BillScanMode;
  products: Product[];
  parties: Party[];
  defaultTermsDays: number;
  onClose: () => void;
  onQuickCreateProduct: (input: ProductInput) => Product;
  onPostPurchase: (input: CreatePurchaseInput) => void;
  onPostInvoice: (input: CreateInvoiceInput) => void;
}

export function BillScanModal({
  open,
  isOnline,
  mode,
  products,
  parties,
  defaultTermsDays,
  onClose,
  onQuickCreateProduct,
  onPostPurchase,
  onPostInvoice,
}: BillScanModalProps) {
  const isPurchase = mode === 'purchase';
  const partyLabel = isPurchase ? 'Supplier' : 'Customer';

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<'upload' | 'review'>('upload');
  const [media, setMedia] = useState<PreparedVisionMedia | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [dragActive, setDragActive] = useState(false);

  // Review state
  const [extractedPartyName, setExtractedPartyName] = useState('');
  const [partyId, setPartyId] = useState('');
  const [billDate, setBillDate] = useState(getTodayIso());
  const [invoiceNo, setInvoiceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<MatchedBillLineItem[]>([]);
  const [newlyCreatedIds, setNewlyCreatedIds] = useState<Set<string>>(() => new Set());

  const existingBrands = useMemo(() => {
    const set = new Set<string>(PRODUCT_BRANDS);
    for (const p of products) {
      if (p.brand?.trim()) set.add(p.brand.trim());
    }
    return Array.from(set);
  }, [products]);

  const existingCategories = useMemo(() => {
    const set = new Set<string>(PRODUCT_CATEGORIES);
    for (const p of products) {
      if (p.category?.trim()) set.add(p.category.trim());
    }
    return Array.from(set);
  }, [products]);

  useEffect(() => {
    if (!open) return;
    setStep('upload');
    setMedia(null);
    setScanning(false);
    setError('');
    setDragActive(false);
    setExtractedPartyName('');
    setPartyId(parties[0]?.id ?? '');
    setBillDate(getTodayIso());
    setInvoiceNo('');
    setNotes('');
    setItems([]);
    setNewlyCreatedIds(new Set());
  }, [open, mode, parties]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !scanning) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, scanning, onClose]);

  const runVisionScan = async (prepared: PreparedVisionMedia) => {
    setScanning(true);
    setError('');
    try {
      const scanned = await scanBillWithAi({
        mode,
        mimeType: prepared.mimeType,
        base64Data: prepared.base64Data,
        existingBrands,
        existingCategories,
      });

      const matched = matchScannedBillToCatalog(scanned, products, parties, mode);
      setExtractedPartyName(matched.extractedPartyName);
      setPartyId(matched.matchedPartyId || parties[0]?.id || '');
      setBillDate(matched.date || getTodayIso());
      setInvoiceNo(matched.invoiceNo || '');
      setNotes(matched.notes || '');
      setItems(
        matched.items.length > 0
          ? matched.items
          : [
              {
                id: createId('scan_li'),
                rawName: '',
                urduName: '',
                brand: '',
                productCode: '',
                category: 'Fittings',
                unit: 'Pcs',
                quantity: 1,
                rate: 0,
                discount: 0,
                matchedProductId: '',
                matchedProductName: '',
                matchConfidence: 'none',
                matchScore: 0,
                matchReason: 'No items detected — add items manually below',
                createAsNew: false,
              },
            ],
      );
      setStep('review');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not scan this bill. Please try again with a clearer image.',
      );
    } finally {
      setScanning(false);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      const prepared = await prepareMediaForVision(file, true);
      setMedia(prepared);
      await runVisionScan(prepared);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the selected file.');
    }
  };

  const updateItem = (rowId: string, patch: Partial<MatchedBillLineItem>) => {
    setItems((prev) => prev.map((row) => (row.id === rowId ? { ...row, ...patch } : row)));
  };

  const handleCreateProductForRow = (row: MatchedBillLineItem) => {
    const baseName = row.rawName.trim() || row.matchedProductName.trim();
    if (!baseName) {
      setError('Enter a product name before creating it in the catalog.');
      return;
    }

    const sellingRate = isPurchase
      ? roundMoney(row.rate > 0 ? row.rate * 1.15 : 0)
      : roundMoney(row.rate);
    const costRate = isPurchase
      ? roundMoney(row.rate)
      : roundMoney(row.rate > 0 ? row.rate * 0.85 : 0);

    const created = onQuickCreateProduct({
      code: row.productCode || undefined,
      sku: row.productCode || '',
      name: baseName,
      urduName: row.urduName,
      brand: row.brand || undefined,
      category: row.category || 'Fittings',
      unit: row.unit || 'Pcs',
      stockQty: 0,
      costPrice: costRate,
      rate: sellingRate,
      lowStockThreshold: 10,
    });

    setNewlyCreatedIds((prev) => {
      const next = new Set(prev);
      next.add(created.id);
      return next;
    });

    updateItem(row.id, {
      matchedProductId: created.id,
      matchedProductName: created.name,
      productCode: created.code || created.sku,
      brand: created.brand ?? row.brand,
      category: created.category,
      unit: created.unit,
      matchConfidence: 'high',
      matchScore: 100,
      matchReason: `Created & linked (${created.code})`,
      createAsNew: false,
    });
    setError('');
  };

  const handleAddBlankRow = () => {
    setItems((prev) => [
      ...prev,
      {
        id: createId('scan_li'),
        rawName: '',
        urduName: '',
        brand: '',
        productCode: '',
        category: 'Fittings',
        unit: 'Pcs',
        quantity: 1,
        rate: 0,
        discount: 0,
        matchedProductId: '',
        matchedProductName: '',
        matchConfidence: 'none',
        matchScore: 0,
        matchReason: 'Added manually',
        createAsNew: false,
      },
    ]);
  };

  const totals = useMemo(() => {
    const drafts: LineItemDraft[] = items.map((i) => ({
      id: i.id,
      productId: i.matchedProductId,
      productName: i.matchedProductName || i.rawName,
      urduName: i.urduName,
      unit: i.unit || 'Pcs',
      quantity: i.quantity,
      rate: i.rate,
      taxPercent: 0,
      discount: i.discount,
    }));
    return calculateDocumentTotals(drafts);
  }, [items]);

  const matchedCount = items.filter((i) => Boolean(i.matchedProductId)).length;
  const unmatchedCount = items.length - matchedCount;

  const handleConfirmPost = () => {
    if (!partyId) {
      setError(`Please select a ${partyLabel.toLowerCase()} before posting.`);
      return;
    }

    const validRows = items.filter(
      (i) => (i.matchedProductName.trim() !== '' || i.rawName.trim() !== '') && i.quantity > 0,
    );
    if (validRows.length === 0) {
      setError('Keep at least one item with a product name and quantity greater than 0.');
      return;
    }

    const lineItems: LineItemDraft[] = validRows.map((row) => ({
      productId: row.matchedProductId,
      productName: (row.matchedProductName || row.rawName).trim(),
      urduName: row.urduName.trim(),
      unit: row.unit.trim() || 'Pcs',
      quantity: roundMoney(row.quantity),
      rate: roundMoney(row.rate),
      taxPercent: 0,
      discountPercent: 0,
      discount: roundMoney(row.discount),
    }));

    setError('');
    if (isPurchase) {
      onPostPurchase({
        supplierId: partyId,
        supplierRefNo: invoiceNo.trim(),
        date: billDate || getTodayIso(),
        items: lineItems,
        notes: notes.trim(),
      });
    } else {
      const selectedParty = parties.find((p) => p.id === partyId);
      const termsDays = selectedParty?.creditTermsDays ?? defaultTermsDays ?? 0;
      const safeDate = billDate || getTodayIso();
      onPostInvoice({
        invoiceNo: invoiceNo.trim() || undefined,
        customerId: partyId,
        date: safeDate,
        termsDays,
        dueDate: calculateDueDate(safeDate, termsDays),
        items: lineItems,
        notes: notes.trim(),
      });
    }
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4 dark:bg-slate-950/80"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bill-scan-modal-title"
      data-testid="bill-scan-modal"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
              <ScanLine className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="bill-scan-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                {isPurchase
                  ? 'Scan Supplier Bill / Stock-In Photo (AI)'
                  : 'Scan Sales Invoice / Order Slip Photo (AI)'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Supports printed bills, PDFs, and handwritten English/Urdu slips · Review every item
                before posting
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={scanning}
            onClick={onClose}
            aria-label="Close bill scanner"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <p>{error}</p>
                {media && !scanning && step === 'upload' && (
                  <button
                    type="button"
                    onClick={() => void runVisionScan(media)}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold underline hover:text-red-950 dark:hover:text-red-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry Scan
                  </button>
                )}
              </div>
            </div>
          )}

          {step === 'upload' ? (
            <div className="space-y-5">
              {/* Hidden file inputs */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                aria-label="Capture bill photo with camera"
                onChange={(e) => {
                  void handleFileSelected(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                aria-label="Upload bill image or PDF"
                data-testid="bill-scan-file-input"
                onChange={(e) => {
                  void handleFileSelected(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  void handleFileSelected(e.dataTransfer.files?.[0]);
                }}
                className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
                  dragActive
                    ? 'border-blue-600 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/30'
                    : 'border-slate-300 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-800/40'
                }`}
              >
                {scanning ? (
                  <div className="mx-auto flex max-w-md flex-col items-center py-6">
                    <Loader2
                      className="h-10 w-10 animate-spin text-blue-700 dark:text-blue-400"
                      aria-hidden="true"
                    />
                    <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
                      Reading bill &amp; matching H.M TRADERS catalog...
                    </h3>
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      Extracting party name, date, invoice number, English/Urdu item descriptions,
                      quantities, rates, and discounts.
                    </p>
                    {media && !media.isPdf && media.previewUrl && (
                      <img
                        src={media.previewUrl}
                        alt="Uploaded bill preview"
                        className="mt-4 max-h-40 rounded-lg border border-slate-200 object-contain shadow-xs dark:border-slate-700"
                      />
                    )}
                  </div>
                ) : (
                  <div className="mx-auto max-w-lg space-y-4 py-4">
                    {!isOnline && (
                      <div
                        role="status"
                        data-testid="bill-scan-offline-badge"
                        className="mx-auto inline-flex flex-col items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-center text-xs text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200"
                      >
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <WifiOff className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                          {getAiOfflineMessage('scanner').badge}
                        </span>
                        <p className="text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-300/90">
                          {getAiOfflineMessage('scanner').description}
                        </p>
                      </div>
                    )}
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                      <Sparkles className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        Upload or Snap a Bill Photo
                      </h3>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                        Works with printed factory invoices, PDFs, or handwritten English &amp; Urdu
                        slips. Items are fuzzy-matched against your catalog automatically.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => cameraInputRef.current?.click()}
                        className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
                      >
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        Capture Camera Photo
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Upload className="h-4 w-4" aria-hidden="true" />
                        Upload Image or PDF
                      </button>
                    </div>

                    <p className="text-xs text-slate-400 dark:text-slate-500">
                      Supported: JPG, PNG, WebP, PDF (max 10 MB)
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Top review banner + preview thumbnail */}
              <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-800/50">
                <div className="flex items-center gap-3">
                  {media && !media.isPdf && media.previewUrl ? (
                    <img
                      src={media.previewUrl}
                      alt="Scanned bill thumbnail"
                      className="h-12 w-12 shrink-0 rounded-md border border-slate-200 object-cover dark:border-slate-700"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                      <FileText className="h-5 w-5" />
                    </div>
                  )}
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Review &amp; Confirm Extracted Items
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                      <span>{items.length} line items</span>
                      <span>·</span>
                      <span className="font-medium text-emerald-700 dark:text-emerald-400">
                        {matchedCount} matched to catalog
                      </span>
                      {unmatchedCount > 0 && (
                        <>
                          <span>·</span>
                          <span className="font-medium text-amber-700 dark:text-amber-400">
                            {unmatchedCount} unmatched
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep('upload');
                    setError('');
                  }}
                  className="inline-flex items-center gap-1.5 self-start rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:self-auto dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Scan Another Photo
                </button>
              </div>

              {/* Metadata inputs */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                <div className="md:col-span-5">
                  <label
                    htmlFor="scan-party-select"
                    className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {partyLabel}
                  </label>
                  <select
                    id="scan-party-select"
                    value={partyId}
                    onChange={(e) => setPartyId(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                  >
                    <option value="">Select {partyLabel.toLowerCase()}...</option>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.accountNo ? `(#${p.accountNo})` : ''}
                      </option>
                    ))}
                  </select>
                  {extractedPartyName && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Read from bill: <span className="font-medium">{extractedPartyName}</span>
                    </p>
                  )}
                </div>

                <div className="md:col-span-3">
                  <label
                    htmlFor="scan-invoice-no"
                    className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {isPurchase ? 'Supplier Bill / Ref No.' : 'Invoice No. (Optional)'}
                  </label>
                  <input
                    id="scan-invoice-no"
                    type="text"
                    value={invoiceNo}
                    onChange={(e) => setInvoiceNo(e.target.value)}
                    placeholder={isPurchase ? 'e.g. SUP-8841' : 'Auto if blank'}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                  />
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="scan-date"
                    className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Date
                  </label>
                  <input
                    id="scan-date"
                    type="date"
                    value={billDate}
                    onChange={(e) => setBillDate(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                  />
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="scan-notes"
                    className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Notes
                  </label>
                  <input
                    id="scan-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Remarks..."
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Editable Review & Confirm Table */}
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
                      <th className="w-10 px-3 py-2.5">#</th>
                      <th className="px-3 py-2.5">Catalog Product &amp; Scanned Line</th>
                      <th className="w-24 px-3 py-2.5 text-right">Qty</th>
                      <th className="w-28 px-3 py-2.5 text-right">Rate (Rs.)</th>
                      <th className="w-24 px-3 py-2.5 text-right">Discount</th>
                      <th className="w-28 px-3 py-2.5 text-right">Amount</th>
                      <th className="w-10 px-2 py-2.5 text-center">
                        <span className="sr-only">Remove</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((row, idx) => {
                      const calc = calculateLineAmount(row.quantity, row.rate, 0, row.discount);
                      const isJustCreated =
                        Boolean(row.matchedProductId) && newlyCreatedIds.has(row.matchedProductId);
                      return (
                        <tr key={row.id} className="align-top">
                          <td className="px-3 py-3 font-mono text-xs text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2.5">
                            <ProductCombobox
                              products={products}
                              selectedProductId={row.matchedProductId}
                              valueText={row.matchedProductName || row.rawName}
                              ariaLabel={`Scanned product row ${idx + 1}`}
                              onSelect={(product) => {
                                updateItem(row.id, {
                                  matchedProductId: product.id,
                                  matchedProductName: product.name,
                                  urduName: product.urduName || row.urduName,
                                  brand: product.brand || row.brand,
                                  productCode: product.code || product.sku,
                                  category: product.category,
                                  unit: product.unit,
                                  rate:
                                    row.rate > 0
                                      ? row.rate
                                      : isPurchase
                                      ? product.costPrice || product.rate
                                      : product.rate,
                                  matchConfidence: 'high',
                                  matchReason: 'Linked to catalog',
                                  createAsNew: false,
                                });
                              }}
                              onCustomTextChange={(text) =>
                                updateItem(row.id, {
                                  matchedProductId: '',
                                  matchedProductName: text,
                                  rawName: text,
                                  matchConfidence: 'none',
                                  matchReason: 'Unmatched',
                                })
                              }
                            />

                            {/* Match status & one-click Create as New Product */}
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                              {row.matchedProductId ? (
                                <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  {isJustCreated ? 'Created & Linked' : row.matchReason}
                                </span>
                              ) : (
                                <>
                                  <span className="font-medium text-amber-700 dark:text-amber-400">
                                    Unmatched item
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCreateProductForRow(row)}
                                    className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60"
                                  >
                                    <PlusCircle className="h-3 w-3" aria-hidden="true" />
                                    Create as New Product
                                  </button>
                                </>
                              )}
                              {row.brand && (
                                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                  {row.brand}
                                </span>
                              )}
                              {row.rawName &&
                                row.matchedProductName &&
                                row.rawName.toLowerCase() !== row.matchedProductName.toLowerCase() && (
                                  <span className="text-slate-400 dark:text-slate-500">
                                    Bill: &ldquo;{row.rawName}&rdquo;
                                  </span>
                                )}
                            </div>
                            {row.urduName && (
                              <div className="mt-0.5">
                                <UrduText
                                  text={row.urduName}
                                  className="text-xs text-slate-500 dark:text-slate-400"
                                />
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              aria-label={`Quantity for scanned row ${idx + 1}`}
                              value={row.quantity}
                              onChange={(e) =>
                                updateItem(row.id, { quantity: Number(e.target.value) || 0 })
                              }
                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              aria-label={`Rate for scanned row ${idx + 1}`}
                              value={row.rate}
                              onChange={(e) =>
                                updateItem(row.id, { rate: Number(e.target.value) || 0 })
                              }
                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              aria-label={`Discount for scanned row ${idx + 1}`}
                              value={row.discount}
                              onChange={(e) =>
                                updateItem(row.id, { discount: Number(e.target.value) || 0 })
                              }
                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            />
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                            {formatFixedAmount(calc.amount)}
                          </td>
                          <td className="px-2 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setItems((prev) => prev.filter((item) => item.id !== row.id))
                              }
                              aria-label={`Remove scanned row ${idx + 1}`}
                              className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:text-slate-500 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleAddBlankRow}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Row
                </button>
                <div className="text-right">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Verified Total ({items.length} items)
                  </div>
                  <div className="font-mono text-lg font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatCurrency(totals.total)}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900/90">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            AI Vision Bill Scanner · Nothing is posted until you confirm
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={scanning}
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            {step === 'review' && (
              <button
                type="button"
                onClick={handleConfirmPost}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {isPurchase ? 'Confirm & Post to Stock' : 'Confirm & Save Invoice'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
