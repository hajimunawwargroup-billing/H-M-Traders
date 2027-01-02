import {
  ArrowRight,
  Check,
  ClipboardList,
  ExternalLink,
  Loader2,
  MessageCircle,
  MessageSquare,
  Package,
  Printer,
  Wallet,
} from 'lucide-react';
import type {
  AgentProposalOutcome,
  CompanyProfile,
  Invoice,
  Payment,
} from '../types/models';
import type { AgentActionProposal } from '../services/adminAgentTools';
import { formatCurrency, formatDisplayDate } from '../utils/calculations';
import {
  buildWhatsAppShareUrl,
  formatWhatsAppInvoiceMessage,
  normalizeWhatsAppPhone,
} from '../utils/whatsapp';

interface AdminAgentProposalCardsProps {
  proposal: AgentActionProposal;
  company: CompanyProfile;
  busy: boolean;
  onApprove: () => void;
  onCancel: () => void;
  onOpenInvoice: (invoice: Invoice) => void;
  onNavigate: () => void;
}

function outcomeBadgeClass(outcome: AgentProposalOutcome): string {
  switch (outcome) {
    case 'executed':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300';
    case 'rejected':
      return 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200';
    case 'proposed':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300';
    case 'error':
      return 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300';
    default:
      return 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300';
  }
}

function formatPaymentWhatsAppReceipt(payment: Payment, company: CompanyProfile): string {
  return [
    `*${company.name}*`,
    company.tagline,
    '',
    `Assalam-o-Alaikum ${payment.partyName},`,
    payment.partyType === 'customer'
      ? `Aap ki payment receipt confirm ho gayi hai:`
      : `Aap ko payment record kar di gayi hai:`,
    `Voucher: *${payment.voucherNo}*`,
    `Amount: *${formatCurrency(payment.amount)}*`,
    `Mode: ${payment.mode}`,
    `Date: ${formatDisplayDate(payment.date)}`,
    payment.reference ? `Ref: ${payment.reference}` : '',
    '',
    `Shukriya!`,
  ]
    .filter(Boolean)
    .join('\n');
}

