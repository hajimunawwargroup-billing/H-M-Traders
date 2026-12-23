import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ImageIcon, Loader2, Sparkles, Trash2, WifiOff, X } from 'lucide-react';
import {
  PRODUCT_BRANDS,
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
  type Party,
  type Product,
  type ProductCategory,
} from '../types/models';
import type { ProductInput } from '../store/stateActions';
import { detectProductFromPhotoWithAi } from '../utils/aiClient';
import {
  compressImageToThumbnail,
  prepareMediaForVision,
  type PreparedVisionMedia,
} from '../utils/imageCompress';
import { getAiOfflineMessage } from '../utils/networkStatus';
import {
  clampDiscountPercent,
  isQuantityTracked,
  sanitizeKgPerPcs,
} from '../utils/wholesaleProduct';

interface ProductModalProps {
  open: boolean;
  isOnline?: boolean;
  editingProduct: Product | null;
  suppliers?: Party[];
  showCostPrice?: boolean;
  onClose: () => void;
  onSave: (input: ProductInput) => void;
}

export function ProductModal({
  open,
  isOnline = true,
  editingProduct,
  suppliers = [],
  showCostPrice = true,
  onClose,
  onSave,
}: ProductModalProps) {
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [urduName, setUrduName] = useState('');
  const [brand, setBrand] = useState('');
  const [packing, setPacking] = useState('');
  const [category, setCategory] = useState<ProductCategory>('Conduit');
  const [unit, setUnit] = useState('Pcs');
  const [stockQty, setStockQty] = useState('0');
  const [costPrice, setCostPrice] = useState('');
  const [rate, setRate] = useState('');
  const [lowStockThreshold, setLowStockThreshold] = useState('20');
  const [trackQuantity, setTrackQuantity] = useState(true);
  const [defaultSaleDiscount, setDefaultSaleDiscount] = useState('0');
  const [defaultPurchaseDiscount, setDefaultPurchaseDiscount] = useState('0');
  const [preferredSupplierId, setPreferredSupplierId] = useState('');
  const [kgPerPcs, setKgPerPcs] = useState('0');
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState('');
  const [visionMedia, setVisionMedia] = useState<PreparedVisionMedia | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNotice, setAiNotice] = useState('');
  const [error, setError] = useState('');
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const unitOptions = useMemo(() => {
    const list: string[] = [...PRODUCT_UNITS];
    const current = (editingProduct?.unit ?? '').trim();
    if (current && !list.includes(current)) {
      list.push(current);
    }
    return list;
  }, [editingProduct]);

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      setSku(editingProduct.code || editingProduct.sku);
      setName(editingProduct.name);
      setUrduName(editingProduct.urduName);
      setBrand(editingProduct.brand ?? '');
      setPacking(editingProduct.packing ?? '');
      setCategory(editingProduct.category);
      setUnit(editingProduct.unit || 'Pcs');
      setStockQty(String(editingProduct.stockQty));
      setCostPrice(String(editingProduct.costPrice ?? ''));
      setRate(String(editingProduct.rate));
      setLowStockThreshold(String(editingProduct.lowStockThreshold));
      setTrackQuantity(isQuantityTracked(editingProduct));
      setDefaultSaleDiscount(String(clampDiscountPercent(editingProduct.defaultSaleDiscount)));
      setDefaultPurchaseDiscount(
        String(clampDiscountPercent(editingProduct.defaultPurchaseDiscount)),
      );
      setPreferredSupplierId((editingProduct.preferredSupplierId ?? '').trim());
      setKgPerPcs(String(sanitizeKgPerPcs(editingProduct.kgPerPcs)));
      setThumbnailDataUrl(editingProduct.thumbnailDataUrl ?? '');
    } else {
      setSku('');
      setName('');
      setUrduName('');
      setBrand('');
      setPacking('');
      setCategory('Conduit');
      setUnit('Pcs');
      setStockQty('0');
      setCostPrice('');
      setRate('');
      setLowStockThreshold('20');
      setTrackQuantity(true);
      setDefaultSaleDiscount('0');
      setDefaultPurchaseDiscount('0');
      setPreferredSupplierId('');
      setKgPerPcs('0');
      setThumbnailDataUrl('');
    }
    setVisionMedia(null);
    setAiBusy(false);
    setAiNotice('');
    setError('');
  }, [open, editingProduct]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !aiBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, aiBusy, onClose]);

  if (!open) return null;

  const handlePhotoChange = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setAiNotice('');
    try {
      const [thumb, vision] = await Promise.all([
        compressImageToThumbnail(file, 160, 0.72),
        prepareMediaForVision(file, false),
      ]);
      setThumbnailDataUrl(thumb);
      setVisionMedia(vision);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process the selected photo.');
    }
  };

  const handleAutoFillFromPhoto = async () => {
    const base64Source = visionMedia?.base64Data || thumbnailDataUrl;
    const mimeType = visionMedia?.mimeType || 'image/jpeg';
    if (!base64Source) {
      setError('Upload or capture a product photo first.');
      return;
    }

    setAiBusy(true);
    setError('');
    setAiNotice('');
    try {
      const suggestion = await detectProductFromPhotoWithAi({
        mimeType,
        base64Data: base64Source,
        knownBrands: PRODUCT_BRANDS,
        knownCategories: PRODUCT_CATEGORIES,
      });

      if (suggestion.name) setName(suggestion.name);
      if (suggestion.urduName) setUrduName(suggestion.urduName);
      if (suggestion.brand) setBrand(suggestion.brand);
      if (suggestion.category) setCategory(suggestion.category);
      if (suggestion.packing) setPacking(suggestion.packing);
      if (suggestion.unit && unitOptions.includes(suggestion.unit)) {
        setUnit(suggestion.unit);
      }

      setAiNotice(
        suggestion.confidenceNote ||
          'AI filled suggested Brand, Category, and English/Urdu names. Verify and enter rates before saving.',
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not auto-fill from photo. You can still type details manually.',
      );
    } finally {
      setAiBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedUrdu = urduName.trim();
    if (!trimmedName && !trimmedUrdu) {
      setError('Enter a product name in English or Urdu.');
      return;
    }
    const parsedStock = Number(stockQty);
    const parsedCost = costPrice.trim() === '' ? undefined : Number(costPrice);
    const parsedRate = Number(rate);
    const parsedThreshold = Number(lowStockThreshold);
    const parsedSaleDis = defaultSaleDiscount.trim() === '' ? 0 : Number(defaultSaleDiscount);
    const parsedPurchaseDis =
      defaultPurchaseDiscount.trim() === '' ? 0 : Number(defaultPurchaseDiscount);
    const parsedKgPerPcs = kgPerPcs.trim() === '' ? 0 : Number(kgPerPcs);

    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      setError('Current stock quantity must be 0 or greater.');
      return;
    }
    if (parsedCost !== undefined && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
      setError('Cost price must be 0 or greater.');
      return;
    }
    if (rate.trim() === '' || !Number.isFinite(parsedRate) || parsedRate < 0) {
      setError('Enter a valid selling rate.');
      return;
    }
    if (!Number.isFinite(parsedThreshold) || parsedThreshold < 0) {
      setError('Low-stock threshold must be 0 or greater.');
      return;
    }
    if (!Number.isFinite(parsedSaleDis) || parsedSaleDis < 0 || parsedSaleDis > 100) {
      setError('Default sale discount must be between 0 and 100%.');
      return;
    }
    if (
      showCostPrice &&
      (!Number.isFinite(parsedPurchaseDis) || parsedPurchaseDis < 0 || parsedPurchaseDis > 100)
    ) {
      setError('Default purchase discount must be between 0 and 100%.');
      return;
    }
    if (!Number.isFinite(parsedKgPerPcs) || parsedKgPerPcs < 0) {
      setError('KGs per piece must be 0 or greater.');
      return;
    }

    onSave({
      id: editingProduct?.id,
      code: sku,
      sku,
      name: trimmedName || trimmedUrdu,
      urduName: trimmedUrdu,
      brand: brand.trim() || undefined,
      packing: packing.trim() || undefined,
      category: category.trim() || 'General',
      unit: unit.trim() || 'Pcs',
      stockQty: parsedStock,
      costPrice: showCostPrice ? parsedCost : editingProduct?.costPrice,
      rate: parsedRate,
      lowStockThreshold: parsedThreshold,
      trackQuantity,
      defaultSaleDiscount: clampDiscountPercent(parsedSaleDis),
      defaultPurchaseDiscount: showCostPrice
        ? clampDiscountPercent(parsedPurchaseDis)
        : clampDiscountPercent(editingProduct?.defaultPurchaseDiscount),
      preferredSupplierId: preferredSupplierId.trim(),
      kgPerPcs: sanitizeKgPerPcs(parsedKgPerPcs),
      thumbnailDataUrl,
    });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 id="product-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {editingProduct ? 'Edit Product' : 'Add Product'}
          </h2>
          <button
            type="button"
            disabled={aiBusy}
            onClick={onClose}
            aria-label="Close product form"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-6" noValidate>
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {/* Product Photo + AI Auto-Fill */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/45">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              data-testid="product-photo-input"
              aria-label="Upload or capture product photo"
              onChange={(e) => {
                void handlePhotoChange(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-3.5">
              {thumbnailDataUrl ? (
                <img
                  src={thumbnailDataUrl}
                  alt="Product thumbnail preview"
                  className="h-14 w-14 shrink-0 rounded-md border border-slate-200 bg-white object-cover dark:border-slate-700"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-dashed border-slate-300 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500">
                  <ImageIcon className="h-5 w-5" aria-hidden="true" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Product Photo &amp; AI Detection
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    {thumbnailDataUrl ? 'Change Photo' : 'Take / Upload Photo'}
                  </button>

                  {thumbnailDataUrl && (
                    <>
                      <button
                        type="button"
                        disabled={aiBusy || !isOnline}
                        onClick={() => void handleAutoFillFromPhoto()}
                        data-testid="ai-autofill-product-btn"
                        className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-55 dark:bg-blue-600 dark:hover:bg-blue-500"
                      >
                        {aiBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {aiBusy ? 'Analyzing...' : 'Auto-Fill from Photo (AI)'}
                      </button>
                      <button
                        type="button"
                        disabled={aiBusy}
                        onClick={() => {
                          setThumbnailDataUrl('');
                          setVisionMedia(null);
                          setAiNotice('');
                        }}
                        aria-label="Remove product photo"
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
                {!isOnline && (
                  <p
                    data-testid="product-ai-offline-badge"
                    className="inline-flex items-center gap-1.5 rounded bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                  >
                    <WifiOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {getAiOfflineMessage('autofill').badge} · Photo saving still works offline
                  </p>
                )}
                {aiNotice && (
                  <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    {aiNotice}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="prod-name-en"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Product Name (English)
              </label>
              <input
                id="prod-name-en"
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder='e.g. HM Conduit 1" (Heavy)'
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>

            <div>
              <label
                htmlFor="prod-name-ur"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Urdu Name (Optional)
              </label>
              <input
                id="prod-name-ur"
                type="text"
                dir="rtl"
                lang="ur"
                value={urduName}
                onChange={(e) => setUrduName(e.target.value)}
                placeholder="مثال: ایچ ایم کنڈیوٹ 1 انچ ہیوی"
                className="font-urdu w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="prod-brand"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Brand (Optional)
              </label>
              <input
                id="prod-brand"
                type="text"
                list="hm-product-brands"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. HM, SHAN, PIPELAR, IFAN"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
              <datalist id="hm-product-brands">
                {PRODUCT_BRANDS.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="prod-packing"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Packing (Optional)
              </label>
              <input
                id="prod-packing"
                type="text"
                value={packing}
                onChange={(e) => setPacking(e.target.value)}
                placeholder="e.g. 10 Lengths/Bundle, 20 Pcs/Box"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="prod-category"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Category
              </label>
              <input
                id="prod-category"
                type="text"
                list="hm-product-categories"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g. Conduit, Pipes"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
              <datalist id="hm-product-categories">
                {PRODUCT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="prod-sku"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Product Code (SKU)
              </label>
              <input
                id="prod-sku"
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="Auto"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {showCostPrice && (
              <div>
                <label
                  htmlFor="prod-cost"
                  className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Cost Price (Rs.)
                </label>
                <input
                  id="prod-cost"
                  type="number"
                  min="0"
                  step="any"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  placeholder="Auto ~85% of rate"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="prod-rate"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Selling Rate (Rs.)
              </label>
              <input
                id="prod-rate"
                type="number"
                min="0"
                step="any"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                placeholder="0"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>

            <div>
              <label
                htmlFor="prod-stock"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Current Stock Qty
              </label>
              <input
                id="prod-stock"
                type="number"
                min="0"
                step="any"
                value={stockQty}
                onChange={(e) => setStockQty(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
            </div>

            <div>
              <label
                htmlFor="prod-threshold"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Low-Stock Alert
              </label>
              <input
                id="prod-threshold"
                type="number"
                min="0"
                step="any"
                disabled={!trackQuantity}
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20 dark:disabled:bg-slate-800/70 dark:disabled:text-slate-500"
              />
              {!trackQuantity && (
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Alerts paused while Track Quantity is off
                </p>
              )}
            </div>
          </div>

          {/* Compact Wholesale & Stock Options Section */}
          <div
            data-testid="wholesale-options-section"
            className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40"
          >
            <div className="mb-3 flex items-center justify-between gap-3 border-b border-slate-200/80 pb-2.5 dark:border-slate-700/70">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Wholesale &amp; Stock Options
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Units, auto-discounts, preferred supplier &amp; dispatch weight
                </p>
              </div>
              <label
                htmlFor="prod-track-quantity"
                className="inline-flex cursor-pointer items-center gap-2 select-none"
              >
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Track Quantity
                </span>
                <input
                  id="prod-track-quantity"
                  type="checkbox"
                  data-testid="prod-track-quantity-toggle"
                  checked={trackQuantity}
                  onChange={(e) => setTrackQuantity(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 dark:border-slate-600 dark:bg-slate-900"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="prod-unit"
                  className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Unit
                </label>
                <select
                  id="prod-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                >
                  {unitOptions.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="prod-kg-per-pcs"
                  className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  KGs Per {unit || 'Pcs'}
                </label>
                <input
                  id="prod-kg-per-pcs"
                  type="number"
                  min="0"
                  step="any"
                  value={kgPerPcs}
                  onChange={(e) => setKgPerPcs(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                />
              </div>

              <div>
                <label
                  htmlFor="prod-sale-discount"
                  className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Default Sale Discount %
                </label>
                <input
                  id="prod-sale-discount"
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={defaultSaleDiscount}
                  onChange={(e) => setDefaultSaleDiscount(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                />
              </div>

              {showCostPrice && (
                <div>
                  <label
                    htmlFor="prod-purchase-discount"
                    className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Default Purchase Discount %
                  </label>
                  <input
                    id="prod-purchase-discount"
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={defaultPurchaseDiscount}
                    onChange={(e) => setDefaultPurchaseDiscount(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                  />
                </div>
              )}

              <div className={showCostPrice ? 'sm:col-span-2' : ''}>
                <label
                  htmlFor="prod-preferred-supplier"
                  className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Preferred Supplier (for Quick Restock)
                </label>
                <select
                  id="prod-preferred-supplier"
                  value={preferredSupplierId}
                  onChange={(e) => setPreferredSupplierId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500"
                >
                  <option value="">— None (choose on restock) —</option>
                  {suppliers.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name} ({sup.accountNo})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              {editingProduct ? 'Save Changes' : 'Save Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

