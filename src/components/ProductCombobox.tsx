import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Product } from '../types/models';
import { containsUrdu, formatCurrency, getStockStatus } from '../utils/calculations';

interface ProductComboboxProps {
  products: Product[];
  selectedProductId: string;
  valueText: string;
  ariaLabel: string;
  placeholder?: string;
  inputRef?: (el: HTMLInputElement | null) => void;
  onSelect: (product: Product) => void;
  onCustomTextChange: (text: string) => void;
}

export function ProductCombobox({
  products,
  selectedProductId,
  valueText,
  ariaLabel,
  placeholder = 'Search by brand, code, name, or Urdu...',
  inputRef,
  onSelect,
  onCustomTextChange,
}: ProductComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(valueText);
  const [activeIndex, setActiveIndex] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const localInputRef = useRef<HTMLInputElement | null>(null);
  const listboxId = useId();

  useEffect(() => {
    setQuery(valueText);
  }, [valueText]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        (p.brand || '').toLowerCase().includes(q) ||
        (p.code || '').toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.urduName.toLowerCase().includes(q) ||
        (p.packing || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    );
  }, [products, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  const commitProduct = (product: Product) => {
    setQuery(product.name);
    setOpen(false);
    onSelect(product);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        setActiveIndex((idx) => (filtered.length > 0 ? (idx + 1) % filtered.length : 0));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open && filtered.length > 0) {
        setActiveIndex((idx) => (idx - 1 + filtered.length) % filtered.length);
      }
    } else if (e.key === 'Enter' && open && filtered.length > 0) {
      e.preventDefault();
      commitProduct(filtered[Math.min(activeIndex, filtered.length - 1)]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div ref={wrapperRef} className="relative w-full min-w-[210px]">
      <div className="relative flex items-center">
        <input
          ref={(el) => {
            localInputRef.current = el;
            inputRef?.(el);
          }}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          dir={containsUrdu(query) ? 'rtl' : 'ltr'}
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            onCustomTextChange(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full rounded-md border border-slate-300 bg-white py-2 pl-2.5 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20 ${
            containsUrdu(query) ? 'font-urdu' : ''
          }`}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle product list"
          onClick={() => {
            setOpen((prev) => !prev);
            localInputRef.current?.focus();
          }}
          className="absolute right-1.5 rounded p-1 text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
        >
          <ChevronDown className="h-4 w-4" />
        </button>
      </div>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute left-0 z-40 mt-1 max-h-64 w-full min-w-[300px] overflow-y-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
              No matching stock item. Keep typing to enter a custom line item.
            </li>
          ) : (
            filtered.map((product, index) => {
              const status = getStockStatus(product);
              const isSelected = product.id === selectedProductId;
              const isActive = index === activeIndex;
              const displayCode = product.code || product.sku;
              return (
                <li key={product.id} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitProduct(product);
                    }}
                    onMouseEnter={() => setActiveIndex(index)}
                    className={`flex w-full items-start justify-between gap-3 px-3 py-2 text-left text-sm transition-colors ${
                      isActive
                        ? 'bg-slate-100 dark:bg-slate-800'
                        : 'bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      {product.thumbnailDataUrl && (
                        <img
                          src={product.thumbnailDataUrl}
                          alt={product.name}
                          className="mt-0.5 h-7 w-7 shrink-0 rounded border border-slate-200 bg-white object-cover dark:border-slate-700"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {displayCode && (
                            <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {displayCode}
                            </span>
                          )}
                          {product.brand && (
                            <span className="shrink-0 rounded border border-blue-200 bg-blue-50/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-blue-800 dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-blue-300">
                              {product.brand}
                            </span>
                          )}
                          <span
                            dir={containsUrdu(product.name) ? 'rtl' : 'ltr'}
                            className={`truncate font-medium text-slate-900 dark:text-slate-100 ${
                              containsUrdu(product.name) ? 'font-urdu' : ''
                            }`}
                          >
                            {product.name}
                          </span>
                        </div>
                      {product.urduName && (
                        <div
                          dir="rtl"
                          lang="ur"
                          className="font-urdu truncate text-xs text-slate-600 dark:text-slate-400"
                        >
                          {product.urduName}
                        </div>
                      )}
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {product.category}
                          {product.packing ? ` · ${product.packing}` : ''} ·{' '}
                          <span
                            className={
                              status === 'out'
                                ? 'font-medium text-red-700 dark:text-red-400'
                                : status === 'low'
                                ? 'font-medium text-amber-700 dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-300'
                            }
                          >
                            Stock: {product.stockQty} {product.unit}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 font-mono text-xs font-medium text-slate-800 tabular-nums dark:text-slate-200">
                      {formatCurrency(product.rate)}
                    </div>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
