import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquarePlus,
  Send,
} from 'lucide-react';
import type {
  CeoDirective,
  CeoDirectiveTargetType,
  UserRole,
} from '../types/models';

export interface CeoDirectivesPanelProps {
  directives: CeoDirective[];
  userRole: UserRole;
  onResolveDirective?: (directive: CeoDirective, adminReply: string) => Promise<void>;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
}

const TARGET_BADGE_MAP: Record<CeoDirectiveTargetType, { label: string; className: string }> = {
  invoice: {
    label: 'Invoice',
    className: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
  },
  employee: {
    label: 'Employee',
    className: 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300',
  },
  visit: {
    label: 'Field Visit',
    className: 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300',
  },
  billPhoto: {
    label: 'Bill Photo',
    className: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  },
  general: {
    label: 'General',
    className: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  },
};

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function CeoDirectivesPanel({
  directives,
  userRole,
  onResolveDirective,
  onToast,
}: CeoDirectivesPanelProps) {
  const isAdmin = userRole === 'admin';
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const openCount = useMemo(
    () => directives.filter((d) => d.status === 'open').length,
    [directives],
  );
  const resolvedCount = useMemo(
    () => directives.filter((d) => d.status === 'resolved').length,
    [directives],
  );

  const visible = useMemo(() => {
    if (filter === 'all') return directives;
    return directives.filter((d) => d.status === filter);
  }, [directives, filter]);

  const handleResolve = async (directive: CeoDirective) => {
    if (!isAdmin || !onResolveDirective) return;
    setBusyId(directive.id);
    try {
      const reply = (replyDrafts[directive.id] ?? '').trim();
      await onResolveDirective(directive, reply);
      setReplyDrafts((prev) => {
        const next = { ...prev };
        delete next[directive.id];
        return next;
      });
      onToast?.('CEO directive marked resolved.');
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not resolve CEO directive.',
        'error',
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      id="ceo-directives-panel"
      data-testid="ceo-directives-panel"
      className="overflow-hidden rounded-xl border border-indigo-200/80 bg-white shadow-xs dark:border-indigo-900/60 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50/70 px-4 py-3 dark:border-indigo-900/50 dark:bg-indigo-950/35">
        <div className="flex items-center gap-2">
          <MessageSquarePlus className="h-4 w-4 text-indigo-700 dark:text-indigo-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            CEO Mentions / Change Requests
          </h2>
          {openCount > 0 && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">
              {openCount} Open
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {(
            [
              { id: 'open', label: `Open (${openCount})` },
              { id: 'resolved', label: `Resolved (${resolvedCount})` },
              { id: 'all', label: `All (${directives.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                filter === t.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          {filter === 'open'
            ? 'No open CEO mentions or change requests.'
            : 'No CEO directives match this filter.'}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {visible.map((dir) => {
            const badge = TARGET_BADGE_MAP[dir.targetType] ?? TARGET_BADGE_MAP.general;
            const isBusy = busyId === dir.id;
            return (
              <li key={dir.id} className="space-y-2 px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${badge.className}`}>
                      {badge.label}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {dir.targetLabel}
                    </span>
                    {dir.status === 'open' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        Open
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Resolved
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {dir.createdByName} · {formatShortTime(dir.createdAt)}
                  </span>
                </div>

                <p className="whitespace-pre-wrap rounded-md border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200">
                  {dir.message}
                </p>

                {dir.status === 'resolved' && (
                  <div className="rounded-md border border-emerald-200/80 bg-emerald-50/60 px-3 py-1.5 text-[11px] text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/35 dark:text-emerald-200">
                    <span className="font-semibold">
                      Admin ({dir.resolvedByName || 'Admin'}):
                    </span>{' '}
                    {dir.adminReply || 'Marked resolved.'}
                    {dir.resolvedAt && (
                      <span className="ml-2 text-[10px] opacity-75">
                        · {formatShortTime(dir.resolvedAt)}
                      </span>
                    )}
                  </div>
                )}

                {isAdmin && dir.status === 'open' && onResolveDirective && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={replyDrafts[dir.id] ?? ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [dir.id]: e.target.value }))
                      }
                      placeholder="Optional Admin reply / action taken..."
                      maxLength={500}
                      className="min-w-[200px] flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleResolve(dir)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="h-3 w-3" aria-hidden="true" />
                      )}
                      Mark Resolved
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
