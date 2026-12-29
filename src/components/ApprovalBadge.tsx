import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import type { ApprovalStatus, UserRole } from '../types/models';
import { getRoleShortLabel } from '../utils/adminWhitelist';

interface ApprovalBadgeProps {
  status?: ApprovalStatus;
  rejectionReason?: string;
  showApproved?: boolean;
  compact?: boolean;
}

export function ApprovalBadge({
  status = 'approved',
  rejectionReason,
  showApproved = false,
  compact = false,
}: ApprovalBadgeProps) {
  if (status === 'approved' && !showApproved) return null;

  if (status === 'pending') {
    return (
      <span
        data-testid="approval-badge-pending"
        title="Waiting for Admin approval"
        className={`inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 font-semibold text-amber-800 whitespace-nowrap dark:border-amber-700/80 dark:bg-amber-950/60 dark:text-amber-300 ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        }`}
      >
        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
        {compact ? 'Pending' : 'Pending Approval'}
      </span>
    );
  }

  if (status === 'rejected') {
    return (
      <span
        data-testid="approval-badge-rejected"
        title={rejectionReason ? `Rejected: ${rejectionReason}` : 'Rejected by Admin'}
        className={`inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 font-semibold text-rose-800 whitespace-nowrap dark:border-rose-800/80 dark:bg-rose-950/60 dark:text-rose-300 ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        }`}
      >
        <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
        Rejected
      </span>
    );
  }

  return (
    <span
      data-testid="approval-badge-approved"
      className={`inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 font-semibold text-emerald-800 whitespace-nowrap dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300 ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
      Approved
    </span>
  );
}

interface RolePillProps {
  role?: UserRole | null;
}

export function RolePill({ role }: RolePillProps) {
  const styles =
    role === 'admin'
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
      : role === 'ceo'
        ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
        : role === 'market'
          ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300'
          : role === 'office'
            ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
            : 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300';

  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${styles}`}
    >
      {getRoleShortLabel(role)}
    </span>
  );
}
