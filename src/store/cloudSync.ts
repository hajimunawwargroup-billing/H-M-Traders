import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AppState,
  Cheque,
  CompanyProfile,
  Expense,
  Invoice,
  LineItem,
  Party,
  Payment,
  Product,
  Purchase,
  SalesReturn,
} from '../types/models';
import { STATE_VERSION } from './seedData';
import {
  clampDiscountPercent,
  isQuantityTracked,
  sanitizeKgPerPcs,
} from '../utils/wholesaleProduct';

function clampStr(val: string | undefined | null, maxLen: number): string {
  const s = (val ?? '').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function safeNonNeg(val: number | undefined | null): number {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function safeNum(val: number | undefined | null): number {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function sanitizeItems(items: LineItem[]): LineItem[] {
  return items.slice(0, 100).map((item) => {
    const kgPerPcs = sanitizeKgPerPcs(item.kgPerPcs);
    return {
      id: clampStr(item.id, 64) || 'li_1',
      productId: clampStr(item.productId, 128),
      productName: clampStr(item.productName, 160) || 'Item',
      urduName: clampStr(item.urduName, 160),
      unit: clampStr(item.unit, 32) || 'Pcs',
      quantity: safeNonNeg(item.quantity),
      rate: safeNonNeg(item.rate),
      taxPercent: safeNonNeg(item.taxPercent),
      discountPercent: safeNonNeg(item.discountPercent),
      discount: safeNonNeg(item.discount),
      amount: safeNonNeg(item.amount),
      ...(kgPerPcs > 0 ? { kgPerPcs } : {}),
    };
  });
}

export function buildWorkspaceFields(company: CompanyProfile) {
  const rawPin = typeof company.ownerPin === 'string' ? company.ownerPin.trim() : '';
  const ownerPin = /^\d{4}$/.test(rawPin) ? rawPin : '1234';
  const rawMaxDisc = Number(company.maxStaffDiscountPercent ?? 10);
  const maxStaffDiscountPercent = Number.isFinite(rawMaxDisc)
    ? Math.max(0, Math.min(100, Math.round(rawMaxDisc * 100) / 100))
    : 10;
  return {
    companyName: clampStr(company.name, 120) || 'H.M TRADERS',
    tagline: clampStr(company.tagline, 180),
    address: clampStr(company.address, 240),
    phones: clampStr(company.phones, 160),
    email: clampStr(company.email, 160),
    defaultTermsDays: Math.round(safeNonNeg(company.defaultTermsDays)),
    openingCashBalance: safeNum(company.openingCashBalance),
    ownerPin,
    maxStaffDiscountPercent,
    preparedByName: clampStr(company.preparedByName, 120),
    approvedByName: clampStr(company.approvedByName, 120),
    preparedByLabel: clampStr(company.preparedByLabel, 60) || 'Prepared By',
    approvedByLabel: clampStr(company.approvedByLabel, 60) || 'Approved By',
  };
}

function buildProductFields(p: Product) {
  const code = clampStr(p.code || p.sku, 60);
  return {
    code,
    sku: code,
    name: clampStr(p.name, 160) || 'Product',
    urduName: clampStr(p.urduName, 160),
    brand: clampStr(p.brand, 80),
    packing: clampStr(p.packing, 80),
    category: clampStr(p.category, 80) || 'General',
    unit: clampStr(p.unit, 32) || 'Pcs',
    stockQty: safeNonNeg(p.stockQty),
    costPrice: safeNonNeg(p.costPrice),
    rate: safeNonNeg(p.rate),
    lowStockThreshold: safeNonNeg(p.lowStockThreshold),
    trackQuantity: isQuantityTracked(p),
    defaultSaleDiscount: clampDiscountPercent(p.defaultSaleDiscount),
    defaultPurchaseDiscount: clampDiscountPercent(p.defaultPurchaseDiscount),
    preferredSupplierId: clampStr(p.preferredSupplierId, 80),
    kgPerPcs: sanitizeKgPerPcs(p.kgPerPcs),
    thumbnailDataUrl: clampStr(p.thumbnailDataUrl, 40000),
    updatedDate: clampStr(p.updatedAt, 20),
  };
}

function buildPartyFields(p: Party) {
  return {
    accountNo: clampStr(p.accountNo, 40),
    type: p.type,
    name: clampStr(p.name, 160) || 'Account',
    urduName: clampStr(p.urduName, 160),
    contactPerson: clampStr(p.contactPerson, 120),
    phone: clampStr(p.phone, 40),
    email: clampStr(p.email, 160),
    address: clampStr(p.address, 240),
    city: clampStr(p.city, 80),
    openingBalance: safeNum(p.openingBalance),
    creditLimit: safeNonNeg(p.creditLimit),
    creditTermsDays: Math.round(safeNonNeg(p.creditTermsDays)),
    notes: clampStr(p.notes, 500),
  };
}

export function buildInvoiceFields(inv: Invoice) {
  return {
    invoiceNo: clampStr(inv.invoiceNo, 40) || '1',
    customerId: clampStr(inv.customerId, 128) || 'unknown',
    customerAccountNo: clampStr(inv.customerAccountNo, 40),
    customerName: clampStr(inv.customerName, 160) || 'Customer',
    customerPhone: clampStr(inv.customerPhone, 40),
    customerAddress: clampStr(inv.customerAddress, 240),
    date: clampStr(inv.date, 20),
    termsDays: Math.round(safeNonNeg(inv.termsDays)),
    dueDate: clampStr(inv.dueDate, 20),
    items: sanitizeItems(inv.items),
    subTotal: safeNonNeg(inv.subTotal),
    totalDiscount: safeNonNeg(inv.totalDiscount),
    totalTax: safeNonNeg(inv.totalTax),
    total: safeNonNeg(inv.total),
    totalInWords: clampStr(inv.totalInWords, 400),
    notes: clampStr(inv.notes, 500),
  };
}

export function buildSalesReturnFields(sr: SalesReturn) {
  return {
    returnNo: clampStr(sr.returnNo, 40) || 'SR-101',
    invoiceId: clampStr(sr.invoiceId, 128),
    invoiceNo: clampStr(sr.invoiceNo, 40),
    customerId: clampStr(sr.customerId, 128) || 'unknown',
    customerName: clampStr(sr.customerName, 160) || 'Customer',
    date: clampStr(sr.date, 20),
    reason: clampStr(sr.reason, 240),
    condition: sr.condition === 'damaged' ? 'damaged' : 'resellable',
    items: sanitizeItems(sr.items),
    total: safeNonNeg(sr.total),
  };
}

export function buildPurchaseFields(pur: Purchase) {
  return {
    billNo: clampStr(pur.billNo, 40) || 'PUR-2001',
    supplierId: clampStr(pur.supplierId, 128) || 'unknown',
    supplierName: clampStr(pur.supplierName, 160) || 'Supplier',
    supplierRefNo: clampStr(pur.supplierRefNo, 80),
    date: clampStr(pur.date, 20),
    items: sanitizeItems(pur.items),
    subTotal: safeNonNeg(pur.subTotal),
    totalDiscount: safeNonNeg(pur.totalDiscount),
    totalTax: safeNonNeg(pur.totalTax),
    total: safeNonNeg(pur.total),
    notes: clampStr(pur.notes, 500),
  };
}

export function buildPaymentFields(pay: Payment) {
  return {
    voucherNo: clampStr(pay.voucherNo, 40) || 'PAY-3001',
    partyId: clampStr(pay.partyId, 128) || 'unknown',
    partyType: pay.partyType,
    partyName: clampStr(pay.partyName, 160) || 'Account',
    date: clampStr(pay.date, 20),
    amount: Math.max(0.01, safeNonNeg(pay.amount)),
    mode: pay.mode,
    reference: clampStr(pay.reference, 120),
    notes: clampStr(pay.notes, 500),
  };
}

function buildExpenseFields(exp: Expense) {
  return {
    voucherNo: clampStr(exp.voucherNo, 40) || 'EXP-4001',
    date: clampStr(exp.date, 20),
    category: exp.category,
    amount: Math.max(0.01, safeNonNeg(exp.amount)),
    mode: exp.mode,
    description: clampStr(exp.description, 240),
  };
}

function buildChequeFields(chq: Cheque) {
  return {
    chequeNo: clampStr(chq.chequeNo, 60) || '0000',
    bankName: clampStr(chq.bankName, 120) || 'Bank',
    partyId: clampStr(chq.partyId, 128) || 'unknown',
    partyType: chq.partyType,
    partyName: clampStr(chq.partyName, 160) || 'Account',
    direction: chq.direction,
    amount: Math.max(0.01, safeNonNeg(chq.amount)),
    issueDate: clampStr(chq.issueDate, 20),
    dueDate: clampStr(chq.dueDate, 20),
    status: chq.status,
    remarks: clampStr(chq.remarks, 400),
    bounceReason: clampStr(chq.bounceReason, 240),
    clearedPaymentId: clampStr(chq.clearedPaymentId, 128),
  };
}

export async function checkWorkspaceExists(uid: string): Promise<boolean> {
  const path = `workspaces/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'workspaces', uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Production-safe clean workspace initializer: creates ONLY the root company workspace
 * document in Firestore WITHOUT auto-seeding any dummy products, customers, or invoices.
 */
export async function createCleanCloudWorkspace(
  uid: string,
  company: CompanyProfile,
  knownPaths: Set<string>,
): Promise<void> {
  const wsPath = `workspaces/${uid}`;
  const wsRef = doc(db, 'workspaces', uid);
  const wsFields = buildWorkspaceFields(company);
  try {
    await setDoc(wsRef, {
      ownerId: uid,
      ...wsFields,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    knownPaths.add(wsPath);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, wsPath);
  }
}

/**
 * Uploads the entire local AppState into Firestore for a new workspace or full restore.
 * Commits the parent workspace document FIRST so subcollection Master Gate rules verify parent existence.
 */
export async function uploadFullWorkspaceToCloud(
  uid: string,
  state: AppState,
  knownPaths: Set<string>,
): Promise<void> {
  const wsPath = `workspaces/${uid}`;
  const wsRef = doc(db, 'workspaces', uid);
  const wsFields = buildWorkspaceFields(state.company);

  try {
    if (knownPaths.has(wsPath)) {
      await updateDoc(wsRef, { ...wsFields, updatedAt: serverTimestamp() });
    } else {
      await setDoc(wsRef, {
        ownerId: uid,
        ...wsFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      knownPaths.add(wsPath);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wsPath);
  }

  type Op = { path: string; sub: string; id: string; data: Record<string, unknown>; updatable: boolean; updateFields?: Record<string, unknown> };
  const ops: Op[] = [];

  for (const p of state.products) {
    const fields = buildProductFields(p);
    ops.push({
      path: `${wsPath}/products/${p.id}`,
      sub: 'products',
      id: p.id,
      data: { ownerId: uid, ...fields, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      updatable: true,
      updateFields: { ...fields, updatedAt: serverTimestamp() },
    });
  }
  for (const party of state.parties) {
    const fields = buildPartyFields(party);
    ops.push({
      path: `${wsPath}/parties/${party.id}`,
      sub: 'parties',
      id: party.id,
      data: {
        ownerId: uid,
        ...fields,
        createdDate: clampStr(party.createdAt, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      updatable: true,
      updateFields: { ...fields, updatedAt: serverTimestamp() },
    });
  }
  for (const inv of state.invoices) {
    const fields = buildInvoiceFields(inv);
    ops.push({
      path: `${wsPath}/invoices/${inv.id}`,
      sub: 'invoices',
      id: inv.id,
      data: {
        ownerId: uid,
        ...fields,
        createdDate: clampStr(inv.createdAt, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      updatable: true,
      updateFields: { ...fields, updatedAt: serverTimestamp() },
    });
  }
  for (const sr of state.salesReturns) {
    const fields = buildSalesReturnFields(sr);
    ops.push({
      path: `${wsPath}/salesReturns/${sr.id}`,
      sub: 'salesReturns',
      id: sr.id,
      data: {
        ownerId: uid,
        ...fields,
        createdDate: clampStr(sr.createdAt, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      updatable: false,
    });
  }
  for (const pur of state.purchases) {
    const fields = buildPurchaseFields(pur);
    ops.push({
      path: `${wsPath}/purchases/${pur.id}`,
      sub: 'purchases',
      id: pur.id,
      data: {
        ownerId: uid,
        ...fields,
        createdDate: clampStr(pur.createdAt, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      updatable: false,
    });
  }
  for (const pay of state.payments) {
    const fields = buildPaymentFields(pay);
    ops.push({
      path: `${wsPath}/payments/${pay.id}`,
      sub: 'payments',
      id: pay.id,
      data: {
        ownerId: uid,
        ...fields,
        createdDate: clampStr(pay.createdAt, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      updatable: false,
    });
  }
  for (const exp of state.expenses) {
    const fields = buildExpenseFields(exp);
    ops.push({
      path: `${wsPath}/expenses/${exp.id}`,
      sub: 'expenses',
      id: exp.id,
      data: {
        ownerId: uid,
        ...fields,
        createdDate: clampStr(exp.createdAt, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      updatable: false,
    });
  }
  for (const chq of state.cheques ?? []) {
    const fields = buildChequeFields(chq);
    ops.push({
      path: `${wsPath}/cheques/${chq.id}`,
      sub: 'cheques',
      id: chq.id,
      data: {
        ownerId: uid,
        ...fields,
        createdDate: clampStr(chq.createdAt, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      updatable: false,
    });
  }

  // Delete obsolete docs that are no longer in state
  const currentSet = new Set(ops.map((o) => o.path));
  const deletes: { sub: string; id: string; path: string }[] = [];
  for (const knownPath of knownPaths) {
    if (knownPath === wsPath) continue;
    if (!currentSet.has(knownPath)) {
      const parts = knownPath.split('/');
      if (parts.length === 4) {
        deletes.push({ sub: parts[2], id: parts[3], path: knownPath });
      }
    }
  }

  try {
    // Commit in chunks of 350 to stay well under Firestore 500-op batch cap
    const CHUNK = 350;
    for (let i = 0; i < deletes.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const del of deletes.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'workspaces', uid, del.sub, del.id));
        knownPaths.delete(del.path);
      }
      await batch.commit();
    }

    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + CHUNK)) {
        const ref = doc(db, 'workspaces', uid, op.sub, op.id);
        if (knownPaths.has(op.path)) {
          if (op.updatable && op.updateFields) {
            batch.update(ref, op.updateFields);
          }
          // Non-updatable docs already exist with identical ID — skip rewrite
        } else {
          batch.set(ref, op.data);
          knownPaths.add(op.path);
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wsPath);
  }
}

/**
 * Quota-efficient delta sync: writes ONLY documents that changed between prevState and nextState.
 */
export async function syncStateDeltaToCloud(
  uid: string,
  prevState: AppState,
  nextState: AppState,
  knownPaths: Set<string>,
  role: 'admin' | 'staff' = 'admin',
): Promise<void> {
  const wsPath = `workspaces/${uid}`;
  const isAdmin = role === 'admin';

  // 1. Company / workspace settings diff (Admin only)
  if (
    isAdmin &&
    JSON.stringify(buildWorkspaceFields(prevState.company)) !==
      JSON.stringify(buildWorkspaceFields(nextState.company))
  ) {
    const wsRef = doc(db, 'workspaces', uid);
    const fields = buildWorkspaceFields(nextState.company);
    try {
      if (knownPaths.has(wsPath)) {
        await updateDoc(wsRef, { ...fields, updatedAt: serverTimestamp() });
      } else {
        await setDoc(wsRef, {
          ownerId: uid,
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownPaths.add(wsPath);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, wsPath);
    }
  }

  async function diffCollection<T extends { id: string; createdAt?: string }>(
    sub: string,
    prevItems: T[],
    nextItems: T[],
    buildFields: (item: T) => Record<string, unknown>,
    supportsUpdate: boolean,
  ) {
    const prevMap = new Map(prevItems.map((i) => [i.id, i]));
    const nextMap = new Map(nextItems.map((i) => [i.id, i]));
    const CHUNK = 350;

    // 1. Deleted documents (Admin only; staff cannot delete records in Firestore rules)
    const deletedIds: string[] = [];
    if (isAdmin) {
      for (const [id] of prevMap) {
        if (!nextMap.has(id)) {
          deletedIds.push(id);
        }
      }
    }
    for (let i = 0; i < deletedIds.length; i += CHUNK) {
      const slice = deletedIds.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const id of slice) {
        batch.delete(doc(db, 'workspaces', uid, sub, id));
      }
      try {
        await batch.commit();
        for (const id of slice) {
          knownPaths.delete(`${wsPath}/${sub}/${id}`);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `${wsPath}/${sub}`);
      }
    }

    // 2. Created or updated documents (batched in chunks of 350 so 339+ imported items sync atomically)
    type PendingWrite = {
      id: string;
      path: string;
      kind: 'update' | 'set';
      payload: Record<string, unknown>;
    };
    const pendingWrites: PendingWrite[] = [];

    for (const [id, item] of nextMap) {
      const prev = prevMap.get(id);
      const nextFields = buildFields(item);
      if (prev && JSON.stringify(buildFields(prev)) === JSON.stringify(nextFields)) {
        continue;
      }
      const p = `${wsPath}/${sub}/${id}`;
      if (knownPaths.has(p) && supportsUpdate) {
        if (!isAdmin && sub === 'products') {
          // Staff updates to products are strictly limited to stockQty + updatedDate + updatedAt
          pendingWrites.push({
            id,
            path: p,
            kind: 'update',
            payload: {
              stockQty: nextFields.stockQty,
              updatedDate: nextFields.updatedDate,
              updatedAt: serverTimestamp(),
            },
          });
        } else if (!isAdmin && sub === 'invoices') {
          // Staff cannot edit saved invoices
          continue;
        } else {
          pendingWrites.push({
            id,
            path: p,
            kind: 'update',
            payload: { ...nextFields, updatedAt: serverTimestamp() },
          });
        }
      } else if (!knownPaths.has(p)) {
        const base: Record<string, unknown> = {
          ownerId: uid,
          ...nextFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (sub !== 'products') {
          base.createdDate = clampStr(item.createdAt, 40);
        }
        pendingWrites.push({
          id,
          path: p,
          kind: 'set',
          payload: base,
        });
      }
    }

    for (let i = 0; i < pendingWrites.length; i += CHUNK) {
      const slice = pendingWrites.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const op of slice) {
        const ref = doc(db, 'workspaces', uid, sub, op.id);
        if (op.kind === 'update') {
          batch.update(ref, op.payload);
        } else {
          batch.set(ref, op.payload);
        }
      }
      try {
        await batch.commit();
        for (const op of slice) {
          if (op.kind === 'set') knownPaths.add(op.path);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `${wsPath}/${sub}`);
      }
    }
  }

  await diffCollection('products', prevState.products, nextState.products, buildProductFields, true);
  await diffCollection('parties', prevState.parties, nextState.parties, buildPartyFields, true);
  await diffCollection('invoices', prevState.invoices, nextState.invoices, buildInvoiceFields, true);
  await diffCollection('salesReturns', prevState.salesReturns, nextState.salesReturns, buildSalesReturnFields, false);
  await diffCollection('purchases', prevState.purchases, nextState.purchases, buildPurchaseFields, false);
  await diffCollection('payments', prevState.payments, nextState.payments, buildPaymentFields, false);
  await diffCollection('expenses', prevState.expenses, nextState.expenses, buildExpenseFields, false);
  await diffCollection('cheques', prevState.cheques ?? [], nextState.cheques ?? [], buildChequeFields, true);
}

function mapDocToProduct(id: string, d: DocumentData): Product {
  const code = String(d.code || d.sku || '');
  return {
    id,
    code,
    sku: code,
    name: String(d.name ?? ''),
    urduName: String(d.urduName ?? ''),
    brand: String(d.brand ?? '').trim(),
    packing: String(d.packing ?? '').trim(),
    category: String(d.category ?? 'General'),
    unit: String(d.unit ?? 'Pcs'),
    stockQty: Number(d.stockQty ?? 0),
    costPrice: Number(d.costPrice ?? 0),
    rate: Number(d.rate ?? 0),
    lowStockThreshold: Number(d.lowStockThreshold ?? 0),
    trackQuantity: d.trackQuantity !== false,
    defaultSaleDiscount: clampDiscountPercent(Number(d.defaultSaleDiscount ?? 0)),
    defaultPurchaseDiscount: clampDiscountPercent(Number(d.defaultPurchaseDiscount ?? 0)),
    preferredSupplierId: String(d.preferredSupplierId ?? '').trim(),
    kgPerPcs: sanitizeKgPerPcs(Number(d.kgPerPcs ?? 0)),
    thumbnailDataUrl:
      typeof d.thumbnailDataUrl === 'string' && d.thumbnailDataUrl.startsWith('data:image/')
        ? d.thumbnailDataUrl
        : '',
    updatedAt: String(d.updatedDate ?? ''),
  };
}

function mapDocToParty(id: string, d: DocumentData): Party {
  return {
    id,
    accountNo: String(d.accountNo ?? ''),
    type: d.type === 'supplier' ? 'supplier' : 'customer',
    name: String(d.name ?? ''),
    urduName: String(d.urduName ?? ''),
    contactPerson: String(d.contactPerson ?? ''),
    phone: String(d.phone ?? ''),
    email: String(d.email ?? ''),
    address: String(d.address ?? ''),
    city: String(d.city ?? ''),
    openingBalance: Number(d.openingBalance ?? 0),
    creditLimit: Number(d.creditLimit ?? 0),
    creditTermsDays: Number(d.creditTermsDays ?? 0),
    notes: String(d.notes ?? ''),
    createdAt: String(d.createdDate ?? new Date().toISOString()),
  };
}

function mapDocToInvoice(id: string, d: DocumentData): Invoice {
  return {
    id,
    invoiceNo: String(d.invoiceNo ?? ''),
    customerId: String(d.customerId ?? ''),
    customerAccountNo: String(d.customerAccountNo ?? ''),
    customerName: String(d.customerName ?? ''),
    customerPhone: String(d.customerPhone ?? ''),
    customerAddress: String(d.customerAddress ?? ''),
    date: String(d.date ?? ''),
    termsDays: Number(d.termsDays ?? 0),
    dueDate: String(d.dueDate ?? ''),
    items: Array.isArray(d.items) ? (d.items as LineItem[]) : [],
    subTotal: Number(d.subTotal ?? 0),
    totalDiscount: Number(d.totalDiscount ?? 0),
    totalTax: Number(d.totalTax ?? 0),
    total: Number(d.total ?? 0),
    totalInWords: String(d.totalInWords ?? ''),
    notes: String(d.notes ?? ''),
    createdAt: String(d.createdDate ?? new Date().toISOString()),
  };
}

function mapDocToSalesReturn(id: string, d: DocumentData): SalesReturn {
  return {
    id,
    returnNo: String(d.returnNo ?? ''),
    invoiceId: String(d.invoiceId ?? ''),
    invoiceNo: String(d.invoiceNo ?? ''),
    customerId: String(d.customerId ?? ''),
    customerName: String(d.customerName ?? ''),
    date: String(d.date ?? ''),
    reason: String(d.reason ?? ''),
    condition: d.condition === 'damaged' ? 'damaged' : 'resellable',
    items: Array.isArray(d.items) ? (d.items as LineItem[]) : [],
    total: Number(d.total ?? 0),
    createdAt: String(d.createdDate ?? new Date().toISOString()),
  };
}

function mapDocToPurchase(id: string, d: DocumentData): Purchase {
  return {
    id,
    billNo: String(d.billNo ?? ''),
    supplierId: String(d.supplierId ?? ''),
    supplierName: String(d.supplierName ?? ''),
    supplierRefNo: String(d.supplierRefNo ?? ''),
    date: String(d.date ?? ''),
    items: Array.isArray(d.items) ? (d.items as LineItem[]) : [],
    subTotal: Number(d.subTotal ?? 0),
    totalDiscount: Number(d.totalDiscount ?? 0),
    totalTax: Number(d.totalTax ?? 0),
    total: Number(d.total ?? 0),
    notes: String(d.notes ?? ''),
    createdAt: String(d.createdDate ?? new Date().toISOString()),
  };
}

function mapDocToPayment(id: string, d: DocumentData): Payment {
  return {
    id,
    voucherNo: String(d.voucherNo ?? ''),
    partyId: String(d.partyId ?? ''),
    partyType: d.partyType === 'supplier' ? 'supplier' : 'customer',
    partyName: String(d.partyName ?? ''),
    date: String(d.date ?? ''),
    amount: Number(d.amount ?? 0),
    mode: d.mode ?? 'Cash',
    reference: String(d.reference ?? ''),
    notes: String(d.notes ?? ''),
    createdAt: String(d.createdDate ?? new Date().toISOString()),
  };
}

function mapDocToExpense(id: string, d: DocumentData): Expense {
  return {
    id,
    voucherNo: String(d.voucherNo ?? ''),
    date: String(d.date ?? ''),
    category: d.category ?? 'Miscellaneous',
    amount: Number(d.amount ?? 0),
    mode: d.mode ?? 'Cash',
    description: String(d.description ?? ''),
    createdAt: String(d.createdDate ?? new Date().toISOString()),
  };
}

function mapDocToCheque(id: string, d: DocumentData): Cheque {
  return {
    id,
    chequeNo: String(d.chequeNo ?? ''),
    bankName: String(d.bankName ?? ''),
    partyId: String(d.partyId ?? ''),
    partyType: d.partyType === 'supplier' ? 'supplier' : 'customer',
    partyName: String(d.partyName ?? ''),
    direction: d.direction === 'issued' ? 'issued' : 'received',
    amount: Number(d.amount ?? 0),
    issueDate: String(d.issueDate ?? ''),
    dueDate: String(d.dueDate ?? ''),
    status: d.status === 'Cleared' ? 'Cleared' : d.status === 'Bounced' ? 'Bounced' : 'Pending',
    remarks: String(d.remarks ?? ''),
    bounceReason: String(d.bounceReason ?? ''),
    clearedPaymentId: String(d.clearedPaymentId ?? ''),
    createdAt: String(d.createdDate ?? new Date().toISOString()),
  };
}

export function subscribeWorkspaceCloud(
  uid: string,
  localCompanyMedia: Pick<CompanyProfile, 'logoDataUrl' | 'letterheadDataUrl'>,
  knownPaths: Set<string>,
  onRemoteState: (state: AppState) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const wsPath = `workspaces/${uid}`;
  let company: CompanyProfile | null = null;
  let products: Product[] = [];
  let parties: Party[] = [];
  let invoices: Invoice[] = [];
  let salesReturns: SalesReturn[] = [];
  let purchases: Purchase[] = [];
  let payments: Payment[] = [];
  let expenses: Expense[] = [];
  let cheques: Cheque[] = [];

  const ready = {
    ws: false,
    products: false,
    parties: false,
    invoices: false,
    salesReturns: false,
    purchases: false,
    payments: false,
    expenses: false,
    cheques: false,
  };

  const emitIfReady = () => {
    if (
      !ready.ws ||
      !ready.products ||
      !ready.parties ||
      !ready.invoices ||
      !ready.salesReturns ||
      !ready.purchases ||
      !ready.payments ||
      !ready.expenses ||
      !ready.cheques ||
      !company
    ) {
      return;
    }
    onRemoteState({
      version: STATE_VERSION,
      company,
      products,
      parties,
      invoices: [...invoices].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      salesReturns: [...salesReturns].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      purchases: [...purchases].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      payments: [...payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      expenses: [...expenses].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      cheques: [...cheques].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    });
  };

  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'workspaces', uid),
      (snap) => {
        if (snap.exists()) {
          knownPaths.add(wsPath);
          const d = snap.data();
          const rawPin = typeof d.ownerPin === 'string' ? d.ownerPin.trim() : '';
          const rawMaxDisc = Number(d.maxStaffDiscountPercent ?? 10);
          company = {
            name: String(d.companyName ?? 'H.M TRADERS'),
            tagline: String(d.tagline ?? 'Deals In Asli Shahbaz Industry'),
            address: String(d.address ?? ''),
            phones: String(d.phones ?? ''),
            email: String(d.email ?? ''),
            defaultTermsDays: Number(d.defaultTermsDays ?? 0),
            openingCashBalance: Number(d.openingCashBalance ?? 0),
            ownerPin: /^\d{4}$/.test(rawPin) ? rawPin : '1234',
            maxStaffDiscountPercent: Number.isFinite(rawMaxDisc)
              ? Math.max(0, Math.min(100, rawMaxDisc))
              : 10,
            preparedByName: String(d.preparedByName ?? ''),
            approvedByName: String(d.approvedByName ?? ''),
            preparedByLabel: String(d.preparedByLabel ?? 'Prepared By'),
            approvedByLabel: String(d.approvedByLabel ?? 'Approved By'),
            logoDataUrl: localCompanyMedia.logoDataUrl,
            letterheadDataUrl: localCompanyMedia.letterheadDataUrl,
          };
          ready.ws = true;
          emitIfReady();
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, wsPath);
        } catch (wrapped) {
          onError(wrapped);
        }
      },
    ),
  );

  function subListener<T>(
    sub: keyof Omit<typeof ready, 'ws'>,
    mapper: (id: string, d: DocumentData) => T,
    assign: (items: T[]) => void,
    maxDocs = 500,
  ) {
    const colPath = `${wsPath}/${sub}`;
    const q = query(collection(db, 'workspaces', uid, sub), where('ownerId', '==', uid), limit(maxDocs));
    unsubs.push(
      onSnapshot(
        q,
        (snap) => {
          // Rebuild known paths for this subcollection
          for (const existingPath of Array.from(knownPaths)) {
            if (existingPath.startsWith(`${colPath}/`)) {
              knownPaths.delete(existingPath);
            }
          }
          const list: T[] = [];
          snap.forEach((docSnap) => {
            knownPaths.add(`${colPath}/${docSnap.id}`);
            list.push(mapper(docSnap.id, docSnap.data()));
          });
          assign(list);
          ready[sub] = true;
          emitIfReady();
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, colPath);
          } catch (wrapped) {
            onError(wrapped);
          }
        },
      ),
    );
  }

  subListener('products', mapDocToProduct, (v) => { products = v; }, 2000);
  subListener('parties', mapDocToParty, (v) => { parties = v; });
  subListener('invoices', mapDocToInvoice, (v) => { invoices = v; });
  subListener('salesReturns', mapDocToSalesReturn, (v) => { salesReturns = v; });
  subListener('purchases', mapDocToPurchase, (v) => { purchases = v; });
  subListener('payments', mapDocToPayment, (v) => { payments = v; });
  subListener('expenses', mapDocToExpense, (v) => { expenses = v; });
  subListener('cheques', mapDocToCheque, (v) => { cheques = v; });

  return () => {
    for (const u of unsubs) u();
  };
}
