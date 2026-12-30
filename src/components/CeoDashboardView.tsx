import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Briefcase,
  Building2,
  Camera,
  Clock,
  Eye,
  FileText,
  IndianRupee,
  Loader2,
  MapPin,
  MessageSquare,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Store,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AppState,
  BillPhotoSubmission,
  CeoDirective,
  CeoDirectiveTargetType,
  FieldVisit,
  Invoice,
  Party,
  Payment,
  StaffMessage,
  UserProfile,
  UserRole,
  ViewId,
} from '../types/models';
import { countPendingApprovals } from '../utils/accessControl';
import { countOpenCeoDirectives } from '../utils/ceoDirectivesAndPhotos';
import { formatCurrency, formatInvoiceDate, getTodayIso } from '../utils/calculations';
import { buildProfitFinancialReport } from '../utils/reports';
import { ApprovalBadge, RolePill } from './ApprovalBadge';

const LazyFieldTrackingView = lazy(() =>
  import('./FieldTrackingView').then((m) => ({ default: m.FieldTrackingView })),
);
const LazyStaffChatPanel = lazy(() =>
  import('./StaffChatPanel').then((m) => ({ default: m.StaffChatPanel })),
);
const LazyBillPhotosQueueView = lazy(() =>
  import('./BillPhotosQueueView').then((m) => ({ default: m.BillPhotosQueueView })),
);
const LazyCeoDirectivesPanel = lazy(() =>
  import('./CeoDirectivesPanel').then((m) => ({ default: m.CeoDirectivesPanel })),
);

interface CeoDashboardViewProps {
  state: AppState;
  workspaceUsers: UserProfile[];
  fieldVisits?: FieldVisit[];
  staffMessages?: StaffMessage[];
  billPhotos?: BillPhotoSubmission[];
  ceoDirectives?: CeoDirective[];
  usersLoading?: boolean;
  onRefreshUsers?: () => void;
  onCreateDirective?: (input: {
    targetType: CeoDirectiveTargetType;
    targetId?: string;
    targetLabel: string;
    assignedStaffUid?: string;
    message: string;
  }) => Promise<void>;
  onOpenInvoice: (invoice: Invoice) => void;
  onNavigate?: (view: ViewId) => void;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
}

interface PendingItemSummary {
  id: string;
  type: string;
  refNo: string;
  title: string;
  date: string;
  amount?: number;
}

interface EmployeeActivityRow {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  todayBillsCount: number;
  totalBillsCount: number;
  totalSalesAmount: number;
  pendingCount: number;
  lastActivityAt: string | null;
  invoices: Invoice[];
  clientsAdded: Party[];
  receipts: Payment[];
  pendingItems: PendingItemSummary[];
}

type DrilldownTab = 'invoices' | 'clients' | 'receipts' | 'pending';

