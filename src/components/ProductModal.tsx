import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { PRODUCT_CATEGORIES, type Product, type ProductCategory } from '../types/models';
import type { ProductInput } from '../store/stateActions';

interface ProductModalProps {
  open: boolean;
  editingProduct: Product | null;
  onClose: () => void;
  onSave: (input: ProductInput) => void;
}

const COMMON_UNITS = ['Length', 'Pcs', 'Bundle', 'Roll', 'Tin', 'Box', 'Kg'];

export function ProductModal({ open, editingProduct, onClose, onSave }: ProductModalProps) {
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [urduName, setUrduName] = useState('');
  const [category, setCategory] = useState<ProductCategory>('Conduit');
  const [unit, setUnit] = useState('Length');
  const [stockQty, setStockQty] = useState('0');
  const [rate, setRate] = useState('');
  const [lowStockThreshold, setLowStockThreshold] = useState('20');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      setSku(editingProduct.sku);
      setName(editingProduct.name);
      setUrduName(editingProduct.urduName);
      setCategory(editingProduct.category);
      setUnit(editingProduct.unit);
      setStockQty(String(editingProduct.stockQty));
      setRate(String(editingProduct.rate));
      setLowStockThreshold(String(editingProduct.lowStockThreshold));
    } else {
      setSku('');
      setName('');
      setUrduName('');
      setCategory('Conduit');
      setUnit('Length');
      setStockQty('0');
      setRate('');
      setLowStockThreshold('20');
    }
    setError('');
  }, [open, editingProduct]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedUrdu = urduName.trim();
    if (!trimmedName && !trimmedUrdu) {
      setError('Enter a product name in English or Urdu.');
      return;
    }
    const parsedStock = Number(stockQty);
    const parsedRate = Number(rate);
    const parsedThreshold = Number(lowStockThreshold);

    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      setError('Current stock quantity must be 0 or greater.');
      return;
    }
    if (rate.trim() === '' || !Number.isFinite(parsedRate) || parsedRate < 0) {
      setError('Enter a valid unit price (rate).');
      return;
    }
    if (!Number.isFinite(parsedThreshold) || parsedThreshold < 0) {
      setError('Low-stock threshold must be 0 or greater.');
      return;
    }

    onSave({
      id: editingProduct?.id,
      sku,
      name: trimmedName || trimmedUrdu,
      urduName: trimmedUrdu,
      category,
      unit: unit.trim() || 'Pcs',
      stockQty: parsedStock,
      rate: parsedRate,
      lowStockThreshold: parsedThreshold,
    });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 dark:bg-slate-950/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h2 id="product-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {editingProduct ? 'Edit Product' : 'Add Product'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product form"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6" noValidate>
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="prod-name-en"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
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
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="prod-category"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Category
              </label>
              <select
                id="prod-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ProductCategory)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              >
                {PRODUCT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="prod-unit"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Unit
              </label>
              <select
                id="prod-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              >
                {COMMON_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="prod-sku"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Item Code (SKU)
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="prod-stock"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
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
                htmlFor="prod-rate"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Unit Price (Rs.)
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
                htmlFor="prod-threshold"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Low-Stock Alert
              </label>
              <input
                id="prod-threshold"
                type="number"
                min="0"
                step="any"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
              />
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
