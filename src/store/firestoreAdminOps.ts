import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  HOSTING_METADATA,
  OperationType,
} from '../firebase';
import type { AppState } from '../types/models';
import {
  chunkArray,
  deserializeFirestoreValue,
  FIRESTORE_BACKUP_FORMAT,
  FIRESTORE_BACKUP_SCHEMA_VERSION,
  MAX_FIRESTORE_BATCH_OPS,
  OPERATIONAL_SUBCOLLECTIONS,
  serializeFirestoreValue,
  type BackupCollectionCounts,
  type FirestoreBackupEnvelope,
  type OperationalSubcollection,
  type SerializedFirestoreDoc,
} from '../utils/firestoreBackupCodec';
import { triggerFileDownload } from '../utils/exportBackup';
import { uploadFullWorkspaceToCloud } from './cloudSync';

export interface WipeResult {
  totalDeleted: number;
  countsByCollection: BackupCollectionCounts;
}

/**
 * Admin-only Production Go-Live Wipe Tool.
 * Deletes all documents across the 8 operational subcollections using chunked Firestore
 * batched writes (<= 350 ops/batch) while keeping the Admin user profile (`users/{uid}`)
 * and core workspace company settings (`workspaces/{workspaceId}`) completely intact.
 */
export async function wipeWorkspaceOperationalData(
  workspaceId: string,
  knownPaths: Set<string>,
): Promise<WipeResult> {
  const wsPath = `workspaces/${workspaceId}`;
  const countsByCollection: BackupCollectionCounts = {
    products: 0,
    parties: 0,
    invoices: 0,
    salesReturns: 0,
    purchases: 0,
    payments: 0,
    expenses: 0,
    cheques: 0,
  };

  const toDelete: { sub: OperationalSubcollection | 'productCosts'; id: string; path: string }[] = [];

  for (const sub of OPERATIONAL_SUBCOLLECTIONS) {
    const colPath = `${wsPath}/${sub}`;
    try {
      const q = query(
        collection(db, 'workspaces', workspaceId, sub),
        where('ownerId', '==', workspaceId),
        limit(2500),
      );
      const snap = await getDocs(q);
      snap.forEach((docSnap) => {
        toDelete.push({ sub, id: docSnap.id, path: `${colPath}/${docSnap.id}` });
      });
      countsByCollection[sub] = snap.size;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  }

  // Also wipe isolated Admin-only productCosts subcollection
  const productCostsPath = `${wsPath}/productCosts`;
  try {
    const costsQ = query(
      collection(db, 'workspaces', workspaceId, 'productCosts'),
      where('ownerId', '==', workspaceId),
      limit(2500),
    );
    const costsSnap = await getDocs(costsQ);
    costsSnap.forEach((docSnap) => {
      toDelete.push({
        sub: 'productCosts',
        id: docSnap.id,
        path: `${productCostsPath}/${docSnap.id}`,
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, productCostsPath);
  }

  const chunks = chunkArray(toDelete, MAX_FIRESTORE_BATCH_OPS);
  for (const chunk of chunks) {
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.delete(doc(db, 'workspaces', workspaceId, item.sub, item.id));
    }
    try {
      await batch.commit();
      for (const item of chunk) {
        knownPaths.delete(item.path);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, wsPath);
    }
  }

  return {
    totalDeleted: toDelete.length,
    countsByCollection,
  };
}

function buildBackupFilename(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `hm-traders-firestore-backup-${yyyy}-${mm}-${dd}-${hh}${min}.json`;
}

/**
 * Admin-only One-Click Full Firestore Backup.
 * Reads all core Firestore collections + workspace settings when signed in,
 * serializes Firestore Timestamp fields cleanly, and downloads a single timestamped JSON file.
 */
export async function exportFullFirestoreBackup(
  workspaceId: string | null,
  currentState: AppState,
): Promise<{ filename: string; totalDocs: number; source: 'firestore' | 'local' }> {
  const exportedAt = new Date().toISOString();
  const collectionsPayload = {} as Record<OperationalSubcollection, SerializedFirestoreDoc[]>;
  let workspaceDocData: Record<string, unknown> | null = null;
  let totalDocs = 0;
  let source: 'firestore' | 'local' = 'local';

  if (workspaceId && (typeof navigator === 'undefined' || navigator.onLine)) {
    const wsPath = `workspaces/${workspaceId}`;
    try {
      const wsSnap = await getDoc(doc(db, 'workspaces', workspaceId));
      if (wsSnap.exists()) {
        workspaceDocData = serializeFirestoreValue(wsSnap.data()) as Record<string, unknown>;
      }

      // Fetch isolated productCosts docs and merge real costs into exported products
      const costsById = new Map<string, { costPrice: number; defaultPurchaseDiscount: number }>();
      const costsSnap = await getDocs(
        query(
          collection(db, 'workspaces', workspaceId, 'productCosts'),
          where('ownerId', '==', workspaceId),
          limit(2500),
        ),
      );
      costsSnap.forEach((docSnap) => {
        const cd = docSnap.data();
        costsById.set(docSnap.id, {
          costPrice: Number(cd.costPrice ?? 0),
          defaultPurchaseDiscount: Number(cd.defaultPurchaseDiscount ?? 0),
        });
      });

      for (const sub of OPERATIONAL_SUBCOLLECTIONS) {
        const q = query(
          collection(db, 'workspaces', workspaceId, sub),
          where('ownerId', '==', workspaceId),
          limit(2500),
        );
        const snap = await getDocs(q);
        const docs: SerializedFirestoreDoc[] = [];
        snap.forEach((docSnap) => {
          const serializedData = serializeFirestoreValue(docSnap.data()) as Record<string, unknown>;
          if (sub === 'products') {
            const costEntry = costsById.get(docSnap.id);
            if (costEntry) {
              serializedData.costPrice = costEntry.costPrice;
              serializedData.defaultPurchaseDiscount = costEntry.defaultPurchaseDiscount;
            }
          }
          docs.push({
            id: docSnap.id,
            data: serializedData,
          });
        });
        collectionsPayload[sub] = docs;
        totalDocs += docs.length;
      }
      source = 'firestore';
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, wsPath);
    }
  } else {
    // Offline / local-only snapshot using the exact same verified envelope structure
    const mapLocal = <T extends { id: string }>(items: T[]): SerializedFirestoreDoc[] =>
      items.map((item) => ({
        id: item.id,
        data: serializeFirestoreValue(item) as Record<string, unknown>,
      }));

    collectionsPayload.products = mapLocal(currentState.products);
    collectionsPayload.parties = mapLocal(currentState.parties);
    collectionsPayload.invoices = mapLocal(currentState.invoices);
    collectionsPayload.salesReturns = mapLocal(currentState.salesReturns);
    collectionsPayload.purchases = mapLocal(currentState.purchases);
    collectionsPayload.payments = mapLocal(currentState.payments);
    collectionsPayload.expenses = mapLocal(currentState.expenses);
    collectionsPayload.cheques = mapLocal(currentState.cheques ?? []);
    totalDocs = OPERATIONAL_SUBCOLLECTIONS.reduce(
      (sum, sub) => sum + collectionsPayload[sub].length,
      0,
    );
  }

  const envelope: FirestoreBackupEnvelope = {
    format: FIRESTORE_BACKUP_FORMAT,
    schemaVersion: FIRESTORE_BACKUP_SCHEMA_VERSION,
    exportedAt,
    projectId: HOSTING_METADATA.firebaseProjectId,
    databaseId: HOSTING_METADATA.firestoreDatabaseId,
    workspaceId,
    workspace: workspaceDocData,
    collections: collectionsPayload,
    legacyAppState: currentState,
  };

  const filename = buildBackupFilename();
  triggerFileDownload(filename, JSON.stringify(envelope, null, 2), 'application/json;charset=utf-8');
  return { filename, totalDocs, source };
}

/**
 * Restores a validated Firestore backup envelope into Cloud Firestore using chunked batched writes
 * (<= 350 ops/batch), converting saved Timestamp markers back to real Firestore Timestamps.
 */
export async function restoreFirestoreEnvelopeToCloud(
  workspaceId: string,
  envelope: FirestoreBackupEnvelope,
  knownPaths: Set<string>,
): Promise<{ restoredDocs: number }> {
  const wsPath = `workspaces/${workspaceId}`;

  // 1. Wipe existing operational collections cleanly before writing backup docs
  await wipeWorkspaceOperationalData(workspaceId, knownPaths);

  // 2. Restore workspace settings document (keeping current workspaceId as ownerId)
  if (envelope.workspace) {
    const wsRef = doc(db, 'workspaces', workspaceId);
    const deserializedWs = deserializeFirestoreValue(envelope.workspace, (dt) =>
      Timestamp.fromDate(dt),
    ) as Record<string, unknown>;
    const { createdAt: _c, updatedAt: _u, ownerId: _o, ...mutableWsFields } = deserializedWs;

    try {
      const wsSnap = await getDoc(wsRef);
      if (wsSnap.exists()) {
        await updateDoc(wsRef, {
          ...mutableWsFields,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(wsRef, {
          ...mutableWsFields,
          ownerId: workspaceId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      knownPaths.add(wsPath);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, wsPath);
    }
  }

  // 3. Collect all operational docs and commit via chunked Firestore batches
  type RestoreOp = {
    sub: OperationalSubcollection | 'productCosts';
    id: string;
    path: string;
    data: Record<string, unknown>;
  };
  const ops: RestoreOp[] = [];

  for (const sub of OPERATIONAL_SUBCOLLECTIONS) {
    const list = envelope.collections[sub] ?? [];
    for (const entry of list) {
      const deserialized = deserializeFirestoreValue(entry.data, (dt) =>
        Timestamp.fromDate(dt),
      ) as Record<string, unknown>;
      if (sub === 'products') {
        const rawCost = Number(deserialized.costPrice ?? 0);
        const rawDisc = Number(deserialized.defaultPurchaseDiscount ?? 0);
        const safeCost = Number.isFinite(rawCost) && rawCost >= 0 ? Math.round(rawCost * 100) / 100 : 0;
        const safeDisc = Number.isFinite(rawDisc)
          ? Math.max(0, Math.min(100, Math.round(rawDisc * 100) / 100))
          : 0;
        // Strip confidential cost fields from shared product doc
        ops.push({
          sub: 'products',
          id: entry.id,
          path: `${wsPath}/products/${entry.id}`,
          data: {
            ...deserialized,
            costPrice: 0,
            defaultPurchaseDiscount: 0,
            ownerId: workspaceId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        // Write real costs into Admin-only productCosts subcollection
        ops.push({
          sub: 'productCosts',
          id: entry.id,
          path: `${wsPath}/productCosts/${entry.id}`,
          data: {
            ownerId: workspaceId,
            productId: entry.id,
            costPrice: safeCost,
            defaultPurchaseDiscount: safeDisc,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      } else {
        ops.push({
          sub,
          id: entry.id,
          path: `${wsPath}/${sub}/${entry.id}`,
          data: {
            ...deserialized,
            ownerId: workspaceId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      }
    }
  }

  const chunks = chunkArray(ops, MAX_FIRESTORE_BATCH_OPS);
  for (const chunk of chunks) {
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(doc(db, 'workspaces', workspaceId, op.sub, op.id), op.data);
    }
    try {
      await batch.commit();
      for (const op of chunk) {
        knownPaths.add(op.path);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, wsPath);
    }
  }

  return { restoredDocs: ops.length };
}

/**
 * Restores a legacy AppState JSON backup into Firestore cleanly.
 */
export async function restoreLegacyStateToCloud(
  workspaceId: string,
  appState: AppState,
  knownPaths: Set<string>,
): Promise<void> {
  await wipeWorkspaceOperationalData(workspaceId, knownPaths);
  await uploadFullWorkspaceToCloud(workspaceId, appState, knownPaths);
}
