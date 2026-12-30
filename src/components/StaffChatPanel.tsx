import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Eye, FileText, Loader2, MessageSquare, Send } from 'lucide-react';
import type {
  AuditActor,
  BillPhotoSubmission,
  Invoice,
  StaffMessage,
  UserProfile,
  UserRole,
} from '../types/models';
import {
  buildStaffChatThreads,
  buildStaffMessagePayload,
} from '../utils/fieldOps';
import { RolePill } from './ApprovalBadge';

export interface StaffChatPanelProps {
  messages: StaffMessage[];
  workspaceUsers: UserProfile[];
  invoices?: Invoice[];
  currentActor?: AuditActor;
  userRole: UserRole;
  readOnly?: boolean;
  initialThreadStaffUid?: string | null;
  onSendMessage?: (message: StaffMessage) => Promise<void>;
  onUploadBillPhoto?: (file: File, meta: { note?: string }) => Promise<BillPhotoSubmission | null>;
  onMarkThreadRead?: (messageIds: string[], reader: 'admin' | 'staff') => Promise<void>;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
}

type RoleFilter = 'all' | 'market' | 'shop' | 'office';

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function StaffChatPanel({
  messages,
  workspaceUsers,
  invoices = [],
  currentActor,
  userRole,
  readOnly = false,
  initialThreadStaffUid = null,
  onSendMessage,
  onUploadBillPhoto,
  onMarkThreadRead,
  onToast,
}: StaffChatPanelProps) {
  const isReadOnly = readOnly || userRole === 'ceo';
  const isMultiThread = userRole === 'admin' || userRole === 'ceo';

  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [selectedThreadUid, setSelectedThreadUid] = useState<string | null>(
    initialThreadStaffUid ?? (!isMultiThread && currentActor ? currentActor.uid : null),
  );
  const [draftText, setDraftText] = useState('');
  const [linkedInvoiceId, setLinkedInvoiceId] = useState('');
  const [sending, setSending] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const listEndRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const handleChatPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadBillPhoto || !currentActor || !activeThreadUid || isReadOnly) return;
    setPhotoBusy(true);
    try {
      const sub = await onUploadBillPhoto(file, { note: draftText.trim() });
      if (sub && onSendMessage) {
        const msg = buildStaffMessagePayload({
          threadStaffUid: activeThreadUid,
          threadStaffName: activeThread?.staffName || currentActor.name,
          sender: currentActor,
          text: `Uploaded a manual bill photo to Shared Bill Photos queue${draftText.trim() ? `: ${draftText.trim()}` : '.'}`,
        });
        await onSendMessage(msg);
        setDraftText('');
      }
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not attach bill photo.',
        'error',
      );
    } finally {
      setPhotoBusy(false);
    }
  };

  const threads = useMemo(
    () => buildStaffChatThreads(messages, workspaceUsers),
    [messages, workspaceUsers],
  );

  const filteredThreads = useMemo(() => {
    if (!isMultiThread) return threads;
    if (roleFilter === 'all') return threads;
    return threads.filter((t) => {
      if (roleFilter === 'shop') return t.role === 'shop' || t.role === 'staff';
      return t.role === roleFilter;
    });
  }, [threads, isMultiThread, roleFilter]);

  const activeThreadUid = useMemo(() => {
    if (!isMultiThread) return currentActor?.uid ?? null;
    if (selectedThreadUid && threads.some((t) => t.staffUid === selectedThreadUid)) {
      return selectedThreadUid;
    }
    return filteredThreads[0]?.staffUid ?? null;
  }, [isMultiThread, currentActor, selectedThreadUid, threads, filteredThreads]);

  const activeThread = useMemo(() => {
    if (!activeThreadUid) return null;
    return (
      threads.find((t) => t.staffUid === activeThreadUid) ?? {
        staffUid: activeThreadUid,
        staffName: currentActor?.name ?? 'Office Admin',
        email: '',
        role: userRole,
        active: true,
        messages: messages.filter((m) => m.threadStaffUid === activeThreadUid),
        lastMessageAt: null,
        lastMessagePreview: '',
        unreadForAdmin: 0,
        unreadForStaff: 0,
      }
    );
  }, [activeThreadUid, threads, currentActor, userRole, messages]);

  const invoiceById = useMemo(
    () => new Map(invoices.map((inv) => [inv.id, inv])),
    [invoices],
  );

  // Auto-mark unread messages in the active thread as read (never for CEO read-only)
  useEffect(() => {
    if (isReadOnly || !onMarkThreadRead || !activeThread) return;
    if (userRole === 'admin') {
      const unreadIds = activeThread.messages
        .filter((m) => !m.readByAdmin && m.senderRole !== 'admin')
        .map((m) => m.id);
      if (unreadIds.length > 0) {
        void onMarkThreadRead(unreadIds, 'admin');
      }
    } else if (currentActor && activeThread.staffUid === currentActor.uid) {
      const unreadIds = activeThread.messages
        .filter((m) => !m.readByStaff && m.senderRole === 'admin')
        .map((m) => m.id);
      if (unreadIds.length > 0) {
        void onMarkThreadRead(unreadIds, 'staff');
      }
    }
  }, [isReadOnly, onMarkThreadRead, activeThread, userRole, currentActor]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activeThread?.messages.length, activeThreadUid]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || !currentActor || !onSendMessage || !activeThreadUid) return;
    const text = draftText.trim();
    if (!text) return;

    setSending(true);
    try {
      const msg = buildStaffMessagePayload({
        threadStaffUid: activeThreadUid,
        threadStaffName: activeThread?.staffName || currentActor.name,
        sender: currentActor,
        text,
        linkedInvoiceId: linkedInvoiceId || undefined,
      });
      await onSendMessage(msg);
      setDraftText('');
      setLinkedInvoiceId('');
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not send message.',
        'error',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      data-testid="staff-chat-panel"
      className="flex min-h-[520px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 md:flex-row"
    >
      {/* Left Thread List (Admin & CEO Oversight) */}
      {isMultiThread && (
        <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/40 md:w-72 md:border-b-0 md:border-r">
          <div className="border-b border-slate-200 p-3 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                Staff Threads ({filteredThreads.length})
              </span>
              {isReadOnly && (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                  <Eye className="h-2.5 w-2.5" aria-hidden="true" />
                  Watch
                </span>
              )}
            </div>

            <div className="mt-2 flex flex-wrap gap-1">
              {(['all', 'market', 'shop', 'office'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold capitalize transition-colors ${
                    roleFilter === r
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-white text-slate-600 hover:bg-slate-200/70 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <ul className="max-h-60 flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800 md:max-h-[540px]">
            {filteredThreads.length === 0 ? (
              <li className="p-4 text-center text-xs text-slate-500">
                No staff members in this role filter yet.
              </li>
            ) : (
              filteredThreads.map((t) => {
                const isSelected = t.staffUid === activeThreadUid;
                return (
                  <li key={t.staffUid}>
                    <button
                      type="button"
                      onClick={() => setSelectedThreadUid(t.staffUid)}
                      className={`flex w-full items-start justify-between gap-2 px-3 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-blue-50/90 dark:bg-blue-950/40'
                          : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                            {t.staffName}
                          </span>
                          <RolePill role={t.role} />
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {t.lastMessagePreview || 'No messages yet — click to start'}
                        </p>
                      </div>
                      {userRole === 'admin' && t.unreadForAdmin > 0 && (
                        <span className="shrink-0 rounded-full bg-blue-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                          {t.unreadForAdmin}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </aside>
      )}

      {/* Right Thread Messages & Composer */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/60 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex min-w-0 items-center gap-2">
            <MessageSquare className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isMultiThread
                    ? activeThread
                      ? activeThread.staffName
                      : 'Select a staff member'
                    : 'Office Admin Coordination'}
                </h3>
                {isMultiThread && activeThread && <RolePill role={activeThread.role} />}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isReadOnly
                  ? 'CEO Executive Read-Only Watch — messages cannot be sent or edited here.'
                  : 'Coordinate orders, rates, dispatches & bills directly.'}
              </p>
            </div>
          </div>
        </div>

        {/* Message List */}
        <div className="flex-1 space-y-2.5 overflow-y-auto p-4" style={{ maxHeight: '420px' }}>
          {!activeThread || activeThread.messages.length === 0 ? (
            <div className="flex h-full min-h-[200px] items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
              {isReadOnly
                ? 'No coordination messages in this thread yet.'
                : 'No messages yet. Send a quick update to start coordinating.'}
            </div>
          ) : (
            activeThread.messages.map((msg) => {
              const isMine = currentActor && msg.senderUid === currentActor.uid;
              const linkedInv = msg.linkedInvoiceId ? invoiceById.get(msg.linkedInvoiceId) : undefined;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-3.5 py-2 text-xs shadow-2xs ${
                      isMine
                        ? 'bg-blue-700 text-white dark:bg-blue-600'
                        : 'border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <div className="mb-0.5 flex items-center gap-1.5 text-[10px] opacity-80">
                      <span className="font-semibold">{msg.senderName}</span>
                      <span>·</span>
                      <span>{formatMessageTime(msg.createdAt)}</span>
                    </div>
                    <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</p>
                    {msg.linkedInvoiceId && (
                      <div
                        className={`mt-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          isMine
                            ? 'bg-white/15 text-white'
                            : 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300'
                        }`}
                      >
                        <FileText className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {linkedInv
                            ? `Ref: ${linkedInv.invoiceNo} (${linkedInv.customerName})`
                            : `Bill Ref: ${msg.linkedInvoiceId}`}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={listEndRef} />
        </div>

        {/* Composer (Strictly hidden for CEO read-only) */}
        {!isReadOnly && activeThreadUid && (
          <form
            onSubmit={(e) => void handleSend(e)}
            className="border-t border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900"
          >
            {invoices.length > 0 && (
              <div className="mb-2">
                <select
                  aria-label="Attach optional bill reference"
                  value={linkedInvoiceId}
                  onChange={(e) => setLinkedInvoiceId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 sm:w-auto"
                >
                  <option value="">Attach Bill Reference (Optional)</option>
                  {invoices.slice(0, 25).map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNo} — {inv.customerName}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex items-center gap-2">
              {onUploadBillPhoto && (
                <>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void handleChatPhotoChange(e)}
                    className="hidden"
                    aria-label="Attach bill photo to Office queue"
                  />
                  <button
                    type="button"
                    disabled={photoBusy}
                    onClick={() => photoInputRef.current?.click()}
                    title="Share bill photo to Office queue"
                    className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {photoBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Camera className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </>
              )}
              <input
                type="text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="Type message for Office / Market coordination..."
                maxLength={1000}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={sending || !draftText.trim()}
                data-testid="staff-chat-send-btn"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                {sending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Send</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
