import { useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  FilePlus2,
  Image as ImageIcon,
  Loader2,
  MessageSquarePlus,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import type {
  AuditActor,
  BillPhotoStatus,
  BillPhotoSubmission,
  UserRole,
} from '../types/models';
import { getRolePermissions } from '../utils/accessControl';
import { RolePill } from './ApprovalBadge';

export interface BillPhotosQueueViewProps {
  submissions: BillPhotoSubmission[];
  currentActor?: AuditActor;
  userRole: UserRole;
  readOnly?: boolean;
  onUploadPhoto?: (
    file: File,
    meta: { customerHint: string; cityHint: string; note: string },
  ) => Promise<void>;
  onCreateInvoiceFromPhoto?: (submission: BillPhotoSubmission) => void;
  onUpdateStatus?: (
    submission: BillPhotoSubmission,
    status: Exclude<BillPhotoStatus, 'pending'>,
  ) => Promise<void>;
  onMentionPhoto?: (submission: BillPhotoSubmission) => void;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
}

function formatPhotoTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function BillPhotosQueueView({
  submissions,
  currentActor,
  userRole,
  readOnly = false,
  onUploadPhoto,
  onCreateInvoiceFromPhoto,
  onUpdateStatus,
  onMentionPhoto,
  onToast,
}: BillPhotosQueueViewProps) {
  const isCeo = userRole === 'ceo';
  const isAdmin = userRole === 'admin';
  const isReadOnly = readOnly || isCeo;
  const perms = getRolePermissions(isAdmin ? 'owner' : 'staff', 10, userRole);
  const canUpload = !isReadOnly && Boolean(currentActor) && Boolean(onUploadPhoto);
  const canCreateInvoice = !isReadOnly && perms.canCreateInvoice && Boolean(onCreateInvoiceFromPhoto);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [customerHint, setCustomerHint] = useState('');
  const [cityHint, setCityHint] = useState('');
  const [note, setNote] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | BillPhotoStatus>('pending');
  const [zoomed, setZoomed] = useState<BillPhotoSubmission | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(() => {
    let pending = 0;
    let invoiced = 0;
    let rejected = 0;
    for (const s of submissions) {
      if (s.status === 'pending') pending += 1;
      else if (s.status === 'invoiced') invoiced += 1;
      else if (s.status === 'rejected') rejected += 1;
    }
    return { pending, invoiced, rejected };
  }, [submissions]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return submissions;
    return submissions.filter((s) => s.status === statusFilter);
  }, [submissions, statusFilter]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadPhoto) return;

    setUploadBusy(true);
    try {
      await onUploadPhoto(file, {
        customerHint: customerHint.trim(),
        cityHint: cityHint.trim(),
        note: note.trim(),
      });
      setCustomerHint('');
      setCityHint('');
      setNote('');
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not submit bill photo.',
        'error',
      );
    } finally {
      setUploadBusy(false);
    }
  };

  const handleStatusChange = async (
    submission: BillPhotoSubmission,
    nextStatus: Exclude<BillPhotoStatus, 'pending'>,
  ) => {
    if (!isAdmin || !onUpdateStatus) return;
    setBusyId(submission.id);
    try {
      await onUpdateStatus(submission, nextStatus);
      onToast?.(
        nextStatus === 'invoiced'
          ? 'Marked bill photo as invoiced.'
          : 'Marked bill photo as rejected.',
      );
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not update photo status.',
        'error',
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5" data-testid="bill-photos-queue-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Shared Bill Photos Queue
            </h2>
            {isReadOnly && (
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                <Eye className="h-3 w-3" aria-hidden="true" />
                Read-Only Watch
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Field &amp; shop staff share compressed handwritten bills (&lt; 300 KB) for Office invoicing — zero Firebase Storage required.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'invoiced', label: `Invoiced (${counts.invoiced})` },
              { id: 'rejected', label: `Rejected (${counts.rejected})` },
              { id: 'all', label: `All (${submissions.length})` },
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

      {/* Upload Card (hidden for CEO read-only) */}
      {canUpload && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <Camera className="h-4 w-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>Share Manual Bill Photo to Office</span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Auto-compressed JPEG &lt; 300 KB
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={customerHint}
              onChange={(e) => setCustomerHint(e.target.value)}
              placeholder="Customer / Shop hint (optional)"
              maxLength={160}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <input
              type="text"
              value={cityHint}
              onChange={(e) => setCityHint(e.target.value)}
              placeholder="City hint (optional)"
              maxLength={100}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Short note (discount, delivery, etc.)"
              maxLength={300}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="mt-3 flex justify-end">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
              aria-label="Capture or select manual bill photo to share"
            />
            <button
              type="button"
              disabled={uploadBusy}
              onClick={() => fileInputRef.current?.click()}
              data-testid="upload-bill-photo-btn"
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              {uploadBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{uploadBusy ? 'Compressing & Uploading…' : 'Capture / Upload Bill Photo'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Photo Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <ImageIcon className="mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" aria-hidden="true" />
          No bill photo submissions in this filter yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((sub) => {
            const isBusy = busyId === sub.id;
            return (
              <article
                key={sub.id}
                className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <button
                  type="button"
                  onClick={() => setZoomed(sub)}
                  className="group relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800"
                  title="Click to zoom photo"
                >
                  <img
                    src={sub.imageDataUrl}
                    alt={sub.customerHint || `Bill photo by ${sub.createdByName}`}
                    className="h-full w-full object-cover transition-transform group-hover:scale-105"
                  />
                  <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-slate-900/70 px-2 py-1 text-[10px] font-semibold text-white">
                    <ZoomIn className="h-3 w-3" aria-hidden="true" />
                    Zoom
                  </span>
                </button>

                <div className="flex flex-1 flex-col space-y-2 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {sub.createdByName}
                      </span>
                      <RolePill role={sub.createdByRole} />
                    </div>
                    {sub.status === 'pending' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        Pending
                      </span>
                    ) : sub.status === 'invoiced' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Invoiced
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800 dark:bg-rose-950/70 dark:text-rose-300">
                        <XCircle className="h-3 w-3" aria-hidden="true" />
                        Rejected
                      </span>
                    )}
                  </div>

                  {(sub.customerHint || sub.cityHint) && (
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      {[sub.customerHint, sub.cityHint].filter(Boolean).join(' · ')}
                    </div>
                  )}

                  {sub.note && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {sub.note}
                    </p>
                  )}

                  <div className="mt-auto pt-1 text-[10px] text-slate-400">
                    {formatPhotoTime(sub.createdAt)}
                    {sub.linkedInvoiceId ? ` · Linked Bill` : ''}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                    {canCreateInvoice && sub.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => onCreateInvoiceFromPhoto?.(sub)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-blue-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                      >
                        <FilePlus2 className="h-3 w-3" aria-hidden="true" />
                        Create Invoice from Photo
                      </button>
                    )}

                    {isAdmin && sub.status === 'pending' && onUpdateStatus && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusChange(sub, 'invoiced')}
                          className="rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                        >
                          Mark Invoiced
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusChange(sub, 'rejected')}
                          className="rounded-md border border-rose-300 bg-rose-50 px-2 py-1.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                        >
                          Reject
                        </button>
                      </>
                    )}

                    {isCeo && onMentionPhoto && (
                      <button
                        type="button"
                        onClick={() => onMentionPhoto(sub)}
                        className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                      >
                        <MessageSquarePlus className="h-3 w-3" aria-hidden="true" />
                        Mention / Request Change
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Zoom Lightbox Modal */}
      {zoomed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bill photo preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-xs sm:p-6"
          onClick={() => setZoomed(null)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-700 px-4 py-2.5 text-xs text-slate-200">
              <div className="truncate font-semibold">
                {zoomed.customerHint || zoomed.createdByName}
                {zoomed.cityHint ? ` · ${zoomed.cityHint}` : ''}
              </div>
              <button
                type="button"
                onClick={() => setZoomed(null)}
                aria-label="Close photo preview"
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-black p-2 text-center">
              <img
                src={zoomed.imageDataUrl}
                alt={zoomed.customerHint || 'Bill photo'}
                className="mx-auto max-h-[80vh] w-auto rounded object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
