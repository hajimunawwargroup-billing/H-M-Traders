import type { Cheque, CompanyProfile, Invoice, Party, Payment, SalesReturn } from '../types/models';
import { computePartyBalance, formatFixedAmount, formatInvoiceDate, roundMoney } from './calculations';

export type AgingBucketId = '1-15' | '16-30' | '31-60' | '60+';

export type ReminderLanguage = 'en' | 'roman_ur';

export interface OverdueInvoiceDetail {
  invoiceId: string;
  invoiceNo: string;
  date: string;
  dueDate: string;
  originalAmount: number;
  unpaidAmount: number;
  daysOverdue: number;
  bucket: AgingBucketId;
}

export interface CustomerAgingRow {
  party: Party;
  totalOutstanding: number;
  overdueAmount: number;
  notYetDueAmount: number;
  maxDaysOverdue: number;
  primaryBucket: AgingBucketId;
  buckets: Record<AgingBucketId, number>;
  overdueInvoices: OverdueInvoiceDetail[];
}

export interface AgingSummary {
  rows: CustomerAgingRow[];
  totalOverdue: number;
  overdueCustomerCount: number;
  bucketTotals: Record<AgingBucketId, number>;
  bucketCounts: Record<AgingBucketId, number>;
}

export function diffCalendarDays(earlierIso: string, laterIso: string): number {
  const parse = (iso: string) => {
    const parts = iso.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return NaN;
    return Date.UTC(parts[0], parts[1] - 1, parts[2]);
  };
  const t1 = parse(earlierIso);
  const t2 = parse(laterIso);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 0;
  return Math.floor((t2 - t1) / 86_400_000);
}

export function getAgingBucket(daysOverdue: number): AgingBucketId {
  if (daysOverdue <= 15) return '1-15';
  if (daysOverdue <= 30) return '16-30';
  if (daysOverdue <= 60) return '31-60';
  return '60+';
}

export const AGING_BUCKET_META: { id: AgingBucketId; label: string; shortLabel: string }[] = [
  { id: '1-15', label: '1–15 Days Overdue', shortLabel: '1–15 Days' },
  { id: '16-30', label: '16–30 Days Overdue', shortLabel: '16–30 Days' },
  { id: '31-60', label: '31–60 Days Overdue', shortLabel: '31–60 Days' },
  { id: '60+', label: '60+ Days Overdue', shortLabel: '60+ Days' },
];

/**
 * Computes FIFO overdue receivables aging across customers.
 * Credits (payments + sales returns) clear opening balance first, then oldest invoices first,
 * so any remaining unpaid balance on invoices past their due date is accurately bucketed.
 */
