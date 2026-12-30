import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  FileSpreadsheet,
  Loader2,
  Mail,
  MessageCircle,
  Minus,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Send,
  Settings,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { AppAccessMode, CompanyProfile, Invoice, LineItem, Product } from '../types/models';
import type { CreateInvoiceInput } from '../store/stateActions';
import {
  DEFAULT_LETTERHEAD_PATH,
  DEFAULT_LOGO_PATH,
  isLegacyLetterheadPath,
} from '../store/seedData';
import { getRolePermissions } from '../utils/accessControl';
import {
  calculateDiscountAmount,
  calculateDocumentTotals,
  calculateDueDate,
  calculateLineAmount,
  createId,
  formatFixedAmount,
  formatInvoiceDate,
  roundMoney,
} from '../utils/calculations';
import {
  clampInvoiceFontSize,
  DEFAULT_INVOICE_TYPOGRAPHY,
  INVOICE_FONT_FAMILIES,
  INVOICE_FONT_STEP,
  loadInvoiceTypography,
  MAX_INVOICE_FONT_SIZE,
  MIN_INVOICE_FONT_SIZE,
  resolveInvoiceFontStack,
  saveInvoiceTypography,
  type InvoiceFontFamilyId,
  type InvoiceTypographyPrefs,
} from '../utils/invoiceTypography';
import { numberToWords } from '../utils/numberToWords';
import {
  buildInvoiceEmailUrl,
  openExternalLinkSafely,
  sendInvoiceToCustomer,
} from '../utils/customerSend';
import {
  buildPdfFilename,
  downloadElementAsA4Pdf,
  generateInvoicePdfFile,
  triggerBlobDownload,
} from '../utils/pdfExport';
import { calculateShipmentWeight, formatWeightKg } from '../utils/wholesaleProduct';
import { BrandLogo } from './BrandLogo';
import { WhatsAppShareModal } from './WhatsAppShareModal';

interface InvoicePrintViewProps {
  invoice: Invoice;
  company: CompanyProfile;
  products?: Product[];
  customerEmail?: string;
  accessMode?: AppAccessMode;
  onBack: () => void;
  onEditInvoice: (invoice: Invoice) => void;
  onInlineSaveInvoice?: (invoiceId: string, input: CreateInvoiceInput) => void;
  onUpdateCompanySignatures?: (
    patch: Pick<
      CompanyProfile,
      'preparedByName' | 'preparedByLabel' | 'approvedByName' | 'approvedByLabel'
    >,
  ) => void;
  onRecordReturn: (invoice: Invoice) => void;
  onEditCompany: () => void;
  onDelete: (invoice: Invoice) => void;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
}

type PrintDocMode = 'invoice' | 'challan';

interface PreviewDraft {
  invoiceNo: string;
  customerName: string;
  customerAccountNo: string;
  date: string;
  termsDays: number;
  dueDate: string;
  notes: string;
  items: LineItem[];
  preparedByName: string;
  preparedByLabel: string;
  approvedByName: string;
  approvedByLabel: string;
}

function buildDraftFromInvoice(invoice: Invoice, company: CompanyProfile): PreviewDraft {
  return {
    invoiceNo: invoice.invoiceNo,
    customerName: invoice.customerName,
    customerAccountNo: invoice.customerAccountNo,
    date: invoice.date,
    termsDays: invoice.termsDays,
    dueDate: invoice.dueDate,
    notes: invoice.notes,
    items: invoice.items.map((item) => ({ ...item })),
    preparedByName: company.preparedByName || 'FAIZAN GILLANI',
    preparedByLabel: company.preparedByLabel || 'PREPARED BY',
    approvedByName: company.approvedByName || 'MIAN ANAS SHAHBAZ MUNAWAR',
    approvedByLabel: company.approvedByLabel || 'APPROVED BY (CEO)',
  };
}

