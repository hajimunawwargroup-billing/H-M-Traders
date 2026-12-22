import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from '../store/seedData';
import { buildLowStockSummary, getRecommendedRestockQty } from './lowStockAlerts';

test('buildLowStockSummary prioritizes out-of-stock items before low-stock items', () => {
  const state = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const summary = buildLowStockSummary(state.products);

  assert.equal(summary.outOfStockCount, 1);
  assert.equal(summary.lowStockCount, 3);
  assert.equal(summary.totalAlertCount, 4);
  assert.equal(summary.items[0].status, 'out');
  assert.equal(summary.items[0].product.name, 'Brass Union 1"');
  assert.equal(summary.items[0].recommendedRestockQty, 50);
  assert.ok(summary.estimatedRestockCost > 0);
});

test('buildLowStockSummary returns empty summary when all stock is healthy', () => {
  const state = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const healthyProducts = state.products.map((p) => ({
    ...p,
    stockQty: p.lowStockThreshold + 25,
  }));
  const summary = buildLowStockSummary(healthyProducts);

  assert.equal(summary.totalAlertCount, 0);
  assert.equal(summary.outOfStockCount, 0);
  assert.equal(summary.lowStockCount, 0);
  assert.equal(summary.estimatedRestockCost, 0);
  assert.deepEqual(summary.items, []);
});

test('getRecommendedRestockQty enforces sensible minimum batch of 10 units', () => {
  const state = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const sample = { ...state.products[0], stockQty: 2, lowStockThreshold: 3 };
  assert.equal(getRecommendedRestockQty(sample), 10);
});
