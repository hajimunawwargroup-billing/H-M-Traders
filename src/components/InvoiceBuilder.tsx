import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, History, Plus, ScanLine, Trash2 } from 'lucide-react';
import type { AppAccessMode, CompanyProfile, Invoice, Party, PaymentMode, Product } from '../types/models';
import {
  isWalkInCustomerId,
  validateStockForInvoice,
  type CreateInvoiceInput,
  type LineItemDraft,
} from '../store/stateActions';
import {
  normalizeMaxStaffDiscount,
  validateInvoiceDiscountForRole,
} from '../utils/accessControl';
import {
  calculateDiscountAmount,
  calculateDocumentTotals,
  calculateDueDate,
  calculateLineAmount,
  createId,
  formatCurrency,
  formatFixedAmount,
  getTodayIso,
  roundMoney,
} from '../utils/calculations';
import { numberToWords } from '../utils/numberToWords';
import { getCustomerLastRates } from '../utils/pricing';
import type { ManualBillDraftPrefill } from '../utils/billScanClient';
import {
  clampDiscountPercent,
  isQuantityTracked,
  resolveSaleLineDefaults,
  sanitizeKgPerPcs,
} from '../utils/wholesaleProduct';
import { ProductCombobox } from './ProductCombobox';
import { UrduText } from './UrduText';

interface InvoiceBuilderProps {
  company: CompanyProfile;
  customers: Party[];
  products: Product[];
  invoices: Invoice[];
  nextInvoiceNo: string;
  accessMode?: AppAccessMode;
  initialCustomerId?: string | null;
  initialProducts?: Product[];
  initialScanDraft?: ManualBillDraftPrefill | null;
  editingInvoice?: Invoice | null;
  onScanBillPhoto?: () => void;
  onCancel: () => void;
  onSave: (input: CreateInvoiceInput) => void;
}

function createEmptyRow(): LineItemDraft & { id: string } {
  return {
    id: createId('row'),
    productId: '',
    productName: '',
    urduName: '',
    unit: 'Pcs',
    quantity: 1,
    rate: 0,
    taxPercent: 0,
    discountPercent: 0,
    discount: 0,
    kgPerPcs: 0,
  };
}