export function InvoicePrintView({
  invoice,
  company,
  products = [],
  customerEmail = '',
  accessMode = 'owner',
  onBack,
  onEditInvoice,
  onInlineSaveInvoice,
  onUpdateCompanySignatures,
  onRecordReturn,
  onEditCompany,
  onDelete,
  onToast,
}: InvoicePrintViewProps) {
  const perms = getRolePermissions(accessMode);
  const sheetRef = useRef<HTMLElement>(null);
  const [letterheadError, setLetterheadError] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [docMode, setDocMode] = useState<PrintDocMode>('invoice');
  const [vehicleDriver, setVehicleDriver] = useState('');
  const [biltyNo, setBiltyNo] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [inlineEditing, setInlineEditing] = useState(false);
  const [draft, setDraft] = useState<PreviewDraft>(() => buildDraftFromInvoice(invoice, company));
  const [typography, setTypography] = useState<InvoiceTypographyPrefs>(() =>
    loadInvoiceTypography(),
  );

  useEffect(() => {
    setLetterheadError(false);
  }, [company.letterheadDataUrl]);

  useEffect(() => {
    if (!inlineEditing) {
      setDraft(buildDraftFromInvoice(invoice, company));
    }
  }, [invoice, company, inlineEditing]);

  useEffect(() => {
    saveInvoiceTypography(typography);
  }, [typography]);

  const draftTotals = useMemo(() => calculateDocumentTotals(draft.items), [draft.items]);

  const activeInv = inlineEditing
    ? {
        ...invoice,
        invoiceNo: draft.invoiceNo,
        customerName: draft.customerName,
        customerAccountNo: draft.customerAccountNo,
        date: draft.date,
        termsDays: draft.termsDays,
        dueDate: draft.dueDate,
        notes: draft.notes,
        items: draft.items,
        subTotal: draftTotals.subTotal,
        totalDiscount: draftTotals.totalDiscount,
        totalTax: draftTotals.totalTax,
        total: draftTotals.total,
      }
    : invoice;

  const updateDraftItem = (itemId: string, patch: Partial<LineItem>) => {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== itemId) return item;
        const next = { ...item, ...patch };
        let nextDiscount = next.discount;
        if ('discountPercent' in patch || (('quantity' in patch || 'rate' in patch) && !('discount' in patch) && next.discountPercent > 0)) {
          nextDiscount = calculateDiscountAmount(next.quantity, next.rate, next.discountPercent);
        }
        const calc = calculateLineAmount(next.quantity, next.rate, next.taxPercent, nextDiscount);
        return {
          ...next,
          discount: calc.discount,
          amount: calc.amount,
        };
      }),
    }));
  };

  const handleAddDraftRow = () => {
    setDraft((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          id: createId('li'),
          productId: '',
          productName: 'New Item',
          urduName: '',
          unit: 'Pcs',
          quantity: 1,
          rate: 0,
          taxPercent: 0,
          discountPercent: 0,
          discount: 0,
          amount: 0,
        },
      ],
    }));
  };

  const handleRemoveDraftRow = (itemId: string) => {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((i) => i.id !== itemId) : prev.items,
    }));
  };

  const handleSaveInlineEdits = (): boolean => {
    const cleanItems = draft.items.filter((i) => i.productName.trim() !== '' && i.quantity > 0);
    if (!draft.customerName.trim()) {
      onToast?.('Customer name cannot be empty.', 'error');
      return false;
    }
    if (cleanItems.length === 0) {
      onToast?.('Keep at least one item with quantity greater than 0.', 'error');
      return false;
    }
    if (onInlineSaveInvoice) {
      onInlineSaveInvoice(invoice.id, {
        invoiceNo: draft.invoiceNo.trim() || invoice.invoiceNo,
        customerId: invoice.customerId,
        customerName: draft.customerName.trim(),
        customerAccountNo: draft.customerAccountNo.trim(),
        date: draft.date,
        termsDays: Math.max(0, Math.round(draft.termsDays)),
        dueDate: draft.dueDate,
        items: cleanItems,
        notes: draft.notes,
      });
    }
    if (
      onUpdateCompanySignatures &&
      (draft.preparedByName !== company.preparedByName ||
        draft.preparedByLabel !== company.preparedByLabel ||
        draft.approvedByName !== company.approvedByName ||
        draft.approvedByLabel !== company.approvedByLabel)
    ) {
      onUpdateCompanySignatures({
        preparedByName: draft.preparedByName.trim(),
        preparedByLabel: draft.preparedByLabel.trim() || 'PREPARED BY',
        approvedByName: draft.approvedByName.trim(),
        approvedByLabel: draft.approvedByLabel.trim() || 'APPROVED BY (CEO)',
      });
    }
    setInlineEditing(false);
    onToast?.('Preview edits saved');
    return true;
  };

  const prepareCleanSheetForOutput = async (): Promise<boolean> => {
    if (!inlineEditing) return true;
    if (!handleSaveInlineEdits()) return false;
    await new Promise((r) => window.requestAnimationFrame(() => window.requestAnimationFrame(r)));
    return true;
  };

  const handleCancelInlineEdits = () => {
    setDraft(buildDraftFromInvoice(invoice, company));
    setInlineEditing(false);
  };

  const handleFontSizeStep = (delta: number) => {
    setTypography((prev) => ({
      ...prev,
      fontSizePx: clampInvoiceFontSize(prev.fontSizePx + delta),
    }));
  };

  const handleDownloadPdf = async () => {
    if (!sheetRef.current) return;
    if (!(await prepareCleanSheetForOutput())) return;
    setPdfBusy(true);
    try {
      const filename = buildPdfFilename(
        docMode === 'challan' ? 'challan' : 'invoice',
        invoice.invoiceNo,
        invoice.customerName,
      );
      await downloadElementAsA4Pdf(sheetRef.current, filename);
      onToast?.(`Saved ${filename}`);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not generate PDF file.',
        'error',
      );
    } finally {
      setPdfBusy(false);
    }
  };

  const handleDownloadExcel = async () => {
    try {
      const { buildSingleInvoiceWorkbook, downloadWorkbook } = await import(
        '../utils/excelExport'
      );
      const wb = buildSingleInvoiceWorkbook(invoice, company);
      const filename = buildPdfFilename('invoice', invoice.invoiceNo, invoice.customerName).replace(
        /\.pdf$/i,
        '.xlsx',
      );
      downloadWorkbook(wb, filename);
      onToast?.(`Saved ${filename}`);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Failed to export invoice Excel.',
        'error',
      );
    }
  };

  const handleSendToCustomer = async () => {
    if (!(await prepareCleanSheetForOutput())) return;
    setSendBusy(true);
    try {
      const result = await sendInvoiceToCustomer(
        invoice,
        company,
        docMode === 'invoice' ? sheetRef.current : null,
      );
      if (result.method === 'desktop_whatsapp') {
        onToast?.(
          result.copiedToClipboard
            ? 'Invoice picture copied — press Ctrl+V in WhatsApp chat (PNG also saved)'
            : 'Invoice picture (.png) saved — attach it in the opened WhatsApp chat',
        );
      } else if (result.method === 'native_share') {
        onToast?.(`Shared Invoice #${invoice.invoiceNo} picture`);
      }
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not prepare invoice picture.',
        'error',
      );
    } finally {
      setSendBusy(false);
    }
  };

  const handleSendEmail = async () => {
    if (!customerEmail.trim()) return;
    if (!(await prepareCleanSheetForOutput())) return;
    setSendBusy(true);
    try {
      const { blob, filename } = await generateInvoicePdfFile(
        invoice,
        company,
        docMode === 'invoice' ? sheetRef.current : null,
      );
      triggerBlobDownload(blob, filename);
      openExternalLinkSafely(buildInvoiceEmailUrl(customerEmail, invoice, company), false);
      onToast?.(`PDF downloaded & email draft opened for ${customerEmail}`);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not prepare email attachment.',
        'error',
      );
    } finally {
      setSendBusy(false);
    }
  };

  const handlePrint = async () => {
    if (!(await prepareCleanSheetForOutput())) return;
    window.print();
  };

  const resolvedLetterheadUrl = isLegacyLetterheadPath(company.letterheadDataUrl)
    ? DEFAULT_LETTERHEAD_PATH
    : company.letterheadDataUrl!;
  const showLetterhead = Boolean(resolvedLetterheadUrl) && !letterheadError;
  const totalQuantity = roundMoney(invoice.items.reduce((sum, item) => sum + item.quantity, 0));
  const shipmentWeight = calculateShipmentWeight(invoice.items, products);

  return (
    <div className="space-y-5">
      {/* Screen Action Bar */}
      <div className="no-print flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            All Invoices
          </button>

          <div
            className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-slate-900"
            role="group"
            aria-label="Document print mode"
          >
            <button
              type="button"
              onClick={() => setDocMode('invoice')}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                docMode === 'invoice'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Sales Invoice
            </button>
            <button
              type="button"
              onClick={() => setDocMode('challan')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                docMode === 'challan'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Truck className="h-3.5 w-3.5" aria-hidden="true" />
              Gate Pass (Challan)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {docMode === 'invoice' && perms.canEditSavedInvoice && !inlineEditing && (
            <button
              type="button"
              data-testid="invoice-inline-edit-toggle"
              onClick={() => {
                setDraft(buildDraftFromInvoice(invoice, company));
                setInlineEditing(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit on Preview
            </button>
          )}
          {inlineEditing && (
            <>
              <button
                type="button"
                data-testid="invoice-inline-save-btn"
                onClick={handleSaveInlineEdits}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Save Changes
              </button>
              <button
                type="button"
                onClick={handleCancelInlineEdits}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Cancel
              </button>
            </>
          )}
          {perms.canEditSavedInvoice && !inlineEditing && (
            <button
              type="button"
              onClick={() => onEditInvoice(invoice)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Full Editor
            </button>
          )}
          <button
            type="button"
            onClick={() => onRecordReturn(invoice)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Record Return
          </button>
          {perms.canOpenSettings && (
            <button
              type="button"
              onClick={onEditCompany}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              Header
            </button>
          )}
          {perms.canDeleteRecords && (
            <button
              type="button"
              onClick={() => onDelete(invoice)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Delete
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadExcel}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 whitespace-nowrap dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            Download Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={pdfBusy}
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            {pdfBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Download PDF
          </button>
          {customerEmail.trim() && (
            <button
              type="button"
              disabled={sendBusy}
              onClick={handleSendEmail}
              className="inline-flex items-center gap-1.5 rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-60 whitespace-nowrap dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              Send via Email
            </button>
          )}
          <button
            type="button"
            disabled={sendBusy}
            onClick={handleSendToCustomer}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            {sendBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Send to Customer
          </button>
          <button
            type="button"
            onClick={() => setShareModalOpen(true)}
            title="Edit WhatsApp text before sending"
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-2.5 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50 whitespace-nowrap dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            WhatsApp
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            {docMode === 'challan' ? 'Print Gate Pass' : 'Print'}
          </button>
        </div>
      </div>

      {/* Optional Gate Pass dispatch details bar (screen-only inputs printed onto Challan) */}
      {docMode === 'challan' && (
        <div className="no-print mx-auto flex max-w-[820px] flex-wrap items-center gap-4 rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-1 min-w-[200px] items-center gap-2">
            <label htmlFor="dc-vehicle" className="font-medium text-slate-600 whitespace-nowrap dark:text-slate-400">
              Vehicle / Driver:
            </label>
            <input
              id="dc-vehicle"
              type="text"
              value={vehicleDriver}
              onChange={(e) => setVehicleDriver(e.target.value)}
              placeholder="e.g. Loader #LEK-4421 (Imran)"
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="flex flex-1 min-w-[180px] items-center gap-2">
            <label htmlFor="dc-bilty" className="font-medium text-slate-600 whitespace-nowrap dark:text-slate-400">
              Bilty / Gate Ref:
            </label>
            <input
              id="dc-bilty"
              type="text"
              value={biltyNo}
              onChange={(e) => setBiltyNo(e.target.value)}
              placeholder="Optional"
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>
      )}

      {/* Non-printable Live Font Controls Bar */}
      {docMode === 'invoice' && (
        <div
          data-testid="invoice-font-controls"
          className="no-print mx-auto flex max-w-[794px] flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Font:</span>
            <div className="inline-flex items-center rounded-md border border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-950">
              <button
                type="button"
                aria-label="Decrease invoice font size"
                disabled={typography.fontSizePx <= MIN_INVOICE_FONT_SIZE}
                onClick={() => handleFontSizeStep(-INVOICE_FONT_STEP)}
                className="px-2 py-1 text-slate-700 hover:bg-slate-200 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Minus className="h-3 w-3" />
              </button>
              <span className="min-w-[42px] border-x border-slate-300 px-2 py-1 text-center font-mono font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:text-slate-100">
                {typography.fontSizePx}px
              </span>
              <button
                type="button"
                aria-label="Increase invoice font size"
                disabled={typography.fontSizePx >= MAX_INVOICE_FONT_SIZE}
                onClick={() => handleFontSizeStep(INVOICE_FONT_STEP)}
                className="px-2 py-1 text-slate-700 hover:bg-slate-200 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
            <select
              aria-label="Invoice font family"
              value={typography.fontFamily}
              onChange={(e) =>
                setTypography((prev) => ({
                  ...prev,
                  fontFamily: e.target.value as InvoiceFontFamilyId,
                }))
              }
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {INVOICE_FONT_FAMILIES.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setTypography({ ...DEFAULT_INVOICE_TYPOGRAPHY })}
              className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Reset
            </button>
          </div>
          {inlineEditing && (
            <button
              type="button"
              onClick={handleAddDraftRow}
              className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
            >
              <Plus className="h-3 w-3" />
              Add Row
            </button>
          )}
        </div>
      )}

      {/* Exact A4 Printable Sheet (Always Pure White Paper & Black Ink) */}
      <article
        ref={sheetRef}
        aria-label={
          docMode === 'challan'
            ? `Delivery Challan DC-${invoice.invoiceNo}`
            : `Invoice ${invoice.invoiceNo}`
        }
        style={
          {
            '--invoice-font-size': `${typography.fontSizePx}px`,
            '--invoice-font-family': resolveInvoiceFontStack(typography.fontFamily),
          } as React.CSSProperties
        }
        className="print-sheet invoice-a4-sheet mx-auto flex max-w-[794px] flex-col overflow-visible rounded-sm border border-slate-300 bg-white px-[8mm] py-[7mm] text-[#111827] shadow-xs dark:border-slate-700"
      >
        {/* Top Official Full-Width 4:1 Compact Header Banner */}
        <header className="w-full">
          {showLetterhead ? (
            <img
              src={resolvedLetterheadUrl}
              alt={`${company.name} — ${company.tagline}`}
              referrerPolicy="no-referrer"
              onError={() => setLetterheadError(true)}
              className="invoice-a4-banner"
            />
          ) : (
            <div className="mb-2 border-b-[2px] border-[#1f2937] pb-2">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <BrandLogo logoDataUrl={company.logoDataUrl || DEFAULT_LOGO_PATH} size="lg" />
                  <div>
                    <div className="text-xs text-black">{company.address}</div>
                    <div className="font-mono text-xs text-black">{company.phones}</div>
                    {company.email && <div className="text-xs text-black">{company.email}</div>}
                  </div>
                </div>
                <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#6D1B18]">
                  {company.name}
                </h1>
              </div>
              <p className="mt-1 text-center text-sm font-bold text-black">{company.tagline}</p>
            </div>
          )}
        </header>

        {docMode === 'invoice' ? (
          <>
            {/* Compact Bordered Metadata Strip (fixes Account No cut-off & saves vertical space) */}
            <section className="mb-[5px] flex items-center justify-between gap-2 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] px-2 py-1 text-[#111827]">
              <div className="min-w-0 flex-[0_0_54%] pr-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="text-[13px] font-extrabold uppercase leading-tight tracking-wide text-[#0f172a]">
                    Invoice
                  </h2>
                  {inlineEditing ? (
                    <span className="inline-flex items-center gap-1 rounded-[3px] bg-[#e2e8f0] px-1.5 py-[1px] text-[9px] font-semibold text-slate-700">
                      <span>Account No:</span>
                      <input
                        type="text"
                        aria-label="Edit account number"
                        value={draft.customerAccountNo}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, customerAccountNo: e.target.value }))
                        }
                        className="w-16 rounded border border-blue-400 bg-white px-1 py-0 text-[9px] font-mono text-[#0f172a] print:border-0"
                      />
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-[3px] bg-[#e2e8f0] px-1.5 py-[1px] text-[9px] font-semibold leading-[1.25] text-slate-700 whitespace-nowrap">
                      Account No: {activeInv.customerAccountNo || '—'}
                    </span>
                  )}
                </div>
                {inlineEditing ? (
                  <input
                    type="text"
                    aria-label="Edit customer name"
                    value={draft.customerName}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, customerName: e.target.value }))
                    }
                    className="mt-0.5 w-full rounded border border-blue-400 bg-white px-1.5 py-0.5 text-[11px] font-bold text-[#0f172a] print:border-0"
                  />
                ) : (
                  <p className="mt-0.5 truncate text-[11px] font-bold leading-tight text-[#0f172a]">
                    {activeInv.customerName}
                  </p>
                )}
              </div>

              <div className="grid min-w-0 flex-[0_0_46%] grid-cols-[auto_1fr_auto_1fr] items-center gap-x-2 gap-y-[2px] border-l border-[#cbd5e1] pl-2.5 text-[9.5px] leading-[1.25] text-[#111827]">
                <span className="font-semibold text-slate-600 whitespace-nowrap">Inv No:</span>
                {inlineEditing ? (
                  <input
                    type="text"
                    aria-label="Edit invoice number"
                    value={draft.invoiceNo}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, invoiceNo: e.target.value }))
                    }
                    className="w-full min-w-0 rounded border border-blue-400 bg-white px-1 py-0 font-mono text-[9.5px] font-bold text-[#0f172a] print:border-0"
                  />
                ) : (
                  <span className="invoice-a4-num font-bold text-[#0f172a]">{activeInv.invoiceNo}</span>
                )}
                <span className="font-semibold text-slate-600 whitespace-nowrap">Date:</span>
                {inlineEditing ? (
                  <input
                    type="date"
                    aria-label="Edit invoice date"
                    value={draft.date}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setDraft((prev) => ({
                        ...prev,
                        date: nextDate,
                        dueDate: calculateDueDate(nextDate, prev.termsDays),
                      }));
                    }}
                    className="w-full min-w-0 rounded border border-blue-400 bg-white px-0.5 py-0 text-[9px] font-bold text-[#0f172a] print:border-0"
                  />
                ) : (
                  <span className="invoice-a4-num font-bold text-[#0f172a]">
                    {formatInvoiceDate(activeInv.date)}
                  </span>
                )}

                <span className="font-semibold text-slate-600 whitespace-nowrap">Term Days:</span>
                {inlineEditing ? (
                  <input
                    type="number"
                    min="0"
                    aria-label="Edit term days"
                    value={draft.termsDays}
                    onChange={(e) => {
                      const nextTerms = Math.max(0, Number.parseInt(e.target.value, 10) || 0);
                      setDraft((prev) => ({
                        ...prev,
                        termsDays: nextTerms,
                        dueDate: calculateDueDate(prev.date, nextTerms),
                      }));
                    }}
                    className="w-full min-w-0 rounded border border-blue-400 bg-white px-1 py-0 font-mono text-[9.5px] font-bold text-[#0f172a] print:border-0"
                  />
                ) : (
                  <span className="invoice-a4-num font-bold text-[#0f172a]">{activeInv.termsDays}</span>
                )}
                <span className="font-semibold text-slate-600 whitespace-nowrap">Due Date:</span>
                {inlineEditing ? (
                  <input
                    type="date"
                    aria-label="Edit due date"
                    value={draft.dueDate}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, dueDate: e.target.value }))
                    }
                    className="w-full min-w-0 rounded border border-blue-400 bg-white px-0.5 py-0 text-[9px] font-bold text-[#0f172a] print:border-0"
                  />
                ) : (
                  <span className="invoice-a4-num font-bold text-[#0f172a]">
                    {formatInvoiceDate(activeInv.dueDate)}
                  </span>
                )}
              </div>
            </section>

            {/* Compact 7-Column A4 Items Table (fits 25 items on 1 A4 page, repeats thead on page 2+) */}
            <section className="invoice-a4-table-wrap w-full overflow-x-auto print:overflow-visible">
              <table className="invoice-a4-table">
                <colgroup>
                  <col style={{ width: '5.5%' }} />
                  <col style={{ width: '47.5%' }} />
                  <col style={{ width: '10.5%' }} />
                  <col style={{ width: '9.5%' }} />
                  <col style={{ width: '6.5%' }} />
                  <col style={{ width: '8.5%' }} />
                  <col style={{ width: '12%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="text-center">SrNo</th>
                    <th className="text-left">Product Name</th>
                    <th className="text-right">Quantity</th>
                    <th className="text-right">Rate</th>
                    <th className="text-right">Dis %</th>
                    <th className="text-right">Discount</th>
                    <th className="text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {activeInv.items.map((item, idx) => {
                    const showUrduInline =
                      Boolean(item.urduName) && !item.productName.includes(item.urduName);
                    return (
                      <tr key={item.id}>
                        <td className="invoice-a4-num text-center">
                          {inlineEditing ? (
                            <div className="flex items-center justify-center gap-0.5">
                              <span>{idx + 1}</span>
                              <button
                                type="button"
                                aria-label={`Remove row ${idx + 1}`}
                                onClick={() => handleRemoveDraftRow(item.id)}
                                className="no-print rounded px-0.5 text-[10px] font-bold text-red-600 hover:bg-red-100"
                              >
                                ×
                              </button>
                            </div>
                          ) : (
                            idx + 1
                          )}
                        </td>
                        <td className="text-left">
                          {inlineEditing ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                aria-label={`Row ${idx + 1} product name`}
                                value={item.productName}
                                onChange={(e) =>
                                  updateDraftItem(item.id, { productName: e.target.value })
                                }
                                className="min-w-0 flex-1 rounded border border-blue-300 bg-white px-1 py-0.5 text-[9.5px] print:border-0"
                              />
                              <input
                                type="text"
                                dir="rtl"
                                aria-label={`Row ${idx + 1} Urdu name`}
                                value={item.urduName}
                                onChange={(e) =>
                                  updateDraftItem(item.id, { urduName: e.target.value })
                                }
                                placeholder="اردو"
                                className="w-20 rounded border border-blue-300 bg-white px-1 py-0.5 text-[9.5px] print:border-0"
                              />
                            </div>
                          ) : (
                            <div className="invoice-a4-product-cell">
                              <span className="invoice-a4-product-en" title={item.productName}>
                                {item.productName}
                              </span>
                              {showUrduInline && (
                                <span dir="rtl" lang="ur" className="invoice-urdu-inline">
                                  {item.urduName}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="invoice-a4-num text-right">
                          {inlineEditing ? (
                            <div className="flex items-center justify-end gap-0.5">
                              <input
                                type="number"
                                min="0.01"
                                step="any"
                                aria-label={`Row ${idx + 1} quantity`}
                                value={item.quantity}
                                onChange={(e) =>
                                  updateDraftItem(item.id, {
                                    quantity: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-11 rounded border border-blue-300 bg-white px-1 py-0.5 text-right text-[9.5px] print:border-0"
                              />
                              <input
                                type="text"
                                aria-label={`Row ${idx + 1} unit`}
                                value={item.unit}
                                onChange={(e) =>
                                  updateDraftItem(item.id, { unit: e.target.value })
                                }
                                className="w-8 rounded border border-blue-300 bg-white px-0.5 py-0.5 text-[8px] print:border-0"
                              />
                            </div>
                          ) : (
                            <>
                              {item.quantity}
                              {item.unit ? (
                                <span className="ml-0.5 text-[8px] font-normal text-slate-500">
                                  {item.unit}
                                </span>
                              ) : null}
                            </>
                          )}
                        </td>
                        <td className="invoice-a4-num text-right">
                          {inlineEditing ? (
                            <input
                              type="number"
                              min="0"
                              step="any"
                              aria-label={`Row ${idx + 1} rate`}
                              value={item.rate}
                              onChange={(e) =>
                                updateDraftItem(item.id, { rate: Number(e.target.value) || 0 })
                              }
                              className="w-full rounded border border-blue-300 bg-white px-1 py-0.5 text-right text-[9.5px] print:border-0"
                            />
                          ) : (
                            Number(item.rate || 0).toFixed(2)
                          )}
                        </td>
                        <td className="invoice-a4-num text-right">
                          {inlineEditing ? (
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="any"
                              aria-label={`Row ${idx + 1} discount percent`}
                              value={item.discountPercent}
                              onChange={(e) =>
                                updateDraftItem(item.id, {
                                  discountPercent: Number(e.target.value) || 0,
                                })
                              }
                              className="w-full rounded border border-blue-300 bg-white px-1 py-0.5 text-right text-[9.5px] print:border-0"
                            />
                          ) : (
                            `${Number(item.discountPercent) || 0}%`
                          )}
                        </td>
                        <td className="invoice-a4-num text-right">
                          {inlineEditing ? (
                            <input
                              type="number"
                              min="0"
                              step="any"
                              aria-label={`Row ${idx + 1} discount amount`}
                              value={item.discount}
                              onChange={(e) =>
                                updateDraftItem(item.id, {
                                  discount: Number(e.target.value) || 0,
                                  discountPercent: 0,
                                })
                              }
                              className="w-full rounded border border-blue-300 bg-white px-1 py-0.5 text-right text-[9.5px] print:border-0"
                            />
                          ) : (
                            formatFixedAmount(item.discount)
                          )}
                        </td>
                        <td className="invoice-a4-num text-right font-bold">
                          {formatFixedAmount(item.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>

            {/* Tight Bottom Summary: Amount in Words + Compact Signatures + Totals Box */}
            <section className="print-break-inside-avoid mt-1 flex items-start justify-between gap-3">
              <div className="min-w-0 flex-[0_0_68%]">
                <div className="mb-2.5 border-l-2 border-[#64748b] bg-[#f8fafc] px-1.5 py-[3px] text-[8px] leading-[1.3] text-slate-700">
                  <span className="mr-1 font-bold text-[#0f172a]">Total in Words:</span>
                  <span>{numberToWords(activeInv.total)}</span>
                </div>

                {activeInv.notes && !inlineEditing && (
                  <p className="mb-2 text-[8px] leading-[1.25] text-slate-600">
                    <span className="mr-1 font-semibold text-[#0f172a]">Remarks:</span>
                    {activeInv.notes}
                  </p>
                )}

                <div className="flex items-end gap-7">
                  <div className="min-w-[110px]">
                    {inlineEditing ? (
                      <>
                        <input
                          type="text"
                          aria-label="Edit Prepared By name"
                          value={draft.preparedByName}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, preparedByName: e.target.value }))
                          }
                          className="w-32 border-b border-blue-400 bg-blue-50/40 pb-0.5 text-center text-[8px] font-bold uppercase text-[#0f172a] print:border-[#475569] print:bg-transparent"
                        />
                        <input
                          type="text"
                          aria-label="Edit Prepared By label"
                          value={draft.preparedByLabel}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, preparedByLabel: e.target.value }))
                          }
                          className="mt-0.5 w-32 bg-blue-50/40 text-center text-[7px] font-semibold uppercase text-slate-500 print:bg-transparent"
                        />
                      </>
                    ) : (
                      <>
                        <div className="border-b border-[#475569] pb-0.5 text-center text-[8px] font-bold uppercase leading-tight text-[#0f172a]">
                          {company.preparedByName || 'FAIZAN GILLANI'}
                        </div>
                        <div className="pt-0.5 text-center text-[7px] font-semibold uppercase leading-tight tracking-wide text-slate-500">
                          {(company.preparedByLabel || 'PREPARED BY').toUpperCase()}
                        </div>
                      </>
                    )}
                  </div>

                  <div className="min-w-[145px]">
                    {inlineEditing ? (
                      <>
                        <input
                          type="text"
                          aria-label="Edit Approved By name"
                          value={draft.approvedByName}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, approvedByName: e.target.value }))
                          }
                          className="w-44 border-b border-blue-400 bg-blue-50/40 pb-0.5 text-center text-[8px] font-bold uppercase text-[#0f172a] print:border-[#475569] print:bg-transparent"
                        />
                        <input
                          type="text"
                          aria-label="Edit Approved By label"
                          value={draft.approvedByLabel}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, approvedByLabel: e.target.value }))
                          }
                          className="mt-0.5 w-44 bg-blue-50/40 text-center text-[7px] font-semibold uppercase text-slate-500 print:bg-transparent"
                        />
                      </>
                    ) : (
                      <>
                        <div className="border-b border-[#475569] pb-0.5 text-center text-[8px] font-bold uppercase leading-tight text-[#0f172a]">
                          {company.approvedByName || 'MIAN ANAS SHAHBAZ MUNAWAR'}
                        </div>
                        <div className="pt-0.5 text-center text-[7px] font-semibold uppercase leading-tight tracking-wide text-slate-500">
                          {(company.approvedByLabel || 'APPROVED BY (CEO)').toUpperCase()}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="min-w-0 flex-[0_0_calc(32%-12px)] overflow-hidden rounded-[3px] border border-[#94a3b8]">
                <div className="flex items-center justify-between gap-2 px-2 py-1 text-[9.5px] leading-[1.25] text-[#111827]">
                  <span className="font-semibold text-slate-700">Sub Total</span>
                  <span className="invoice-a4-num font-bold">{formatFixedAmount(activeInv.subTotal)}</span>
                </div>

                {activeInv.totalDiscount > 0 && (
                  <div className="flex items-center justify-between gap-2 border-t border-[#e2e8f0] px-2 py-1 text-[9.5px] leading-[1.25] text-[#111827]">
                    <span className="font-semibold text-slate-700">Discount</span>
                    <span className="invoice-a4-num font-bold">
                      -{formatFixedAmount(activeInv.totalDiscount)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 bg-[#1e293b] px-2 py-1.5 text-[10px] font-bold leading-[1.2] text-white">
                  <span>Total</span>
                  <span className="invoice-a4-num">Rs. {formatFixedAmount(activeInv.total)}</span>
                </div>
              </div>
            </section>
          </>
        ) : (
          <>
            {/* PRICE-FREE DELIVERY CHALLAN / GATE PASS */}
            <section className="mt-7 flex flex-col gap-4 sm:flex-row sm:items-start">
              <div className="sm:w-[62%]">
                <h2 className="text-[22px] font-semibold leading-tight text-black">
                  Delivery Challan / Gate Pass
                </h2>
                <p className="mt-1.5 text-[13px] font-bold text-black">{invoice.customerName}</p>
                {invoice.customerAddress && (
                  <p className="text-[12px] text-black">{invoice.customerAddress}</p>
                )}
                {invoice.customerPhone && (
                  <p className="text-[12px] text-black">Ph: {invoice.customerPhone}</p>
                )}
              </div>

              <div className="space-y-0.5 text-[13px] leading-[1.45] text-black sm:w-[38%] sm:pt-5">
                <div>
                  <span className="font-bold">Challan No.</span>{' '}
                  <span className="tabular-nums">DC-{invoice.invoiceNo}</span>
                </div>
                <div>
                  <span className="font-bold">Ref Inv No.</span>{' '}
                  <span className="tabular-nums">{invoice.invoiceNo}</span>
                </div>
                <div>
                  <span className="font-bold">Date</span>{' '}
                  <span className="tabular-nums">{formatInvoiceDate(invoice.date)}</span>
                </div>
                {vehicleDriver && (
                  <div>
                    <span className="font-bold">Vehicle / Driver</span> {vehicleDriver}
                  </div>
                )}
                {biltyNo && (
                  <div>
                    <span className="font-bold">Bilty / Ref</span> {biltyNo}
                  </div>
                )}
              </div>
            </section>

            <section className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse border border-black text-[13px] text-black">
                <thead>
                  <tr className="bg-white text-black">
                    <th className="w-[10%] border border-black px-2 py-1.5 text-left font-bold whitespace-nowrap">
                      SrNo
                    </th>
                    <th className="w-[58%] border border-black px-2 py-1.5 text-left font-bold">
                      Product Name (Dispatch Item)
                    </th>
                    <th className="w-[14%] border border-black px-2 py-1.5 text-center font-bold whitespace-nowrap">
                      Unit
                    </th>
                    <th className="w-[18%] border border-black px-2 py-1.5 text-right font-bold whitespace-nowrap">
                      Quantity
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.items.map((item, idx) => {
                    const showUrduInline =
                      Boolean(item.urduName) && !item.productName.includes(item.urduName);
                    return (
                      <tr key={item.id}>
                        <td className="border border-black px-2 py-1.5 text-left tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-left">
                          <span>{item.productName}</span>
                          {showUrduInline && (
                            <>
                              {' '}
                              <span dir="rtl" lang="ur" className="inline-block leading-tight">
                                {item.urduName}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-center">
                          {item.unit}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-right font-semibold tabular-nums">
                          {item.quantity}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="font-bold">
                    <td colSpan={3} className="border border-black px-2 py-2 text-right">
                      Total Dispatched Quantity ({invoice.items.length} line items)
                    </td>
                    <td className="border border-black px-2 py-2 text-right tabular-nums">
                      {totalQuantity}
                    </td>
                  </tr>
                  {shipmentWeight.hasWeight && (
                    <tr data-testid="challan-total-weight" className="bg-slate-50 font-bold">
                      <td colSpan={3} className="border border-black px-2 py-2 text-right">
                        Estimated Shipment Weight (Loader / Vehicle Dispatch)
                      </td>
                      <td className="border border-black px-2 py-2 text-right tabular-nums whitespace-nowrap">
                        Total Weight: {formatWeightKg(shipmentWeight.totalWeightKg)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>

            {invoice.notes && (
              <p className="mt-4 text-[12px] text-black">
                <span className="mr-1.5 font-bold">Dispatch Remarks:</span>
                {invoice.notes}
              </p>
            )}

            <p className="mt-3 text-[11px] text-slate-700">
              Note: Goods dispatched without prices for godown verification &amp; gate clearance.
              Please inspect quantity and condition at the time of delivery.
            </p>

            {/* 3-Column Gate Pass Signatures */}
            <section className="print-break-inside-avoid mt-16">
              <div className="grid grid-cols-3 gap-8">
                <div>
                  <div className="min-h-[22px] pb-1 text-center text-[12px] font-bold uppercase text-black">
                    {company.preparedByName}
                  </div>
                  <div className="border-t border-black pt-1 text-center text-[12px] font-bold text-black">
                    {company.preparedByLabel}
                  </div>
                </div>
                <div>
                  <div className="min-h-[22px] pb-1" />
                  <div className="border-t border-black pt-1 text-center text-[12px] font-bold text-black">
                    Gate / Godown Incharge
                  </div>
                </div>
                <div>
                  <div className="min-h-[22px] pb-1" />
                  <div className="border-t border-black pt-1 text-center text-[12px] font-bold text-black">
                    Received By (Driver / Buyer)
                  </div>
                </div>
              </div>
              <div className="mt-8 border-t border-black" />
            </section>
          </>
        )}

      </article>

      <WhatsAppShareModal
        open={shareModalOpen}
        invoice={invoice}
        company={company}
        onClose={() => setShareModalOpen(false)}
        onPrintPdf={handlePrint}
      />
    </div>
  );
}
