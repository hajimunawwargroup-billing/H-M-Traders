import type { Invoice, Party, Payment, Purchase, SalesReturn } from '../types/models';
import { computePartyBalance, roundMoney } from './calculations';

export interface TopOrderedProduct {
  productName: string;
  urduName: string;
  totalQty: number;
  totalSpent: number;
}

export interface PartyProfileSummary {
  balance: number;
  totalBilled: number;
  documentCount: number;
  totalPaid: number;
  paymentCount: number;
  lastActivityDate: string | null;
  creditLimit: number;
  creditUsagePercent: number | null;
  overCreditLimit: boolean;
  topProducts: TopOrderedProduct[];
}

export function computePartyProfileSummary(
  party: Party,
  invoices: Invoice[],
  purchases: Purchase[],
  payments: Payment[],
  salesReturns: SalesReturn[] = [],
): PartyProfileSummary {
  const isCustomer = party.type === 'customer';
  const partyDocs = isCustomer
    ? invoices.filter((i) => i.customerId === party.id)
    : purchases.filter((p) => p.supplierId === party.id);
  const partyPayments = payments.filter((p) => p.partyId === party.id);

  const balance = computePartyBalance(party, invoices, purchases, payments, salesReturns);
  const totalBilled = roundMoney(partyDocs.reduce((sum, d) => sum + d.total, 0));
  const totalPaid = roundMoney(partyPayments.reduce((sum, p) => sum + p.amount, 0));

  const dates: string[] = [
    ...partyDocs.map((d) => d.date),
    ...partyPayments.map((p) => p.date),
  ].sort();
  const lastActivityDate = dates.length > 0 ? dates[dates.length - 1] : null;

  const creditLimit = Math.max(0, party.creditLimit ?? 0);
  const creditUsagePercent =
    isCustomer && creditLimit > 0
      ? Math.round((Math.max(0, balance) / creditLimit) * 100)
      : null;
  const overCreditLimit = isCustomer && creditLimit > 0 && balance > creditLimit;

  const productMap = new Map<string, TopOrderedProduct>();
  for (const doc of partyDocs) {
    for (const item of doc.items) {
      const key = item.productId || item.productName;
      const existing = productMap.get(key);
      if (existing) {
        existing.totalQty = roundMoney(existing.totalQty + item.quantity);
        existing.totalSpent = roundMoney(existing.totalSpent + item.amount);
      } else {
        productMap.set(key, {
          productName: item.productName,
          urduName: item.urduName,
          totalQty: roundMoney(item.quantity),
          totalSpent: roundMoney(item.amount),
        });
      }
    }
  }

  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.totalSpent - a.totalSpent)
    .slice(0, 4);

  return {
    balance,
    totalBilled,
    documentCount: partyDocs.length,
    totalPaid,
    paymentCount: partyPayments.length,
    lastActivityDate,
    creditLimit,
    creditUsagePercent,
    overCreditLimit,
    topProducts,
  };
}