export function InvoiceBuilder({
  company,
  customers,
  products,
  invoices,
  nextInvoiceNo,
  accessMode = 'owner',
  initialCustomerId,
  initialProducts,
  initialScanDraft,
  editingInvoice,
  onScanBillPhoto,
  onCancel,
  onSave,
}: InvoiceBuilderProps) {
  const isEditing = Boolean(editingInvoice);
  const today = getTodayIso();
  const initialSavedCustomer =
    editingInvoice && !isWalkInCustomerId(editingInvoice.customerId)
      ? customers.find((c) => c.id === editingInvoice.customerId) ?? null
      : initialScanDraft?.customerId
        ? customers.find((c) => c.id === initialScanDraft.customerId) ?? null
        : initialCustomerId
          ? customers.find((c) => c.id === initialCustomerId) ?? null
          : null;

  const [invoiceNo, setInvoiceNo] = useState(editingInvoice?.invoiceNo ?? nextInvoiceNo);
  const [customerId, setCustomerId] = useState(initialSavedCustomer?.id ?? '');
  const [customerInput, setCustomerInput] = useState(
    editingInvoice?.customerName ??
      initialSavedCustomer?.name ??
      initialScanDraft?.customerName ??
      '',
  );
  const [walkInAccountNo, setWalkInAccountNo] = useState(
    editingInvoice && isWalkInCustomerId(editingInvoice.customerId)
      ? editingInvoice.customerAccountNo
      : '',
  );
  const [walkInCity] = useState(initialScanDraft?.city ?? '');
  const [walkInPhone] = useState(initialScanDraft?.customerPhone ?? '');
  const [saveAsNewCustomer, setSaveAsNewCustomer] = useState(
    Boolean(!editingInvoice && !initialSavedCustomer && initialScanDraft?.saveAsNewCustomer),
  );
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [date, setDate] = useState(
    editingInvoice?.date ?? (initialScanDraft?.date || today),
  );
  const [termsDays, setTermsDays] = useState(
    String(
      editingInvoice?.termsDays ??
        initialSavedCustomer?.creditTermsDays ??
        company.defaultTermsDays,
    ),
  );
  const [rows, setRows] = useState<(LineItemDraft & { id: string })[]>(() => {
    if (editingInvoice && editingInvoice.items.length > 0) {
      return editingInvoice.items.map((item) => ({ ...item }));
    }
    if (initialScanDraft && initialScanDraft.rows.length > 0) {
      return initialScanDraft.rows.map((r) => ({
        id: r.id,
        productId: r.productId,
        productName: r.productName,
        urduName: r.urduName,
        unit: r.unit,
        quantity: r.quantity,
        rate: r.rate,
        taxPercent: r.taxPercent,
        discountPercent: r.discountPercent,
        discount: r.discount,
        kgPerPcs: r.kgPerPcs,
      }));
    }
    if (initialProducts && initialProducts.length > 0) {
      return initialProducts.map((product) => {
        const resolved = resolveSaleLineDefaults(product, 1);
        return {
          id: createId('row'),
          productId: product.id,
          productName: product.name,
          urduName: product.urduName,
          unit: product.unit || 'Pcs',
          quantity: 1,
          rate: resolved.rate,
          taxPercent: 0,
          discountPercent: resolved.discountPercent,
          discount: resolved.discount,
          kgPerPcs: sanitizeKgPerPcs(product.kgPerPcs),
        };
      });
    }
    return [createEmptyRow()];
  });
  const [notes, setNotes] = useState(editingInvoice?.notes ?? '');
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Cash');
  const [error, setError] = useState('');

  const productInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const qtyInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const numericTerms = Math.max(0, Number.parseInt(termsDays, 10) || 0);
  const dueDate = useMemo(() => calculateDueDate(date, numericTerms), [date, numericTerms]);
  const totals = useMemo(() => calculateDocumentTotals(rows), [rows]);
  const totalInWords = useMemo(() => numberToWords(totals.total), [totals.total]);
  const selectedCustomer = customers.find((c) => c.id === customerId);
  const filteredCustomers = useMemo(() => {
    const q = customerInput.trim().toLowerCase();
    if (!q) return customers.slice(0, 25);
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.urduName.toLowerCase().includes(q) ||
          (c.accountNo || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q),
      )
      .slice(0, 25);
  }, [customers, customerInput]);
  const isWalkInMode = !selectedCustomer && customerInput.trim().length > 0;
  const maxStaffDiscount = normalizeMaxStaffDiscount(company.maxStaffDiscountPercent);
  const discountValidation = useMemo(
    () =>
      validateInvoiceDiscountForRole(
        totals.subTotal,
        totals.totalDiscount,
        accessMode,
        maxStaffDiscount,
      ),
    [totals.subTotal, totals.totalDiscount, accessMode, maxStaffDiscount],
  );
  const cashReceivedNow = roundMoney(Math.max(0, Number(cashReceivedInput) || 0));
  const remainingUdhaar = roundMoney(Math.max(0, totals.total - cashReceivedNow));

  // Remember last selling rate per customer
  const customerLastRates = useMemo(
    () => getCustomerLastRates(customerId, invoices, editingInvoice?.id),
    [customerId, invoices, editingInvoice?.id],
  );

  const rowsWithDifferentLastRate = useMemo(
    () =>
      rows.filter((r) => {
        if (!r.productId) return false;
        const last = customerLastRates[r.productId];
        return last && last.rate !== r.rate;
      }),
    [rows, customerLastRates],
  );

  const handleSelectSavedCustomer = (nextCustomer: Party) => {
    setCustomerId(nextCustomer.id);
    setCustomerInput(nextCustomer.name);
    setWalkInAccountNo('');
    setSaveAsNewCustomer(false);
    setCustomerDropdownOpen(false);
    if (nextCustomer.creditTermsDays !== undefined) {
      setTermsDays(String(nextCustomer.creditTermsDays));
    }
  };

  const handleCustomerInputChange = (val: string) => {
    setCustomerInput(val);
    setCustomerDropdownOpen(true);
    if (selectedCustomer && selectedCustomer.name !== val) {
      setCustomerId('');
    }
  };

  const handleApplyCustomerLastRatesToAll = () => {
    setRows((prev) =>
      prev.map((row) => {
        if (!row.productId) return row;
        const last = customerLastRates[row.productId];
        if (!last) return row;
        const pct = clampDiscountPercent(last.discountPercent ?? row.discountPercent ?? 0);
        return {
          ...row,
          rate: last.rate,
          discountPercent: pct,
          discount: calculateDiscountAmount(row.quantity, last.rate, pct),
        };
      }),
    );
  };

  const updateRow = (rowId: string, patch: Partial<LineItemDraft>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const next = { ...r, ...patch };
        const pct = next.discountPercent ?? 0;
        if ('discountPercent' in patch) {
          next.discount = calculateDiscountAmount(next.quantity, next.rate, pct);
        } else if (('quantity' in patch || 'rate' in patch) && pct > 0) {
          next.discount = calculateDiscountAmount(next.quantity, next.rate, pct);
        }
        return next;
      }),
    );
  };

  const addRow = (focusNew = false) => {
    const fresh = createEmptyRow();
    setRows((prev) => [...prev, fresh]);
    if (focusNew) {
      requestAnimationFrame(() => {
        productInputRefs.current[fresh.id]?.focus();
      });
    }
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => (prev.length <= 1 ? [createEmptyRow()] : prev.filter((r) => r.id !== rowId)));
  };

  const handleSelectProduct = (rowId: string, product: Product) => {
    const lastRateInfo = customerLastRates[product.id];
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const resolved = resolveSaleLineDefaults(product, r.quantity, lastRateInfo);
        return {
          ...r,
          productId: product.id,
          productName: product.name,
          urduName: product.urduName,
          unit: product.unit || 'Pcs',
          rate: resolved.rate,
          discountPercent: resolved.discountPercent,
          discount: resolved.discount,
          kgPerPcs: sanitizeKgPerPcs(product.kgPerPcs),
        };
      }),
    );
    requestAnimationFrame(() => {
      qtyInputRefs.current[rowId]?.focus();
      qtyInputRefs.current[rowId]?.select();
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const typedCustomerName = customerInput.trim();
    if (!customerId && !typedCustomerName) {
      setError('Please select a customer or enter a walk-in customer name.');
      return;
    }
    const enteredRows = rows.filter((r) => r.productName.trim() !== '');
    if (enteredRows.length === 0) {
      setError('Add at least one item with a product name and quantity greater than 0.');
      return;
    }
    for (const r of enteredRows) {
      if (!Number.isFinite(r.quantity) || r.quantity <= 0) {
        setError(`Quantity for "${r.productName}" must be greater than 0.`);
        return;
      }
      if (!Number.isFinite(r.rate) || r.rate < 0) {
        setError(`Rate for "${r.productName}" cannot be negative.`);
        return;
      }
    }

    // Strictly block overselling tracked products
    const stockErrors = validateStockForInvoice(
      products,
      enteredRows,
      editingInvoice?.items ?? [],
    );
    if (stockErrors.length > 0) {
      const first = stockErrors[0];
      setError(
        `Cannot save — insufficient stock for "${first.productName}": requested ${first.requestedQty} ${first.unit}, only ${first.availableQty} ${first.unit} available.`,
      );
      return;
    }

    // Enforce Staff max discount percentage
    if (!discountValidation.ok) {
      setError(discountValidation.error || 'Discount exceeds permitted limit.');
      return;
    }

    if (!isEditing && cashReceivedNow > totals.total + 0.01) {
      setError('Cash received now cannot exceed the invoice total.');
      return;
    }

    setError('');
    onSave({
      invoiceNo,
      ...(selectedCustomer
        ? { customerId: selectedCustomer.id }
        : {
            customerId: 'walk-in',
            customerName: typedCustomerName,
            customerAccountNo: walkInAccountNo.trim(),
            customerPhone: walkInPhone.trim(),
            customerCity: walkInCity.trim(),
            saveAsNewCustomer: !isEditing && saveAsNewCustomer,
          }),
      date,
      termsDays: numericTerms,
      dueDate,
      items: enteredRows,
      notes,
      ...(!isEditing && cashReceivedNow > 0
        ? { cashReceivedNow, paymentMode }
        : {}),
      accessMode,
      maxStaffDiscountPercent: maxStaffDiscount,
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          handleSubmit(e);
        }
      }}
      className="space-y-6"
      noValidate
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back
          </button>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {isEditing ? `Edit Sales Invoice #${editingInvoice?.invoiceNo}` : 'New Sales Invoice'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEditing
                ? 'Stock adjusts automatically by the difference on save · Press Ctrl+Enter to save'
                : 'Stock deducts automatically on save · Customer last rates auto-fill'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isEditing && onScanBillPhoto && (
            <button
              type="button"
              onClick={onScanBillPhoto}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-blue-300 bg-blue-50/75 px-3.5 py-2.5 text-sm font-medium text-blue-800 hover:bg-blue-100/75 whitespace-nowrap dark:border-blue-800/80 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              Scan Bill Photo
            </button>
          )}
          <button
            type="submit"
            className="inline-flex items-center justify-center rounded-md bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            {isEditing ? 'Update & Preview Invoice' : 'Save & Preview Invoice'}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* Invoice Metadata */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <label
              htmlFor="inv-customer"
              className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              <span>Customer / Walk-in Name</span>
              {isWalkInMode && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                  Walk-in / Cash
                </span>
              )}
            </label>
            <input
              id="inv-customer"
              type="text"
              autoComplete="off"
              data-testid="invoice-customer-combobox"
              value={customerInput}
              onFocus={() => setCustomerDropdownOpen(true)}
              onBlur={() => {
                window.setTimeout(() => setCustomerDropdownOpen(false), 160);
              }}
              onChange={(e) => handleCustomerInputChange(e.target.value)}
              placeholder="Search saved customer or type Walk-in name..."
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
            {customerDropdownOpen && (filteredCustomers.length > 0 || customerInput.trim()) && (
              <div
                role="listbox"
                aria-label="Saved customers"
                className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900"
              >
                {filteredCustomers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={customerId === c.id}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSavedCustomer(c);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-blue-50 dark:hover:bg-slate-800 ${
                      customerId === c.id
                        ? 'bg-blue-50 font-semibold text-blue-900 dark:bg-blue-950/60 dark:text-blue-200'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <span className="truncate">
                      {c.name}
                      {c.phone ? (
                        <span className="ml-1.5 font-normal text-slate-500">{c.phone}</span>
                      ) : null}
                    </span>
                    {c.accountNo && (
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        #{c.accountNo}
                      </span>
                    )}
                  </button>
                ))}
                {!selectedCustomer && customerInput.trim() && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setCustomerId('');
                      setCustomerDropdownOpen(false);
                    }}
                    className="w-full border-t border-slate-100 bg-amber-50/70 px-3 py-2 text-left text-xs font-medium text-amber-900 hover:bg-amber-100/70 dark:border-slate-800 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    Use walk-in name: <strong>&ldquo;{customerInput.trim()}&rdquo;</strong>
                  </button>
                )}
              </div>
            )}

            {selectedCustomer ? (
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Account No:{' '}
                <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
                  {selectedCustomer.accountNo}
                </span>
                {selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ''}
                {Object.keys(customerLastRates).length > 0 && (
                  <span className="ml-1.5 text-blue-700 dark:text-blue-400">
                    · {Object.keys(customerLastRates).length} remembered{' '}
                    {Object.keys(customerLastRates).length === 1 ? 'rate' : 'rates'}
                  </span>
                )}
              </p>
            ) : isWalkInMode ? (
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="inv-walkin-acc" className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    Account No:
                  </label>
                  <input
                    id="inv-walkin-acc"
                    type="text"
                    value={walkInAccountNo}
                    onChange={(e) => setWalkInAccountNo(e.target.value)}
                    placeholder="Walk-in"
                    className="w-24 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                {!isEditing && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={saveAsNewCustomer}
                      onChange={(e) => setSaveAsNewCustomer(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-700"
                    />
                    Save to Customers
                  </label>
                )}
              </div>
            ) : null}
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="inv-no"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Inv No.
            </label>
            <input
              id="inv-no"
              type="text"
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="inv-date"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Date
            </label>
            <input
              id="inv-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>

          <div className="md:col-span-1">
            <label
              htmlFor="inv-terms"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Term Days
            </label>
            <input
              id="inv-terms"
              type="number"
              min="0"
              value={termsDays}
              onChange={(e) => setTermsDays(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="inv-due"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Due Date
            </label>
            <input
              id="inv-due"
              type="date"
              value={dueDate}
              readOnly
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400"
            />
          </div>
        </div>

        {selectedCustomer && rowsWithDifferentLastRate.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
            <span className="inline-flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {selectedCustomer.name} has previous selling rates on {rowsWithDifferentLastRate.length}{' '}
              {rowsWithDifferentLastRate.length === 1 ? 'item' : 'items'} in this invoice.
            </span>
            <button
              type="button"
              onClick={handleApplyCustomerLastRatesToAll}
              className="font-semibold text-blue-700 hover:underline dark:text-blue-300"
            >
              Apply last rates
            </button>
          </div>
        )}
      </section>

      {/* Dynamic Line Items Table */}
      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto lg:overflow-visible">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <th className="w-12 px-3 py-3 font-medium">SrNo</th>
                <th className="px-3 py-3 font-medium">Product Name</th>
                <th className="w-24 px-3 py-3 text-right font-medium">Quantity</th>
                <th className="w-32 px-3 py-3 text-right font-medium">Rate</th>
                <th className="w-20 px-3 py-3 text-right font-medium">Dis %</th>
                <th className="w-28 px-3 py-3 text-right font-medium">Discount</th>
                <th className="w-32 px-3 py-3 text-right font-medium">Amount</th>
                <th className="w-12 px-2 py-3 text-center font-medium">
                  <span className="sr-only">Remove row</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((row, idx) => {
                const calc = calculateLineAmount(row.quantity, row.rate, 0, row.discount);
                const stockProduct = products.find((p) => p.id === row.productId);
                const originalQtyInEdit = editingInvoice
                  ? editingInvoice.items
                      .filter((i) => i.productId === row.productId)
                      .reduce((s, i) => s + i.quantity, 0)
                  : 0;
                const availableStock = stockProduct ? stockProduct.stockQty + originalQtyInEdit : null;
                const exceedsStock =
                  stockProduct !== undefined &&
                  isQuantityTracked(stockProduct) &&
                  availableStock !== null &&
                  row.quantity > availableStock;
                const lastRate = row.productId ? customerLastRates[row.productId] : undefined;

                return (
                  <tr key={row.id} className="align-top">
                    <td className="px-3 py-3 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-2.5">
                      <ProductCombobox
                        products={products}
                        selectedProductId={row.productId}
                        valueText={row.productName}
                        ariaLabel={`Product for row ${idx + 1}`}
                        inputRef={(el) => {
                          productInputRefs.current[row.id] = el;
                        }}
                        onSelect={(product) => handleSelectProduct(row.id, product)}
                        onCustomTextChange={(text) =>
                          updateRow(row.id, {
                            productId: '',
                            productName: text,
                            urduName: '',
                            kgPerPcs: 0,
                          })
                        }
                      />
                      {row.urduName && (
                        <div className="mt-1">
                          <UrduText
                            text={row.urduName}
                            className="text-xs text-slate-500 dark:text-slate-400"
                          />
                        </div>
                      )}
                      {lastRate && (
                        <p className="mt-1 text-[11px] text-blue-700 dark:text-blue-400">
                          Last rate for {selectedCustomer?.name}:{' '}
                          <span className="font-mono font-medium">
                            {formatCurrency(lastRate.rate)}
                          </span>{' '}
                          (Inv #{lastRate.invoiceNo})
                          {stockProduct && stockProduct.rate !== row.rate && (
                            <button
                              type="button"
                              onClick={() =>
                                updateRow(row.id, {
                                  rate: stockProduct.rate,
                                  discountPercent: clampDiscountPercent(
                                    stockProduct.defaultSaleDiscount,
                                  ),
                                })
                              }
                              className="ml-2 underline hover:text-blue-900 dark:hover:text-blue-200"
                            >
                              Use catalog {formatCurrency(stockProduct.rate)}
                            </button>
                          )}
                        </p>
                      )}
                      {exceedsStock && stockProduct && (
                        <p
                          data-testid="oversell-warning"
                          className="mt-1 text-xs font-semibold text-red-700 dark:text-red-400"
                        >
                          Insufficient stock — only {availableStock} {stockProduct.unit} available (overselling blocked)
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        ref={(el) => {
                          qtyInputRefs.current[row.id] = el;
                        }}
                        type="number"
                        min="0"
                        step="any"
                        aria-label={`Quantity for row ${idx + 1}`}
                        value={row.quantity}
                        onChange={(e) => updateRow(row.id, { quantity: Number(e.target.value) || 0 })}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                      />
                      <div className="mt-1 text-right text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {row.unit || 'Pcs'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        aria-label={`Rate for row ${idx + 1}`}
                        value={row.rate}
                        onChange={(e) => updateRow(row.id, { rate: Number(e.target.value) || 0 })}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        aria-label={`Discount percent for row ${idx + 1}`}
                        value={row.discountPercent ?? 0}
                        onChange={(e) =>
                          updateRow(row.id, { discountPercent: Number(e.target.value) || 0 })
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        aria-label={`Discount for row ${idx + 1}`}
                        value={row.discount}
                        onChange={(e) =>
                          updateRow(row.id, {
                            discountPercent: 0,
                            discount: Number(e.target.value) || 0,
                          })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (idx === rows.length - 1) {
                              addRow(true);
                            } else {
                              const nextId = rows[idx + 1].id;
                              productInputRefs.current[nextId]?.focus();
                            }
                          }
                        }}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
                      />
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                      {formatFixedAmount(calc.amount)}
                    </td>
                    <td className="px-2 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => removeRow(row.id)}
                        aria-label={`Remove row ${idx + 1}`}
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

        <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => addRow(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Line Item
          </button>
        </div>
      </section>

      {/* Notes & Summary */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <label
            htmlFor="inv-notes"
            className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Notes / Delivery Remarks (Optional)
          </label>
          <textarea
            id="inv-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Leave blank for clean print matching standard H.M Traders invoice..."
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
          />
          <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total in Words</p>
            <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
              {totalInWords}
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span>Sub Total</span>
              <span className="font-mono text-slate-900 tabular-nums dark:text-slate-100">
                {formatFixedAmount(totals.subTotal)}
              </span>
            </div>
            {totals.totalDiscount > 0 && (
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>
                  Total Discount ({discountValidation.effectivePercent.toFixed(1)}%)
                </span>
                <span
                  className={`font-mono tabular-nums ${
                    discountValidation.ok
                      ? 'text-slate-900 dark:text-slate-100'
                      : 'font-semibold text-red-700 dark:text-red-400'
                  }`}
                >
                  -{formatFixedAmount(totals.totalDiscount)}
                </span>
              </div>
            )}
            {accessMode === 'staff' && (
              <div className="flex items-center justify-between rounded border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                <span>Staff Max Discount Limit</span>
                <span className="font-mono font-semibold">{maxStaffDiscount}%</span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-lg font-bold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              <span>Total</span>
              <span className="font-mono tabular-nums">Rs. {formatFixedAmount(totals.total)}</span>
            </div>

            {!isEditing && (
              <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="inv-cash-received"
                    className="text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Cash / Received Now (Rs.)
                  </label>
                  <button
                    type="button"
                    onClick={() => setCashReceivedInput(String(totals.total))}
                    className="text-[11px] font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Full Cash
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    id="inv-cash-received"
                    data-testid="inv-cash-received-input"
                    type="number"
                    min="0"
                    max={totals.total}
                    step="any"
                    value={cashReceivedInput}
                    onChange={(e) => setCashReceivedInput(e.target.value)}
                    placeholder="0 = Full Udhaar"
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <select
                    aria-label="Payment mode for received amount"
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Remaining Credit (Udhaar)
                  </span>
                  <span
                    data-testid="inv-remaining-udhaar"
                    className={`font-mono font-semibold tabular-nums ${
                      remainingUdhaar > 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {remainingUdhaar > 0 ? `Rs. ${formatFixedAmount(remainingUdhaar)}` : 'Paid in Full'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="invoice-submit-btn"
              className="rounded-md bg-blue-700 px-5 py-2 text-sm font-medium text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              {isEditing ? 'Update & Preview' : 'Save & Preview'}
            </button>
          </div>
        </div>
      </section>
    </form>
  );
}
