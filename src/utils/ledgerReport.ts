import type { LedgerEntry, Party } from '../types/models';
import { formatInvoiceDate, roundMoney } from './calculations';
import { numberToWords } from './numberToWords';

export interface LedgerStatementReport {
  entries: LedgerEntry[];
  openingCarriedForward: number;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  closingStatusLabel: string;
  closingInWords: string;
  periodLabel: string;
}

export function getClosingStatusLabel(partyType: Party['type'], closingBalance: number): string {
  if (Math.abs(closingBalance) < 0.005) return 'Settled';
  if (partyType === 'customer') {
    return closingBalance > 0 ? 'Receivable' : 'Advance';
  }
  return closingBalance > 0 ? 'Payable' : 'Credit';
}

export function buildLedgerStatement(
  party: Party,
  allEntries: LedgerEntry[],
  fromDate = '',
  toDate = '',
): LedgerStatementReport {
  const cleanFrom = fromDate.trim();
  const cleanTo = toDate.trim();

  let openingCarriedForward = 0;
  const filtered: LedgerEntry[] = [];

  for (const entry of allEntries) {
    if (cleanFrom && entry.date < cleanFrom) {
      openingCarriedForward = entry.runningBalance;
      continue;
    }
    if (cleanTo && entry.date > cleanTo) {
      continue;
    }
    filtered.push(entry);
  }

  const rows: LedgerEntry[] = [];
  if (cleanFrom && Math.abs(openingCarriedForward) >= 0.005) {
    const isCustomer = party.type === 'customer';
    const debit = isCustomer
      ? Math.max(0, openingCarriedForward)
      : Math.max(0, -openingCarriedForward);
    const credit = isCustomer
      ? Math.max(0, -openingCarriedForward)
      : Math.max(0, openingCarriedForward);

    rows.push({
      id: `bf_${party.id}_${cleanFrom}`,
      date: cleanFrom,
      refNo: 'B/F',
      description: `Balance brought forward before ${formatInvoiceDate(cleanFrom)}`,
      kind: 'opening',
      debit: roundMoney(debit),
      credit: roundMoney(credit),
      runningBalance: roundMoney(openingCarriedForward),
    });
  }

  let running = cleanFrom ? openingCarriedForward : 0;
  for (const entry of filtered) {
    running =
      party.type === 'customer'
        ? roundMoney(running + entry.debit - entry.credit)
        : roundMoney(running + entry.credit - entry.debit);
    rows.push({
      ...entry,
      runningBalance: running,
    });
  }

  const totalDebit = roundMoney(rows.reduce((sum, r) => sum + r.debit, 0));
  const totalCredit = roundMoney(rows.reduce((sum, r) => sum + r.credit, 0));
  const closingBalance =
    rows.length > 0 ? rows[rows.length - 1].runningBalance : roundMoney(openingCarriedForward);

  let periodLabel = 'All Dates';
  if (cleanFrom && cleanTo) {
    periodLabel = `${formatInvoiceDate(cleanFrom)} to ${formatInvoiceDate(cleanTo)}`;
  } else if (cleanFrom) {
    periodLabel = `From ${formatInvoiceDate(cleanFrom)}`;
  } else if (cleanTo) {
    periodLabel = `Up to ${formatInvoiceDate(cleanTo)}`;
  }

  return {
    entries: rows,
    openingCarriedForward: roundMoney(openingCarriedForward),
    totalDebit,
    totalCredit,
    closingBalance,
    closingStatusLabel: getClosingStatusLabel(party.type, closingBalance),
    closingInWords: numberToWords(Math.abs(closingBalance)),
    periodLabel,
  };
}
