import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  MessageCircle,
  Plus,
  Printer,
  RotateCcw,
  RotateCw,
  ScanLine,
  Trash2,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AuditActor,
  CompanyProfile,
  Invoice,
  OrderSlip,
  OrderSlipExtractionResult,
  OrderSlipStatus,
  Party,
  Product,
  UserRole,
} from '../types/models';
import {
  WALK_IN_CUSTOMER_ID,
  isWalkInCustomerId,
  type CreateInvoiceInput,
} from '../store/stateActions';
import {
  buildOrderSlipReviewDraft,
  canRoleSubmitOrderSlip,
  evaluateOrderSlipConfirmationGate,
  normalizeOrderSlipExtraction,
  type OrderSlipReviewRow,
  type OrderSlipSkuCandidate,
} from '../utils/orderSlips';
import {
  calculateDocumentTotals,
  createId,
  formatCurrency,
  getTodayIso,
  roundMoney,
} from '../utils/calculations';
import {
  buildWhatsAppShareUrl,
  formatWhatsAppInvoiceMessage,
  normalizeWhatsAppPhone,
} from '../utils/whatsapp';
import { RolePill } from './ApprovalBadge';
import { ProductCombobox } from './ProductCombobox';

export interface OrderSlipsViewProps {
  slips: OrderSlip[];
  customers: Party[];
  products: Product[];
  invoices: Invoice[];
  company: CompanyProfile;
  currentActor?: AuditActor;
  userRole: UserRole;
  isOnline: boolean;
  getIdToken?: () => Promise<string>;
  onSubmitSlip?: (input: {
    file: File;
    partyId?: string;
    partyName: string;
    note: string;
  }) => Promise<{ queuedOffline: boolean }>;
  onGenerateInvoiceFromSlip?: (
    slip: OrderSlip,
    invoiceInput: CreateInvoiceInput,
  ) => Promise<Invoice>;
  onOpenInvoice: (invoice: Invoice) => void;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
}

function formatSlipTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function confidenceBadgeClass(conf: 'high' | 'medium' | 'low'): string {
  if (conf === 'high') {
    return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300';
  }
  if (conf === 'medium') {
    return 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300';
  }
  return 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300';
}

