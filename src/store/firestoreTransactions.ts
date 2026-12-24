import {
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Invoice, Payment, Purchase, SalesReturn } from '../types/models';
import { getTodayIso, roundMoney } from '../utils/calculations';
import {
  buildInvoiceFields,
  buildPaymentFields,
  buildPurchaseFields,
  buildSalesReturnFields,
} from './cloudSync';

/**
 * Atomically posts a Sales Invoice (and optional immediate cash receipt) to Firestore
 * using `runTransaction`. Reads live product stock from Firestore before committing,
 * strictly blocking overselling even when multiple shop devices bill simultaneously.
 */
export async function commitInvoiceTransaction(
  workspaceId: string,
  invoice: Invoice,
  payment: Payment | null,
  knownPaths: Set<string>,
): Promise<void> {
  const wsPath = `workspaces/${workspaceId}`;
  const today = getTodayIso();

  // Aggregate requested quantities per productId
  const qtyByProduct = new Map<string, number>();
  for (const item of invoice.items) {
    if (!item.productId || item.quantity <= 0) continue;
    qtyByProduct.set(
      item.productId,
      roundMoney((qtyByProduct.get(item.productId) ?? 0) + item.quantity),
    );
  }

  try {
    await runTransaction(db, async (tx) => {
      const productEntries: {
        id: string;
        ref: ReturnType<typeof doc>;
        nextStock: number;
      }[] = [];

      // 1. Read all involved products FIRST (Firestore transaction rule: all reads before writes)
      for (const [productId, requestedQty] of qtyByProduct.entries()) {
        const prodRef = doc(db, 'workspaces', workspaceId, 'products', productId);
        const snap = await tx.get(prodRef);
        if (!snap.exists()) continue;
        const data = snap.data();
        const tracked = data.trackQuantity !== false;
        const currentStock = Number(data.stockQty ?? 0);
        if (tracked && requestedQty > currentStock + 0.0001) {
          throw new Error(
            `Insufficient stock in cloud for "${String(data.name ?? productId)}": requested ${requestedQty}, only ${currentStock} available.`,
          );
        }
        const nextStock = Math.max(0, roundMoney(currentStock - requestedQty));
        productEntries.push({ id: productId, ref: prodRef, nextStock });
      }

      // 2. Atomically deduct stock on all involved products
      for (const entry of productEntries) {
        tx.update(entry.ref, {
          stockQty: entry.nextStock,
          updatedDate: today,
          updatedAt: serverTimestamp(),
        });
      }

      // 3. Create the Sales Invoice document
      const invRef = doc(db, 'workspaces', workspaceId, 'invoices', invoice.id);
      tx.set(invRef, {
        ownerId: workspaceId,
        ...buildInvoiceFields(invoice),
        createdDate: invoice.createdAt.slice(0, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // 4. Create optional immediate partial/full payment receipt in the SAME transaction
      if (payment) {
        const payRef = doc(db, 'workspaces', workspaceId, 'payments', payment.id);
        tx.set(payRef, {
          ownerId: workspaceId,
          ...buildPaymentFields(payment),
          createdDate: payment.createdAt.slice(0, 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });

    knownPaths.add(`${wsPath}/invoices/${invoice.id}`);
    if (payment) {
      knownPaths.add(`${wsPath}/payments/${payment.id}`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('Insufficient stock')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `${wsPath}/invoices/${invoice.id}`);
  }
}

/**
 * Atomically posts a Stock-In Purchase bill to Firestore using `runTransaction`,
 * incrementing every involved product's `stockQty` safely.
 */
export async function commitPurchaseTransaction(
  workspaceId: string,
  purchase: Purchase,
  knownPaths: Set<string>,
  canUpdateCostPrice: boolean,
): Promise<void> {
  const wsPath = `workspaces/${workspaceId}`;
  const today = getTodayIso();

  const qtyByProduct = new Map<string, { qty: number; rate: number }>();
  for (const item of purchase.items) {
    if (!item.productId) continue;
    if (item.quantity <= 0) {
      throw new Error(`Invalid stock-in quantity for "${item.productName}".`);
    }
    const prev = qtyByProduct.get(item.productId);
    qtyByProduct.set(item.productId, {
      qty: roundMoney((prev?.qty ?? 0) + item.quantity),
      rate: item.rate > 0 ? item.rate : (prev?.rate ?? 0),
    });
  }

  try {
    await runTransaction(db, async (tx) => {
      const updates: { ref: ReturnType<typeof doc>; payload: Record<string, unknown> }[] = [];

      for (const [productId, info] of qtyByProduct.entries()) {
        const prodRef = doc(db, 'workspaces', workspaceId, 'products', productId);
        const snap = await tx.get(prodRef);
        if (!snap.exists()) continue;
        const currentStock = Number(snap.data().stockQty ?? 0);
        const payload: Record<string, unknown> = {
          stockQty: roundMoney(currentStock + info.qty),
          updatedDate: today,
          updatedAt: serverTimestamp(),
        };
        if (canUpdateCostPrice && info.rate > 0) {
          payload.costPrice = roundMoney(info.rate);
        }
        updates.push({ ref: prodRef, payload });
      }

      for (const upd of updates) {
        tx.update(upd.ref, upd.payload);
      }

      const purRef = doc(db, 'workspaces', workspaceId, 'purchases', purchase.id);
      tx.set(purRef, {
        ownerId: workspaceId,
        ...buildPurchaseFields(purchase),
        createdDate: purchase.createdAt.slice(0, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    knownPaths.add(`${wsPath}/purchases/${purchase.id}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${wsPath}/purchases/${purchase.id}`);
  }
}

/**
 * Atomically posts a Sales Return to Firestore using `runTransaction`.
 * Only increments product `stockQty` when `condition === 'resellable'`.
 * Damaged returns record the customer credit without adding damaged items back to sellable stock.
 */
export async function commitSalesReturnTransaction(
  workspaceId: string,
  salesReturn: SalesReturn,
  knownPaths: Set<string>,
): Promise<void> {
  const wsPath = `workspaces/${workspaceId}`;
  const today = getTodayIso();
  const isResellable = (salesReturn.condition ?? 'resellable') === 'resellable';

  const qtyByProduct = new Map<string, number>();
  if (isResellable) {
    for (const item of salesReturn.items) {
      if (!item.productId || item.quantity <= 0) continue;
      qtyByProduct.set(
        item.productId,
        roundMoney((qtyByProduct.get(item.productId) ?? 0) + item.quantity),
      );
    }
  }

  try {
    await runTransaction(db, async (tx) => {
      const updates: { ref: ReturnType<typeof doc>; nextStock: number }[] = [];

      if (isResellable) {
        for (const [productId, returnQty] of qtyByProduct.entries()) {
          const prodRef = doc(db, 'workspaces', workspaceId, 'products', productId);
          const snap = await tx.get(prodRef);
          if (!snap.exists()) continue;
          const currentStock = Number(snap.data().stockQty ?? 0);
          updates.push({
            ref: prodRef,
            nextStock: roundMoney(currentStock + returnQty),
          });
        }
      }

      for (const upd of updates) {
        tx.update(upd.ref, {
          stockQty: upd.nextStock,
          updatedDate: today,
          updatedAt: serverTimestamp(),
        });
      }

      const srRef = doc(db, 'workspaces', workspaceId, 'salesReturns', salesReturn.id);
      tx.set(srRef, {
        ownerId: workspaceId,
        ...buildSalesReturnFields(salesReturn),
        createdDate: salesReturn.createdAt.slice(0, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    knownPaths.add(`${wsPath}/salesReturns/${salesReturn.id}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${wsPath}/salesReturns/${salesReturn.id}`);
  }
}
