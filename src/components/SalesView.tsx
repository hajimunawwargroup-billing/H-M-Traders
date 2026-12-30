import { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  Loader2,
  Pencil,
  RotateCcw,
  ScanLine,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  AppAccessMode,
  BillPhotoSubmission,
  CompanyProfile,
  Invoice,
  Party,
  Product,
  SalesReturn,
} from '../types/models';
import type { CreateInvoiceInput } from '../store/stateActions';
import { extractDistinctCreators, getRolePermissions } from '../utils/accessControl';
import { formatCurrency, formatDisplayDate, getNextNumber } from '../utils/calculations';
import {
  getSelectedInvoices,
  sendInvoiceToCustomer,
  toggleSelectAllIds,
  toggleSelectionId,
} from '../utils/customerSend';
import { buildInvoicesCsv, triggerFileDownload } from '../utils/exportBackup';
import { downloadCombinedInvoicesPdf } from '../utils/pdfExport';
import {
  matchScannedBillToDraft,
  parseManualBillScanResult,
  type ManualBillDraftPrefill,
} from '../utils/billScanClient';
import { InvoiceBuilder } from './InvoiceBuilder';
import { InvoicePrintView } from './InvoicePrintView';
import { ApprovalBadge, RolePill } from './ApprovalBadge';

export type SalesSubView = 'list' | 'new' | 'edit' | 'preview';

interface SalesViewProps {
  mode: SalesSubView;
  selectedInvoiceId: string | null;
  initialCustomerId?: string | null;
  initialProducts?: Product[];
  activeBillPhoto?: BillPhotoSubmission | null;
  onClearActiveBillPhoto?: () => void;
  accessMode?: AppAccessMode;
  userRole?: import('../types/models').UserRole;
  company: CompanyProfile;
  invoices: Invoice[];
  salesReturns: SalesReturn[];
  customers: Party[];
  products: Product[];
  onChangeMode: (mode: SalesSubView, invoiceId?: string | null) => void;
  onCreateInvoice: (input: CreateInvoiceInput) => void;
  onUpdateInvoice: (invoiceId: string, input: CreateInvoiceInput) => void;
  onUpdateCompanySignatures?: (
    patch: Pick<
      CompanyProfile,
      'preparedByName' | 'preparedByLabel' | 'approvedByName' | 'approvedByLabel'
    >,
  ) => void;
  onDeleteInvoice: (invoice: Invoice) => void;
  onOpenReturnModal: (invoice: Invoice) => void;
  onDeleteSalesReturn: (salesReturn: SalesReturn) => void;
  onEditCompany: () => void;
  onScanBillPhoto?: () => void;
  onOpenSendQueue?: (selectedInvoices: Invoice[]) => void;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
}

