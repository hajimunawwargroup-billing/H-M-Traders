import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import {
  auth,
  clearFirestoreOfflineCacheAndReload,
  firestorePersistenceMode,
  forceCycleFirestoreNetwork,
  googleProvider,
  reconnectFirestoreNetwork,
  waitForFirestorePendingWrites,
} from './firebase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import type {
  AppAccessMode,
  AppState,
  AuditActor,
  BillPhotoSubmission,
  CeoDirective,
  Cheque,
  Expense,
  FieldVisit,
  Invoice,
  OrderSlip,
  Party,
  PartyType,
  Payment,
  Product,
  ProductCategory,
  Purchase,
  SalesReturn,
  StaffMessage,
  SyncErrorEntry,
  UserProfile,
  ViewId,
} from './types/models';
import { createCleanInitialState } from './store/seedData';
import { localStorageRepository } from './store/repository';
import {
  checkWorkspaceExists,
  createCleanCloudWorkspace,
  subscribeWorkspaceCloud,
  syncStateDeltaToCloud,
} from './store/cloudSync';
import {
  ensureUserProfile,
  listWorkspaceUsers,
  mapFirebaseAuthError,
  sendPasswordReset,
  signInWithEmail,
} from './store/firebaseUsers';
import {
  commitInvoiceTransaction,
  commitPurchaseTransaction,
  commitSalesReturnTransaction,
} from './store/firestoreTransactions';
import {
  createFieldVisitDoc,
  markStaffMessagesRead,
  sendStaffMessageDoc,
  subscribeFieldVisits,
  subscribeStaffMessages,
} from './store/fieldOpsSync';
import {
  createBillPhotoSubmissionDoc,
  createCeoDirectiveDoc,
  resolveCeoDirectiveDoc,
  subscribeBillPhotoSubmissions,
  subscribeCeoDirectives,
  updateBillPhotoSubmissionStatusDoc,
} from './store/ceoDirectivesSync';
import {
  buildBillPhotoStatusNext,
  buildBillPhotoSubmissionPayload,
  buildCeoDirectivePayload,
  buildCeoDirectiveResolveNext,
  countOpenCeoDirectives,
  countPendingBillPhotos,
} from './utils/ceoDirectivesAndPhotos';
import {
  createOrderSlipDoc,
  subscribeOrderSlips,
  updateOrderSlipProcessedDoc,
} from './store/orderSlipsSync';
import {
  buildOrderSlipPayload,
  buildOrderSlipProcessedNext,
  countPendingOrderSlips,
} from './utils/orderSlips';
import {
  buildFieldVisitPayload,
  buildStaffMessagePayload,
  captureOptionalGpsPosition,
  countUnreadStaffMessages,
} from './utils/fieldOps';
import type { AgentActionProposal } from './services/adminAgentTools';
import type { AgentProposalExecutionResult } from './components/AiAssistantDrawer';
import {
  restoreFirestoreEnvelopeToCloud,
  restoreLegacyStateToCloud,
  wipeWorkspaceOperationalData,
} from './store/firestoreAdminOps';
import {
  applyBulkPriceUpdate,
  bulkSetTrackQuantity,
  clearAllProducts,
  createInvoice,
  createPurchase,
  createSalesReturn,
  deleteCheque,
  deleteExpense,
  deleteInvoice,
  deleteParty,
  deletePayment,
  deleteProduct,
  deleteProductsBatch,
  deletePurchase,
  deleteSalesReturn,
  importProductsBatch,
  markChequeBounced,
  markChequeCleared,
  quickUpdateProductRate,
  recordCheque,
  recordExpense,
  recordPayment,
  saveParty,
  saveProduct,
  setRecordApprovalStatus,
  updateCompanyProfile,
  updateInvoice,
  type ApprovalCollectionKey,
  type ChequeInput,
  type CreateInvoiceInput,
  type CreatePurchaseInput,
  type CreateSalesReturnInput,
  type ExpenseInput,
  type PartyInput,
  type PaymentInput,
  type ProductInput,
} from './store/stateActions';
import {
  canUserReadRecord,
  countPendingApprovals,
  getRolePermissions,
  resolveEffectiveAccessMode,
} from './utils/accessControl';
import {
  navigateToRoute,
  parsePathnameToRoute,
  resolveGuardedRoute,
  routeToViewId,
  viewIdToRoute,
  type AppRoute,
} from './utils/appRouter';
import type { ValidatedBackupResult } from './utils/firestoreBackupCodec';
import type { ParsedProductImportRow } from './utils/productImport';
import type { BulkPriceMode, BulkPriceRounding } from './utils/pricing';
import { computePartyBalance, createId, formatCurrency, getStockStatus } from './utils/calculations';
import { resolvePreferredSupplierIdForRestock } from './utils/wholesaleProduct';
import { parseSyncErrorMessage } from './utils/networkStatus';
import {
  applyThemeToDocument,
  loadThemePreference,
  saveThemePreference,
  type ThemeMode,
} from './utils/theme';
import { AppShell, type CloudSyncState } from './components/AppShell';
import { BrandLogo } from './components/BrandLogo';
import { LandingPage } from './components/LandingPage';
import { DashboardView } from './components/DashboardView';
import { CeoDashboardView } from './components/CeoDashboardView';

const LazyFieldTrackingView = lazy(() =>
  import('./components/FieldTrackingView').then((m) => ({ default: m.FieldTrackingView })),
);
const LazyStaffChatPanel = lazy(() =>
  import('./components/StaffChatPanel').then((m) => ({ default: m.StaffChatPanel })),
);
const LazyBillPhotosQueueView = lazy(() =>
  import('./components/BillPhotosQueueView').then((m) => ({ default: m.BillPhotosQueueView })),
);
const LazyOrderSlipsView = lazy(() =>
  import('./components/OrderSlipsView').then((m) => ({ default: m.OrderSlipsView })),
);
import { InventoryView } from './components/InventoryView';
import { SalesView, type SalesSubView } from './components/SalesView';
import { PurchasesView } from './components/PurchasesView';
import { AccountsView, type AccountsSubTab } from './components/AccountsView';
import { ReportsView } from './components/ReportsView';
import { ProductModal } from './components/ProductModal';
import { ProductImportModal } from './components/ProductImportModal';
import { BulkPriceModal } from './components/BulkPriceModal';
import { SalesReturnModal } from './components/SalesReturnModal';
import { ExpenseModal } from './components/ExpenseModal';
import { PaymentModal } from './components/PaymentModal';
import { PartyModal } from './components/PartyModal';
import { SettingsModal } from './components/SettingsModal';
import { AuthAccountModal } from './components/AuthAccountModal';
import { QuickStartGuideModal } from './components/QuickStartGuideModal';
import {
  OverdueReminderModal,
  type ReminderModalTarget,
} from './components/OverdueReminderModal';
import { ChequeModal } from './components/ChequeModal';
import { SendQueueModal } from './components/SendQueueModal';
import { BillScanModal } from './components/BillScanModal';
const LazyAiAssistantDrawer = lazy(() =>
  import('./components/AiAssistantDrawer').then((m) => ({ default: m.AiAssistantDrawer })),
);
import { ConfirmDialog } from './components/ConfirmDialog';
import { PWAUpdateBanner } from './components/PWAUpdateBanner';
import { Toast, type ToastMessage } from './components/Toast';
import type { BillScanMode } from './utils/aiBillMatcher';

interface PendingConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  action: () => void;
}

const MAX_SYNC_ERROR_ENTRIES = 20;