function ActionButtons({
  busy,
  label = 'Approve & Save',
  colorClass = 'bg-emerald-700 hover:bg-emerald-800',
  onApprove,
  onCancel,
}: {
  busy: boolean;
  label?: string;
  colorClass?: string;
  onApprove: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="mt-2.5 flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={onApprove}
        data-testid="agent-proposal-approve-btn"
        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${colorClass}`}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
        {label}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onCancel}
        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        Cancel
      </button>
    </div>
  );
}

export function AdminAgentProposalCard({
  proposal,
  company,
  busy,
  onApprove,
  onCancel,
  onOpenInvoice,
  onNavigate,
}: AdminAgentProposalCardsProps) {
  const isPending = proposal.status === 'pending';
  const isExecuted = proposal.status === 'executed';
  const badgeOutcome: AgentProposalOutcome = isExecuted
    ? 'executed'
    : proposal.status === 'rejected'
      ? 'rejected'
      : proposal.status === 'error'
        ? 'error'
        : 'proposed';

  const cardShell =
    'mt-2 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

  if (proposal.kind === 'navigate_to_item') {
    const { data } = proposal;
    return (
      <div className={cardShell} data-testid="agent-proposal-navigate">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-bold text-slate-900 dark:text-slate-100">{data.label}</div>
            {data.description && (
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {data.description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onNavigate}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            Open
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  }

  if (proposal.kind === 'sales_invoice') {
    const { data, savedInvoice } = proposal;
    return (
      <div
        data-testid="agent-proposal-sales-invoice"
        className="mt-2 rounded-xl border border-blue-200 bg-white p-3 text-slate-900 shadow-sm dark:border-blue-800/80 dark:bg-slate-950 dark:text-slate-100"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-xs font-bold text-blue-800 dark:text-blue-300">
            <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Invoice Confirmation Card</span>
          </div>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {isExecuted && savedInvoice ? `Saved #${savedInvoice.invoiceNo}` : proposal.status}
          </span>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
          <div>
            <span className="text-slate-500">Customer:</span>{' '}
            <span className="font-semibold">{data.customerName}</span>
          </div>
          <div className="text-right font-mono">
            {data.isWalkIn ? 'Walk-in' : data.customerAccountNo}
          </div>
          {data.customerPhone && (
            <div className="font-mono text-slate-600 dark:text-slate-300">{data.customerPhone}</div>
          )}
          <div className={`${data.customerPhone ? 'text-right' : ''} font-mono text-slate-500`}>
            {formatDisplayDate(data.date)}
          </div>
        </div>

        <div className="mt-2 overflow-hidden rounded-md border border-slate-200 dark:border-slate-800">
          <table className="w-full text-[11px]">
            <thead className="bg-slate-100 text-left text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-900 dark:text-slate-400">
              <tr>
                <th className="px-2 py-1">Item</th>
                <th className="px-1.5 py-1 text-right">Qty</th>
                <th className="px-1.5 py-1 text-right">Rate</th>
                <th className="px-2 py-1 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-2 py-1 font-medium">{item.productName}</td>
                  <td className="whitespace-nowrap px-1.5 py-1 text-right font-mono tabular-nums">
                    {item.quantity} {item.unit}
                  </td>
                  <td className="whitespace-nowrap px-1.5 py-1 text-right font-mono tabular-nums">
                    {item.rate.toFixed(2)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-right font-mono font-semibold tabular-nums">
                    {item.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-2 flex items-center justify-between text-xs">
          <span className="text-[10px] text-slate-500">No GST/FBR tax · Approved on save</span>
          <span className="font-mono text-sm font-bold">{formatCurrency(data.total)}</span>
        </div>

        {proposal.errorMessage && (
          <p className="mt-2 rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {proposal.errorMessage}
          </p>
        )}

        {isPending && (
          <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />
        )}

        {isExecuted && savedInvoice && (
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onOpenInvoice(savedInvoice)}
              data-testid="agent-postsave-pdf-btn"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
            >
              <Printer className="h-3.5 w-3.5" />
              Open / Print A4 PDF
            </button>
            <button
              type="button"
              onClick={() => {
                const phone = normalizeWhatsAppPhone(data.customerPhone || savedInvoice.customerPhone || '');
                const url = buildWhatsAppShareUrl(phone, formatWhatsAppInvoiceMessage(savedInvoice, company));
                window.open(url, '_blank', 'noopener,noreferrer');
              }}
              data-testid="agent-postsave-whatsapp-btn"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Send on WhatsApp
              <ExternalLink className="h-3 w-3 opacity-80" />
            </button>
          </div>
        )}
      </div>
    );
  }

  if (proposal.kind === 'bulk_price_update') {
    const { data } = proposal;
    return (
      <div className={cardShell} data-testid="agent-proposal-bulk-price">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-indigo-800 dark:text-indigo-300">
            Bulk Price Update ({data.affectedCount} items)
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {proposal.status}
          </span>
        </div>
        <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
          Brand: <strong>{data.brand}</strong> · Category: <strong>{data.category}</strong> ·{' '}
          {data.mode.replace('_', ' ')} ({data.amount})
        </p>
        <div className="mt-2 overflow-hidden rounded border border-slate-200 dark:border-slate-800">
          <table className="w-full text-[10px]">
            <thead className="bg-slate-100 text-left text-slate-600 dark:bg-slate-900 dark:text-slate-400">
              <tr>
                <th className="px-2 py-1">Sample Product</th>
                <th className="px-2 py-1 text-right">Old</th>
                <th className="px-2 py-1 text-right">New</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.samples.map((s, idx) => (
                <tr key={idx}>
                  <td className="truncate px-2 py-1">{s.name}</td>
                  <td className="whitespace-nowrap px-2 py-1 text-right font-mono">{s.oldRate}</td>
                  <td className="whitespace-nowrap px-2 py-1 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {s.newRate}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />}
      </div>
    );
  }

  if (proposal.kind === 'add_product' || proposal.kind === 'update_product') {
    return (
      <div className={cardShell}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 font-bold text-blue-800 dark:text-blue-300">
            <Package className="h-3.5 w-3.5" />
            {proposal.kind === 'add_product' ? 'Add New Product' : 'Update Product'}
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {proposal.status}
          </span>
        </div>
        {proposal.kind === 'add_product' ? (
          <div className="mt-1.5 space-y-0.5 text-[11px]">
            <p className="font-semibold">{proposal.data.summaryName}</p>
            <p className="text-slate-500">
              {proposal.data.brand || 'Unbranded'} · {proposal.data.category} · {proposal.data.unit}
            </p>
            <p className="font-mono">
              Sale: Rs. {proposal.data.salePrice} · Cost: Rs. {proposal.data.costPrice} · Qty:{' '}
              {proposal.data.stockQty} · Track: {proposal.data.trackQuantity ? 'ON' : 'OFF'}
            </p>
          </div>
        ) : (
          <div className="mt-1.5 space-y-1 text-[11px]">
            <p className="font-semibold">
              {proposal.data.productName}{' '}
              <span className="font-mono text-[10px] text-slate-500">({proposal.data.code})</span>
            </p>
            {proposal.data.diffs.map((d, i) => (
              <div key={i} className="flex items-center justify-between font-mono text-[10px]">
                <span className="text-slate-500">{d.field}:</span>
                <span>
                  {d.before} → <strong className="text-emerald-700 dark:text-emerald-400">{d.after}</strong>
                </span>
              </div>
            ))}
          </div>
        )}
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />}
      </div>
    );
  }

  if (proposal.kind === 'toggle_track_quantity') {
    const { data } = proposal;
    return (
      <div className={cardShell}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold">
            Track Qty → {data.targetTrackQuantity ? 'ON' : 'OFF'} ({data.affectedCount} items)
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {proposal.status}
          </span>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">{data.scopeLabel}</p>
        <p className="mt-1 text-[10px] text-slate-600 dark:text-slate-400">
          {data.sampleNames.join(', ')}
        </p>
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />}
      </div>
    );
  }

  if (proposal.kind === 'adjust_stock') {
    const { data } = proposal;
    return (
      <div className={cardShell} data-testid="agent-proposal-adjust-stock">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-indigo-800 dark:text-indigo-300">Stock Adjustment</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {proposal.status}
          </span>
        </div>
        <p className="mt-1 font-semibold">
          {data.productName} <span className="font-mono text-[10px] text-slate-500">({data.code})</span>
        </p>
        <div className="mt-1.5 grid grid-cols-3 gap-2 rounded bg-slate-50 p-2 text-center font-mono text-[11px] dark:bg-slate-900">
          <div>
            <div className="text-[10px] text-slate-500">Current</div>
            <div className="font-bold">{data.currentQty} {data.unit}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Delta</div>
            <div className={data.deltaQty >= 0 ? 'font-bold text-emerald-700' : 'font-bold text-rose-700'}>
              {data.deltaQty >= 0 ? `+${data.deltaQty}` : data.deltaQty}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">New</div>
            <div className="font-bold text-blue-700 dark:text-blue-400">{data.newQty} {data.unit}</div>
          </div>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">Reason: {data.reason}</p>
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />}
      </div>
    );
  }

  if (proposal.kind === 'record_payment_or_receipt') {
    const { data, savedPayment } = proposal;
    return (
      <div className={cardShell}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 font-bold text-emerald-800 dark:text-emerald-300">
            <Wallet className="h-3.5 w-3.5" />
            {data.partyType === 'customer' ? 'Customer Receipt' : 'Supplier Payment'}
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {isExecuted && savedPayment ? savedPayment.voucherNo : proposal.status}
          </span>
        </div>
        <p className="mt-1 font-semibold">{data.partyName}</p>
        <p className="font-mono text-[11px]">
          {formatCurrency(data.amount)} · {data.mode} · {formatDisplayDate(data.date)}
        </p>
        <p className="text-[10px] text-slate-500">
          Balance: {formatCurrency(data.currentBalance)} → {formatCurrency(data.projectedBalance)}
        </p>
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />}
        {isExecuted && savedPayment && (
          <button
            type="button"
            onClick={() => {
              const phone = normalizeWhatsAppPhone(data.partyPhone || '');
              const url = buildWhatsAppShareUrl(phone, formatPaymentWhatsAppReceipt(savedPayment, company));
              window.open(url, '_blank', 'noopener,noreferrer');
            }}
            className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            Send Receipt on WhatsApp
          </button>
        )}
      </div>
    );
  }

  if (proposal.kind === 'sales_return') {
    const { data } = proposal;
    return (
      <div className={cardShell}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-amber-800 dark:text-amber-300">
            Sales Return (Inv #{data.invoiceNo})
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {proposal.status}
          </span>
        </div>
        <p className="mt-1 text-[11px]">
          <strong>{data.customerName}</strong> · {data.condition} · {data.itemCount} item(s) ·{' '}
          <span className="font-mono font-bold">{formatCurrency(data.total)}</span>
        </p>
        <p className="text-[10px] text-slate-500">Reason: {data.reason}</p>
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />}
      </div>
    );
  }

  if (proposal.kind === 'purchase_stock_in') {
    const { data } = proposal;
    return (
      <div className={cardShell}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-blue-800 dark:text-blue-300">
            Purchase (Stock In)
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {proposal.status}
          </span>
        </div>
        <p className="mt-1 text-[11px]">
          <strong>{data.supplierName}</strong>
          {data.supplierRefNo ? ` · Ref: ${data.supplierRefNo}` : ''} · {data.itemCount} item(s)
        </p>
        <p className="font-mono font-bold">{formatCurrency(data.total)}</p>
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />}
      </div>
    );
  }

  if (proposal.kind === 'add_party') {
    const { data } = proposal;
    return (
      <div className={cardShell}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold capitalize">Add {data.partyType}</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {proposal.status}
          </span>
        </div>
        <p className="mt-1 font-semibold">{data.name}</p>
        <p className="text-[11px] text-slate-500">
          {[data.phone, data.city].filter(Boolean).join(' · ') || 'No phone/city'} · Opening:{' '}
          {formatCurrency(data.openingBalance)}
        </p>
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />}
      </div>
    );
  }

  if (proposal.kind === 'add_shop_expense') {
    const { data } = proposal;
    return (
      <div className={cardShell}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold">Roznamcha Expense</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {proposal.status}
          </span>
        </div>
        <p className="mt-1 font-semibold">{data.category}</p>
        <p className="font-mono text-[11px]">
          {formatCurrency(data.amount)} · {data.mode} · {formatDisplayDate(data.date)}
        </p>
        <p className="text-[10px] text-slate-500">{data.description}</p>
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />}
      </div>
    );
  }

  if (proposal.kind === 'manage_pdc_cheque') {
    const { data } = proposal;
    return (
      <div className={cardShell}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold capitalize">PDC Cheque ({data.action})</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {proposal.status}
          </span>
        </div>
        <p className="mt-1 font-semibold">
          #{data.chequeNo} · {data.bankName} — {data.partyName}
        </p>
        <p className="font-mono text-[11px]">
          {formatCurrency(data.amount)} · {data.direction} · Due: {formatDisplayDate(data.dueDate)}
        </p>
        {data.bounceReason && <p className="text-[10px] text-rose-600">Reason: {data.bounceReason}</p>}
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && <ActionButtons busy={busy} onApprove={onApprove} onCancel={onCancel} />}
      </div>
    );
  }

  if (proposal.kind === 'send_team_chat_message') {
    const { data } = proposal;
    return (
      <div className={cardShell}>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 font-bold text-blue-800 dark:text-blue-300">
            <MessageSquare className="h-3.5 w-3.5" />
            Team Chat → {data.threadStaffName}
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
            {proposal.status}
          </span>
        </div>
        <p className="mt-1 rounded bg-slate-50 px-2 py-1.5 text-[11px] text-slate-800 dark:bg-slate-900 dark:text-slate-200">
          {data.text}
        </p>
        {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
        {isPending && (
          <ActionButtons
            busy={busy}
            label="Approve & Send Message"
            colorClass="bg-blue-700 hover:bg-blue-800"
            onApprove={onApprove}
            onCancel={onCancel}
          />
        )}
      </div>
    );
  }

  // approve_staff_entry
  const { data } = proposal;
  return (
    <div
      data-testid="agent-proposal-approve-entry"
      className="mt-2 rounded-xl border border-amber-300 bg-white p-3 text-slate-900 shadow-sm dark:border-amber-800/80 dark:bg-slate-950 dark:text-slate-100"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
          Approve Staff Entry
        </span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(badgeOutcome)}`}>
          {proposal.status}
        </span>
      </div>
      <div className="mt-1.5 space-y-0.5 text-[11px]">
        <p className="font-semibold">
          {data.typeLabel} · <span className="font-mono">{data.refNo}</span> — {data.title}
        </p>
        <p className="text-slate-500">
          By {data.createdByName} ({data.createdByRole}) · {formatDisplayDate(data.date)}
          {data.amount > 0 ? ` · ${formatCurrency(data.amount)}` : ''}
        </p>
      </div>
      {proposal.errorMessage && <p className="mt-1 text-[11px] text-rose-600">{proposal.errorMessage}</p>}
      {isPending && (
        <ActionButtons
          busy={busy}
          label="Approve Entry"
          onApprove={onApprove}
          onCancel={onCancel}
        />
      )}
    </div>
  );
}