export function SalesView({
  mode,
  selectedInvoiceId,
  initialCustomerId,
  initialProducts,
  activeBillPhoto = null,
  onClearActiveBillPhoto,
  accessMode = 'owner',
  userRole,
  company,
  invoices,
  salesReturns,
  customers,
  products,
  onChangeMode,
  onCreateInvoice,
  onUpdateInvoice,
  onUpdateCompanySignatures,
  onDeleteInvoice,
  onOpenReturnModal,
  onDeleteSalesReturn,
  onEditCompany,
  onScanBillPhoto,
  onOpenSendQueue,
  onToast,
}: SalesViewProps) {
  const perms = getRolePermissions(accessMode, company.maxStaffDiscountPercent, userRole);
  const [search, setSearch] = useState('');
  const [staffFilter, setStaffFilter] = useState('all');
  const [listTab, setListTab] = useState<'invoices' | 'returns'>('invoices');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkPdfBusy, setBulkPdfBusy] = useState(false);
  const [sendingRowId, setSendingRowId] = useState<string | null>(null);
  const [manualScanBusy, setManualScanBusy] = useState(false);
  const [scanDraft, setScanDraft] = useState<ManualBillDraftPrefill | null>(null);
  const [scanDraftNonce, setScanDraftNonce] = useState(0);
  const manualBillInputRef = useRef<HTMLInputElement>(null);

  const handleManualBillPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setManualScanBusy(true);
    try {
      const { compressBillPhotoFile } = await import('../utils/billPhotoCompress');
      const compressed = await compressBillPhotoFile(file, 1280, 0.75);
      const res = await fetch('/api/scan-bill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: compressed.base64Data,
          mimeType: compressed.mimeType,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === 'string'
            ? payload.error
            : 'Could not scan manual bill photo.',
        );
      }
      const parsed = parseManualBillScanResult(payload);
      const draft = matchScannedBillToDraft(parsed, products, customers);
      setScanDraft(draft);
      setScanDraftNonce((n) => n + 1);
      onChangeMode('new', null);
      onToast?.(
        `Scanned ${draft.totalScannedItems} item(s) (${draft.matchedCount} matched in catalog). Review & save.`,
      );
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Manual bill photo scan failed.',
        'error',
      );
    } finally {
      setManualScanBusy(false);
    }
  };

  const creatorOptions = useMemo(
    () => extractDistinctCreators([...invoices, ...salesReturns]),
    [invoices, salesReturns],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (accessMode === 'owner' && staffFilter !== 'all' && inv.createdBy !== staffFilter) {
        return false;
      }
      if (!q) return true;
      return (
        inv.invoiceNo.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.items.some(
          (i) =>
            i.productName.toLowerCase().includes(q) || i.urduName.toLowerCase().includes(q),
        )
      );
    });
  }, [invoices, search, accessMode, staffFilter]);

  const filteredReturns = useMemo(() => {
    const q = search.trim().toLowerCase();
    return salesReturns.filter((sr) => {
      if (accessMode === 'owner' && staffFilter !== 'all' && sr.createdBy !== staffFilter) {
        return false;
      }
      if (!q) return true;
      return (
        sr.returnNo.toLowerCase().includes(q) ||
        sr.invoiceNo.toLowerCase().includes(q) ||
        sr.customerName.toLowerCase().includes(q) ||
        sr.reason.toLowerCase().includes(q)
      );
    });
  }, [salesReturns, search, accessMode, staffFilter]);

  const selectedInvoice = invoices.find((inv) => inv.id === selectedInvoiceId) ?? null;

  const handleScanActiveBillPhoto = async () => {
    if (!activeBillPhoto?.imageDataUrl) return;
    setManualScanBusy(true);
    try {
      const res = await fetch('/api/scan-bill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: activeBillPhoto.imageDataUrl,
          mimeType: 'image/jpeg',
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === 'string'
            ? payload.error
            : 'Could not scan shared bill photo.',
        );
      }
      const parsed = parseManualBillScanResult(payload);
      const draft = matchScannedBillToDraft(parsed, products, customers);
      setScanDraft(draft);
      setScanDraftNonce((n) => n + 1);
      onToast?.(
        `Scanned ${draft.totalScannedItems} item(s) (${draft.matchedCount} matched). Review & save.`,
      );
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Shared bill photo scan failed.',
        'error',
      );
    } finally {
      setManualScanBusy(false);
    }
  };

  if (mode === 'new') {
    const nextNo = getNextNumber('', invoices.map((i) => i.invoiceNo), 11);
    const prefillKey = scanDraft
      ? `scan-${scanDraftNonce}`
      : activeBillPhoto
        ? `photo-${activeBillPhoto.id}`
        : initialProducts && initialProducts.length > 0
          ? `sel-${initialProducts.map((p) => p.id).join('-')}`
          : (initialCustomerId ?? 'new-default');
    return (
      <div className="space-y-4">
        {activeBillPhoto && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/70 p-3 text-xs dark:border-amber-800/70 dark:bg-amber-950/35">
            <div className="flex items-center gap-3">
              <img
                src={activeBillPhoto.imageDataUrl}
                alt={activeBillPhoto.customerHint || 'Shared bill photo'}
                className="h-14 w-14 rounded-md border border-amber-300 object-cover dark:border-amber-700"
              />
              <div>
                <div className="font-bold text-amber-900 dark:text-amber-200">
                  Shared Bill Photo · {activeBillPhoto.createdByName}
                </div>
                <div className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                  {[activeBillPhoto.customerHint, activeBillPhoto.cityHint, activeBillPhoto.note]
                    .filter(Boolean)
                    .join(' · ') || 'Review photo & create invoice below'}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={manualScanBusy}
                onClick={() => void handleScanActiveBillPhoto()}
                className="inline-flex items-center gap-1.5 rounded-md bg-purple-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-800 disabled:opacity-60"
              >
                {manualScanBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {manualScanBusy ? 'Scanning…' : 'Auto-Fill via AI Scan'}
              </button>
              {onClearActiveBillPhoto && (
                <button
                  type="button"
                  onClick={onClearActiveBillPhoto}
                  className="rounded-md border border-amber-400 bg-white px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        )}
        <InvoiceBuilder
          key={prefillKey}
          company={company}
          customers={customers}
          products={products}
          invoices={invoices}
          nextInvoiceNo={nextNo}
          accessMode={accessMode}
          initialCustomerId={initialCustomerId}
          initialProducts={initialProducts}
          initialScanDraft={scanDraft}
          onScanBillPhoto={onScanBillPhoto}
          onCancel={() => {
            setScanDraft(null);
            onClearActiveBillPhoto?.();
            onChangeMode('list', null);
          }}
          onSave={(input) => {
            setScanDraft(null);
            onCreateInvoice(input);
          }}
        />
      </div>
    );
  }

  if (mode === 'edit' && selectedInvoice && perms.canEditSavedInvoice) {
    return (
      <InvoiceBuilder
        key={`edit-${selectedInvoice.id}`}
        company={company}
        customers={customers}
        products={products}
        invoices={invoices}
        nextInvoiceNo={selectedInvoice.invoiceNo}
        accessMode={accessMode}
        editingInvoice={selectedInvoice}
        onCancel={() => onChangeMode('preview', selectedInvoice.id)}
        onSave={(input) => onUpdateInvoice(selectedInvoice.id, input)}
      />
    );
  }

  if ((mode === 'preview' || mode === 'edit') && selectedInvoice) {
    const customerRecord = customers.find((c) => c.id === selectedInvoice.customerId);
    return (
      <InvoicePrintView
        invoice={selectedInvoice}
        company={company}
        products={products}
        customerEmail={customerRecord?.email ?? ''}
        accessMode={accessMode}
        onBack={() => onChangeMode('list', null)}
        onEditInvoice={(inv) => onChangeMode('edit', inv.id)}
        onInlineSaveInvoice={onUpdateInvoice}
        onUpdateCompanySignatures={onUpdateCompanySignatures}
        onRecordReturn={onOpenReturnModal}
        onEditCompany={onEditCompany}
        onDelete={onDeleteInvoice}
        onToast={onToast}
      />
    );
  }

  const totalBilled = filtered.reduce((sum, inv) => sum + inv.total, 0);
  const totalReturned = filteredReturns.reduce((sum, sr) => sum + sr.total, 0);
  const visibleIds = filtered.map((inv) => inv.id);
  const selectedInvoices = getSelectedInvoices(invoices, selectedIds);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const handleBulkDownloadPdfs = async () => {
    const targetList = selectedInvoices.length > 0 ? selectedInvoices : filtered;
    if (targetList.length === 0) return;
    setBulkPdfBusy(true);
    try {
      const filename = await downloadCombinedInvoicesPdf(
        targetList,
        company,
        selectedInvoices.length > 0 ? 'Selected' : 'Filtered',
      );
      onToast?.(`Saved combined PDF: ${filename}`);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not export bulk PDF.',
        'error',
      );
    } finally {
      setBulkPdfBusy(false);
    }
  };

  const handleQuickSendRow = async (inv: Invoice) => {
    setSendingRowId(inv.id);
    try {
      const party = customers.find((c) => c.id === inv.customerId);
      const result = await sendInvoiceToCustomer(
        inv,
        company,
        null,
        party?.phone || inv.customerPhone,
      );
      if (result.method === 'desktop_whatsapp') {
        onToast?.(
          result.copiedToClipboard
            ? 'Invoice picture copied — press Ctrl+V in WhatsApp chat (PNG also saved)'
            : 'Invoice picture (.png) saved — attach it in the opened WhatsApp chat',
        );
      } else if (result.method === 'native_share') {
        onToast?.(`Shared Invoice #${inv.invoiceNo} picture`);
      }
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not prepare invoice picture.',
        'error',
      );
    } finally {
      setSendingRowId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Sales &amp; Invoices
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {filtered.length} {filtered.length === 1 ? 'invoice' : 'invoices'} · Total billed{' '}
            <span className="font-mono font-medium text-slate-900 tabular-nums dark:text-slate-100">
              {formatCurrency(totalBilled)}
            </span>
            {salesReturns.length > 0 && (
              <>
                {' · '}Returns{' '}
                <span className="font-mono font-medium text-amber-700 tabular-nums dark:text-amber-400">
                  {formatCurrency(totalReturned)}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                const { buildSalesWorkbook, downloadWorkbook } = await import(
                  '../utils/excelExport'
                );
                const wb = buildSalesWorkbook(filtered, company);
                downloadWorkbook(wb, 'hm-traders-sales-invoices.xlsx');
                onToast?.('Saved hm-traders-sales-invoices.xlsx');
              } catch (err) {
                onToast?.(
                  err instanceof Error ? err.message : 'Failed to export sales Excel report.',
                  'error',
                );
              }
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50/70 px-3.5 py-2.5 text-sm font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => {
              const csv = buildInvoicesCsv(filtered);
              triggerFileDownload('hm-traders-invoices.csv', csv, 'text/csv;charset=utf-8');
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            Export CSV
          </button>
          {perms.canCreateInvoice && (
            <>
              <input
                ref={manualBillInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => void handleManualBillPhotoChange(e)}
                className="hidden"
                aria-label="Capture or select manual bill photo"
              />
              <button
                type="button"
                disabled={manualScanBusy}
                onClick={() => manualBillInputRef.current?.click()}
                data-testid="scan-manual-bill-photo-btn"
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-purple-300 bg-purple-50/80 px-3.5 py-2.5 text-sm font-medium text-purple-800 hover:bg-purple-100 disabled:opacity-60 whitespace-nowrap dark:border-purple-800/80 dark:bg-purple-950/50 dark:text-purple-300 dark:hover:bg-purple-950"
              >
                {manualScanBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Camera className="h-4 w-4" aria-hidden="true" />
                )}
                {manualScanBusy ? 'Scanning Bill…' : 'Scan Manual Bill Photo'}
              </button>
            </>
          )}
          {onScanBillPhoto && perms.canCreateInvoice && (
            <button
              type="button"
              onClick={onScanBillPhoto}
              data-testid="sales-scan-bill-btn"
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-blue-300 bg-blue-50/75 px-3.5 py-2.5 text-sm font-medium text-blue-800 hover:bg-blue-100/75 whitespace-nowrap dark:border-blue-800/80 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              Scan Bill Photo
            </button>
          )}
          <button
            type="button"
            onClick={() => onChangeMode('new', null)}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            New Invoice
          </button>
        </div>
      </div>

      {/* Search, Staff Filter & Invoices/Returns Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
            <input
              type="search"
              data-global-search="true"
              aria-label="Search invoices and returns"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice no., customer, or item..."
              className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/20"
            />
          </div>
          {accessMode === 'owner' && creatorOptions.length > 0 && (
            <select
              aria-label="Filter sales by staff user"
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:border-blue-500"
            >
              <option value="all">All Staff / Users</option>
              {creatorOptions.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div
          className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900"
          role="tablist"
          aria-label="Sales records view"
        >
          <button
            type="button"
            role="tab"
            aria-selected={listTab === 'invoices'}
            onClick={() => setListTab('invoices')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              listTab === 'invoices'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Sales Invoices ({invoices.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listTab === 'returns'}
            onClick={() => setListTab('returns')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              listTab === 'returns'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Sales Returns ({salesReturns.length})
          </button>
        </div>
      </div>

      {listTab === 'invoices' ? (
        <div className="space-y-3">
          {selectedInvoices.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/75 px-4 py-2.5 text-xs dark:border-blue-900/70 dark:bg-blue-950/40">
              <div className="font-semibold text-blue-900 dark:text-blue-200">
                {selectedInvoices.length}{' '}
                {selectedInvoices.length === 1 ? 'invoice' : 'invoices'} selected
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bulkPdfBusy}
                  onClick={handleBulkDownloadPdfs}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {bulkPdfBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Bulk Download PDFs
                </button>
                {onOpenSendQueue && (
                  <button
                    type="button"
                    onClick={() => onOpenSendQueue(selectedInvoices)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    Send Selected ({selectedInvoices.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="rounded-md px-2 py-1.5 font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {filtered.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <p className="text-sm text-slate-600 dark:text-slate-400">No invoices found.</p>
                <button
                  type="button"
                  onClick={() => onChangeMode('new', null)}
                  className="mt-3 rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                >
                  Create Invoice
                </button>
              </div>
            ) : (
              <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <th className="w-10 px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label="Select all visible invoices"
                        checked={allVisibleSelected}
                        onChange={() =>
                          setSelectedIds((prev) => toggleSelectAllIds(prev, visibleIds))
                        }
                        className="h-4 w-4 rounded border-slate-300 accent-blue-700"
                      />
                    </th>
                    <th className="px-4 py-3 font-medium">Invoice No.</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">Due Date</th>
                    <th className="px-4 py-3 text-right font-medium">Items</th>
                    <th className="px-4 py-3 text-right font-medium">Total</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.map((inv) => {
                    const isChecked = selectedIds.includes(inv.id);
                    const isRowSending = sendingRowId === inv.id;
                    return (
                      <tr
                        key={inv.id}
                        className={`transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50 ${
                          isChecked ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
                        }`}
                      >
                        <td className="px-3 py-3 text-center">
                          <input
                            type="checkbox"
                            aria-label={`Select invoice ${inv.invoiceNo}`}
                            checked={isChecked}
                            onChange={() =>
                              setSelectedIds((prev) => toggleSelectionId(prev, inv.id))
                            }
                            className="h-4 w-4 rounded border-slate-300 accent-blue-700"
                          />
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-medium tabular-nums">
                          <button
                            type="button"
                            onClick={() => onChangeMode('preview', inv.id)}
                            className="text-blue-700 hover:underline dark:text-blue-400"
                          >
                            {inv.invoiceNo}
                          </button>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{inv.customerName}</span>
                            <ApprovalBadge
                              status={inv.approvalStatus}
                              rejectionReason={inv.rejectionReason}
                              compact
                            />
                          </div>
                          {inv.createdByName && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                              <span>by {inv.createdByName}</span>
                              {inv.createdByRole && <RolePill role={inv.createdByRole} />}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap dark:text-slate-400">
                          {formatDisplayDate(inv.date)}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap dark:text-slate-400">
                          {formatDisplayDate(inv.dueDate)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                          {inv.items.length}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap dark:text-slate-100">
                          {formatCurrency(inv.total)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isRowSending}
                              onClick={() => handleQuickSendRow(inv)}
                              aria-label={`Send invoice ${inv.invoiceNo} to customer`}
                              title="Send to Customer (PDF + WhatsApp)"
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                            >
                              {isRowSending ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Send className="h-3.5 w-3.5" />
                              )}
                              <span>Send</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onChangeMode('preview', inv.id)}
                              aria-label={`View and print ${inv.invoiceNo}`}
                              title="Preview / Gate Pass"
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            {perms.canEditSavedInvoice && (
                              <button
                                type="button"
                                onClick={() => onChangeMode('edit', inv.id)}
                                aria-label={`Edit invoice ${inv.invoiceNo}`}
                                title="Edit Invoice"
                                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                            )}
                            {perms.canRecordReturn && (
                              <button
                                type="button"
                                onClick={() => onOpenReturnModal(inv)}
                                aria-label={`Record return for invoice ${inv.invoiceNo}`}
                                title="Record Sales Return"
                                className="rounded p-1.5 text-slate-500 hover:bg-amber-50 hover:text-amber-700 dark:text-slate-400 dark:hover:bg-amber-950/60 dark:hover:text-amber-400"
                              >
                                <RotateCcw className="h-4 w-4" />
                              </button>
                            )}
                            {perms.canDeleteRecords && (
                              <button
                                type="button"
                                onClick={() => onDeleteInvoice(inv)}
                                aria-label={`Delete ${inv.invoiceNo}`}
                                title="Delete Invoice"
                                className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {filteredReturns.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No sales returns recorded yet. Click the return icon on any invoice to issue a credit note.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">Return No.</th>
                  <th className="px-4 py-3 font-medium">Ref Inv</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Reason</th>
                  <th className="px-4 py-3 text-right font-medium">Credit Amount</th>
                  <th className="px-4 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredReturns.map((sr) => (
                  <tr
                    key={sr.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                  >
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-amber-800 tabular-nums dark:text-amber-400">
                      {sr.returnNo}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums dark:text-slate-400">
                      Inv #{sr.invoiceNo}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      <div>{sr.customerName}</div>
                      {sr.createdByName && (
                        <div className="mt-0.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          by {sr.createdByName}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap dark:text-slate-400">
                      {formatDisplayDate(sr.date)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                            sr.condition === 'damaged'
                              ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                          }`}
                        >
                          {sr.condition === 'damaged' ? 'Damaged' : 'Resellable'}
                        </span>
                        <span>{sr.reason}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-emerald-700 tabular-nums whitespace-nowrap dark:text-emerald-400">
                      {formatCurrency(sr.total)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {perms.canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => onDeleteSalesReturn(sr)}
                          aria-label={`Delete return ${sr.returnNo}`}
                          className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
