import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  waitForPendingWrites,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export type FirestorePersistenceMode = 'multi-tab' | 'single-tab' | 'memory';

let persistenceMode: FirestorePersistenceMode = 'memory';

function initPersistentFirestore(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId;
  // Prefer multi-tab persistent IndexedDB cache so shop PC + multiple tabs queue offline writes safely
  try {
    const instance = initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      databaseId,
    );
    persistenceMode = 'multi-tab';
    return instance;
  } catch {
    // Fallback to single-tab persistent cache when multi-tab coordination is unavailable
    try {
      const instance = initializeFirestore(
        app,
        {
          localCache: persistentLocalCache({}),
        },
        databaseId,
      );
      persistenceMode = 'single-tab';
      return instance;
    } catch {
      // Safe fallback (e.g., private browsing without IndexedDB or already-initialized instance)
      persistenceMode = 'memory';
      return getFirestore(app, databaseId);
    }
  }
}

export const db: Firestore = initPersistentFirestore();
export const firestorePersistenceMode: FirestorePersistenceMode = persistenceMode;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export async function waitForFirestorePendingWrites(): Promise<void> {
  try {
    await waitForPendingWrites(db);
  } catch {
    // Ignore transient network interruption while flushing queued offline writes
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