export function OrderSlipsView({
  slips,
  customers,
  products,
  invoices,
  company,
  currentActor,
  userRole,
  isOnline,
  getIdToken,
  onSubmitSlip,
  onGenerateInvoiceFromSlip,
  onOpenInvoice,
  onToast,
}: OrderSlipsViewProps) {
  const isAdmin = userRole === 'admin';
  const isCeo = userRole === 'ceo';
  const canSubmit = canRoleSubmitOrderSlip(userRole) && Boolean(currentActor) && Boolean(onSubmitSlip);

  // Market/Office/Admin upload form state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [partyQuery, setPartyQuery] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [partyMenuOpen, setPartyMenuOpen] = useState(false);
  const [slipNote, setSlipNote] = useState('');
  const [submitBusy, setSubmitBusy] = useState(false);

  // Queue filter state
  const [statusFilter, setStatusFilter] = useState<'all' | OrderSlipStatus>('pending');

  // Admin Side-by-Side Review Modal state (strictly Admin-only)
  const [reviewSlip, setReviewSlip] = useState<OrderSlip | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState('');
  const [reviewCustomerId, setReviewCustomerId] = useState('');
  const [reviewCustomerName, setReviewCustomerName] = useState('');
  const [reviewCustomerPhone, setReviewCustomerPhone] = useState('');
  const [reviewPartyMenuOpen, setReviewPartyMenuOpen] = useState(false);
  const [reviewTermsDays, setReviewTermsDays] = useState(company.defaultTermsDays || 0);
  const [reviewNotes, setReviewNotes] = useState('');
  const [overallQuestions, setOverallQuestions] = useState<string[]>([]);
  const [rows, setRows] = useState<OrderSlipReviewRow[]>([]);
  const [generateBusy, setGenerateBusy] = useState(false);
  const [generatedInvoice, setGeneratedInvoice] = useState<Invoice | null>(null);

  const counts = useMemo(() => {
    let pending = 0;
    let processed = 0;
    for (const s of slips) {
      if (s.status === 'processed') processed += 1;
      else pending += 1;
    }
    return { pending, processed };
  }, [slips]);

  const filteredSlips = useMemo(() => {
    if (statusFilter === 'all') return slips;
    return slips.filter((s) => s.status === statusFilter);
  }, [slips, statusFilter]);

  const filteredUploadCustomers = useMemo(() => {
    const q = partyQuery.trim().toLowerCase();
    if (!q) return customers.slice(0, 8);
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          c.accountNo.toLowerCase().includes(q) ||
          c.city.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [customers, partyQuery]);

  const filteredReviewCustomers = useMemo(() => {
    const q = reviewCustomerName.trim().toLowerCase();
    if (!q) return customers.slice(0, 8);
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          c.accountNo.toLowerCase().includes(q) ||
          c.city.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [customers, reviewCustomerName]);

  const knownBrands = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.brand && p.brand.trim()) set.add(p.brand.trim());
    }
    return Array.from(set).slice(0, 20);
  }, [products]);

  const gate = useMemo(() => {
    if (!reviewSlip) {
      return {
        canConfirmAndGenerate: false,
        unconfirmedCount: 0,
        stockErrors: [],
        blockingReasons: [],
      };
    }
    return evaluateOrderSlipConfirmationGate({
      slip: reviewSlip,
      customerName: reviewCustomerName,
      rows,
      products,
    });
  }, [reviewSlip, reviewCustomerName, rows, products]);

  const computedTotals = useMemo(() => {
    const lineCalcs = rows.map((r) => {
      const gross = r.qty * r.rate;
      const discount = roundMoney((gross * Math.max(0, Math.min(100, r.discountPercent))) / 100);
      return {
        quantity: r.qty,
        rate: r.rate,
        taxPercent: 0,
        discount,
      };
    });
    return calculateDocumentTotals(lineCalcs);
  }, [rows]);

  const flaggedRows = useMemo(
    () => rows.filter((r) => !r.confirmedByAdmin),
    [rows],
  );

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const clearUploadForm = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl('');
    setPartyQuery('');
    setSelectedPartyId('');
    setSlipNote('');
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !onSubmitSlip || submitBusy) return;
    setSubmitBusy(true);
    try {
      const { queuedOffline } = await onSubmitSlip({
        file: selectedFile,
        partyId: selectedPartyId || undefined,
        partyName: partyQuery.trim(),
        note: slipNote.trim(),
      });
      clearUploadForm();
      onToast?.(
        queuedOffline
          ? 'Order slip queued offline! Internet aate hi Admin ko sync ho jayegi.'
          : 'Order slip sent to Admin queue for verification.',
      );
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not upload order slip.',
        'error',
      );
    } finally {
      setSubmitBusy(false);
    }
  };

  const openAdminReview = (slip: OrderSlip) => {
    if (!isAdmin) return;
    setReviewSlip(slip);
    setZoom(1);
    setRotation(0);
    setScanError('');
    setGeneratedInvoice(null);
    setReviewCustomerId(slip.partyId ?? '');
    setReviewCustomerName(slip.partyName ?? '');
    const partyObj = slip.partyId ? customers.find((c) => c.id === slip.partyId) : undefined;
    setReviewCustomerPhone(partyObj?.phone ?? '');
    setReviewTermsDays(partyObj?.creditTermsDays ?? company.defaultTermsDays ?? 0);
    setReviewNotes(slip.note ? `Order Slip: ${slip.note}` : '');
    setOverallQuestions([]);
    setRows([]);
  };

  const closeAdminReview = () => {
    setReviewSlip(null);
    setGeneratedInvoice(null);
    setScanError('');
  };

  const handleScanWithAi = async () => {
    if (!isAdmin || !reviewSlip || !getIdToken || scanBusy) return;
    if (!isOnline) {
      setScanError('AI extraction sirf online mode mein chalti hai. Items manually bhi add kar sakte hain.');
      return;
    }

    setScanBusy(true);
    setScanError('');
    try {
      const idToken = await getIdToken();
      const resp = await fetch('/api/scan-order-slip', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          imageDataUrl: reviewSlip.imageDataUrl,
          partyHint: reviewSlip.partyName,
          noteHint: reviewSlip.note,
          knownBrands,
        }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        extraction?: OrderSlipExtractionResult;
        error?: string;
      };
      if (!resp.ok || !json.extraction) {
        throw new Error(json.error || `AI scan failed (${resp.status}).`);
      }

      const normalized = normalizeOrderSlipExtraction(json.extraction);
      const draft = buildOrderSlipReviewDraft(reviewSlip, normalized, products, customers);
      setReviewCustomerId(draft.matchedCustomerId);
      setReviewCustomerName(draft.customerName);
      setReviewCustomerPhone(draft.customerPhone);
      setOverallQuestions(draft.overallQuestions);
      setRows(draft.rows);

      const flagged = draft.rows.filter((r) => !r.confirmedByAdmin).length;
      onToast?.(
        flagged > 0
          ? `Extracted ${draft.rows.length} items · ${flagged} flagged for Admin clarification.`
          : `Extracted ${draft.rows.length} clear items. Review and click Confirm & Generate Invoice.`,
      );
    } catch (err) {
      setScanError(
        err instanceof Error ? err.message : 'Could not scan order slip with AI.',
      );
    } finally {
      setScanBusy(false);
    }
  };

  const updateRow = (rowId: string, patch: Partial<OrderSlipReviewRow>) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const applyCandidateToRow = (rowId: string, cand: OrderSlipSkuCandidate) => {
    updateRow(rowId, {
      selectedProductId: cand.productId,
      productName: cand.name,
      urduName: cand.urduName,
      unit: cand.unit,
      rate: cand.salePrice,
      discountPercent: cand.defaultSaleDiscount,
      confirmedByAdmin: cand.salePrice > 0,
    });
  };

  const addEmptyManualRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: createId('srow'),
        rawText: 'Manual item',
        matchedQuery: '',
        confidence: 'high',
        ambiguityQuestion: 'Select SKU and confirm qty & rate.',
        candidates: [],
        selectedProductId: '',
        productName: '',
        urduName: '',
        unit: 'Pcs',
        qty: 1,
        rate: 0,
        discountPercent: 0,
        needsConfirmation: true,
        confirmedByAdmin: false,
      },
    ]);
  };

  const handleConfirmAndGenerate = async () => {
    if (!isAdmin || !reviewSlip || !onGenerateInvoiceFromSlip || !gate.canConfirmAndGenerate) {
      return;
    }

    setGenerateBusy(true);
    try {
      const invoiceInput: CreateInvoiceInput = {
        customerId: reviewCustomerId || WALK_IN_CUSTOMER_ID,
        customerName: reviewCustomerName.trim(),
        customerPhone: reviewCustomerPhone.trim(),
        date: getTodayIso(),
        termsDays: Math.max(0, Math.round(reviewTermsDays)),
        notes: reviewNotes.trim(),
        items: rows.map((r) => {
          const gross = r.qty * r.rate;
          const discount = roundMoney(
            (gross * Math.max(0, Math.min(100, r.discountPercent))) / 100,
          );
          return {
            id: createId('li'),
            productId: r.selectedProductId,
            productName: r.productName,
            urduName: r.urduName,
            unit: r.unit || 'Pcs',
            quantity: roundMoney(r.qty),
            rate: roundMoney(r.rate),
            taxPercent: 0, // Strict H.M TRADERS contract: no GST/FBR
            discountPercent: r.discountPercent,
            discount,
          };
        }),
      };

      const savedInvoice = await onGenerateInvoiceFromSlip(reviewSlip, invoiceInput);
      setGeneratedInvoice(savedInvoice);
      setReviewSlip((prev) =>
        prev
          ? {
              ...prev,
              status: 'processed',
              linkedInvoiceId: savedInvoice.id,
              linkedInvoiceNo: savedInvoice.invoiceNo,
            }
          : null,
      );
      onToast?.(`Invoice #${savedInvoice.invoiceNo} generated & slip marked processed!`);
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not generate invoice from order slip.',
        'error',
      );
    } finally {
      setGenerateBusy(false);
    }
  };

  const handleWhatsAppShare = (inv: Invoice) => {
    const rawPhone = reviewCustomerPhone || inv.customerPhone || '';
    const phone = normalizeWhatsAppPhone(rawPhone);
    const message = formatWhatsAppInvoiceMessage(inv, company);
    const url = buildWhatsAppShareUrl(phone, message);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-5" data-testid="order-slips-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {isAdmin ? 'Market Order Slips' : isCeo ? 'Order Slips Watch' : 'Send Order Slip'}
            </h2>
            {isCeo && (
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                <Eye className="h-3 w-3" aria-hidden="true" />
                Read-Only Watch
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isAdmin
              ? 'Human-in-the-loop review: verify AI-extracted handwritten items before generating final invoices.'
              : isCeo
                ? 'Live oversight of handwritten market order slips and linked invoices.'
                : 'Take a clear photo of a handwritten order slip and send it to Admin for verification & billing.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'processed', label: `Processed (${counts.processed})` },
              { id: 'all', label: `All (${slips.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === tab.id
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Send Order Slip Form (market, office, admin — NO AI tools for non-admin!) */}
      {canSubmit && (
        <form
          onSubmit={(e) => void handleUploadSubmit(e)}
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          data-testid="send-order-slip-form"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <Camera className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>Send Handwritten Order Slip</span>
            </div>
            {!isOnline ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                <WifiOff className="h-3 w-3" />
                Offline Queue Active
              </span>
            ) : (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Compressed ~1200px JPEG (0.75)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {/* Searchable Party ComboBox + free-text walk-in */}
            <div className="relative">
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Party Name (optional)
              </label>
              <input
                type="text"
                value={partyQuery}
                onFocus={() => setPartyMenuOpen(true)}
                onBlur={() => window.setTimeout(() => setPartyMenuOpen(false), 160)}
                onChange={(e) => {
                  setPartyQuery(e.target.value);
                  setSelectedPartyId('');
                  setPartyMenuOpen(true);
                }}
                placeholder="Search customer or type walk-in..."
                maxLength={160}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              {partyMenuOpen && filteredUploadCustomers.length > 0 && (
                <div className="absolute z-20 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  {filteredUploadCustomers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onMouseDown={() => {
                        setSelectedPartyId(c.id);
                        setPartyQuery(c.name);
                        setPartyMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-blue-50 dark:hover:bg-slate-800"
                    >
                      <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {c.name}
                      </span>
                      <span className="ml-2 shrink-0 font-mono text-[10px] text-slate-500">
                        {c.city || c.accountNo}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Short Note (optional)
              </label>
              <input
                type="text"
                value={slipNote}
                onChange={(e) => setSlipNote(e.target.value)}
                placeholder="Delivery urgent, brand preference, etc."
                maxLength={300}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Handwritten Slip Photo
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFilePick}
                className="hidden"
                aria-label="Capture or select order slip photo"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                data-testid="pick-order-slip-photo-btn"
                className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-blue-400 bg-blue-50/70 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100/70 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                {selectedFile ? 'Change Photo' : 'Take / Upload Slip Photo'}
              </button>
            </div>
          </div>

          {previewUrl && selectedFile && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-950">
              <div className="flex items-center gap-3">
                <img
                  src={previewUrl}
                  alt="Selected order slip preview"
                  className="h-14 w-14 rounded-md border border-slate-200 object-cover dark:border-slate-700"
                />
                <div className="text-xs">
                  <p className="max-w-[200px] truncate font-semibold text-slate-900 dark:text-slate-100">
                    {selectedFile.name}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {(selectedFile.size / 1024).toFixed(0)} KB original · auto-compressed on send
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={clearUploadForm}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Clear
                </button>
                <button
                  type="submit"
                  disabled={submitBusy}
                  data-testid="submit-order-slip-btn"
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {submitBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  {submitBusy ? 'Compressing & Sending…' : 'Send Order Slip'}
                </button>
              </div>
            </div>
          )}
        </form>
      )}

      {/* Slips Queue */}
      {filteredSlips.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <FileText className="mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" aria-hidden="true" />
          No order slips found in this tab.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredSlips.map((slip) => {
            const linkedInv = slip.linkedInvoiceId
              ? invoices.find((i) => i.id === slip.linkedInvoiceId)
              : undefined;
            return (
              <article
                key={slip.id}
                className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                  <img
                    src={slip.imageDataUrl}
                    alt={slip.partyName || `Order slip by ${slip.staffName}`}
                    className="h-full w-full object-cover"
                  />
                  <span
                    className={`absolute right-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase shadow-xs ${
                      slip.status === 'processed'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-500 text-white'
                    }`}
                  >
                    {slip.status === 'processed' ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <Clock className="h-3 w-3" />
                    )}
                    {slip.status === 'processed'
                      ? `Processed${slip.linkedInvoiceNo ? ` #${slip.linkedInvoiceNo}` : ''}`
                      : 'Pending'}
                  </span>
                </div>

                <div className="flex flex-1 flex-col gap-1.5 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-slate-100">
                      <span>{slip.staffName}</span>
                      <RolePill role={slip.staffRole} />
                    </div>
                    <span className="text-[10px] text-slate-400">
                      {formatSlipTime(slip.createdAt)}
                    </span>
                  </div>

                  {slip.partyName && (
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      Party: {slip.partyName}
                    </p>
                  )}
                  {slip.note && (
                    <p className="line-clamp-2 text-[11px] text-slate-600 dark:text-slate-300">
                      {slip.note}
                    </p>
                  )}

                  <div className="mt-auto pt-2">
                    {isAdmin && slip.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => openAdminReview(slip)}
                        data-testid="review-order-slip-btn"
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500"
                      >
                        <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
                        Review &amp; AI Extract
                      </button>
                    )}

                    {slip.status === 'processed' && linkedInv && (
                      <button
                        type="button"
                        onClick={() => onOpenInvoice(linkedInv)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Open Invoice #{linkedInv.invoiceNo}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* ADMIN-ONLY Side-by-Side Review & Mandatory AI Clarification Modal */}
      {isAdmin && reviewSlip && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Admin Order Slip Review & AI Verification"
          data-testid="order-slip-review-modal"
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/80 p-2 backdrop-blur-xs sm:p-4"
        >
          <div className="mx-auto flex h-full w-full max-w-[1440px] flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Side-by-Side Order Slip Review · {reviewSlip.staffName}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {reviewSlip.partyName ? `Party Hint: ${reviewSlip.partyName} · ` : ''}
                  {formatSlipTime(reviewSlip.createdAt)} · Human-in-the-loop verification required
                </p>
              </div>
              <button
                type="button"
                onClick={closeAdminReview}
                aria-label="Close order slip review"
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Split Body */}
            <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
              {/* LEFT / TOP: Zoomable & Rotatable Handwritten Photo */}
              <div className="flex min-h-[260px] flex-col border-b border-slate-200 bg-slate-950 lg:col-span-5 lg:border-b-0 lg:border-r lg:border-slate-200 dark:lg:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2 text-[11px] text-slate-200">
                  <span className="font-semibold">Original Handwritten Slip</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100))}
                      title="Zoom Out"
                      className="rounded bg-slate-800 p-1 hover:bg-slate-700"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-10 text-center font-mono">{Math.round(zoom * 100)}%</span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))}
                      title="Zoom In"
                      className="rounded bg-slate-800 p-1 hover:bg-slate-700"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRotation((r) => r - 90)}
                      title="Rotate Left 90°"
                      className="ml-1 rounded bg-slate-800 p-1 hover:bg-slate-700"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRotation((r) => r + 90)}
                      title="Rotate Right 90°"
                      className="rounded bg-slate-800 p-1 hover:bg-slate-700"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setZoom(1);
                        setRotation(0);
                      }}
                      className="ml-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] hover:bg-slate-700"
                    >
                      Reset
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-auto p-3 text-center">
                  <img
                    src={reviewSlip.imageDataUrl}
                    alt="Handwritten market order slip"
                    style={{
                      transform: `scale(${zoom}) rotate(${rotation}deg)`,
                      transformOrigin: 'center center',
                    }}
                    className="mx-auto max-h-[68vh] w-auto rounded transition-transform duration-150"
                  />
                </div>
                {reviewSlip.note && (
                  <div className="border-t border-slate-800 bg-slate-900 px-3 py-2 text-[11px] text-amber-200">
                    <span className="font-semibold">Staff Note:</span> {reviewSlip.note}
                  </div>
                )}
              </div>

              {/* RIGHT / BOTTOM: AI Scan, Clarification Box & Editable Invoice Table */}
              <div className="flex min-h-0 flex-col overflow-y-auto p-4 lg:col-span-7">
                {generatedInvoice ? (
                  <div
                    data-testid="order-slip-postsave-panel"
                    className="my-auto rounded-xl border border-emerald-300 bg-emerald-50 p-6 text-center dark:border-emerald-800 dark:bg-emerald-950/40"
                  >
                    <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600 dark:text-emerald-400" />
                    <h4 className="mt-2 text-lg font-bold text-slate-900 dark:text-slate-100">
                      Invoice #{generatedInvoice.invoiceNo} Generated!
                    </h4>
                    <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                      {generatedInvoice.customerName} ·{' '}
                      <span className="font-mono font-bold">
                        {formatCurrency(generatedInvoice.total)}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-300">
                      Order slip is now marked <strong>processed</strong> (duplicate billing blocked).
                    </p>
                    <div className="mt-5 flex flex-wrap justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenInvoice(generatedInvoice);
                          closeAdminReview();
                        }}
                        data-testid="order-slip-open-pdf-btn"
                        className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
                      >
                        <Printer className="h-4 w-4" />
                        Open / Print A4 PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleWhatsAppShare(generatedInvoice)}
                        data-testid="order-slip-whatsapp-btn"
                        className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <MessageCircle className="h-4 w-4" />
                        Send on WhatsApp
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Scan Trigger */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-800/70 dark:bg-blue-950/30">
                      <div className="text-xs text-blue-950 dark:text-blue-200">
                        <p className="font-bold">Step 1: AI Extraction (Admin Only)</p>
                        <p className="text-[11px] text-blue-800/90 dark:text-blue-300/90">
                          Reads Urdu / Roman Urdu / English handwriting &amp; flags unclear items.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={scanBusy || !isOnline}
                        onClick={() => void handleScanWithAi()}
                        data-testid="scan-order-slip-ai-btn"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                      >
                        {scanBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ScanLine className="h-3.5 w-3.5" />
                        )}
                        {scanBusy ? 'Scanning Slip…' : 'Scan & Extract with AI'}
                      </button>
                    </div>

                    {scanError && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                        {scanError}
                      </div>
                    )}

                    {/* AI Clarification Box */}
                    {(overallQuestions.length > 0 || flaggedRows.length > 0) && (
                      <div
                        data-testid="ai-clarification-box"
                        className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/35"
                      >
                        <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-300">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>
                            AI Clarification Box ({flaggedRows.length} row
                            {flaggedRows.length === 1 ? '' : 's'} need confirmation)
                          </span>
                        </div>
                        {overallQuestions.length > 0 && (
                          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[11px] text-amber-900 dark:text-amber-200">
                            {overallQuestions.map((q, idx) => (
                              <li key={idx}>{q}</li>
                            ))}
                          </ul>
                        )}
                        {flaggedRows.length > 0 && (
                          <div className="mt-2 space-y-1.5">
                            {flaggedRows.map((fr) => (
                              <div
                                key={fr.id}
                                className="rounded-md border border-amber-200 bg-white/90 px-2.5 py-1.5 text-[11px] dark:border-amber-800/70 dark:bg-slate-900"
                              >
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  &ldquo;{fr.rawText}&rdquo;
                                </span>
                                {fr.ambiguityQuestion && (
                                  <span className="ml-1.5 text-amber-800 dark:text-amber-300">
                                    → {fr.ambiguityQuestion}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Customer & Terms */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div className="relative sm:col-span-1">
                        <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                          Customer / Party *
                        </label>
                        <input
                          type="text"
                          value={reviewCustomerName}
                          onFocus={() => setReviewPartyMenuOpen(true)}
                          onBlur={() => window.setTimeout(() => setReviewPartyMenuOpen(false), 160)}
                          onChange={(e) => {
                            setReviewCustomerName(e.target.value);
                            setReviewCustomerId('');
                            setReviewPartyMenuOpen(true);
                          }}
                          placeholder="Customer or Walk-in"
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        {reviewPartyMenuOpen && filteredReviewCustomers.length > 0 && (
                          <div className="absolute z-20 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
                            {filteredReviewCustomers.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onMouseDown={() => {
                                  setReviewCustomerId(c.id);
                                  setReviewCustomerName(c.name);
                                  setReviewCustomerPhone(c.phone);
                                  setReviewTermsDays(c.creditTermsDays ?? 0);
                                  setReviewPartyMenuOpen(false);
                                }}
                                className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs hover:bg-blue-50 dark:hover:bg-slate-800"
                              >
                                <span className="truncate font-semibold">{c.name}</span>
                                <span className="ml-2 font-mono text-[10px] text-slate-500">
                                  {c.phone || c.accountNo}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                          WhatsApp Phone
                        </label>
                        <input
                          type="text"
                          value={reviewCustomerPhone}
                          onChange={(e) => setReviewCustomerPhone(e.target.value)}
                          placeholder="03008813750"
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                          Term Days
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={reviewTermsDays}
                          onChange={(e) => setReviewTermsDays(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    {/* Editable Line Items */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          Step 2: Verify &amp; Confirm Items ({rows.length})
                        </span>
                        <button
                          type="button"
                          onClick={addEmptyManualRow}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Plus className="h-3 w-3" />
                          Add Item
                        </button>
                      </div>

                      {rows.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                          Click <strong>Scan &amp; Extract with AI</strong> or <strong>+ Add Item</strong> to build the invoice.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {rows.map((row) => {
                            const gross = row.qty * row.rate;
                            const discAmt = roundMoney(
                              (gross * Math.max(0, Math.min(100, row.discountPercent))) / 100,
                            );
                            const lineAmount = roundMoney(Math.max(0, gross - discAmt));
                            const selectedProd = products.find((p) => p.id === row.selectedProductId);
                            const overStock = Boolean(
                              selectedProd &&
                                selectedProd.trackQuantity !== false &&
                                row.qty > selectedProd.stockQty,
                            );
                            return (
                              <div
                                key={row.id}
                                data-testid={row.confirmedByAdmin ? 'slip-row-confirmed' : 'slip-row-needs-confirmation'}
                                className={`rounded-lg border p-2.5 text-xs ${
                                  row.confirmedByAdmin
                                    ? 'border-emerald-200 bg-emerald-50/30 dark:border-emerald-900/60 dark:bg-emerald-950/15'
                                    : 'border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/25'
                                }`}
                              >
                                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-[10px] text-slate-500">
                                      Slip: &ldquo;{row.rawText}&rdquo;
                                    </span>
                                    <span
                                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${confidenceBadgeClass(row.confidence)}`}
                                    >
                                      {row.confidence}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateRow(row.id, {
                                          confirmedByAdmin: !row.confirmedByAdmin,
                                        })
                                      }
                                      data-testid="slip-row-confirm-toggle"
                                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                        row.confirmedByAdmin
                                          ? 'bg-emerald-700 text-white'
                                          : 'border border-amber-500 bg-amber-100 text-amber-900 hover:bg-amber-200 dark:bg-amber-900/60 dark:text-amber-200'
                                      }`}
                                    >
                                      <Check className="h-3 w-3" />
                                      {row.confirmedByAdmin ? 'Confirmed' : 'Confirm Row'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
                                      aria-label="Remove item row"
                                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {row.candidates.length > 0 && (
                                  <div className="mb-2 flex flex-wrap gap-1">
                                    {row.candidates.map((cand) => {
                                      const active = cand.productId === row.selectedProductId;
                                      return (
                                        <button
                                          key={cand.productId}
                                          type="button"
                                          onClick={() => applyCandidateToRow(row.id, cand)}
                                          className={`rounded-md border px-2 py-1 text-left text-[10px] transition-colors ${
                                            active
                                              ? 'border-blue-600 bg-blue-100 font-bold text-blue-900 dark:bg-blue-900/50 dark:text-blue-200'
                                              : 'border-slate-200 bg-white text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                                          }`}
                                        >
                                          {cand.name}
                                          {cand.brand ? ` (${cand.brand})` : ''} · Rs. {cand.salePrice} · Qty:{' '}
                                          {cand.stockQty}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}

                                <div className="grid grid-cols-12 items-end gap-1.5">
                                  <div className="col-span-12 sm:col-span-5">
                                    <label className="mb-0.5 block text-[10px] text-slate-500">
                                      Catalog Product
                                    </label>
                                    <ProductCombobox
                                      products={products}
                                      selectedProductId={row.selectedProductId}
                                      valueText={row.productName}
                                      ariaLabel={`Select product for row ${row.rawText}`}
                                      onSelect={(prod) => {
                                        updateRow(row.id, {
                                          selectedProductId: prod.id,
                                          productName: prod.name,
                                          urduName: prod.urduName,
                                          unit: prod.unit || 'Pcs',
                                          rate: prod.rate,
                                          discountPercent: prod.defaultSaleDiscount ?? 0,
                                        });
                                      }}
                                      onCustomTextChange={(txt) => {
                                        updateRow(row.id, {
                                          selectedProductId: '',
                                          productName: txt,
                                          confirmedByAdmin: false,
                                        });
                                      }}
                                    />
                                  </div>
                                  <div className="col-span-3 sm:col-span-2">
                                    <label className="mb-0.5 block text-[10px] text-slate-500">
                                      Qty
                                    </label>
                                    <input
                                      type="number"
                                      min={0.01}
                                      step="any"
                                      value={row.qty}
                                      onChange={(e) =>
                                        updateRow(row.id, {
                                          qty: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className={`w-full rounded border px-1.5 py-1 text-right font-mono text-xs dark:bg-slate-950 ${
                                        overStock
                                          ? 'border-rose-500 bg-rose-50 text-rose-800'
                                          : 'border-slate-300 bg-white dark:border-slate-700'
                                      }`}
                                    />
                                  </div>
                                  <div className="col-span-3 sm:col-span-2">
                                    <label className="mb-0.5 block text-[10px] text-slate-500">
                                      Rate
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      step="any"
                                      value={row.rate}
                                      onChange={(e) =>
                                        updateRow(row.id, {
                                          rate: Math.max(0, Number(e.target.value) || 0),
                                        })
                                      }
                                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-right font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                                    />
                                  </div>
                                  <div className="col-span-3 sm:col-span-1">
                                    <label className="mb-0.5 block text-[10px] text-slate-500">
                                      Dis%
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      step="any"
                                      value={row.discountPercent}
                                      onChange={(e) =>
                                        updateRow(row.id, {
                                          discountPercent: Math.max(
                                            0,
                                            Math.min(100, Number(e.target.value) || 0),
                                          ),
                                        })
                                      }
                                      className="w-full rounded border border-slate-300 bg-white px-1 py-1 text-right font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                                    />
                                  </div>
                                  <div className="col-span-3 text-right sm:col-span-2">
                                    <label className="mb-0.5 block text-[10px] text-slate-500">
                                      Amount
                                    </label>
                                    <div className="py-1 font-mono text-xs font-bold tabular-nums">
                                      {lineAmount.toLocaleString('en-US', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}
                                    </div>
                                  </div>
                                </div>

                                {overStock && selectedProd && (
                                  <p className="mt-1 text-[10px] font-semibold text-rose-600">
                                    Insufficient stock: only {selectedProd.stockQty} {selectedProd.unit} available.
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Notes */}
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                        Invoice Notes (optional)
                      </label>
                      <input
                        type="text"
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        placeholder="Transport / bilti / delivery note..."
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Footer with HARD CONFIRMATION GATE */}
            {!generatedInvoice && (
              <div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs">
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    Total (No GST/FBR):{' '}
                    <span className="font-mono text-sm">{formatCurrency(computedTotals.total)}</span>
                  </div>
                  {gate.blockingReasons.length > 0 ? (
                    <p
                      data-testid="order-slip-gate-warning"
                      className="text-[11px] font-medium text-amber-700 dark:text-amber-400"
                    >
                      Blocked: {gate.blockingReasons[0]}
                    </p>
                  ) : (
                    <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      All rows verified by Admin — ready to generate approved invoice.
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeAdminReview}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!gate.canConfirmAndGenerate || generateBusy}
                    onClick={() => void handleConfirmAndGenerate()}
                    data-testid="confirm-generate-invoice-btn"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {generateBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Confirm &amp; Generate Invoice
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
