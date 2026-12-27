import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  clearIndexedDbPersistence,
  disableNetwork,
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  waitForPendingWrites,
  type Firestore,
} from 'firebase/firestore';
import bundledFirebaseConfig from '../firebase-applet-config.json';

function readEnv(key: string): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  return (env?.[key] ?? '').trim();
}

export const resolvedFirebaseConfig = {
  apiKey: readEnv('VITE_FIREBASE_API_KEY') || bundledFirebaseConfig.apiKey,
  authDomain: readEnv('VITE_FIREBASE_AUTH_DOMAIN') || bundledFirebaseConfig.authDomain,
  projectId: readEnv('VITE_FIREBASE_PROJECT_ID') || bundledFirebaseConfig.projectId,
  storageBucket: readEnv('VITE_FIREBASE_STORAGE_BUCKET') || bundledFirebaseConfig.storageBucket,
  messagingSenderId:
    readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID') || bundledFirebaseConfig.messagingSenderId,
  appId: readEnv('VITE_FIREBASE_APP_ID') || bundledFirebaseConfig.appId,
  firestoreDatabaseId:
    readEnv('VITE_FIREBASE_DATABASE_ID') || bundledFirebaseConfig.firestoreDatabaseId,
};

const resolvedLiveUrl =
  readEnv('VITE_LIVE_APP_URL') ||
  (typeof window !== 'undefined' && window.location?.origin
    ? `${window.location.origin}/`
    : 'https://hm-traders.vercel.app/');

const resolvedHostingPlatform = resolvedLiveUrl.includes('vercel.app')
  ? 'Vercel (Static SPA + PWA + Serverless AI)'
  : resolvedLiveUrl.includes('netlify.app')
    ? 'Netlify (Static SPA + PWA)'
    : 'Cloud Static SPA + PWA';

export const HOSTING_METADATA = {
  liveUrl: resolvedLiveUrl,
  hostingPlatform: resolvedHostingPlatform,
  firebaseProjectId: resolvedFirebaseConfig.projectId,
  firestoreDatabaseId: resolvedFirebaseConfig.firestoreDatabaseId || '(default)',
  supportAgency: 'ANG Software Agency',
  supportPhone: '0331-2627716',
  supportHours: 'Mon–Sat · 10:00 AM – 8:00 PM PKT',
};

const app = initializeApp(resolvedFirebaseConfig);

export type FirestorePersistenceMode = 'multi-tab' | 'single-tab' | 'memory';

let persistenceMode: FirestorePersistenceMode = 'memory';

function initPersistentFirestore(): Firestore {
  const databaseId = resolvedFirebaseConfig.firestoreDatabaseId;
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
googleProvider.setCustomParameters({ prompt: 'select_account' });

/**
 * Creates a short-lived secondary Firebase App instance used exclusively by an Admin
 * to create a Staff email/password account WITHOUT signing out the active Admin session.
 */
export function createSecondaryAuthApp(nameSuffix?: string): FirebaseApp {
  const appName = `hm-staff-provisioner-${nameSuffix ?? Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return initializeApp(resolvedFirebaseConfig, appName);
}

export async function disposeSecondaryAuthApp(secondaryApp: FirebaseApp): Promise<void> {
  try {
    await deleteApp(secondaryApp);
  } catch {
    // Ignore cleanup errors if already deleted
  }
}

export async function waitForFirestorePendingWrites(): Promise<void> {
  try {
    await waitForPendingWrites(db);
  } catch {
    // Ignore transient network interruption while flushing queued offline writes
  }
}

export async function reconnectFirestoreNetwork(): Promise<void> {
  await enableNetwork(db);
  await waitForPendingWrites(db);
}

export async function forceCycleFirestoreNetwork(): Promise<void> {
  await disableNetwork(db);
  await enableNetwork(db);
}

export async function clearFirestoreOfflineCacheAndReload(): Promise<void> {
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } finally {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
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