function formatActivityTimestamp(iso: string | null): string {
  if (!iso) return 'No activity yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-PK', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function maxIso(current: string | null, candidate: string | undefined): string | null {
  if (!candidate) return current;
  if (!current) return candidate;
  return candidate > current ? candidate : current;
}

export function CeoDashboardView({
  state,
  workspaceUsers,
  fieldVisits = [],
  staffMessages = [],
  billPhotos = [],
  ceoDirectives = [],
  usersLoading = false,
  onRefreshUsers,
  onCreateDirective,
  onOpenInvoice,
  onNavigate,
  onToast,
}: CeoDashboardViewProps) {
  const todayIso = getTodayIso();
  const [ceoTab, setCeoTab] = useState<'overview' | 'tracking' | 'photos' | 'chat' | 'mentions'>('overview');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [drilldownTab, setDrilldownTab] = useState<DrilldownTab>('invoices');
  const [directiveDraft, setDirectiveDraft] = useState<{
    targetType: CeoDirectiveTargetType;
    targetId?: string;
    targetLabel: string;
    assignedStaffUid?: string;
  } | null>(null);
  const [directiveMessage, setDirectiveMessage] = useState('');
  const [directiveBusy, setDirectiveBusy] = useState(false);

  const openDirectivesCount = useMemo(
    () => countOpenCeoDirectives(ceoDirectives),
    [ceoDirectives],
  );

  const openMentionModal = (target: {
    targetType: CeoDirectiveTargetType;
    targetId?: string;
    targetLabel: string;
    assignedStaffUid?: string;
  }) => {
    setDirectiveDraft(target);
    setDirectiveMessage('');
  };

  const handleSubmitDirective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directiveDraft || !onCreateDirective) return;
    const msg = directiveMessage.trim();
    if (!msg) return;
    setDirectiveBusy(true);
    try {
      await onCreateDirective({ ...directiveDraft, message: msg });
      setDirectiveDraft(null);
      setDirectiveMessage('');
      onToast?.('Sent mention / change request to Admin.');
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not send CEO directive.',
        'error',
      );
    } finally {
      setDirectiveBusy(false);
    }
  };

  useEffect(() => {
    if (!selectedUid) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedUid(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedUid]);

  const profitReport = useMemo(
    () => buildProfitFinancialReport(state, '', '', todayIso),
    [state, todayIso],
  );

  const totalSales = useMemo(
    () => state.invoices.reduce((sum, inv) => sum + inv.total, 0),
    [state.invoices],
  );

  const todaySales = useMemo(
    () =>
      state.invoices
        .filter((inv) => inv.date === todayIso)
        .reduce((sum, inv) => sum + inv.total, 0),
    [state.invoices, todayIso],
  );

  const pendingApprovalsTotal = useMemo(() => countPendingApprovals(state), [state]);

  const employees = useMemo<EmployeeActivityRow[]>(() => {
    const map = new Map<string, EmployeeActivityRow>();

    const ensureEmployee = (
      uid: string,
      fallbackName: string,
      fallbackRole: UserRole = 'staff',
      email = '',
      active = true,
    ): EmployeeActivityRow => {
      const existing = map.get(uid);
      if (existing) return existing;
      const created: EmployeeActivityRow = {
        uid,
        name: fallbackName || 'Staff Member',
        email,
        role: fallbackRole,
        active,
        todayBillsCount: 0,
        totalBillsCount: 0,
        totalSalesAmount: 0,
        pendingCount: 0,
        lastActivityAt: null,
        invoices: [],
        clientsAdded: [],
        receipts: [],
        pendingItems: [],
      };
      map.set(uid, created);
      return created;
    };

    // Seed from authoritative workspaceUsers (exclude CEO self from operational employee groups)
    for (const user of workspaceUsers) {
      if (user.role === 'ceo') continue;
      ensureEmployee(user.uid, user.name, user.role, user.email, user.active);
    }

    const touchActor = (
      rec: { createdBy?: string; createdByName?: string; createdByRole?: UserRole },
      timestamp?: string,
    ): EmployeeActivityRow | null => {
      const uid = (rec.createdBy ?? '').trim();
      if (!uid) return null;
      const emp = ensureEmployee(
        uid,
        (rec.createdByName ?? '').trim() || uid,
        rec.createdByRole ?? 'staff',
      );
      emp.lastActivityAt = maxIso(emp.lastActivityAt, timestamp);
      return emp;
    };

    for (const inv of state.invoices) {
      const emp = touchActor(inv, inv.createdAt || inv.date);
      if (!emp) continue;
      emp.invoices.push(inv);
      emp.totalBillsCount += 1;
      emp.totalSalesAmount += inv.total;
      if (inv.date === todayIso) emp.todayBillsCount += 1;
      if (inv.approvalStatus === 'pending') {
        emp.pendingCount += 1;
        emp.pendingItems.push({
          id: `inv_${inv.id}`,
          type: 'Invoice',
          refNo: inv.invoiceNo,
          title: inv.customerName,
          date: inv.date,
          amount: inv.total,
        });
      }
    }

    for (const party of state.parties) {
      const emp = touchActor(party, party.createdAt);
      if (!emp) continue;
      if (party.type === 'customer') {
        emp.clientsAdded.push(party);
      }
      if (party.approvalStatus === 'pending') {
        emp.pendingCount += 1;
        emp.pendingItems.push({
          id: `party_${party.id}`,
          type: party.type === 'customer' ? 'Customer' : 'Supplier',
          refNo: party.accountNo || '—',
          title: party.name,
          date: party.createdAt.slice(0, 10),
        });
      }
    }

    for (const pay of state.payments) {
      const emp = touchActor(pay, pay.createdAt || pay.date);
      if (!emp) continue;
      if (pay.partyType === 'customer') {
        emp.receipts.push(pay);
      }
      if (pay.approvalStatus === 'pending') {
        emp.pendingCount += 1;
        emp.pendingItems.push({
          id: `pay_${pay.id}`,
          type: pay.partyType === 'customer' ? 'Receipt' : 'Payment',
          refNo: pay.voucherNo,
          title: pay.partyName,
          date: pay.date,
          amount: pay.amount,
        });
      }
    }

    for (const pur of state.purchases) {
      const emp = touchActor(pur, pur.createdAt || pur.date);
      if (!emp) continue;
      if (pur.approvalStatus === 'pending') {
        emp.pendingCount += 1;
        emp.pendingItems.push({
          id: `pur_${pur.id}`,
          type: 'Purchase',
          refNo: pur.billNo,
          title: pur.supplierName,
          date: pur.date,
          amount: pur.total,
        });
      }
    }

    for (const ret of state.salesReturns) {
      const emp = touchActor(ret, ret.createdAt || ret.date);
      if (!emp) continue;
      if (ret.approvalStatus === 'pending') {
        emp.pendingCount += 1;
        emp.pendingItems.push({
          id: `ret_${ret.id}`,
          type: 'Sales Return',
          refNo: ret.returnNo,
          title: ret.customerName,
          date: ret.date,
          amount: ret.total,
        });
      }
    }

    for (const exp of state.expenses) {
      const emp = touchActor(exp, exp.createdAt || exp.date);
      if (!emp) continue;
      if (exp.approvalStatus === 'pending') {
        emp.pendingCount += 1;
        emp.pendingItems.push({
          id: `exp_${exp.id}`,
          type: 'Expense',
          refNo: exp.voucherNo,
          title: `${exp.category}${exp.description ? ` — ${exp.description}` : ''}`,
          date: exp.date,
          amount: exp.amount,
        });
      }
    }

    for (const chq of state.cheques ?? []) {
      const emp = touchActor(chq, chq.createdAt || chq.issueDate);
      if (!emp) continue;
      if (chq.approvalStatus === 'pending') {
        emp.pendingCount += 1;
        emp.pendingItems.push({
          id: `chq_${chq.id}`,
          type: 'Cheque (PDC)',
          refNo: chq.chequeNo,
          title: `${chq.partyName} (${chq.bankName})`,
          date: chq.dueDate,
          amount: chq.amount,
        });
      }
    }

    for (const prod of state.products) {
      const emp = touchActor(prod, prod.updatedAt);
      if (!emp) continue;
      if (prod.approvalStatus === 'pending') {
        emp.pendingCount += 1;
        emp.pendingItems.push({
          id: `prod_${prod.id}`,
          type: 'Product',
          refNo: prod.code || prod.sku,
          title: prod.name,
          date: prod.updatedAt.slice(0, 10),
          amount: prod.rate,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (b.totalSalesAmount !== a.totalSalesAmount) return b.totalSalesAmount - a.totalSalesAmount;
      return a.name.localeCompare(b.name);
    });
  }, [workspaceUsers, state, todayIso]);

  const groupedEmployees = useMemo(() => {
    const adminOffice = employees.filter((e) => e.role === 'admin' || e.role === 'office');
    const market = employees.filter((e) => e.role === 'market');
    const shop = employees.filter((e) => e.role === 'shop' || e.role === 'staff');
    return [
      {
        key: 'admin-office',
        title: 'Admin / Office',
        subtitle: 'Workspace management, purchasing, inventory & back-office operations',
        icon: Building2,
        accent: 'text-sky-700 dark:text-sky-400',
        items: adminOffice,
      },
      {
        key: 'market',
        title: 'Market Staff',
        subtitle: 'Field sales, customer onboarding & market collections',
        icon: Briefcase,
        accent: 'text-purple-700 dark:text-purple-400',
        items: market,
      },
      {
        key: 'shop',
        title: 'Shop Staff',
        subtitle: 'Counter billing, returns, receipts & day-to-day shop activity',
        icon: Store,
        accent: 'text-blue-700 dark:text-blue-400',
        items: shop,
      },
    ];
  }, [employees]);

  const activeStaffCount = useMemo(
    () => employees.filter((e) => e.active).length,
    [employees],
  );

  const selectedEmployee = useMemo(
    () => (selectedUid ? employees.find((e) => e.uid === selectedUid) ?? null : null),
    [employees, selectedUid],
  );

  const handleSelectEmployee = (uid: string) => {
    setSelectedUid(uid);
    setDrilldownTab('invoices');
  };

  return (
    <div className="space-y-6" data-testid="ceo-dashboard-view">
      {/* Executive Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50 via-white to-slate-50 px-5 py-4 dark:border-indigo-900/60 dark:from-indigo-950/40 dark:via-slate-900 dark:to-slate-900">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300 bg-indigo-100/80 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300">
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              CEO Executive Watch · Read-Only
            </span>
          </div>
          <h1 className="mt-2 text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl">
            {state.company.name} — Executive Overview
          </h1>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Live read-only oversight across Sales, Profit, Pending Approvals, and every team member.
            Day-to-day edits, approvals &amp; user management remain under Admin control.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              Profit Reports
            </button>
          )}
          {onRefreshUsers && (
            <button
              type="button"
              onClick={onRefreshUsers}
              disabled={usersLoading}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-60 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${usersLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              {usersLoading ? 'Refreshing…' : 'Refresh Team'}
            </button>
          )}
        </div>
      </div>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Total Sales</span>
            <IndianRupee className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          </div>
          <div
            data-testid="ceo-kpi-total-sales"
            className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100"
          >
            {formatCurrency(totalSales)}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Today: <span className="font-semibold text-slate-700 dark:text-slate-200">{formatCurrency(todaySales)}</span> · {state.invoices.length} bills
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Estimated Net Profit</span>
            <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <div
            data-testid="ceo-kpi-estimated-profit"
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              profitReport.netProfit >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {formatCurrency(profitReport.netProfit)}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Gross: {formatCurrency(profitReport.grossProfit)} ({profitReport.grossMarginPercent.toFixed(1)}%)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Pending Approvals</span>
            <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          </div>
          <div
            data-testid="ceo-kpi-pending-approvals"
            className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400"
          >
            {pendingApprovalsTotal}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Awaiting Admin review across all modules
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Active Staff</span>
            <UserCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          </div>
          <div
            data-testid="ceo-kpi-active-staff"
            className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100"
          >
            {activeStaffCount}
            <span className="ml-1.5 text-sm font-normal text-slate-400">/ {employees.length}</span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Click any employee below for read-only drilldown
          </p>
        </div>
      </div>

      {/* CEO Watch Section Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'overview', label: 'Team & KPIs', icon: Users },
              { id: 'tracking', label: `Field Tracking (${fieldVisits.length})`, icon: MapPin },
              { id: 'photos', label: `Shared Bill Photos (${billPhotos.length})`, icon: Camera },
              { id: 'chat', label: `Staff Chat Watch (${staffMessages.length})`, icon: MessageSquare },
              { id: 'mentions', label: `CEO Mentions (${openDirectivesCount} Open)`, icon: MessageSquarePlus },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = ceoTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCeoTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {onCreateDirective && (
          <button
            type="button"
            onClick={() =>
              openMentionModal({
                targetType: 'general',
                targetLabel: 'Executive Watch — General',
              })
            }
            data-testid="ceo-quick-mention-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
            Mention / Request Change
          </button>
        )}
      </div>

      {ceoTab === 'tracking' && (
        <Suspense fallback={<div className="p-6 text-center text-xs text-slate-500">Loading Field Tracking…</div>}>
          <LazyFieldTrackingView
            visits={fieldVisits}
            customers={state.parties.filter((p) => p.type === 'customer')}
            workspaceUsers={workspaceUsers}
            userRole="ceo"
            readOnly
            onMentionVisit={
              onCreateDirective
                ? (visit) =>
                    openMentionModal({
                      targetType: 'visit',
                      targetId: visit.id,
                      targetLabel: `Visit: ${visit.staffName} — ${visit.city}${visit.partyName ? ` (${visit.partyName})` : ''}`,
                      assignedStaffUid: visit.uid,
                    })
                : undefined
            }
          />
        </Suspense>
      )}

      {ceoTab === 'photos' && (
        <Suspense fallback={<div className="p-6 text-center text-xs text-slate-500">Loading Shared Bill Photos…</div>}>
          <LazyBillPhotosQueueView
            submissions={billPhotos}
            userRole="ceo"
            readOnly
            onMentionPhoto={
              onCreateDirective
                ? (photo) =>
                    openMentionModal({
                      targetType: 'billPhoto',
                      targetId: photo.id,
                      targetLabel: `Bill Photo: ${photo.customerHint || photo.createdByName}${photo.cityHint ? ` (${photo.cityHint})` : ''}`,
                      assignedStaffUid: photo.createdBy,
                    })
                : undefined
            }
          />
        </Suspense>
      )}

      {ceoTab === 'mentions' && (
        <Suspense fallback={<div className="p-6 text-center text-xs text-slate-500">Loading CEO Mentions…</div>}>
          <LazyCeoDirectivesPanel
            directives={ceoDirectives}
            userRole="ceo"
            onToast={onToast}
          />
        </Suspense>
      )}

      {ceoTab === 'chat' && (
        <Suspense fallback={<div className="p-6 text-center text-xs text-slate-500">Loading Staff Chat Watch…</div>}>
          <LazyStaffChatPanel
            messages={staffMessages}
            workspaceUsers={workspaceUsers}
            invoices={state.invoices}
            userRole="ceo"
            readOnly
          />
        </Suspense>
      )}

      {ceoTab === 'overview' && (
      <div className="space-y-5">
        {groupedEmployees.map((group) => {
          const GroupIcon = group.icon;
          return (
            <section
              key={group.key}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-center gap-2.5">
                  <GroupIcon className={`h-4 w-4 shrink-0 ${group.accent}`} aria-hidden="true" />
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {group.title}
                      <span className="ml-2 rounded-full bg-slate-200/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                        {group.items.length}
                      </span>
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {group.subtitle}
                    </p>
                  </div>
                </div>
              </div>

              {group.items.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No accounts in {group.title} yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/50 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                        <th className="px-4 py-2.5">Employee</th>
                        <th className="px-3 py-2.5">Role &amp; Status</th>
                        <th className="px-3 py-2.5 text-right">Today / Total Bills</th>
                        <th className="px-3 py-2.5 text-right">Total Sales</th>
                        <th className="px-3 py-2.5 text-right">Pending</th>
                        <th className="px-4 py-2.5 text-right">Last Activity</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {group.items.map((emp) => (
                        <tr
                          key={emp.uid}
                          onClick={() => handleSelectEmployee(emp.uid)}
                          className="cursor-pointer transition-colors hover:bg-indigo-50/50 dark:hover:bg-indigo-950/25"
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {emp.name}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {emp.email || emp.uid}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <RolePill role={emp.role} />
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  emp.active
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                }`}
                              >
                                {emp.active ? 'Active' : 'Disabled'}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {emp.todayBillsCount}
                            </span>
                            <span className="text-slate-400"> / {emp.totalBillsCount}</span>
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatCurrency(emp.totalSalesAmount)}
                          </td>
                          <td className="px-3 py-3 text-right">
                            {emp.pendingCount > 0 ? (
                              <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                {emp.pendingCount}
                              </span>
                            ) : (
                              <span className="font-mono text-slate-400">0</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <Activity className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                              {formatActivityTimestamp(emp.lastActivityAt)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </div>
      )}

      {/* Read-Only Employee Drilldown Modal */}
      {selectedEmployee && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Activity drilldown for ${selectedEmployee.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-5"
          onClick={() => setSelectedUid(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4 dark:border-slate-800 dark:bg-slate-800/50">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {selectedEmployee.name}
                  </h3>
                  <RolePill role={selectedEmployee.role} />
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      selectedEmployee.active
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    }`}
                  >
                    {selectedEmployee.active ? 'Active' : 'Disabled'}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                    <Eye className="h-3 w-3" aria-hidden="true" />
                    Read-Only
                  </span>
                  {onCreateDirective && (
                    <button
                      type="button"
                      onClick={() =>
                        openMentionModal({
                          targetType: 'employee',
                          targetId: selectedEmployee.uid,
                          targetLabel: `Employee: ${selectedEmployee.name}`,
                          assignedStaffUid: selectedEmployee.uid,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-full border border-indigo-300 bg-indigo-600 px-2.5 py-0.5 text-[10px] font-semibold text-white hover:bg-indigo-700"
                    >
                      <MessageSquarePlus className="h-3 w-3" aria-hidden="true" />
                      Mention / Request Change
                    </button>
                  )}
                </div>
                <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">
                  {selectedEmployee.email || selectedEmployee.uid} · Last activity:{' '}
                  {formatActivityTimestamp(selectedEmployee.lastActivityAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUid(null)}
                aria-label="Close drilldown"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Summary Strip */}
            <div className="grid grid-cols-2 gap-2 border-b border-slate-200 bg-white px-5 py-3 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Total Sales</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                  {formatCurrency(selectedEmployee.totalSalesAmount)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Today / Total Bills</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                  {selectedEmployee.todayBillsCount} / {selectedEmployee.totalBillsCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Clients Added</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                  {selectedEmployee.clientsAdded.length}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Pending Items</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-amber-700 dark:text-amber-400">
                  {selectedEmployee.pendingCount}
                </div>
              </div>
            </div>

            {/* Drilldown Tabs */}
            <div className="flex flex-wrap gap-1 border-b border-slate-200 bg-slate-50/70 px-5 py-2 dark:border-slate-800 dark:bg-slate-800/30">
              {(
                [
                  { id: 'invoices', label: 'Recent Invoices', count: selectedEmployee.invoices.length, icon: FileText },
                  { id: 'clients', label: 'Clients Added', count: selectedEmployee.clientsAdded.length, icon: Users },
                  { id: 'receipts', label: 'Receipts', count: selectedEmployee.receipts.length, icon: Wallet },
                  { id: 'pending', label: 'Pending Items', count: selectedEmployee.pendingItems.length, icon: Clock },
                ] as const
              ).map((t) => {
                const TabIcon = t.icon;
                const active = drilldownTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDrilldownTab(t.id)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    <TabIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {drilldownTab === 'invoices' && (
                selectedEmployee.invoices.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">No invoices recorded by this employee yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedEmployee.invoices.slice(0, 25).map((inv) => (
                      <li
                        key={inv.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedUid(null);
                                onOpenInvoice(inv);
                              }}
                              className="font-mono font-bold text-indigo-700 hover:underline dark:text-indigo-400"
                            >
                              {inv.invoiceNo}
                            </button>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {inv.customerName}
                            </span>
                            <ApprovalBadge status={inv.approvalStatus} compact />
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatInvoiceDate(inv.date)} · {inv.items.length} items
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatCurrency(inv.total)}
                          </span>
                          {onCreateDirective && (
                            <button
                              type="button"
                              onClick={() =>
                                openMentionModal({
                                  targetType: 'invoice',
                                  targetId: inv.id,
                                  targetLabel: `Invoice #${inv.invoiceNo} — ${inv.customerName}`,
                                  assignedStaffUid: selectedEmployee.uid,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                            >
                              <MessageSquarePlus className="h-3 w-3" aria-hidden="true" />
                              Mention
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )
              )}

              {drilldownTab === 'clients' && (
                selectedEmployee.clientsAdded.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">No clients added by this employee yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedEmployee.clientsAdded.map((c) => (
                      <li
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] font-semibold text-slate-500">
                              {c.accountNo || '—'}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {c.name}
                            </span>
                            <ApprovalBadge status={c.approvalStatus} compact />
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {[c.city, c.phone].filter(Boolean).join(' · ') || 'No contact details'}
                          </div>
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {formatInvoiceDate(c.createdAt.slice(0, 10))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              )}

              {drilldownTab === 'receipts' && (
                selectedEmployee.receipts.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">No customer receipts recorded by this employee yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedEmployee.receipts.slice(0, 25).map((r) => (
                      <li
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                              {r.voucherNo}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {r.partyName}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {r.mode}
                            </span>
                            <ApprovalBadge status={r.approvalStatus} compact />
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatInvoiceDate(r.date)}
                            {r.reference ? ` · Ref: ${r.reference}` : ''}
                          </div>
                        </div>
                        <div className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatCurrency(r.amount)}
                        </div>
                      </li>
                    ))}
                  </ul>
                )
              )}

              {drilldownTab === 'pending' && (
                selectedEmployee.pendingItems.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">No pending items for this employee.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedEmployee.pendingItems.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                              {item.type}
                            </span>
                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                              {item.refNo}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {item.title}
                            </span>
                            <ApprovalBadge status="pending" compact />
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatInvoiceDate(item.date)}
                          </div>
                        </div>
                        {typeof item.amount === 'number' && (
                          <div className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatCurrency(item.amount)}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )
              )}
            </div>
          </div>
        </div>
      )}
      {/* CEO Mention / Request Change Modal */}
      {directiveDraft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="CEO Mention or Change Request"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => !directiveBusy && setDirectiveDraft(null)}
        >
          <form
            onSubmit={(e) => void handleSubmitDirective(e)}
            className="w-full max-w-md space-y-3 rounded-xl border border-indigo-200 bg-white p-5 shadow-2xl dark:border-indigo-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Mention / Request Change
                </h3>
                <p className="mt-0.5 text-xs text-indigo-700 dark:text-indigo-300">
                  {directiveDraft.targetLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDirectiveDraft(null)}
                aria-label="Close mention dialog"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              required
              rows={4}
              maxLength={800}
              value={directiveMessage}
              onChange={(e) => setDirectiveMessage(e.target.value)}
              placeholder="Write what needs to be checked or changed by Admin..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDirectiveDraft(null)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={directiveBusy || !directiveMessage.trim()}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {directiveBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Send Request to Admin
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