export function computeOverdueAging(
  parties: Party[],
  invoices: Invoice[],
  salesReturns: SalesReturn[],
  payments: Payment[],
  todayIso: string,
): AgingSummary {
  const bucketTotals: Record<AgingBucketId, number> = {
    '1-15': 0,
    '16-30': 0,
    '31-60': 0,
    '60+': 0,
  };
  const bucketCounts: Record<AgingBucketId, number> = {
    '1-15': 0,
    '16-30': 0,
    '31-60': 0,
    '60+': 0,
  };

  const rows: CustomerAgingRow[] = [];

  for (const party of parties) {
    if (party.type !== 'customer') continue;

    const totalOutstanding = computePartyBalance(party, invoices, [], payments, salesReturns);
    if (totalOutstanding <= 0.005) continue;

    // Total credits available to offset opening balance and oldest invoices (FIFO)
    let availableCredit = roundMoney(
      payments
        .filter((p) => p.partyId === party.id)
        .reduce((s, p) => s + p.amount, 0) +
        salesReturns
          .filter((sr) => sr.customerId === party.id)
          .reduce((s, sr) => s + sr.total, 0) +
        (party.openingBalance < 0 ? Math.abs(party.openingBalance) : 0),
    );

    // Positive opening balance is settled first in FIFO order
    if (party.openingBalance > 0) {
      const appliedToOpening = Math.min(availableCredit, party.openingBalance);
      availableCredit = roundMoney(availableCredit - appliedToOpening);
    }

    const customerInvoices = invoices
      .filter((inv) => inv.customerId === party.id)
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

    const rowBuckets: Record<AgingBucketId, number> = {
      '1-15': 0,
      '16-30': 0,
      '31-60': 0,
      '60+': 0,
    };
    const overdueInvoices: OverdueInvoiceDetail[] = [];
    let overdueAmount = 0;
    let notYetDueAmount = 0;
    let maxDaysOverdue = 0;

    for (const inv of customerInvoices) {
      const applied = Math.min(availableCredit, inv.total);
      availableCredit = roundMoney(availableCredit - applied);
      const unpaid = roundMoney(inv.total - applied);
      if (unpaid <= 0.005) continue;

      const due = inv.dueDate || inv.date;
      const daysOverdue = diffCalendarDays(due, todayIso);
      if (daysOverdue > 0) {
        const bucket = getAgingBucket(daysOverdue);
        rowBuckets[bucket] = roundMoney(rowBuckets[bucket] + unpaid);
        overdueAmount = roundMoney(overdueAmount + unpaid);
        if (daysOverdue > maxDaysOverdue) {
          maxDaysOverdue = daysOverdue;
        }
        overdueInvoices.push({
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          date: inv.date,
          dueDate: due,
          originalAmount: inv.total,
          unpaidAmount: unpaid,
          daysOverdue,
          bucket,
        });
      } else {
        notYetDueAmount = roundMoney(notYetDueAmount + unpaid);
      }
    }

    if (overdueInvoices.length === 0 || overdueAmount <= 0.005) continue;

    const primaryBucket = getAgingBucket(maxDaysOverdue);
    bucketTotals['1-15'] = roundMoney(bucketTotals['1-15'] + rowBuckets['1-15']);
    bucketTotals['16-30'] = roundMoney(bucketTotals['16-30'] + rowBuckets['16-30']);
    bucketTotals['31-60'] = roundMoney(bucketTotals['31-60'] + rowBuckets['31-60']);
    bucketTotals['60+'] = roundMoney(bucketTotals['60+'] + rowBuckets['60+']);
    bucketCounts[primaryBucket] += 1;

    rows.push({
      party,
      totalOutstanding: roundMoney(totalOutstanding),
      overdueAmount,
      notYetDueAmount,
      maxDaysOverdue,
      primaryBucket,
      buckets: rowBuckets,
      overdueInvoices,
    });
  }

  rows.sort((a, b) => b.maxDaysOverdue - a.maxDaysOverdue || b.overdueAmount - a.overdueAmount);

  const totalOverdue = roundMoney(rows.reduce((sum, r) => sum + r.overdueAmount, 0));

  return {
    rows,
    totalOverdue,
    overdueCustomerCount: rows.length,
    bucketTotals,
    bucketCounts,
  };
}

export interface UpcomingChequeAlert {
  cheque: Cheque;
  daysUntilDue: number; // < 0 means overdue for deposit/clearing, 0 = today, 1..3 = within 3 days
}

/**
 * Returns Pending cheques due today, past due, or within the next `windowDays` (default 3 days).
 */
export function getUpcomingDueCheques(
  cheques: Cheque[],
  todayIso: string,
  windowDays = 3,
): UpcomingChequeAlert[] {
  return cheques
    .filter((c) => c.status === 'Pending')
    .map((cheque) => ({
      cheque,
      daysUntilDue: diffCalendarDays(todayIso, cheque.dueDate),
    }))
    .filter((entry) => entry.daysUntilDue <= windowDays)
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);
}

