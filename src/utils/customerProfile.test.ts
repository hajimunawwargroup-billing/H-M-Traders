import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from '../store/seedData';
import { computePartyProfileSummary } from './customerProfile';

test('computePartyProfileSummary calculates Raees Treaders totals, credit usage, and top items', () => {
  const seed = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const raees = seed.parties.find((p) => p.id === 'party_raees')!;
  const summary = computePartyProfileSummary(
    raees,
    seed.invoices,
    seed.purchases,
    seed.payments,
  );

  assert.equal(summary.balance, 82092.5);
  assert.equal(summary.totalBilled, 113592.5);
  assert.equal(summary.documentCount, 1);
  assert.equal(summary.totalPaid, 50000);
  assert.equal(summary.paymentCount, 1);
  assert.equal(summary.lastActivityDate, '2026-12-19');
  assert.equal(summary.topProducts.length, 4);
  assert.equal(summary.topProducts[0].productName, 'HM CONDIUT 4"');
  assert.equal(summary.topProducts[0].totalSpent, 32880);
});

test('computePartyProfileSummary detects over-credit-limit customers', () => {
  const seed = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const raees = {
    ...seed.parties.find((p) => p.id === 'party_raees')!,
    creditLimit: 50000,
  };
  const summary = computePartyProfileSummary(
    raees,
    seed.invoices,
    seed.purchases,
    seed.payments,
  );

  assert.equal(summary.overCreditLimit, true);
  assert.equal(summary.creditUsagePercent, 164);
});
