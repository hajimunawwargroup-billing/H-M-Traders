import type { Product } from '../types/models';
import { getStockStatus, roundMoney } from './calculations';

export interface LowStockAlertItem {
  product: Product;
  status: 'out' | 'low';
  shortfall: number;
  recommendedRestockQty: number;
}

export interface LowStockSummary {
  items: LowStockAlertItem[];
  outOfStockCount: number;
  lowStockCount: number;
  totalAlertCount: number;
  estimatedRestockCost: number;
}

export function getRecommendedRestockQty(product: Product): number {
  const current = Math.max(0, product.stockQty);
  const threshold = Math.max(0, product.lowStockThreshold);
  const targetStock = Math.max(10, threshold * 2);
  return Math.max(10, Math.ceil(targetStock - current));
}

export function buildLowStockSummary(products: Product[]): LowStockSummary {
  const alerts: LowStockAlertItem[] = [];

  for (const product of products) {
    const status = getStockStatus(product);
    if (status === 'ok') continue;
    const shortfall = Math.max(0, roundMoney(product.lowStockThreshold - Math.max(0, product.stockQty)));
    alerts.push({
      product,
      status,
      shortfall,
      recommendedRestockQty: getRecommendedRestockQty(product),
    });
  }

  alerts.sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'out' ? -1 : 1;
    }
    const ratioA = a.product.stockQty / Math.max(1, a.product.lowStockThreshold);
    const ratioB = b.product.stockQty / Math.max(1, b.product.lowStockThreshold);
    if (ratioA !== ratioB) return ratioA - ratioB;
    return a.product.name.localeCompare(b.product.name);
  });

  const outOfStockCount = alerts.filter((a) => a.status === 'out').length;
  const lowStockCount = alerts.filter((a) => a.status === 'low').length;
  const estimatedRestockCost = roundMoney(
    alerts.reduce((sum, a) => sum + a.recommendedRestockQty * a.product.rate, 0),
  );

  return {
    items: alerts,
    outOfStockCount,
    lowStockCount,
    totalAlertCount: alerts.length,
    estimatedRestockCost,
  };
}
