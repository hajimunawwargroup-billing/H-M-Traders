import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from '../store/seedData';
import { buildPartyLedger } from './calculations';
import { buildLedgerStatement, getClosingStatusLabel } from './ledgerReport';

test('buildLedgerStatement computes full customer statement accurately', () => {
  const seed = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const raees = seed.parties.find((p) => p.id === 'party_raees')!;
  const entries = buildPartyLedger(raees, seed.invoices, seed.purchases, seed.payments);
  const report = buildLedgerStatement(raees, entries);

  assert.equal(report.periodLabel, 'All Dates');
  assert.equal(report.entries.length, 3);
  assert.equal(report.totalDebit, 132092.5);
  assert.equal(report.totalCredit, 50000);
  assert.equal(report.closingBalance, 82092.5);
  assert.equal(report.closingStatusLabel, 'Receivable');
  assert.equal(
    report.closingInWords,
    'Eighty-Two Thousand Ninety-Two Rupees and Fifty Paisa Only.',
  );
});

test('buildLedgerStatement carries opening balance forward across date filter', () => {
  const seed = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const raees = seed.parties.find((p) => p.id === 'party_raees')!;
  const entries = buildPartyLedger(raees, seed.invoices, seed.purchases, seed.payments);

  // Opening balance was dated 2026-12-07; invoice & payment on 2026-12-19
  const report = buildLedgerStatement(raees, entries, '2026-12-15', '2026-12-22');

  assert.equal(report.periodLabel, '15/12/2026 to 22/12/2026');
  assert.equal(report.openingCarriedForward, 18500);
  assert.equal(report.entries[0].refNo, 'B/F');
  assert.equal(report.entries[0].debit, 18500);
  assert.equal(report.entries[0].runningBalance, 18500);
  assert.equal(report.closingBalance, 82092.5);
});

test('buildLedgerStatement handles supplier payables and settled labels', () => {
  const seed = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const shahbaz = seed.parties.find((p) => p.id === 'party_shahbaz')!;
  const entries = buildPartyLedger(shahbaz, seed.invoices, seed.purchases, seed.payments);
  const report = buildLedgerStatement(shahbaz, entries);

  assert.equal(report.closingStatusLabel, 'Payable');
  assert.ok(report.closingBalance > 0);
  assert.equal(getClosingStatusLabel('customer', 0), 'Settled');
  assert.equal(getClosingStatusLabel('customer', -500), 'Advance');
  assert.equal(getClosingStatusLabel('supplier', -500), 'Credit');
});