export function App() {
  const [state, setState] = useState<AppState>(() => createCleanInitialState());
  const [theme, setTheme] = useState<ThemeMode>(() => loadThemePreference());
  const [currentRoute, setCurrentRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? parsePathnameToRoute(window.location.pathname) : '/',
  );
  const [activeView, setActiveView] = useState<ViewId>('dashboard');
  const [accessMode, setAccessMode] = useState<AppAccessMode>('staff');

  // Strict Firebase Auth & Session state
  const [authLoading, setAuthLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [workspaceUsers, setWorkspaceUsers] = useState<UserProfile[]>([]);
  const [workspaceUsersLoading, setWorkspaceUsersLoading] = useState(false);
  const [fieldVisits, setFieldVisits] = useState<FieldVisit[]>([]);
  const [staffMessages, setStaffMessages] = useState<StaffMessage[]>([]);
  const [ceoDirectives, setCeoDirectives] = useState<CeoDirective[]>([]);
  const [billPhotoSubmissions, setBillPhotoSubmissions] = useState<BillPhotoSubmission[]>([]);
  const [orderSlips, setOrderSlips] = useState<OrderSlip[]>([]);
  const [activeBillPhoto, setActiveBillPhoto] = useState<BillPhotoSubmission | null>(null);
  const loginIntentRef = useRef<'admin' | 'staff' | undefined>(undefined);
  const lastAuthUidRef = useRef<string | null>(null);
  const activeSessionRef = useRef<{ wsId: string; uid: string } | null>(null);

  // Offline-first PWA & Cloud Sync telemetry
  const isOnline = useOnlineStatus();
  const pwa = usePWAInstall();
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>('offline');
  const [hasPendingOfflineWrites, setHasPendingOfflineWrites] = useState(false);
  const [pendingWriteCount, setPendingWriteCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncErrors, setSyncErrors] = useState<SyncErrorEntry[]>([]);
  const [syncListenerNonce, setSyncListenerNonce] = useState(0);

  const stateRef = useRef<AppState>(state);
  const prevStateRef = useRef<AppState>(state);
  const knownPathsRef = useRef<Set<string>>(new Set());
  const isApplyingRemoteRef = useRef(false);
  const skipNextDeltaSyncRef = useRef(false);
  const cloudReadyRef = useRef(false);

  const effectiveAccessMode = resolveEffectiveAccessMode(accessMode, userProfile);
  const activeWorkspaceId = userProfile?.workspaceId ?? cloudUser?.uid ?? null;
  const perms = getRolePermissions(
    effectiveAccessMode,
    state.company.maxStaffDiscountPercent,
    userProfile?.role,
  );
  const isAuthenticated = Boolean(cloudUser && userProfile && userProfile.active);
  const canUseAdminAgent = Boolean(
    isAuthenticated &&
      userProfile?.role === 'admin' &&
      userProfile?.active === true &&
      cloudUser &&
      activeWorkspaceId,
  );

  const currentActor: AuditActor | undefined = useMemo(
    () =>
      cloudUser && userProfile
        ? { uid: cloudUser.uid, name: userProfile.name, role: userProfile.role }
        : undefined,
    [cloudUser, userProfile],
  );

  const pendingApprovalCount = useMemo(
    () => (perms.canApproveRecords ? countPendingApprovals(state) : 0),
    [perms.canApproveRecords, state],
  );

  const unreadChatCount = useMemo(
    () => countUnreadStaffMessages(staffMessages, userProfile?.role, cloudUser?.uid),
    [staffMessages, userProfile?.role, cloudUser?.uid],
  );

  const pendingBillPhotoCount = useMemo(
    () => countPendingBillPhotos(billPhotoSubmissions),
    [billPhotoSubmissions],
  );

  const pendingOrderSlipCount = useMemo(
    () => countPendingOrderSlips(orderSlips),
    [orderSlips],
  );

  const openCeoDirectiveCount = useMemo(
    () => countOpenCeoDirectives(ceoDirectives),
    [ceoDirectives],
  );

  // Sub-view states
  const [salesMode, setSalesMode] = useState<SalesSubView>('list');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [invoiceInitialCustomerId, setInvoiceInitialCustomerId] = useState<string | null>(null);
  const [prefillInvoiceProducts, setPrefillInvoiceProducts] = useState<Product[]>([]);
  const [inventoryLowFilterKey, setInventoryLowFilterKey] = useState(0);
  const [inventoryLowOnly, setInventoryLowOnly] = useState(false);
  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  const [purchaseFormSessionKey, setPurchaseFormSessionKey] = useState(0);
  const [purchaseInitialSupplierId, setPurchaseInitialSupplierId] = useState<string | null>(null);
  const [prefillPurchaseProducts, setPrefillPurchaseProducts] = useState<Product[]>([]);
  const [accountsInitialTab, setAccountsInitialTab] = useState<AccountsSubTab>('directory');
  const [accountsTabKey, setAccountsTabKey] = useState(0);

  // Modals
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [bulkPriceOpen, setBulkPriceOpen] = useState(false);
  const [bulkPriceCategory, setBulkPriceCategory] = useState<'All' | ProductCategory>('All');
  const [bulkPriceBrand, setBulkPriceBrand] = useState<'All' | string>('All');
  const [returnInvoice, setReturnInvoice] = useState<Invoice | null>(null);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expenseDefaultDate, setExpenseDefaultDate] = useState<string | undefined>(undefined);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentInitialPartyId, setPaymentInitialPartyId] = useState<string | null>(null);
  const [partyModalOpen, setPartyModalOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [partyDefaultType, setPartyDefaultType] = useState<PartyType>('customer');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [quickStartOpen, setQuickStartOpen] = useState(false);
  const [chequeModalOpen, setChequeModalOpen] = useState(false);
  const [chequeDefaultPartyId, setChequeDefaultPartyId] = useState<string | undefined>(undefined);
  const [reminderTarget, setReminderTarget] = useState<ReminderModalTarget | null>(null);
  const [sendQueueInvoices, setSendQueueInvoices] = useState<Invoice[] | null>(null);
  const [billScanMode, setBillScanMode] = useState<BillScanMode | null>(null);
  const [aiAssistantOpen, setAiAssistantOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    const id = createId('toast');
    setToast({ id, tone, text });
  }, []);

  const appendSyncError = useCallback((err: unknown, fallbackOp: string) => {
    const parsed = parseSyncErrorMessage(err, fallbackOp);
    const entry: SyncErrorEntry = {
      id: createId('syncerr'),
      timestamp: new Date().toISOString(),
      operation: parsed.operation,
      path: parsed.path,
      message: parsed.message,
    };
    setSyncErrors((prev) => [entry, ...prev].slice(0, MAX_SYNC_ERROR_ENTRIES));
  }, []);

  const applyRoute = useCallback((route: AppRoute, replace = false) => {
    navigateToRoute(route, replace);
    setCurrentRoute(route);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Listen to browser back/forward history changes
  useEffect(() => {
    const onPopState = () => {
      setCurrentRoute(parsePathnameToRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Route guard enforcement based on authentication & role
  useEffect(() => {
    if (authLoading) return;

    if (!isAuthenticated || !userProfile) {
      if (typeof window !== 'undefined' && window.location.pathname !== '/') {
        navigateToRoute('/', true);
      }
      if (currentRoute !== '/') {
        setCurrentRoute('/');
      }
      setSettingsOpen(false);
      return;
    }

    const guard = resolveGuardedRoute(currentRoute, true, userProfile.role);
    if (guard.deniedSettings) {
      applyRoute('/dashboard', true);
      setActiveView('dashboard');
      setSettingsOpen(false);
      showToast('Admin permission required to access Company Settings.', 'error');
      return;
    }

    if (guard.openSettings) {
      setSettingsOpen(true);
      return;
    }

    if (guard.redirect && guard.route !== currentRoute) {
      applyRoute(guard.route, true);
    }
    setActiveView(routeToViewId(guard.route));
    if (guard.route !== '/settings') {
      setSettingsOpen(false);
    }
  }, [authLoading, isAuthenticated, userProfile, currentRoute, applyRoute, showToast]);

  // Persist locally (user-scoped only) & push incremental delta to Firestore when Cloud Sync is active
  useEffect(() => {
    stateRef.current = state;
    if (cloudUser && activeWorkspaceId) {
      localStorageRepository.saveForUser(activeWorkspaceId, cloudUser.uid, state);
    }

    if (isApplyingRemoteRef.current) {
      isApplyingRemoteRef.current = false;
      prevStateRef.current = state;
      return;
    }

    if (skipNextDeltaSyncRef.current) {
      skipNextDeltaSyncRef.current = false;
      prevStateRef.current = state;
      return;
    }

    const previous = prevStateRef.current;
    prevStateRef.current = state;

    if (cloudUser && activeWorkspaceId && cloudReadyRef.current && previous !== state) {
      const role = userProfile?.role ?? 'staff';
      if (!navigator.onLine) {
        setHasPendingOfflineWrites(true);
        setCloudSyncState('offline');
        // Queue writes into Firestore's persistentLocalCache so they auto-sync on reconnect
        void syncStateDeltaToCloud(
          activeWorkspaceId,
          previous,
          state,
          knownPathsRef.current,
          role,
        ).catch((err) => {
          appendSyncError(err, 'sync');
        });
      } else {
        setCloudSyncState('syncing');
        void syncStateDeltaToCloud(
          activeWorkspaceId,
          previous,
          state,
          knownPathsRef.current,
          role,
        )
          .then(() => {
            setHasPendingOfflineWrites(false);
            setCloudSyncState('synced');
            setLastSyncedAt(new Date().toISOString());
          })
          .catch((err) => {
            appendSyncError(err, 'sync');
            setCloudSyncState('error');
          });
      }
    }
  }, [state, cloudUser, activeWorkspaceId, userProfile, appendSyncError]);

  // Flush queued Firestore offline writes automatically when internet connectivity returns
  useEffect(() => {
    if (!isOnline || !cloudUser) return;
    let active = true;
    if (hasPendingOfflineWrites || cloudSyncState === 'offline' || cloudSyncState === 'error') {
      setCloudSyncState('syncing');
      void waitForFirestorePendingWrites()
        .then(() => {
          if (!active) return;
          setHasPendingOfflineWrites(false);
          setCloudSyncState('synced');
          setLastSyncedAt(new Date().toISOString());
        })
        .catch((err) => {
          if (!active) return;
          appendSyncError(err, 'flush');
          setCloudSyncState('error');
        });
    }
    return () => {
      active = false;
    };
  }, [isOnline, cloudUser, hasPendingOfflineWrites, cloudSyncState, appendSyncError]);

  // Strict Firebase Auth + Scoped Cloud Sync lifecycle
  useEffect(() => {
    let unsubCloud: (() => void) | null = null;
    let active = true;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubCloud) {
        unsubCloud();
        unsubCloud = null;
      }
      cloudReadyRef.current = false;
      knownPathsRef.current.clear();

      if (!user) {
        const prevSession = activeSessionRef.current;
        if (prevSession) {
          localStorageRepository.clearForUser(prevSession.wsId, prevSession.uid);
          activeSessionRef.current = null;
        }
        const clean = createCleanInitialState();
        isApplyingRemoteRef.current = true;
        prevStateRef.current = clean;
        stateRef.current = clean;
        setState(clean);
        setCloudUser(null);
        setUserProfile(null);
        setWorkspaceUsers([]);
        setFieldVisits([]);
        setStaffMessages([]);
        setCeoDirectives([]);
        setBillPhotoSubmissions([]);
        setOrderSlips([]);
        setActiveBillPhoto(null);
        setAccessMode('staff');
        setPendingWriteCount(0);
        setLastSyncedAt(null);
        setSyncErrors([]);
        setHasPendingOfflineWrites(false);
        setCloudSyncState('offline');
        setSettingsOpen(false);
        setAuthModalOpen(false);
        setAuthLoading(false);
        lastAuthUidRef.current = null;
        loginIntentRef.current = undefined;
        return;
      }

      const isFreshUserSession = lastAuthUidRef.current !== user.uid;
      if (isFreshUserSession) {
        setAuthLoading(true);
      }
      setCloudUser(user);
      setCloudSyncState(navigator.onLine ? 'syncing' : 'offline');

      try {
        const profile = await ensureUserProfile(user, loginIntentRef.current);
        loginIntentRef.current = undefined;
        if (!active) return;

        if (!profile.active) {
          await signOut(auth).catch(() => undefined);
          setUserProfile(null);
          setCloudUser(null);
          setAuthError('Your account has been deactivated by the workspace Admin.');
          setCloudSyncState('offline');
          setAuthLoading(false);
          return;
        }

        const wsId = profile.workspaceId;
        activeSessionRef.current = { wsId, uid: user.uid };

        if (isFreshUserSession) {
          const cachedState = localStorageRepository.loadForUser(wsId, user.uid);
          isApplyingRemoteRef.current = true;
          prevStateRef.current = cachedState;
          stateRef.current = cachedState;
          setState(cachedState);
        }

        lastAuthUidRef.current = user.uid;
        setUserProfile(profile);
        setAccessMode(profile.role === 'admin' ? 'owner' : 'staff');
        setAuthError('');
        setAuthLoading(false);

        if (profile.role !== 'admin') {
          setSettingsOpen(false);
          setBulkPriceOpen(false);
          setImportModalOpen(false);
        }

        if (profile.role === 'ceo' || profile.role === 'admin') {
          setWorkspaceUsersLoading(true);
          void listWorkspaceUsers(wsId)
            .then((users) => {
              if (active) setWorkspaceUsers(users);
            })
            .catch(() => {
              // Non-fatal: CeoDashboardView still aggregates activity from record attributions
            })
            .finally(() => {
              if (active) setWorkspaceUsersLoading(false);
            });
        }

        const exists = await checkWorkspaceExists(wsId);
        if (!active) return;

        if (!exists) {
          if (profile.role === 'admin') {
            await createCleanCloudWorkspace(wsId, stateRef.current.company, knownPathsRef.current);
            if (!active) return;
          } else {
            const msg =
              'Owner workspace is not initialized yet. Ask the H.M Traders Admin to sign in first.';
            setAuthError(msg);
            setCloudSyncState('error');
            showToast(msg, 'error');
            return;
          }
        }

        unsubCloud = subscribeWorkspaceCloud(
          wsId,
          {
            logoDataUrl: stateRef.current.company.logoDataUrl,
            letterheadDataUrl: stateRef.current.company.letterheadDataUrl,
          },
          knownPathsRef.current,
          (remoteState) => {
            if (!active) return;
            isApplyingRemoteRef.current = true;
            prevStateRef.current = remoteState;
            stateRef.current = remoteState;
            setState(remoteState);
            localStorageRepository.saveForUser(wsId, user.uid, remoteState);
            cloudReadyRef.current = true;
            if (navigator.onLine) {
              setCloudSyncState('synced');
            }
          },
          (err) => {
            if (!active) return;
            appendSyncError(err, 'listen');
            setCloudSyncState('error');
          },
          {
            role: profile.role,
            viewerUid: user.uid,
            canViewAllRecords: profile.canViewAllRecords,
            onSyncMetadata: ({ pendingWriteCount: pending, syncedAt }) => {
              if (!active) return;
              setPendingWriteCount(pending);
              if (syncedAt) {
                setLastSyncedAt(syncedAt);
              }
            },
          },
        );
        const unsubVisits = subscribeFieldVisits(
          wsId,
          profile.role,
          user.uid,
          (list) => {
            if (active) setFieldVisits(list);
          },
          (err) => {
            if (active) appendSyncError(err, 'fieldVisits');
          },
        );
        const unsubMessages = subscribeStaffMessages(
          wsId,
          profile.role,
          user.uid,
          (list) => {
            if (active) setStaffMessages(list);
          },
          (err) => {
            if (active) appendSyncError(err, 'staffMessages');
          },
        );
        const unsubDirectives = subscribeCeoDirectives(
          wsId,
          profile.role,
          (list) => {
            if (active) setCeoDirectives(list);
          },
          (err) => {
            if (active) appendSyncError(err, 'ceoDirectives');
          },
        );
        const unsubBillPhotos = subscribeBillPhotoSubmissions(
          wsId,
          profile.role,
          user.uid,
          profile.canViewAllRecords === true,
          (list) => {
            if (active) setBillPhotoSubmissions(list);
          },
          (err) => {
            if (active) appendSyncError(err, 'billPhotoSubmissions');
          },
        );
        const unsubOrderSlips = subscribeOrderSlips(
          wsId,
          profile.role,
          user.uid,
          (list) => {
            if (active) setOrderSlips(list);
          },
          (err) => {
            if (active) appendSyncError(err, 'orderSlips');
          },
        );
        const prevUnsubCloud = unsubCloud;
        unsubCloud = () => {
          if (prevUnsubCloud) prevUnsubCloud();
          unsubVisits();
          unsubMessages();
          unsubDirectives();
          unsubBillPhotos();
          unsubOrderSlips();
        };
      } catch (err) {
        loginIntentRef.current = undefined;
        if (!active) return;
        const msg = err instanceof Error ? err.message : mapFirebaseAuthError(err);
        setAuthError(msg);
        appendSyncError(err, 'auth');
        setCloudSyncState('error');
        await signOut(auth).catch(() => undefined);
        setUserProfile(null);
        setCloudUser(null);
        lastAuthUidRef.current = null;
        setAuthLoading(false);
      }
    });

    return () => {
      active = false;
      unsubAuth();
      if (unsubCloud) unsubCloud();
    };
  }, [syncListenerNonce, showToast, appendSyncError]);

  // Landing Page auth handlers
  const handleLandingEmailSignIn = useCallback(
    async (email: string, password: string, loginIntent: 'admin' | 'staff') => {
      setAuthBusy(true);
      setAuthError('');
      setAuthInfo('');
      loginIntentRef.current = loginIntent;
      try {
        await signInWithEmail(email, password);
      } catch (err) {
        loginIntentRef.current = undefined;
        setAuthError(err instanceof Error ? err.message : mapFirebaseAuthError(err));
      } finally {
        setAuthBusy(false);
      }
    },
    [],
  );

  const handleLandingGoogleSignIn = useCallback(async () => {
    setAuthBusy(true);
    setAuthError('');
    setAuthInfo('');
    loginIntentRef.current = 'admin';
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      loginIntentRef.current = undefined;
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleLandingPasswordReset = useCallback(async (email: string) => {
    setAuthBusy(true);
    setAuthError('');
    setAuthInfo('');
    try {
      await sendPasswordReset(email);
      setAuthInfo(`Password reset link sent to ${email.trim()}. Check your Inbox or Spam folder.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : mapFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleSignOutCloud = useCallback(async () => {
    try {
      if (activeWorkspaceId && cloudUser) {
        localStorageRepository.clearForUser(activeWorkspaceId, cloudUser.uid);
      }
      const clean = createCleanInitialState();
      isApplyingRemoteRef.current = true;
      prevStateRef.current = clean;
      stateRef.current = clean;
      setState(clean);
      setSettingsOpen(false);
      setAuthModalOpen(false);
      setSalesMode('list');
      setSelectedInvoiceId(null);
      setActiveView('dashboard');
      applyRoute('/', true);
      await signOut(auth);
      showToast('Signed out securely');
    } catch {
      showToast('Could not sign out right now.', 'error');
    }
  }, [activeWorkspaceId, cloudUser, applyRoute, showToast]);

  const handleManualSyncNow = useCallback(async () => {
    if (!navigator.onLine) {
      showToast('You are offline. Reconnect to the internet to sync with Firebase Cloud.', 'error');
      return;
    }
    if (!cloudUser || !activeWorkspaceId) {
      showToast('Sign in to sync with Firebase Cloud.', 'error');
      return;
    }
    setCloudSyncState('syncing');
    try {
      try {
        await forceCycleFirestoreNetwork();
      } catch {
        await reconnectFirestoreNetwork();
      }
      await waitForFirestorePendingWrites();
      setSyncListenerNonce((n) => n + 1);
      setLastSyncedAt(new Date().toISOString());
      setHasPendingOfflineWrites(false);
      setSyncErrors([]);
      setCloudSyncState('synced');
      showToast('Synced with Firebase Cloud');
    } catch (err) {
      appendSyncError(err, 'manual-sync');
      setCloudSyncState('error');
      const parsed = parseSyncErrorMessage(err, 'manual-sync');
      showToast(parsed.message, 'error');
    }
  }, [cloudUser, activeWorkspaceId, appendSyncError, showToast]);

  const handleResetOfflineCache = useCallback(async () => {
    if (activeWorkspaceId && cloudUser) {
      localStorageRepository.clearForUser(activeWorkspaceId, cloudUser.uid);
    }
    await clearFirestoreOfflineCacheAndReload();
  }, [activeWorkspaceId, cloudUser]);

  useEffect(() => {
    applyThemeToDocument(theme);
    saveThemePreference(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Defense-in-depth RBAC record scoping
  const scopedState = useMemo<AppState>(() => {
    return {
      ...state,
      invoices: state.invoices.filter((r) => canUserReadRecord(r, userProfile)),
      salesReturns: state.salesReturns.filter((r) => canUserReadRecord(r, userProfile)),
      payments: state.payments.filter((r) => canUserReadRecord(r, userProfile)),
      cheques: (state.cheques ?? []).filter((r) => canUserReadRecord(r, userProfile)),
      purchases: state.purchases.filter((r) =>
        canUserReadRecord(r, userProfile, { alwaysAdminOnlyAll: true }),
      ),
      expenses: state.expenses.filter((r) =>
        canUserReadRecord(r, userProfile, { alwaysAdminOnlyAll: true }),
      ),
    };
  }, [state, userProfile]);

  const scopedCustomers = useMemo(
    () => scopedState.parties.filter((p) => p.type === 'customer'),
    [scopedState.parties],
  );
  const scopedSuppliers = useMemo(
    () => scopedState.parties.filter((p) => p.type === 'supplier'),
    [scopedState.parties],
  );
  const lowStockCount = useMemo(
    () => scopedState.products.filter((p) => getStockStatus(p) !== 'ok').length,
    [scopedState.products],
  );
  const scopedBalancesById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const party of scopedState.parties) {
      map[party.id] = computePartyBalance(
        party,
        scopedState.invoices,
        scopedState.purchases,
        scopedState.payments,
        scopedState.salesReturns,
      );
    }
    return map;
  }, [
    scopedState.parties,
    scopedState.invoices,
    scopedState.purchases,
    scopedState.payments,
    scopedState.salesReturns,
  ]);

  // Navigation helpers
  const handleNavigate = useCallback(
    (view: ViewId) => {
      setSettingsOpen(false);
      setActiveView(view);
      applyRoute(viewIdToRoute(view));
      if (view === 'sales') {
        setSalesMode('list');
        setSelectedInvoiceId(null);
        setInvoiceInitialCustomerId(null);
      }
      if (view === 'purchases') {
        setShowPurchaseForm(false);
        setPrefillPurchaseProducts([]);
        setPurchaseInitialSupplierId(null);
      }
      if (view === 'inventory') {
        setInventoryLowOnly(false);
      }
    },
    [applyRoute],
  );

  const handleOpenSettings = useCallback(() => {
    if (!perms.canOpenSettings) {
      showToast('Admin permission required to access Company Settings.', 'error');
      return;
    }
    setSettingsOpen(true);
    applyRoute('/settings');
  }, [perms.canOpenSettings, applyRoute, showToast]);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
    applyRoute(viewIdToRoute(activeView));
  }, [applyRoute, activeView]);

  const handleQuickNewInvoice = useCallback(() => {
    setSettingsOpen(false);
    setInvoiceInitialCustomerId(null);
    setPrefillInvoiceProducts([]);
    setActiveView('sales');
    applyRoute('/sales');
    setSalesMode('new');
    setSelectedInvoiceId(null);
  }, [applyRoute]);

  const handleCreateInvoiceFromSelected = useCallback(
    (selectedProducts: Product[]) => {
      if (selectedProducts.length === 0) return;
      setSettingsOpen(false);
      setInvoiceInitialCustomerId(null);
      setPrefillInvoiceProducts(selectedProducts);
      setActiveView('sales');
      applyRoute('/sales');
      setSalesMode('new');
      setSelectedInvoiceId(null);
    },
    [applyRoute],
  );

  const handleQuickUpdateProductRate = useCallback(
    (product: Product, nextRate: number) => {
      if (!perms.canBulkUpdatePrices) return;
      const { state: next, product: updated } = quickUpdateProductRate(
        stateRef.current,
        product.id,
        nextRate,
      );
      if (updated) {
        setState(next);
        showToast(`Updated price for ${updated.name} → ${formatCurrency(updated.rate)}`);
      }
    },
    [perms.canBulkUpdatePrices, showToast],
  );

  const handleNewInvoiceForCustomer = useCallback(
    (customerId: string) => {
      setSettingsOpen(false);
      setInvoiceInitialCustomerId(customerId);
      setActiveView('sales');
      applyRoute('/sales');
      setSalesMode('new');
      setSelectedInvoiceId(null);
    },
    [applyRoute],
  );

  const handleQuickNewPurchase = useCallback(
    (prefill?: Product | Product[], supplierId?: string | null) => {
      const prefillList = Array.isArray(prefill) ? prefill : prefill ? [prefill] : [];
      const validSupplierIds = new Set(
        stateRef.current.parties.filter((p) => p.type === 'supplier').map((s) => s.id),
      );
      const resolvedSupplierId =
        supplierId ?? resolvePreferredSupplierIdForRestock(prefillList, validSupplierIds);
      setSettingsOpen(false);
      setActiveView('purchases');
      applyRoute('/purchases');
      setPurchaseInitialSupplierId(resolvedSupplierId);
      setPrefillPurchaseProducts(prefillList);
      setPurchaseFormSessionKey((k) => k + 1);
      setShowPurchaseForm(true);
    },
    [applyRoute],
  );

  const handleOpenInvoice = useCallback(
    (invoice: Invoice) => {
      setSettingsOpen(false);
      setInvoiceInitialCustomerId(null);
      setActiveView('sales');
      applyRoute('/sales');
      setSelectedInvoiceId(invoice.id);
      setSalesMode('preview');
    },
    [applyRoute],
  );

  // Product actions
  const handleSaveProduct = (input: ProductInput) => {
    const { state: next, product } = saveProduct(state, { ...input, actor: currentActor });
    setState(next);
    setProductModalOpen(false);
    setEditingProduct(null);
    showToast(input.id ? `Updated ${product.name}` : `Added ${product.name} to inventory`);
  };

  const handleQuickCreateProductFromScan = useCallback(
    (input: ProductInput): Product => {
      const { state: next, product } = saveProduct(stateRef.current, {
        ...input,
        actor: currentActor,
      });
      stateRef.current = next;
      setState(next);
      showToast(`Created product "${product.name}" (${product.code})`);
      return product;
    },
    [currentActor, showToast],
  );

  const handleImportProducts = (
    rows: ParsedProductImportRow[],
    options: { replaceExisting: boolean },
  ) => {
    if (!perms.canBulkUpdatePrices) return;
    if (options.replaceExisting && state.products.length > 0) {
      if (!perms.canDeleteRecords) return;
      setPendingConfirm({
        title: 'Replace entire product catalog?',
        message: `This will permanently delete all ${state.products.length} current products and replace them with ${rows.length} ${
          rows.length === 1 ? 'product' : 'products'
        } from the uploaded file. Existing saved invoices will keep their printed item names.`,
        confirmLabel: 'Delete & Replace Catalog',
        destructive: true,
        action: () => {
          const { state: next, addedCount, deletedCount } = importProductsBatch(state, rows, {
            replaceExisting: true,
            actor: currentActor,
          });
          setState(next);
          setImportModalOpen(false);
          setPendingConfirm(null);
          showToast(
            `Replaced catalog: deleted ${deletedCount} old ${
              deletedCount === 1 ? 'item' : 'items'
            }, imported ${addedCount} ${addedCount === 1 ? 'product' : 'products'}`,
          );
        },
      });
      return;
    }

    const { state: next, addedCount, updatedCount } = importProductsBatch(state, rows, {
      replaceExisting: false,
      actor: currentActor,
    });
    setState(next);
    setImportModalOpen(false);
    const total = addedCount + updatedCount;
    showToast(
      `Imported ${total} ${total === 1 ? 'product' : 'products'}: ${addedCount} new, ${updatedCount} updated`,
    );
  };

  const handleApplyBulkPrice = (
    category: 'All' | ProductCategory,
    brand: 'All' | string,
    mode: BulkPriceMode,
    amount: number,
    rounding: BulkPriceRounding,
  ) => {
    const { state: next, updatedCount } = applyBulkPriceUpdate(
      state,
      category,
      mode,
      amount,
      rounding,
      brand,
    );
    setState(next);
    setBulkPriceOpen(false);
    showToast(
      `Updated prices for ${updatedCount} ${updatedCount === 1 ? 'product' : 'products'}`,
    );
  };

  const handleDeleteProduct = (product: Product) => {
    if (!perms.canDeleteRecords) {
      showToast('Only Admin can delete records.', 'error');
      return;
    }
    setPendingConfirm({
      title: 'Delete product?',
      message: `Remove "${product.name}" from the inventory catalog? Existing invoices will keep their saved line item names.`,
      confirmLabel: 'Delete Product',
      destructive: true,
      action: () => {
        setState((prev) => deleteProduct(prev, product.id));
        setPendingConfirm(null);
        showToast(`Removed ${product.name}`);
      },
    });
  };

  const handleDeleteSelectedProducts = (selected: Product[]) => {
    if (!perms.canDeleteRecords || selected.length === 0) return;
    const count = selected.length;
    const ids = selected.map((p) => p.id);
    setPendingConfirm({
      title: `Delete ${count} selected ${count === 1 ? 'product' : 'products'}?`,
      message: `Permanently remove ${count} selected ${
        count === 1 ? 'product' : 'products'
      } from your inventory catalog (local storage & Cloud Sync)? Existing invoices will keep their saved line item names.`,
      confirmLabel: `Delete ${count} ${count === 1 ? 'Product' : 'Products'}`,
      destructive: true,
      action: () => {
        const { state: next, deletedCount } = deleteProductsBatch(state, ids);
        setState(next);
        setPendingConfirm(null);
        showToast(
          `Deleted ${deletedCount} ${deletedCount === 1 ? 'product' : 'products'} from inventory`,
        );
      },
    });
  };

  const handleClearAllProducts = () => {
    if (!perms.canDeleteRecords || state.products.length === 0) return;
    const count = state.products.length;
    setPendingConfirm({
      title: `Clear all ${count} products?`,
      message: `This will permanently delete all ${count} products from your inventory catalog (local storage & Cloud Sync). Existing invoices and ledgers will not be deleted.`,
      confirmLabel: 'Clear All Products',
      destructive: true,
      action: () => {
        const { state: next, deletedCount } = clearAllProducts(state);
        setState(next);
        setPendingConfirm(null);
        showToast(`Cleared all ${deletedCount} products from inventory`);
      },
    });
  };

  const handleBulkSetTrackQuantity = (targets: Product[], trackQuantity: boolean) => {
    if (!perms.canDeleteRecords || targets.length === 0) return;
    const { state: next, updatedCount } = bulkSetTrackQuantity(
      state,
      targets.map((p) => p.id),
      trackQuantity,
    );
    if (updatedCount === 0) {
      showToast(
        trackQuantity
          ? 'All selected products already have Track Quantity enabled'
          : 'All selected products already have Track Quantity turned off',
      );
      return;
    }
    setState(next);
    showToast(
      `Track Quantity turned ${trackQuantity ? 'ON' : 'OFF'} for ${updatedCount} ${
        updatedCount === 1 ? 'product' : 'products'
      }`,
    );
  };

  // Invoice & Sales Return actions (atomic Firestore transactions when online + cloud-connected)
  const handleCreateInvoice = async (input: CreateInvoiceInput) => {
    try {
      const { state: next, invoice, payment, createdParty } = createInvoice(stateRef.current, {
        ...input,
        accessMode: effectiveAccessMode,
        maxStaffDiscountPercent: stateRef.current.company.maxStaffDiscountPercent,
        actor: currentActor,
      });

      if (cloudUser && activeWorkspaceId && cloudReadyRef.current && navigator.onLine) {
        setCloudSyncState('syncing');
        await commitInvoiceTransaction(
          activeWorkspaceId,
          invoice,
          payment,
          knownPathsRef.current,
          createdParty,
        );
        skipNextDeltaSyncRef.current = true;
        setLastSyncedAt(new Date().toISOString());
        setCloudSyncState('synced');
      }

      // Non-blocking optional GPS + city visit check-in when market staff creates an invoice
      if (userProfile?.role === 'market' && currentActor && activeWorkspaceId) {
        const partyCity =
          createdParty?.city ||
          input.customerCity ||
          next.parties.find((p) => p.id === invoice.customerId)?.city ||
          'Field Visit';
        void captureOptionalGpsPosition(4000).then((gps) => {
          const visit = buildFieldVisitPayload({
            actor: currentActor,
            partyId: createdParty?.id ?? (invoice.customerId !== 'walk-in' ? invoice.customerId : undefined),
            partyName: invoice.customerName,
            city: partyCity,
            areaNote: `Invoice #${invoice.invoiceNo}`,
            gps,
            linkedInvoiceId: invoice.id,
          });
          return createFieldVisitDoc(activeWorkspaceId, visit);
        }).catch(() => undefined);
      }

      setState(next);
      setSelectedInvoiceId(invoice.id);
      setSalesMode('preview');

      // If created from a shared bill photo queue item, link and mark it invoiced (Admin)
      if (activeBillPhoto && activeWorkspaceId && currentActor) {
        const linkedSub = activeBillPhoto;
        setActiveBillPhoto(null);
        if (userProfile?.role === 'admin') {
          const updatedSub = buildBillPhotoStatusNext(
            linkedSub,
            currentActor,
            'invoiced',
            invoice.id,
          );
          void updateBillPhotoSubmissionStatusDoc(
            activeWorkspaceId,
            linkedSub,
            updatedSub,
            true,
          ).catch(() => undefined);
        }
      }
      showToast(
        payment
          ? `Saved Inv No. ${invoice.invoiceNo} · Received ${formatCurrency(payment.amount)} (${payment.mode})`
          : `Saved Inv No. ${invoice.invoiceNo} and updated stock`,
      );
    } catch (err) {
      if (cloudUser && activeWorkspaceId) {
        appendSyncError(err, 'invoice');
        setCloudSyncState('error');
      }
      showToast(err instanceof Error ? err.message : 'Could not save invoice.', 'error');
    }
  };

  const handleUpdateInvoice = (invoiceId: string, input: CreateInvoiceInput) => {
    try {
      const { state: next, invoice } = updateInvoice(state, invoiceId, {
        ...input,
        actor: currentActor,
      });
      setState(next);
      setSelectedInvoiceId(invoice.id);
      setSalesMode('preview');
      showToast(`Updated Inv No. ${invoice.invoiceNo} and reconciled stock`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update invoice.', 'error');
    }
  };

  const handleDeleteInvoice = (invoice: Invoice) => {
    if (!perms.canDeleteRecords) {
      showToast('Only Admin can delete records.', 'error');
      return;
    }
    setPendingConfirm({
      title: `Delete Inv No. ${invoice.invoiceNo}?`,
      message: `Deleting this invoice for ${invoice.customerName} (${formatCurrency(invoice.total)}) will automatically add its item quantities back into stock.`,
      confirmLabel: 'Delete Invoice',
      destructive: true,
      action: () => {
        setState((prev) => deleteInvoice(prev, invoice.id));
        setSalesMode('list');
        setSelectedInvoiceId(null);
        setPendingConfirm(null);
        showToast(`Deleted Inv No. ${invoice.invoiceNo} and restored stock`);
      },
    });
  };

  const handleCreateSalesReturn = async (input: CreateSalesReturnInput) => {
    try {
      const { state: next, salesReturn } = createSalesReturn(stateRef.current, {
        ...input,
        actor: currentActor,
      });

      if (cloudUser && activeWorkspaceId && cloudReadyRef.current && navigator.onLine) {
        setCloudSyncState('syncing');
        await commitSalesReturnTransaction(activeWorkspaceId, salesReturn, knownPathsRef.current);
        skipNextDeltaSyncRef.current = true;
        setLastSyncedAt(new Date().toISOString());
        setCloudSyncState('synced');
      }

      setState(next);
      setReturnInvoice(null);
      const isDamaged = salesReturn.condition === 'damaged';
      showToast(
        isDamaged
          ? `Saved ${salesReturn.returnNo} (${formatCurrency(salesReturn.total)}) — Damaged (credited customer, stock unchanged)`
          : `Saved ${salesReturn.returnNo} (${formatCurrency(salesReturn.total)}) and restocked items`,
      );
    } catch (err) {
      if (cloudUser && activeWorkspaceId) {
        appendSyncError(err, 'salesReturn');
        setCloudSyncState('error');
      }
      showToast(err instanceof Error ? err.message : 'Could not save sales return.', 'error');
    }
  };

  const handleDeleteSalesReturn = (salesReturn: SalesReturn) => {
    if (!perms.canDeleteRecords) {
      showToast('Only Admin can delete records.', 'error');
      return;
    }
    setPendingConfirm({
      title: `Delete ${salesReturn.returnNo}?`,
      message:
        salesReturn.condition === 'damaged'
          ? `Removing this damaged return credit note (${formatCurrency(salesReturn.total)}) for ${salesReturn.customerName} will reverse the customer credit.`
          : `Removing this credit note (${formatCurrency(salesReturn.total)}) for ${salesReturn.customerName} will reverse its stock restock.`,
      confirmLabel: 'Delete Return',
      destructive: true,
      action: () => {
        setState((prev) => deleteSalesReturn(prev, salesReturn.id));
        setPendingConfirm(null);
        showToast(`Removed ${salesReturn.returnNo}`);
      },
    });
  };

  // Purchase actions (atomic Firestore transaction when online + cloud-connected)
  const handleCreatePurchase = async (input: CreatePurchaseInput) => {
    try {
      const { state: next, purchase } = createPurchase(stateRef.current, {
        ...input,
        canUpdateCostPrice: perms.canViewCostPrice,
        actor: currentActor,
      });

      if (cloudUser && activeWorkspaceId && cloudReadyRef.current && navigator.onLine) {
        setCloudSyncState('syncing');
        await commitPurchaseTransaction(
          activeWorkspaceId,
          purchase,
          knownPathsRef.current,
          perms.canViewCostPrice,
        );
        skipNextDeltaSyncRef.current = true;
        setLastSyncedAt(new Date().toISOString());
        setCloudSyncState('synced');
      }

      setState(next);
      setShowPurchaseForm(false);
      setPrefillPurchaseProducts([]);
      setPurchaseInitialSupplierId(null);
      showToast(`Recorded ${purchase.billNo} and added stock`);
    } catch (err) {
      if (cloudUser && activeWorkspaceId) {
        appendSyncError(err, 'purchase');
        setCloudSyncState('error');
      }
      showToast(err instanceof Error ? err.message : 'Could not record purchase.', 'error');
    }
  };

  const handleDeletePurchase = (purchase: Purchase) => {
    if (!perms.canDeleteRecords) {
      showToast('Only Admin can delete records.', 'error');
      return;
    }
    setPendingConfirm({
      title: `Delete ${purchase.billNo}?`,
      message: `Deleting this purchase bill from ${purchase.supplierName} will subtract its quantities from current stock.`,
      confirmLabel: 'Delete Purchase',
      destructive: true,
      action: () => {
        setState((prev) => deletePurchase(prev, purchase.id));
        setPendingConfirm(null);
        showToast(`Deleted ${purchase.billNo} and adjusted stock`);
      },
    });
  };

  // Accounts actions
  const handleSaveParty = (input: PartyInput) => {
    const { state: next, party } = saveParty(state, { ...input, actor: currentActor });
    setState(next);
    setPartyModalOpen(false);
    setEditingParty(null);
    showToast(input.id ? `Updated ${party.name}` : `Added ${party.name}`);

    // Non-blocking optional GPS + city check-in when market staff adds a new client
    if (!input.id && userProfile?.role === 'market' && currentActor && activeWorkspaceId) {
      void captureOptionalGpsPosition(4000).then((gps) => {
        const visit = buildFieldVisitPayload({
          actor: currentActor,
          partyId: party.id,
          partyName: party.name,
          city: party.city || 'Field Visit',
          areaNote: party.address || 'New client added',
          gps,
        });
        return createFieldVisitDoc(activeWorkspaceId, visit);
      }).catch(() => undefined);
    }
  };

  const handleDeleteParty = (party: Party, onDeleted?: () => void) => {
    if (!perms.canDeleteRecords) {
      showToast('Only Admin can delete records.', 'error');
      return;
    }
    setPendingConfirm({
      title: `Delete ${party.name}?`,
      message: `Remove "${party.name}" from your accounts directory? Existing invoices and purchase bills will keep their saved party names.`,
      confirmLabel: 'Delete Account',
      destructive: true,
      action: () => {
        setState((prev) => deleteParty(prev, party.id));
        setPendingConfirm(null);
        onDeleted?.();
        showToast(`Removed ${party.name}`);
      },
    });
  };

  const handleRecordPayment = (input: PaymentInput) => {
    try {
      const { state: next, payment } = recordPayment(state, { ...input, actor: currentActor });
      setState(next);
      setPaymentModalOpen(false);
      showToast(
        `Saved ${payment.voucherNo} (${formatCurrency(payment.amount)}) for ${payment.partyName}`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save payment.', 'error');
    }
  };

  const handleDeletePayment = (payment: Payment) => {
    if (!perms.canDeleteRecords) {
      showToast('Only Admin can delete records.', 'error');
      return;
    }
    setPendingConfirm({
      title: `Delete ${payment.voucherNo}?`,
      message: `Remove ${formatCurrency(payment.amount)} (${payment.mode}) from ${payment.partyName}'s ledger?`,
      confirmLabel: 'Delete Entry',
      destructive: true,
      action: () => {
        setState((prev) => deletePayment(prev, payment.id));
        setPendingConfirm(null);
        showToast(`Removed ${payment.voucherNo}`);
      },
    });
  };

  // Shop Expense actions
  const handleRecordExpense = (input: ExpenseInput) => {
    try {
      const { state: next, expense } = recordExpense(state, { ...input, actor: currentActor });
      setState(next);
      setExpenseModalOpen(false);
      showToast(`Logged ${expense.voucherNo} (${formatCurrency(expense.amount)})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not log expense.', 'error');
    }
  };

  const handleDeleteExpense = (expense: Expense) => {
    if (!perms.canDeleteRecords) {
      showToast('Only Admin can delete records.', 'error');
      return;
    }
    setPendingConfirm({
      title: `Delete ${expense.voucherNo}?`,
      message: `Remove ${expense.category} expense of ${formatCurrency(expense.amount)} from the Cash Book?`,
      confirmLabel: 'Delete Expense',
      destructive: true,
      action: () => {
        setState((prev) => deleteExpense(prev, expense.id));
        setPendingConfirm(null);
        showToast(`Removed ${expense.voucherNo}`);
      },
    });
  };

  // Post-Dated Cheque (PDC) actions
  const handleRecordCheque = (input: ChequeInput) => {
    try {
      const { state: next, cheque } = recordCheque(state, { ...input, actor: currentActor });
      setState(next);
      setChequeModalOpen(false);
      setChequeDefaultPartyId(undefined);
      showToast(
        `Saved Pending PDC #${cheque.chequeNo} (${formatCurrency(cheque.amount)}) for ${cheque.partyName}`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save cheque.', 'error');
    }
  };

  const handleMarkChequeCleared = (cheque: Cheque) => {
    try {
      const { state: next, payment, alreadyCleared } = markChequeCleared(
        state,
        cheque.id,
        undefined,
        currentActor,
      );
      if (alreadyCleared) {
        showToast(`Cheque #${cheque.chequeNo} is already marked cleared.`);
        return;
      }
      setState(next);
      showToast(
        `Cheque #${cheque.chequeNo} cleared · Posted ${payment?.voucherNo ?? 'Cheque'} to ledger & Cash/Bank Book`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not clear cheque.', 'error');
    }
  };

  const handleMarkChequeBounced = (cheque: Cheque, reason: string) => {
    try {
      const { state: next } = markChequeBounced(state, cheque.id, reason);
      setState(next);
      showToast(`Cheque #${cheque.chequeNo} marked Bounced`, 'error');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not mark cheque bounced.', 'error');
    }
  };

  const handleDeleteCheque = (cheque: Cheque) => {
    if (!perms.canDeleteRecords) {
      showToast('Only Admin can delete records.', 'error');
      return;
    }
    setPendingConfirm({
      title: `Delete Cheque #${cheque.chequeNo}?`,
      message: `Remove PDC #${cheque.chequeNo} (${formatCurrency(cheque.amount)}) for ${cheque.partyName}?`,
      confirmLabel: 'Delete Cheque',
      destructive: true,
      action: () => {
        setState((prev) => deleteCheque(prev, cheque.id));
        setPendingConfirm(null);
        showToast(`Removed Cheque #${cheque.chequeNo}`);
      },
    });
  };

  const handleApproveRecord = useCallback(
    (collection: ApprovalCollectionKey, id: string) => {
      if (!perms.canApproveRecords || !currentActor) {
        showToast('Only Admin can approve records.', 'error');
        return;
      }
      try {
        setState((prev) => setRecordApprovalStatus(prev, collection, id, 'approved', currentActor));
        showToast('Record approved by Admin');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not approve record.', 'error');
      }
    },
    [perms.canApproveRecords, currentActor, showToast],
  );

  const handleRejectRecord = useCallback(
    (collection: ApprovalCollectionKey, id: string, reason: string) => {
      if (!perms.canApproveRecords || !currentActor) {
        showToast('Only Admin can reject records.', 'error');
        return;
      }
      try {
        setState((prev) =>
          setRecordApprovalStatus(prev, collection, id, 'rejected', currentActor, reason),
        );
        showToast('Record marked rejected');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not reject record.', 'error');
      }
    },
    [perms.canApproveRecords, currentActor, showToast],
  );

  const handleAgentCreateInvoice = useCallback(
    async (input: CreateInvoiceInput): Promise<Invoice> => {
      if (!canUseAdminAgent || !currentActor) {
        throw new Error('Only active Admin can save agent-proposed invoices.');
      }
      const { state: next, invoice, payment, createdParty } = createInvoice(stateRef.current, {
        ...input,
        accessMode: 'owner',
        maxStaffDiscountPercent: stateRef.current.company.maxStaffDiscountPercent,
        actor: currentActor,
      });

      if (cloudUser && activeWorkspaceId && cloudReadyRef.current && navigator.onLine) {
        setCloudSyncState('syncing');
        await commitInvoiceTransaction(
          activeWorkspaceId,
          invoice,
          payment,
          knownPathsRef.current,
          createdParty,
        );
        skipNextDeltaSyncRef.current = true;
        setLastSyncedAt(new Date().toISOString());
        setCloudSyncState('synced');
      }

      stateRef.current = next;
      setState(next);
      showToast(`Saved Inv No. ${invoice.invoiceNo} and updated stock`);
      return invoice;
    },
    [canUseAdminAgent, currentActor, cloudUser, activeWorkspaceId, showToast],
  );

  const handleAgentApproveEntry = useCallback(
    async (collection: ApprovalCollectionKey, id: string): Promise<void> => {
      if (!canUseAdminAgent || !currentActor) {
        throw new Error('Only active Admin can approve entries.');
      }
      const next = setRecordApprovalStatus(
        stateRef.current,
        collection,
        id,
        'approved',
        currentActor,
      );
      stateRef.current = next;
      setState(next);
      showToast('Record approved by Admin');
    },
    [canUseAdminAgent, currentActor, showToast],
  );

  const handleAgentAdjustStock = useCallback(
    async (productId: string, newQty: number, reason: string): Promise<void> => {
      if (!canUseAdminAgent) {
        throw new Error('Only active Admin can adjust stock.');
      }
      const safeQty = Math.max(0, Math.round(newQty * 100) / 100);
      const todayIso = new Date().toISOString().slice(0, 10);
      const target = stateRef.current.products.find((p) => p.id === productId);
      if (!target) {
        throw new Error('Product not found for stock adjustment.');
      }
      const next: AppState = {
        ...stateRef.current,
        products: stateRef.current.products.map((p) =>
          p.id === productId ? { ...p, stockQty: safeQty, updatedAt: todayIso } : p,
        ),
      };
      stateRef.current = next;
      setState(next);
      showToast(`Stock adjusted for ${target.name} → ${safeQty} ${target.unit} (${reason})`);
    },
    [canUseAdminAgent, showToast],
  );

  const handleNavigateFromAgent = useCallback(
    (nav: Extract<AgentActionProposal, { kind: 'navigate_to_item' }>['data']) => {
      if (nav.invoiceId) {
        const inv = stateRef.current.invoices.find((i) => i.id === nav.invoiceId);
        if (inv) {
          handleOpenInvoice(inv);
          return;
        }
      }
      if (nav.targetView === 'inventory' && nav.lowStockOnly) {
        setInventoryLowOnly(true);
        setInventoryLowFilterKey((k) => k + 1);
        setActiveView('inventory');
        applyRoute('/inventory');
        return;
      }
      if (nav.targetView === 'accounts' && nav.accountsTab) {
        setAccountsInitialTab(nav.accountsTab);
        setAccountsTabKey((k) => k + 1);
        setActiveView('accounts');
        applyRoute('/ledger');
        return;
      }
      handleNavigate(nav.targetView);
    },
    [handleOpenInvoice, applyRoute, handleNavigate],
  );

  const handleExecuteAgentProposal = useCallback(
    async (proposal: AgentActionProposal): Promise<AgentProposalExecutionResult> => {
      if (!canUseAdminAgent || !currentActor || !activeWorkspaceId) {
        throw new Error('Only active Admin can execute AI proposals.');
      }

      switch (proposal.kind) {
        case 'sales_invoice': {
          const savedInvoice = await handleAgentCreateInvoice(proposal.data.invoiceInput);
          return {
            savedInvoice,
            summary: `Saved Invoice #${savedInvoice.invoiceNo} for ${savedInvoice.customerName} (${formatCurrency(savedInvoice.total)})`,
          };
        }
        case 'sales_return': {
          const { state: next, salesReturn } = createSalesReturn(stateRef.current, {
            ...proposal.data.returnInput,
            actor: currentActor,
          });
          if (cloudUser && cloudReadyRef.current && navigator.onLine) {
            setCloudSyncState('syncing');
            await commitSalesReturnTransaction(activeWorkspaceId, salesReturn, knownPathsRef.current);
            skipNextDeltaSyncRef.current = true;
            setLastSyncedAt(new Date().toISOString());
            setCloudSyncState('synced');
          }
          stateRef.current = next;
          setState(next);
          showToast(`Saved Return ${salesReturn.returnNo} (${formatCurrency(salesReturn.total)})`);
          return { summary: `Saved Return ${salesReturn.returnNo}` };
        }
        case 'purchase_stock_in': {
          const { state: next, purchase } = createPurchase(stateRef.current, {
            ...proposal.data.purchaseInput,
            canUpdateCostPrice: true,
            actor: currentActor,
          });
          if (cloudUser && cloudReadyRef.current && navigator.onLine) {
            setCloudSyncState('syncing');
            await commitPurchaseTransaction(activeWorkspaceId, purchase, knownPathsRef.current, true);
            skipNextDeltaSyncRef.current = true;
            setLastSyncedAt(new Date().toISOString());
            setCloudSyncState('synced');
          }
          stateRef.current = next;
          setState(next);
          showToast(`Recorded Purchase ${purchase.billNo} (${formatCurrency(purchase.total)})`);
          return { summary: `Recorded Purchase ${purchase.billNo}` };
        }
        case 'add_product':
        case 'update_product': {
          const { state: next, product } = saveProduct(stateRef.current, {
            ...proposal.data.productInput,
            actor: currentActor,
          });
          stateRef.current = next;
          setState(next);
          showToast(
            proposal.kind === 'add_product'
              ? `Added product ${product.name}`
              : `Updated product ${product.name}`,
          );
          return { summary: `Saved product ${product.name}` };
        }
        case 'bulk_price_update': {
          const { state: next, updatedCount } = applyBulkPriceUpdate(
            stateRef.current,
            proposal.data.category,
            proposal.data.mode,
            proposal.data.amount,
            proposal.data.rounding,
            proposal.data.brand,
          );
          stateRef.current = next;
          setState(next);
          showToast(`Updated prices for ${updatedCount} products`);
          return { summary: `Updated prices for ${updatedCount} products` };
        }
        case 'toggle_track_quantity': {
          const { state: next, updatedCount } = bulkSetTrackQuantity(
            stateRef.current,
            proposal.data.productIds,
            proposal.data.targetTrackQuantity,
          );
          stateRef.current = next;
          setState(next);
          showToast(
            `Track Qty turned ${proposal.data.targetTrackQuantity ? 'ON' : 'OFF'} for ${updatedCount} products`,
          );
          return { summary: `Track Qty updated for ${updatedCount} products` };
        }
        case 'adjust_stock': {
          await handleAgentAdjustStock(
            proposal.data.productId,
            proposal.data.newQty,
            proposal.data.reason,
          );
          return {
            summary: `Adjusted ${proposal.data.productName}: ${proposal.data.currentQty} → ${proposal.data.newQty} ${proposal.data.unit}`,
          };
        }
        case 'add_party': {
          const { state: next, party } = saveParty(stateRef.current, {
            ...proposal.data.partyInput,
            actor: currentActor,
          });
          stateRef.current = next;
          setState(next);
          showToast(`Added ${party.type}: ${party.name}`);
          return { summary: `Added ${party.type} ${party.name}` };
        }
        case 'record_payment_or_receipt': {
          const { state: next, payment } = recordPayment(stateRef.current, {
            ...proposal.data.paymentInput,
            actor: currentActor,
          });
          stateRef.current = next;
          setState(next);
          showToast(`Saved ${payment.voucherNo} (${formatCurrency(payment.amount)})`);
          return {
            savedPayment: payment,
            summary: `Saved ${payment.voucherNo} for ${payment.partyName}`,
          };
        }
        case 'add_shop_expense': {
          const { state: next, expense } = recordExpense(stateRef.current, {
            ...proposal.data.expenseInput,
            actor: currentActor,
          });
          stateRef.current = next;
          setState(next);
          showToast(`Logged Expense ${expense.voucherNo} (${formatCurrency(expense.amount)})`);
          return { summary: `Logged ${expense.voucherNo}` };
        }
        case 'manage_pdc_cheque': {
          if (proposal.data.action === 'add' && proposal.data.chequeInput) {
            const { state: next, cheque } = recordCheque(stateRef.current, {
              ...proposal.data.chequeInput,
              actor: currentActor,
            });
            stateRef.current = next;
            setState(next);
            showToast(`Added PDC #${cheque.chequeNo}`);
            return { summary: `Added PDC #${cheque.chequeNo}` };
          }
          if (proposal.data.action === 'clear' && proposal.data.chequeId) {
            const { state: next, cheque, payment } = markChequeCleared(
              stateRef.current,
              proposal.data.chequeId,
              undefined,
              currentActor,
            );
            stateRef.current = next;
            setState(next);
            showToast(`Cleared Cheque #${cheque.chequeNo}`);
            return { savedPayment: payment ?? undefined, summary: `Cleared Cheque #${cheque.chequeNo}` };
          }
          if (proposal.data.action === 'bounce' && proposal.data.chequeId) {
            const { state: next, cheque } = markChequeBounced(
              stateRef.current,
              proposal.data.chequeId,
              proposal.data.bounceReason || '',
            );
            stateRef.current = next;
            setState(next);
            showToast(`Marked Cheque #${cheque.chequeNo} Bounced`, 'error');
            return { summary: `Bounced Cheque #${cheque.chequeNo}` };
          }
          throw new Error('Invalid PDC cheque proposal payload.');
        }
        case 'send_team_chat_message': {
          const msgPayload = buildStaffMessagePayload({
            threadStaffUid: proposal.data.threadStaffUid,
            threadStaffName: proposal.data.threadStaffName,
            sender: currentActor,
            text: proposal.data.text,
            linkedInvoiceId: proposal.data.linkedInvoiceId,
          });
          await sendStaffMessageDoc(activeWorkspaceId, msgPayload);
          showToast(`Sent message to ${proposal.data.threadStaffName}`);
          return { summary: `Message sent to ${proposal.data.threadStaffName}` };
        }
        case 'approve_staff_entry': {
          await handleAgentApproveEntry(proposal.data.collection, proposal.data.recordId);
          return {
            summary: `Approved ${proposal.data.typeLabel} ${proposal.data.refNo}`,
          };
        }
        case 'navigate_to_item': {
          handleNavigateFromAgent(proposal.data);
          return { summary: `Opened ${proposal.data.label}` };
        }
      }
    },
    [
      canUseAdminAgent,
      currentActor,
      activeWorkspaceId,
      cloudUser,
      handleAgentCreateInvoice,
      handleAgentAdjustStock,
      handleAgentApproveEntry,
      handleNavigateFromAgent,
      showToast,
    ],
  );

  const handleOpenAiAssistantSafe = useCallback(() => {
    if (canUseAdminAgent) {
      setAiAssistantOpen(true);
    }
  }, [canUseAdminAgent]);

  // Verified Full Backup Restore & Admin Wipe Demo Data
  const handleRestoreValidatedBackup = async (
    validated: Extract<ValidatedBackupResult, { ok: true }>,
  ): Promise<void> => {
    const cloudOnline = Boolean(cloudUser && activeWorkspaceId && navigator.onLine);
    if (validated.kind === 'firestore') {
      if (cloudOnline && activeWorkspaceId) {
        setCloudSyncState('syncing');
        await restoreFirestoreEnvelopeToCloud(
          activeWorkspaceId,
          validated.envelope,
          knownPathsRef.current,
        );
        setLastSyncedAt(new Date().toISOString());
        setCloudSyncState('synced');
      }
      if (validated.envelope.legacyAppState) {
        if (cloudOnline) skipNextDeltaSyncRef.current = true;
        setState(validated.envelope.legacyAppState);
      }
    } else {
      if (cloudOnline && activeWorkspaceId) {
        setCloudSyncState('syncing');
        await restoreLegacyStateToCloud(
          activeWorkspaceId,
          validated.appState,
          knownPathsRef.current,
        );
        skipNextDeltaSyncRef.current = true;
        setLastSyncedAt(new Date().toISOString());
        setCloudSyncState('synced');
      }
      setState(validated.appState);
    }

    setSettingsOpen(false);
    setActiveView('dashboard');
    applyRoute('/dashboard');
    setSalesMode('list');
    setSelectedInvoiceId(null);
    showToast(`Restored ${validated.totalDocs} records from verified backup`);
  };

  const handleWipeDemoData = async (): Promise<void> => {
    if (!perms.canWipeDemoData) {
      throw new Error('Only Admin can wipe operational data.');
    }
    const cloudOnline = Boolean(cloudUser && activeWorkspaceId && navigator.onLine);
    if (cloudOnline && activeWorkspaceId) {
      setCloudSyncState('syncing');
      await wipeWorkspaceOperationalData(activeWorkspaceId, knownPathsRef.current);
      skipNextDeltaSyncRef.current = true;
      setLastSyncedAt(new Date().toISOString());
      setCloudSyncState('synced');
    }

    const wipedState: AppState = {
      ...stateRef.current,
      products: [],
      parties: [],
      invoices: [],
      salesReturns: [],
      purchases: [],
      payments: [],
      expenses: [],
      cheques: [],
    };
    if (activeWorkspaceId && cloudUser) {
      localStorageRepository.saveForUser(activeWorkspaceId, cloudUser.uid, wipedState);
    }
    setState(wipedState);
    setSettingsOpen(false);
    setActiveView('dashboard');
    applyRoute('/dashboard');
    setSalesMode('list');
    setSelectedInvoiceId(null);
    showToast(
      'All operational & demo records wiped cleanly. Company settings & Admin account preserved.',
    );
  };

  // Loading gate: NEVER show AppShell or Owner Mode while checking session
  if (authLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-slate-200 bg-white px-8 py-10 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <BrandLogo logoDataUrl={state.company.logoDataUrl} size="lg" />
          <div className="text-center">
            <p className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              {state.company.name}
            </p>
            <div className="mt-1.5 flex items-center justify-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
              <span>Checking secure session...</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Strict Authentication Gate: unauthenticated users only see LandingPage
  if (!isAuthenticated || !userProfile) {
    return (
      <>
        <LandingPage
          companyName={state.company.name}
          tagline={state.company.tagline}
          address={state.company.address}
          phones={state.company.phones}
          logoDataUrl={state.company.logoDataUrl}
          theme={theme}
          isOnline={isOnline}
          authBusy={authBusy}
          authError={authError}
          authInfo={authInfo}
          onToggleTheme={handleToggleTheme}
          onClearAuthMessages={() => {
            setAuthError('');
            setAuthInfo('');
          }}
          onSignInEmail={handleLandingEmailSignIn}
          onSignInGoogle={handleLandingGoogleSignIn}
          onSendPasswordReset={handleLandingPasswordReset}
        />
        <PWAUpdateBanner />
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    );
  }

  return (
    <>
      <AppShell
        activeView={activeView}
        company={scopedState.company}
        lowStockCount={lowStockCount}
        pendingApprovalCount={pendingApprovalCount}
        unreadChatCount={unreadChatCount}
        pendingBillPhotoCount={pendingBillPhotoCount}
        pendingOrderSlipCount={pendingOrderSlipCount}
        openCeoDirectiveCount={openCeoDirectiveCount}
        theme={theme}
        isOnline={isOnline}
        hasPendingOfflineWrites={hasPendingOfflineWrites}
        pendingWriteCount={pendingWriteCount}
        lastSyncedAt={lastSyncedAt}
        firestorePersistenceMode={firestorePersistenceMode}
        syncErrors={syncErrors}
        pwa={pwa}
        cloudUserEmail={cloudUser?.email ?? null}
        userRole={userProfile.role}
        cloudSyncState={cloudSyncState}
        accessMode={effectiveAccessMode}
        showTopNewInvoice={
          perms.canCreateInvoice &&
          activeView !== 'dashboard' &&
          !(activeView === 'sales' && (salesMode === 'new' || salesMode === 'edit'))
        }
        onManualSyncNow={handleManualSyncNow}
        onClearSyncErrors={() => setSyncErrors([])}
        onResetOfflineCache={handleResetOfflineCache}
        onNavigate={handleNavigate}
        onQuickNewInvoice={handleQuickNewInvoice}
        onQuickNewPurchase={() => handleQuickNewPurchase()}
        onOpenSettings={handleOpenSettings}
        onOpenQuickStartGuide={() => setQuickStartOpen(true)}
        onOpenAiAssistant={handleOpenAiAssistantSafe}
        onToggleTheme={handleToggleTheme}
        onOpenAccountModal={() => setAuthModalOpen(true)}
        onSignOutCloud={handleSignOutCloud}
      >
        {activeView === 'dashboard' && (
          userProfile.role === 'ceo' ? (
            <CeoDashboardView
              state={scopedState}
              workspaceUsers={workspaceUsers}
              fieldVisits={fieldVisits}
              staffMessages={staffMessages}
              billPhotos={billPhotoSubmissions}
              ceoDirectives={ceoDirectives}
              usersLoading={workspaceUsersLoading}
              onRefreshUsers={() => {
                if (!activeWorkspaceId) return;
                setWorkspaceUsersLoading(true);
                void listWorkspaceUsers(activeWorkspaceId)
                  .then((users) => setWorkspaceUsers(users))
                  .catch(() => showToast('Could not refresh team list.', 'error'))
                  .finally(() => setWorkspaceUsersLoading(false));
              }}
              onCreateDirective={
                activeWorkspaceId && currentActor && userProfile.role === 'ceo'
                  ? async (input) => {
                      const directive = buildCeoDirectivePayload({
                        actor: currentActor,
                        ...input,
                      });
                      await createCeoDirectiveDoc(activeWorkspaceId, directive);
                    }
                  : undefined
              }
              onOpenInvoice={handleOpenInvoice}
              onNavigate={handleNavigate}
              onToast={showToast}
            />
          ) : (
            <DashboardView
              state={scopedState}
              accessMode={effectiveAccessMode}
              userRole={userProfile.role}
              ceoDirectives={ceoDirectives}
              pendingOrderSlipCount={pendingOrderSlipCount}
              onNavigateOrderSlips={() => handleNavigate('orderSlips')}
              onResolveCeoDirective={
                activeWorkspaceId && currentActor && userProfile.role === 'admin'
                  ? async (directive, adminReply) => {
                      const nextDir = buildCeoDirectiveResolveNext(
                        directive,
                        currentActor,
                        adminReply,
                      );
                      await resolveCeoDirectiveDoc(activeWorkspaceId, directive, nextDir, true);
                    }
                  : undefined
              }
              onToast={showToast}
              onApproveRecord={handleApproveRecord}
              onRejectRecord={handleRejectRecord}
              onNewInvoice={handleQuickNewInvoice}
              onAddPurchase={handleQuickNewPurchase}
              onAddProduct={() => {
                if (!perms.canCreateProduct) {
                  showToast('Your role cannot add products.', 'error');
                  return;
                }
                setEditingProduct(null);
                setProductModalOpen(true);
              }}
              onOpenInvoice={handleOpenInvoice}
              onNavigateInventory={(filterLow) => {
                setInventoryLowOnly(Boolean(filterLow));
                setInventoryLowFilterKey((k) => k + 1);
                setActiveView('inventory');
                applyRoute('/inventory');
              }}
              onNavigateSales={() => handleNavigate('sales')}
              onNavigateAccounts={(tab = 'directory') => {
                setAccountsInitialTab(tab);
                setAccountsTabKey((k) => k + 1);
                setActiveView('accounts');
                applyRoute('/ledger');
              }}
            />
          )
        )}

        {activeView === 'inventory' && (
          <InventoryView
            key={inventoryLowFilterKey}
            products={scopedState.products}
            suppliers={scopedSuppliers}
            accessMode={effectiveAccessMode}
            userRole={userProfile.role}
            initialLowStockOnly={inventoryLowOnly}
            onAddProduct={() => {
              if (!perms.canCreateProduct) {
                showToast('Market staff cannot add products.', 'error');
                return;
              }
              setEditingProduct(null);
              setProductModalOpen(true);
            }}
            onImportProducts={() => {
              if (!perms.canBulkUpdatePrices) return;
              setImportModalOpen(true);
            }}
            onOpenBulkPrice={(cat, br) => {
              if (!perms.canBulkUpdatePrices) return;
              setBulkPriceCategory(cat);
              setBulkPriceBrand(br);
              setBulkPriceOpen(true);
            }}
            onEditProduct={(product) => {
              setEditingProduct(product);
              setProductModalOpen(true);
            }}
            onDeleteProduct={(product) => {
              if (perms.canDeleteRecords) handleDeleteProduct(product);
            }}
            onDeleteSelectedProducts={(selected) => {
              if (perms.canDeleteRecords) handleDeleteSelectedProducts(selected);
            }}
            onBulkSetTrackQuantity={handleBulkSetTrackQuantity}
            onCreateInvoiceFromSelected={handleCreateInvoiceFromSelected}
            onQuickUpdateProductRate={handleQuickUpdateProductRate}
            onRestockProduct={handleQuickNewPurchase}
            onRestockAllLowStock={(lowItems) => handleQuickNewPurchase(lowItems)}
          />
        )}

        {activeView === 'sales' && (
          <SalesView
            mode={salesMode}
            selectedInvoiceId={selectedInvoiceId}
            initialCustomerId={invoiceInitialCustomerId}
            initialProducts={prefillInvoiceProducts}
            activeBillPhoto={activeBillPhoto}
            onClearActiveBillPhoto={() => setActiveBillPhoto(null)}
            accessMode={effectiveAccessMode}
            userRole={userProfile.role}
            company={scopedState.company}
            invoices={scopedState.invoices}
            salesReturns={scopedState.salesReturns}
            customers={scopedCustomers}
            products={scopedState.products}
            onChangeMode={(mode, invoiceId = null) => {
              if (mode === 'edit' && !perms.canEditSavedInvoice) return;
              if (mode !== 'new') {
                setInvoiceInitialCustomerId(null);
                setPrefillInvoiceProducts([]);
              }
              setSalesMode(mode);
              setSelectedInvoiceId(invoiceId);
            }}
            onCreateInvoice={(input) => {
              setInvoiceInitialCustomerId(null);
              setPrefillInvoiceProducts([]);
              void handleCreateInvoice(input);
            }}
            onUpdateInvoice={(invoiceId, input) => {
              if (perms.canEditSavedInvoice) handleUpdateInvoice(invoiceId, input);
            }}
            onUpdateCompanySignatures={(patch) => {
              if (!perms.canOpenSettings) return;
              setState((prev) =>
                updateCompanyProfile(prev, {
                  ...prev.company,
                  ...patch,
                }),
              );
            }}
            onDeleteInvoice={(inv) => {
              if (perms.canDeleteRecords) handleDeleteInvoice(inv);
            }}
            onOpenReturnModal={(inv) => setReturnInvoice(inv)}
            onDeleteSalesReturn={(sr) => {
              if (perms.canDeleteRecords) handleDeleteSalesReturn(sr);
            }}
            onEditCompany={handleOpenSettings}
            onScanBillPhoto={() => setBillScanMode('sale')}
            onOpenSendQueue={(selected) => setSendQueueInvoices(selected)}
            onToast={showToast}
          />
        )}

        {activeView === 'purchases' && (
          <PurchasesView
            showForm={showPurchaseForm}
            formSessionKey={purchaseFormSessionKey}
            initialSupplierId={purchaseInitialSupplierId}
            accessMode={effectiveAccessMode}
            userRole={userProfile.role}
            prefillProducts={prefillPurchaseProducts}
            purchases={scopedState.purchases}
            suppliers={scopedSuppliers}
            products={scopedState.products}
            onToggleForm={(open) => {
              if (open) {
                setPurchaseInitialSupplierId(null);
                setPrefillPurchaseProducts([]);
                setPurchaseFormSessionKey((k) => k + 1);
              } else {
                setPrefillPurchaseProducts([]);
                setPurchaseInitialSupplierId(null);
              }
              setShowPurchaseForm(open);
            }}
            onScanBillPhoto={() => setBillScanMode('purchase')}
            onCreatePurchase={(input) => {
              void handleCreatePurchase(input);
            }}
            onDeletePurchase={(pur) => {
              if (perms.canDeleteRecords) handleDeletePurchase(pur);
            }}
          />
        )}

        {activeView === 'accounts' && (
          <AccountsView
            key={accountsTabKey}
            company={scopedState.company}
            parties={scopedState.parties}
            invoices={scopedState.invoices}
            salesReturns={scopedState.salesReturns}
            purchases={scopedState.purchases}
            payments={scopedState.payments}
            cheques={scopedState.cheques ?? []}
            accessMode={effectiveAccessMode}
            initialTab={accountsInitialTab}
            onAddParty={(defaultType) => {
              setEditingParty(null);
              setPartyDefaultType(defaultType);
              setPartyModalOpen(true);
            }}
            onEditParty={(party) => {
              setEditingParty(party);
              setPartyModalOpen(true);
            }}
            onDeleteParty={(party, cb) => {
              if (perms.canDeleteRecords) handleDeleteParty(party, cb);
            }}
            onOpenPaymentModal={(partyId) => {
              setPaymentInitialPartyId(partyId ?? null);
              setPaymentModalOpen(true);
            }}
            onDeletePayment={(pay) => {
              if (perms.canDeleteRecords) handleDeletePayment(pay);
            }}
            onOpenInvoice={handleOpenInvoice}
            onNewInvoiceForCustomer={handleNewInvoiceForCustomer}
            onNewPurchaseForSupplier={(supplierId) => handleQuickNewPurchase(undefined, supplierId)}
            onAddCheque={(partyId) => {
              setChequeDefaultPartyId(partyId);
              setChequeModalOpen(true);
            }}
            onMarkChequeCleared={handleMarkChequeCleared}
            onMarkChequeBounced={handleMarkChequeBounced}
            onDeleteCheque={handleDeleteCheque}
            onRemindOverdue={(row) => setReminderTarget({ kind: 'overdue', row })}
            onNotifyBouncedCheque={(cheque, party) =>
              setReminderTarget({ kind: 'bounced_cheque', cheque, party })
            }
            onToast={showToast}
          />
        )}

        {activeView === 'reports' && (
          <ReportsView
            state={scopedState}
            accessMode={effectiveAccessMode}
            onAddExpense={(defaultDate) => {
              setExpenseDefaultDate(defaultDate);
              setExpenseModalOpen(true);
            }}
            onDeleteExpense={(exp) => {
              if (perms.canDeleteRecords) handleDeleteExpense(exp);
            }}
            onUpdateOpeningCash={(amount) => {
              if (!perms.canEditOpeningCash) return;
              setState((prev) =>
                updateCompanyProfile(prev, {
                  ...prev.company,
                  openingCashBalance: amount,
                }),
              );
              showToast('Updated base opening cash balance');
            }}
            onOpenPaymentModal={() => {
              setPaymentInitialPartyId(null);
              setPaymentModalOpen(true);
            }}
          />
        )}

        {activeView === 'tracking' && (
          <Suspense
            fallback={
              <div className="p-8 text-center text-sm text-slate-500">
                Loading Field Tracking…
              </div>
            }
          >
            <LazyFieldTrackingView
              visits={fieldVisits}
              customers={scopedCustomers}
              workspaceUsers={workspaceUsers}
              currentActor={currentActor}
              userRole={userProfile.role}
              readOnly={userProfile.role === 'ceo'}
              onCreateVisit={
                activeWorkspaceId && userProfile.role !== 'ceo'
                  ? async (visit) => {
                      await createFieldVisitDoc(activeWorkspaceId, visit);
                    }
                  : undefined
              }
              onToast={showToast}
            />
          </Suspense>
        )}

        {activeView === 'chat' && (
          <Suspense
            fallback={
              <div className="p-8 text-center text-sm text-slate-500">
                Loading Team Chat…
              </div>
            }
          >
            <LazyStaffChatPanel
              messages={staffMessages}
              workspaceUsers={workspaceUsers}
              invoices={scopedState.invoices}
              currentActor={currentActor}
              userRole={userProfile.role}
              readOnly={userProfile.role === 'ceo'}
              onSendMessage={
                activeWorkspaceId && userProfile.role !== 'ceo'
                  ? async (msg) => {
                      await sendStaffMessageDoc(activeWorkspaceId, msg);
                    }
                  : undefined
              }
              onUploadBillPhoto={
                activeWorkspaceId && currentActor && userProfile.role !== 'ceo'
                  ? async (file, meta) => {
                      const { compressBillPhotoForFirestore } = await import(
                        './utils/billPhotoCompress'
                      );
                      const compressed = await compressBillPhotoForFirestore(file);
                      const sub = buildBillPhotoSubmissionPayload({
                        actor: currentActor,
                        imageDataUrl: compressed.imageDataUrl,
                        note: meta.note,
                      });
                      await createBillPhotoSubmissionDoc(activeWorkspaceId, sub);
                      showToast('Bill photo shared to Office queue');
                      return sub;
                    }
                  : undefined
              }
              onMarkThreadRead={
                activeWorkspaceId && userProfile.role !== 'ceo'
                  ? async (ids, reader) => {
                      await markStaffMessagesRead(activeWorkspaceId, ids, reader);
                    }
                  : undefined
              }
              onToast={showToast}
            />
          </Suspense>
        )}

        {activeView === 'billPhotos' && (
          <Suspense
            fallback={
              <div className="p-8 text-center text-sm text-slate-500">
                Loading Shared Bill Photos…
              </div>
            }
          >
            <LazyBillPhotosQueueView
              submissions={billPhotoSubmissions}
              currentActor={currentActor}
              userRole={userProfile.role}
              readOnly={userProfile.role === 'ceo'}
              onUploadPhoto={
                activeWorkspaceId && currentActor && userProfile.role !== 'ceo'
                  ? async (file, meta) => {
                      const { compressBillPhotoForFirestore } = await import(
                        './utils/billPhotoCompress'
                      );
                      const compressed = await compressBillPhotoForFirestore(file);
                      const sub = buildBillPhotoSubmissionPayload({
                        actor: currentActor,
                        imageDataUrl: compressed.imageDataUrl,
                        customerHint: meta.customerHint,
                        cityHint: meta.cityHint,
                        note: meta.note,
                      });
                      await createBillPhotoSubmissionDoc(activeWorkspaceId, sub);
                      showToast('Bill photo submitted to Office queue');
                    }
                  : undefined
              }
              onCreateInvoiceFromPhoto={
                perms.canCreateInvoice
                  ? (sub) => {
                      setActiveBillPhoto(sub);
                      setInvoiceInitialCustomerId(null);
                      setPrefillInvoiceProducts([]);
                      setActiveView('sales');
                      applyRoute('/sales');
                      setSalesMode('new');
                      setSelectedInvoiceId(null);
                    }
                  : undefined
              }
              onUpdateStatus={
                activeWorkspaceId && currentActor && userProfile.role === 'admin'
                  ? async (sub, status) => {
                      const nextSub = buildBillPhotoStatusNext(sub, currentActor, status);
                      await updateBillPhotoSubmissionStatusDoc(
                        activeWorkspaceId,
                        sub,
                        nextSub,
                        true,
                      );
                    }
                  : undefined
              }
              onToast={showToast}
            />
          </Suspense>
        )}
        {activeView === 'orderSlips' &&
          userProfile.role !== 'shop' &&
          userProfile.role !== 'staff' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-sm text-slate-500">
                  Loading Order Slips…
                </div>
              }
            >
              <LazyOrderSlipsView
                slips={orderSlips}
                customers={scopedCustomers}
                products={scopedState.products}
                invoices={scopedState.invoices}
                company={scopedState.company}
                currentActor={currentActor}
                userRole={userProfile.role}
                isOnline={isOnline}
                getIdToken={
                  userProfile.role === 'admin' && cloudUser
                    ? () => cloudUser.getIdToken()
                    : undefined
                }
                onSubmitSlip={
                  activeWorkspaceId && currentActor && userProfile.role !== 'ceo'
                    ? async ({ file, partyId, partyName, note }) => {
                        const { compressOrderSlipForFirestore } = await import(
                          './utils/billPhotoCompress'
                        );
                        const compressed = await compressOrderSlipForFirestore(file);
                        const slip = buildOrderSlipPayload({
                          actor: currentActor,
                          imageDataUrl: compressed.imageDataUrl,
                          partyId,
                          partyName,
                          note,
                        });
                        return createOrderSlipDoc(activeWorkspaceId, slip);
                      }
                    : undefined
                }
                onGenerateInvoiceFromSlip={
                  activeWorkspaceId && currentActor && userProfile.role === 'admin'
                    ? async (slip, invoiceInput) => {
                        const invoice = await handleAgentCreateInvoice(invoiceInput);
                        const nextSlip = buildOrderSlipProcessedNext(
                          slip,
                          currentActor,
                          invoice.id,
                          invoice.invoiceNo,
                        );
                        await updateOrderSlipProcessedDoc(
                          activeWorkspaceId,
                          slip,
                          nextSlip,
                          true,
                        );
                        return invoice;
                      }
                    : undefined
                }
                onOpenInvoice={handleOpenInvoice}
                onToast={showToast}
              />
            </Suspense>
          )}
      </AppShell>

      <ProductModal
        open={productModalOpen}
        isOnline={isOnline}
        editingProduct={editingProduct}
        suppliers={scopedSuppliers}
        showCostPrice={perms.canViewCostPrice}
        onClose={() => {
          setProductModalOpen(false);
          setEditingProduct(null);
        }}
        onSave={handleSaveProduct}
      />

      <ProductImportModal
        open={importModalOpen && perms.canBulkUpdatePrices}
        existingProducts={scopedState.products}
        suppliers={scopedSuppliers}
        onClose={() => setImportModalOpen(false)}
        onConfirmImport={handleImportProducts}
      />

      <BulkPriceModal
        open={bulkPriceOpen}
        products={scopedState.products}
        initialCategory={bulkPriceCategory}
        initialBrand={bulkPriceBrand}
        onClose={() => setBulkPriceOpen(false)}
        onApply={handleApplyBulkPrice}
      />

      <SalesReturnModal
        open={Boolean(returnInvoice)}
        invoice={returnInvoice}
        onClose={() => setReturnInvoice(null)}
        onSave={(input) => {
          void handleCreateSalesReturn(input);
        }}
      />

      <ExpenseModal
        open={expenseModalOpen}
        defaultDate={expenseDefaultDate}
        onClose={() => setExpenseModalOpen(false)}
        onSave={handleRecordExpense}
      />

      <PaymentModal
        open={paymentModalOpen}
        parties={scopedState.parties}
        balancesById={scopedBalancesById}
        initialPartyId={paymentInitialPartyId}
        onClose={() => setPaymentModalOpen(false)}
        onSave={handleRecordPayment}
      />

      <PartyModal
        open={partyModalOpen}
        editingParty={editingParty}
        defaultType={partyDefaultType}
        onClose={() => {
          setPartyModalOpen(false);
          setEditingParty(null);
        }}
        onSave={handleSaveParty}
      />

      <SettingsModal
        open={settingsOpen && perms.canOpenSettings}
        company={state.company}
        appState={state}
        pwa={pwa}
        cloudUser={cloudUser}
        userProfile={userProfile}
        activeWorkspaceId={activeWorkspaceId}
        onClose={handleCloseSettings}
        onSave={(company) => {
          setState((prev) => updateCompanyProfile(prev, company));
          handleCloseSettings();
          showToast('Saved company settings');
        }}
        onRestoreValidatedBackup={handleRestoreValidatedBackup}
        onWipeDemoData={handleWipeDemoData}
        onClearAllProducts={() => {
          if (perms.canDeleteRecords) handleClearAllProducts();
        }}
        onOpenQuickStartGuide={() => {
          setSettingsOpen(false);
          setQuickStartOpen(true);
        }}
        onToast={showToast}
      />

      <AuthAccountModal
        open={authModalOpen}
        cloudUser={cloudUser}
        userProfile={userProfile}
        onClose={() => setAuthModalOpen(false)}
        onSignOut={handleSignOutCloud}
        onToast={showToast}
      />

      <QuickStartGuideModal
        open={quickStartOpen}
        onClose={() => setQuickStartOpen(false)}
        companyName={scopedState.company.name}
        companyPhone={scopedState.company.phones}
      />

      {chequeModalOpen && (
        <ChequeModal
          parties={scopedState.parties}
          defaultPartyId={chequeDefaultPartyId}
          onSave={handleRecordCheque}
          onClose={() => {
            setChequeModalOpen(false);
            setChequeDefaultPartyId(undefined);
          }}
        />
      )}

      {reminderTarget && (
        <OverdueReminderModal
          target={reminderTarget}
          company={scopedState.company}
          onClose={() => setReminderTarget(null)}
        />
      )}

      {sendQueueInvoices && sendQueueInvoices.length > 0 && (
        <SendQueueModal
          invoices={sendQueueInvoices}
          parties={scopedState.parties}
          company={scopedState.company}
          onToast={showToast}
          onClose={() => setSendQueueInvoices(null)}
        />
      )}

      <BillScanModal
        open={billScanMode !== null}
        isOnline={isOnline}
        mode={billScanMode ?? 'purchase'}
        products={scopedState.products}
        parties={billScanMode === 'sale' ? scopedCustomers : scopedSuppliers}
        defaultTermsDays={scopedState.company.defaultTermsDays}
        onClose={() => setBillScanMode(null)}
        onQuickCreateProduct={handleQuickCreateProductFromScan}
        onPostPurchase={(input) => {
          void handleCreatePurchase(input);
          setActiveView('purchases');
          applyRoute('/purchases');
        }}
        onPostInvoice={(input) => {
          void handleCreateInvoice(input);
          setActiveView('sales');
          applyRoute('/sales');
        }}
      />

      {canUseAdminAgent && cloudUser && activeWorkspaceId && currentActor && (
        <Suspense fallback={null}>
          <LazyAiAssistantDrawer
            open={aiAssistantOpen}
            isOnline={isOnline}
            state={state}
            fieldVisits={fieldVisits}
            staffMessages={staffMessages}
            workspaceUsers={workspaceUsers}
            billPhotoSubmissions={billPhotoSubmissions}
            orderSlips={orderSlips}
            actor={currentActor}
            workspaceId={activeWorkspaceId}
            getIdToken={() => cloudUser.getIdToken()}
            onOpen={() => setAiAssistantOpen(true)}
            onClose={() => setAiAssistantOpen(false)}
            onExecuteProposal={handleExecuteAgentProposal}
            onNavigateFromAgent={handleNavigateFromAgent}
            onOpenInvoice={handleOpenInvoice}
            onToast={showToast}
          />
        </Suspense>
      )}

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        message={pendingConfirm?.message ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel}
        destructive={pendingConfirm?.destructive}
        onConfirm={() => pendingConfirm?.action()}
        onCancel={() => setPendingConfirm(null)}
      />

      <PWAUpdateBanner />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}

export default App;