export function formatOverdueReminderMessage(
  row: CustomerAgingRow,
  company: CompanyProfile,
  lang: ReminderLanguage,
): string {
  const recipient = row.party.contactPerson || row.party.name;
  const invoiceLines = row.overdueInvoices.map(
    (inv) =>
      `• Inv #${inv.invoiceNo} (Due: ${formatInvoiceDate(inv.dueDate)} — ${inv.daysOverdue}d overdue): Rs. ${formatFixedAmount(inv.unpaidAmount)}`,
  );

  if (lang === 'roman_ur') {
    const lines = [
      `Assalam-o-Alaikum ${recipient},`,
      '',
      `Umeed hai aap khairiyat se honge. Yeh *${company.name}* ki taraf se aap ke overdue balance ki aik polite yaad-dihani hai:`,
      '',
      `Account: ${row.party.name}${row.party.accountNo ? ` (Acc #${row.party.accountNo})` : ''}`,
      ...invoiceLines,
      '',
      `Overdue Amount: *Rs. ${formatFixedAmount(row.overdueAmount)}*`,
      `Kul Outstanding Balance: *Rs. ${formatFixedAmount(row.totalOutstanding)}*`,
      '',
      'Meharbani farma kar payment jald az jald clear kar dein. Agar aap payment bhej chuke hain to is message ko nazar-andaz kar dein.',
      '',
      `Shukriya,`,
      `*${company.name}*`,
      company.tagline,
    ];
    if (company.phones) lines.push(`Contact: ${company.phones}`);
    return lines.join('\n');
  }

  const lines = [
    `Assalam-o-Alaikum ${recipient},`,
    '',
    `This is a polite payment reminder from *${company.name}* regarding the following overdue invoice(s):`,
    '',
    `Account: ${row.party.name}${row.party.accountNo ? ` (Acc #${row.party.accountNo})` : ''}`,
    ...invoiceLines,
    '',
    `Overdue Amount: *Rs. ${formatFixedAmount(row.overdueAmount)}*`,
    `Total Outstanding Balance: *Rs. ${formatFixedAmount(row.totalOutstanding)}*`,
    '',
    'Kindly arrange settlement at your earliest convenience. Please ignore this reminder if payment has already been sent.',
    '',
    `Best regards,`,
    `*${company.name}*`,
    company.tagline,
  ];
  if (company.phones) lines.push(`Contact: ${company.phones}`);
  return lines.join('\n');
}

export function formatBouncedChequeMessage(
  cheque: Cheque,
  party: Party | undefined,
  company: CompanyProfile,
  lang: ReminderLanguage,
): string {
  const recipient = party?.contactPerson || cheque.partyName;
  const reasonLine = cheque.bounceReason ? `Reason: ${cheque.bounceReason}` : '';

  if (lang === 'roman_ur') {
    const lines = [
      `Assalam-o-Alaikum ${recipient},`,
      '',
      `Aap ko ittila di jati hai ke aap ka post-dated cheque bank se return / bounce ho gaya hai:`,
      '',
      `Cheque No: *${cheque.chequeNo}*`,
      `Bank: ${cheque.bankName}`,
      `Clearing Date: ${formatInvoiceDate(cheque.dueDate)}`,
      `Amount: *Rs. ${formatFixedAmount(cheque.amount)}*`,
    ];
    if (reasonLine) lines.push(reasonLine);
    lines.push(
      '',
      'Meharbani farma kar is amount ki replacement payment (Cash / Bank Transfer) jald arrange kar dein.',
      '',
      `Shukriya,`,
      `*${company.name}*`,
      company.tagline,
    );
    if (company.phones) lines.push(`Contact: ${company.phones}`);
    return lines.join('\n');
  }

  const lines = [
    `Assalam-o-Alaikum ${recipient},`,
    '',
    `Please be informed that the following cheque has been returned / bounced by the bank:`,
    '',
    `Cheque No: *${cheque.chequeNo}*`,
    `Bank: ${cheque.bankName}`,
    `Clearing Date: ${formatInvoiceDate(cheque.dueDate)}`,
    `Amount: *Rs. ${formatFixedAmount(cheque.amount)}*`,
  ];
  if (reasonLine) lines.push(reasonLine);
  lines.push(
    '',
    'Kindly arrange replacement settlement via Cash or Bank Transfer at your earliest convenience.',
    '',
    `Regards,`,
    `*${company.name}*`,
    company.tagline,
  );
  if (company.phones) lines.push(`Contact: ${company.phones}`);
  return lines.join('\n');
}
