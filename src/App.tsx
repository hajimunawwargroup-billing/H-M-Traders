import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider, waitForFirestorePendingWrites } from './firebase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import type {
  AppAccessMode,
  AppState,
  Cheque,
  Expense,
  Invoice,
  Party,
  PartyType,
  Payment,
  Product,
  ProductCategory,
  Purchase,
  SalesReturn,
  UserProfile,
  ViewId,
} from './types/models';
import { localStorageRepository } from './store/repository';
import {
  checkWorkspaceExists,
  createCleanCloudWorkspace,
  subscribeWorkspaceCloud,
  syncStateDeltaToCloud,
} from './store/cloudSync';
import { ensureUserProfile } from './store/firebaseUsers';
import {
  commitInvoiceTransaction,
  commitPurchaseTransaction,
  commitSalesReturnTransaction,
} from './store/firestoreTransactions';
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
  recordCheque,
  recordExpense,
  recordPayment,
  saveParty,
  saveProduct,
  updateCompanyProfile,
  updateInvoice,
  type ChequeInput,
  type CreateInvoiceInput,
  type CreatePurchaseInput,
  type CreateSalesReturnInput,
  type ExpenseInput,
  type PartyInput,
  type PaymentInput,
  type ProductInput,
} from './store/stateActions';
import { getRolePermissions, resolveEffectiveAccessMode } from './utils/accessControl';
import type { ValidatedBackupResult } from './utils/firestoreBackupCodec';
import type { ParsedProductImportRow } from './utils/productImport';
import type { BulkPriceMode, BulkPriceRounding } from './utils/pricing';
import { computePartyBalance, createId, formatCurrency, getStockStatus } from './utils/calculations';
import { resolvePreferredSupplierIdForRestock } from './utils/wholesaleProduct';
import {
  applyThemeToDocument,
  loadThemePreference,
  saveThemePreference,
  type ThemeMode,
} from './utils/theme';
import { AppShell, type CloudSyncState } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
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
import { PinUnlockModal } from './components/PinUnlockModal';
import {
  OverdueReminderModal,
  type ReminderModalTarget,
} from './components/OverdueReminderModal';
import { ChequeModal } from './components/ChequeModal';
import { SendQueueModal } from './components/SendQueueModal';
import { BillScanModal } from './components/BillScanModal';
import { AiAssistantDrawer } from './components/AiAssistantDrawer';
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

export function App() {
  const [state, setState] = useState<AppState>(() => localStorageRepository.load());
  const [theme, setTheme] = useState<ThemeMode>(() => loadThemePreference());
  const [activeView, setActiveView] = useState<ViewId>('dashboard');
  const [accessMode, setAccessMode] = useState<AppAccessMode>('owner');

  // Offline-first PWA & Cloud Sync state
  const isOnline = useOnlineStatus();
  const pwa = usePWAInstall();
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>('offline');
  const [hasPendingOfflineWrites, setHasPendingOfflineWrites] = useState(false);
  const stateRef = useRef<AppState>(state);
  const prevStateRef = useRef<AppState>(state);
  const knownPathsRef = useRef<Set<string>>(new Set());
  const isApplyingRemoteRef = useRef(false);
  const skipNextDeltaSyncRef = useRef(false);
  const cloudReadyRef = useRef(false);

  const effectiveAccessMode = resolveEffectiveAccessMode(accessMode, userProfile);
  const activeWorkspaceId = userProfile?.workspaceId ?? cloudUser?.uid ?? null;
  const canToggleAccessMode = userProfile?.role !== 'staff';
  const perms = getRolePermissions(effectiveAccessMode, state.company.maxStaffDiscountPercent);

  // Sub-view states
  const [salesMode, setSalesMode] = useState<SalesSubView>('list');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [invoiceInitialCustomerId, setInvoiceInitialCustomerId] = useState<string | null>(null);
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
  const [pinModalOpen, setPinModalOpen] = useState(false);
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

  const handleToggleAccessMode = useCallback(() => {
    if (!canToggleAccessMode) {
      showToast('Signed in with a Staff Account. Admin access requires an Owner account.', 'error');
      return;
    }
    if (effectiveAccessMode === 'owner') {
      setAccessMode('staff');
      setSettingsOpen(false);
      setBulkPriceOpen(false);
      setImportModalOpen(false);
      if (salesMode === 'edit') {
        setSalesMode('preview');
      }
      showToast('Locked to Staff Mode (cost rates, profit reports & edits hidden)');
    } else {
      setPinModalOpen(true);
    }
  }, [canToggleAccessMode, effectiveAccessMode, salesMode, showToast]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Persist locally & push incremental delta to Firestore when Cloud Sync is active
  useEffect(() => {
    localStorageRepository.save(state);
    stateRef.current = state;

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
      const role = userProfile?.role ?? 'admin';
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
        ).catch(() => {
          // Safely preserved in localStorage & Firestore local cache until back online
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
          })
          .catch(() => {
            setCloudSyncState('error');
          });
      }
    }
  }, [state, cloudUser, activeWorkspaceId, userProfile]);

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
        })
        .catch(() => {
          if (!active) return;
          setCloudSyncState('error');
        });
    }
    return () => {
      active = false;
    };
  }, [isOnline, cloudUser, hasPendingOfflineWrites, cloudSyncState]);

  // Subscribe to Firebase Auth & live Firestore workspace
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
      setCloudUser(user);

      if (!user) {
        setUserProfile(null);
        setCloudSyncState('offline');
        return;
      }

      setCloudSyncState('syncing');
      try {
        const profile = await ensureUserProfile(user);
        if (!active) return;

        if (!profile.active) {
          await signOut(auth);
          setUserProfile(null);
          setCloudSyncState('offline');
          showToast('This account has been deactivated by the workspace owner.', 'error');
          return;
        }

        setUserProfile(profile);
        if (profile.role === 'staff') {
          setAccessMode('staff');
          setSettingsOpen(false);
          setBulkPriceOpen(false);
          setImportModalOpen(false);
        }

        const wsId = profile.workspaceId;
        const exists = await checkWorkspaceExists(wsId);
        if (!active) return;

        if (!exists) {
          if (profile.role === 'admin') {
            // Production handover safeguard: create clean company root doc WITHOUT auto-seeding dummy data
            await createCleanCloudWorkspace(wsId, stateRef.current.company, knownPathsRef.current);
            if (!active) return;
          } else {
            setCloudSyncState('error');
            showToast('Owner workspace is not initialized yet. Ask the shop owner to sign in first.', 'error');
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
            setState(remoteState);
            cloudReadyRef.current = true;
            setCloudSyncState('synced');
          },
          () => {
            if (!active) return;
            setCloudSyncState('error');
          },
        );
      } catch (err) {
        if (!active) return;
        if (err instanceof Error && err.message.toLowerCase().includes('deactivated')) {
          await signOut(auth).catch(() => undefined);
          setUserProfile(null);
          setCloudSyncState('offline');
          showToast(err.message, 'error');
          return;
        }
        setCloudSyncState('error');
      }
    });

    return () => {
      active = false;
      unsubAuth();
      if (unsubCloud) unsubCloud();
    };
  }, [showToast]);

  const handleSignInCloud = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Connected to Cloud Sync');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      showToast('Could not sign in with Google. Please try again.', 'error');
    }
  }, [showToast]);

  const handleSignOutCloud = useCallback(async () => {
    try {
      await signOut(auth);
      showToast('Signed out of Cloud Sync (local data preserved)');
    } catch {
      showToast('Could not sign out right now.', 'error');
    }
  }, [showToast]);

  useEffect(() => {
    applyThemeToDocument(theme);
    saveThemePreference(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const customers = useMemo(
    () => state.parties.filter((p) => p.type === 'customer'),
    [state.parties],
  );
  const suppliers = useMemo(
    () => state.parties.filter((p) => p.type === 'supplier'),
    [state.parties],
  );
  const lowStockCount = useMemo(
    () => state.products.filter((p) => getStockStatus(p) !== 'ok').length,
    [state.products],
  );
  const balancesById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const party of state.parties) {
      map[party.id] = computePartyBalance(
        party,
        state.invoices,
        state.purchases,
        state.payments,
        state.salesReturns,
      );
    }
    return map;
  }, [state.parties, state.invoices, state.purchases, state.payments, state.salesReturns]);

  // Navigation helpers
  const handleNavigate = useCallback((view: ViewId) => {
    setActiveView(view);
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
  }, []);

  const handleQuickNewInvoice = useCallback(() => {
    setInvoiceInitialCustomerId(null);
    setActiveView('sales');
    setSalesMode('new');
    setSelectedInvoiceId(null);
  }, []);

  const handleNewInvoiceForCustomer = useCallback((customerId: string) => {
    setInvoiceInitialCustomerId(customerId);
    setActiveView('sales');
    setSalesMode('new');
    setSelectedInvoiceId(null);
  }, []);

  const handleQuickNewPurchase = useCallback(
    (prefill?: Product | Product[], supplierId?: string | null) => {
      const prefillList = Array.isArray(prefill) ? prefill : prefill ? [prefill] : [];
      const validSupplierIds = new Set(
        stateRef.current.parties.filter((p) => p.type === 'supplier').map((s) => s.id),
      );
      const resolvedSupplierId =
        supplierId ?? resolvePreferredSupplierIdForRestock(prefillList, validSupplierIds);
      setActiveView('purchases');
      setPurchaseInitialSupplierId(resolvedSupplierId);
      setPrefillPurchaseProducts(prefillList);
      setPurchaseFormSessionKey((k) => k + 1);
      setShowPurchaseForm(true);
    },
    [],
  );

  const handleOpenInvoice = useCallback((invoice: Invoice) => {
    setInvoiceInitialCustomerId(null);
    setActiveView('sales');
    setSelectedInvoiceId(invoice.id);
    setSalesMode('preview');
  }, []);

  // Product actions
  const handleSaveProduct = (input: ProductInput) => {
    const { state: next, product } = saveProduct(state, input);
    setState(next);
    setProductModalOpen(false);
    setEditingProduct(null);
    showToast(input.id ? `Updated ${product.name}` : `Added ${product.name} to inventory`);
  };

  const handleQuickCreateProductFromScan = useCallback(
    (input: ProductInput): Product => {
      const { state: next, product } = saveProduct(stateRef.current, input);
      stateRef.current = next;
      setState(next);
      showToast(`Created product "${product.name}" (${product.code})`);
      return product;
    },
    [showToast],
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
      const { state: next, invoice, payment } = createInvoice(stateRef.current, {
        ...input,
        accessMode: effectiveAccessMode,
        maxStaffDiscountPercent: stateRef.current.company.maxStaffDiscountPercent,
      });

      if (cloudUser && activeWorkspaceId && cloudReadyRef.current && navigator.onLine) {
        setCloudSyncState('syncing');
        await commitInvoiceTransaction(activeWorkspaceId, invoice, payment, knownPathsRef.current);
        skipNextDeltaSyncRef.current = true;
        setCloudSyncState('synced');
      }

      setState(next);
      setSelectedInvoiceId(invoice.id);
      setSalesMode('preview');
      showToast(
        payment
          ? `Saved Inv No. ${invoice.invoiceNo} · Received ${formatCurrency(payment.amount)} (${payment.mode})`
          : `Saved Inv No. ${invoice.invoiceNo} and updated stock`,
      );
    } catch (err) {
      if (cloudUser && activeWorkspaceId) setCloudSyncState('synced');
      showToast(err instanceof Error ? err.message : 'Could not save invoice.', 'error');
    }
  };

  const handleUpdateInvoice = (invoiceId: string, input: CreateInvoiceInput) => {
    try {
      const { state: next, invoice } = updateInvoice(state, invoiceId, input);
      setState(next);
      setSelectedInvoiceId(invoice.id);
      setSalesMode('preview');
      showToast(`Updated Inv No. ${invoice.invoiceNo} and reconciled stock`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update invoice.', 'error');
    }
  };

  const handleDeleteInvoice = (invoice: Invoice) => {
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
      const { state: next, salesReturn } = createSalesReturn(stateRef.current, input);

      if (cloudUser && activeWorkspaceId && cloudReadyRef.current && navigator.onLine) {
        setCloudSyncState('syncing');
        await commitSalesReturnTransaction(activeWorkspaceId, salesReturn, knownPathsRef.current);
        skipNextDeltaSyncRef.current = true;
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
      if (cloudUser && activeWorkspaceId) setCloudSyncState('synced');
      showToast(err instanceof Error ? err.message : 'Could not save sales return.', 'error');
    }
  };

  const handleDeleteSalesReturn = (salesReturn: SalesReturn) => {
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
      const { state: next, purchase } = createPurchase(stateRef.current, input);

      if (cloudUser && activeWorkspaceId && cloudReadyRef.current && navigator.onLine) {
        setCloudSyncState('syncing');
        await commitPurchaseTransaction(
          activeWorkspaceId,
          purchase,
          knownPathsRef.current,
          perms.canViewCostPrice,
        );
        skipNextDeltaSyncRef.current = true;
        setCloudSyncState('synced');
      }

      setState(next);
      setShowPurchaseForm(false);
      setPrefillPurchaseProducts([]);
      setPurchaseInitialSupplierId(null);
      showToast(`Recorded ${purchase.billNo} and added stock`);
    } catch (err) {
      if (cloudUser && activeWorkspaceId) setCloudSyncState('synced');
      showToast(err instanceof Error ? err.message : 'Could not record purchase.', 'error');
    }
  };

  const handleDeletePurchase = (purchase: Purchase) => {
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
    const { state: next, party } = saveParty(state, input);
    setState(next);
    setPartyModalOpen(false);
    setEditingParty(null);
    showToast(input.id ? `Updated ${party.name}` : `Added ${party.name}`);
  };

  const handleDeleteParty = (party: Party, onDeleted?: () => void) => {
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
      const { state: next, payment } = recordPayment(state, input);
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
      const { state: next, expense } = recordExpense(state, input);
      setState(next);
      setExpenseModalOpen(false);
      showToast(`Logged ${expense.voucherNo} (${formatCurrency(expense.amount)})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not log expense.', 'error');
    }
  };

  const handleDeleteExpense = (expense: Expense) => {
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
      const { state: next, cheque } = recordCheque(state, input);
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
      const { state: next, payment, alreadyCleared } = markChequeCleared(state, cheque.id);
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
    if (!perms.canDeleteRecords) return;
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
        setCloudSyncState('synced');
      }
      setState(validated.appState);
    }

    setSettingsOpen(false);
    setActiveView('dashboard');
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
      setCloudSyncState('synced');
    }

    setState((prev) => ({
      ...prev,
      products: [],
      parties: [],
      invoices: [],
      salesReturns: [],
      purchases: [],
      payments: [],
      expenses: [],
      cheques: [],
    }));
    setSettingsOpen(false);
    setActiveView('dashboard');
    setSalesMode('list');
    setSelectedInvoiceId(null);
    showToast('All operational & demo records wiped cleanly. Company settings & Admin account preserved.');
  };

  const handleResetData = () => {
    setSettingsOpen(false);
    setPendingConfirm({
      title: 'Reset sample data?',
      message:
        'This replaces all saved products, invoices, returns, purchases, payments, and expenses with the default H.M TRADERS sample records.',
      confirmLabel: 'Reset Data',
      destructive: true,
      action: () => {
        const fresh = localStorageRepository.reset();
        setState(fresh);
        setActiveView('dashboard');
        setSalesMode('list');
        setSelectedInvoiceId(null);
        setPendingConfirm(null);
        showToast('Restored default sample data');
      },
    });
  };

  return (
    <>
      <AppShell
        activeView={activeView}
        company={state.company}
        lowStockCount={lowStockCount}
        theme={theme}
        isOnline={isOnline}
        hasPendingOfflineWrites={hasPendingOfflineWrites}
        pwa={pwa}
        cloudUserEmail={cloudUser?.email ?? null}
        userRole={userProfile?.role ?? null}
        cloudSyncState={cloudSyncState}
        accessMode={effectiveAccessMode}
        canToggleAccessMode={canToggleAccessMode}
        showTopNewInvoice={
          activeView !== 'dashboard' &&
          !(activeView === 'sales' && (salesMode === 'new' || salesMode === 'edit'))
        }
        onToggleAccessMode={handleToggleAccessMode}
        onNavigate={handleNavigate}
        onQuickNewInvoice={handleQuickNewInvoice}
        onQuickNewPurchase={() => handleQuickNewPurchase()}
        onOpenSettings={() => {
          if (perms.canOpenSettings) setSettingsOpen(true);
        }}
        onOpenQuickStartGuide={() => setQuickStartOpen(true)}
        onOpenAiAssistant={() => setAiAssistantOpen(true)}
        onToggleTheme={handleToggleTheme}
        onOpenAccountModal={() => setAuthModalOpen(true)}
        onSignOutCloud={handleSignOutCloud}
      >
        {activeView === 'dashboard' && (
          <DashboardView
            state={state}
            onNewInvoice={handleQuickNewInvoice}
            onAddPurchase={handleQuickNewPurchase}
            onAddProduct={() => {
              setEditingProduct(null);
              setProductModalOpen(true);
            }}
            onOpenInvoice={handleOpenInvoice}
            onNavigateInventory={(filterLow) => {
              setInventoryLowOnly(Boolean(filterLow));
              setInventoryLowFilterKey((k) => k + 1);
              setActiveView('inventory');
            }}
            onNavigateSales={() => handleNavigate('sales')}
            onNavigateAccounts={(tab = 'directory') => {
              setAccountsInitialTab(tab);
              setAccountsTabKey((k) => k + 1);
              setActiveView('accounts');
            }}
          />
        )}

        {activeView === 'inventory' && (
          <InventoryView
            key={inventoryLowFilterKey}
            products={state.products}
            suppliers={suppliers}
            accessMode={effectiveAccessMode}
            initialLowStockOnly={inventoryLowOnly}
            onAddProduct={() => {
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
            onClearAllProducts={() => {
              if (perms.canDeleteRecords) handleClearAllProducts();
            }}
            onRestockProduct={handleQuickNewPurchase}
            onRestockAllLowStock={(lowItems) => handleQuickNewPurchase(lowItems)}
          />
        )}

        {activeView === 'sales' && (
          <SalesView
            mode={salesMode}
            selectedInvoiceId={selectedInvoiceId}
            initialCustomerId={invoiceInitialCustomerId}
            accessMode={effectiveAccessMode}
            company={state.company}
            invoices={state.invoices}
            salesReturns={state.salesReturns}
            customers={customers}
            products={state.products}
            onChangeMode={(mode, invoiceId = null) => {
              if (mode === 'edit' && !perms.canEditSavedInvoice) return;
              if (mode !== 'new') setInvoiceInitialCustomerId(null);
              setSalesMode(mode);
              setSelectedInvoiceId(invoiceId);
            }}
            onCreateInvoice={(input) => {
              setInvoiceInitialCustomerId(null);
              void handleCreateInvoice(input);
            }}
            onUpdateInvoice={(invoiceId, input) => {
              if (perms.canEditSavedInvoice) handleUpdateInvoice(invoiceId, input);
            }}
            onDeleteInvoice={(inv) => {
              if (perms.canDeleteRecords) handleDeleteInvoice(inv);
            }}
            onOpenReturnModal={(inv) => setReturnInvoice(inv)}
            onDeleteSalesReturn={(sr) => {
              if (perms.canDeleteRecords) handleDeleteSalesReturn(sr);
            }}
            onEditCompany={() => {
              if (perms.canOpenSettings) setSettingsOpen(true);
            }}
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
            prefillProducts={prefillPurchaseProducts}
            purchases={state.purchases}
            suppliers={suppliers}
            products={state.products}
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
            company={state.company}
            parties={state.parties}
            invoices={state.invoices}
            salesReturns={state.salesReturns}
            purchases={state.purchases}
            payments={state.payments}
            cheques={state.cheques ?? []}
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
            state={state}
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
      </AppShell>

      <ProductModal
        open={productModalOpen}
        isOnline={isOnline}
        editingProduct={editingProduct}
        suppliers={suppliers}
        showCostPrice={perms.canViewCostPrice}
        onClose={() => {
          setProductModalOpen(false);
          setEditingProduct(null);
        }}
        onSave={handleSaveProduct}
      />

      <ProductImportModal
        open={importModalOpen && perms.canBulkUpdatePrices}
        existingProducts={state.products}
        suppliers={suppliers}
        onClose={() => setImportModalOpen(false)}
        onConfirmImport={handleImportProducts}
      />

      <BulkPriceModal
        open={bulkPriceOpen}
        products={state.products}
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
        parties={state.parties}
        balancesById={balancesById}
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
        onClose={() => setSettingsOpen(false)}
        onSave={(company) => {
          setState((prev) => updateCompanyProfile(prev, company));
          setSettingsOpen(false);
          showToast('Saved company settings');
        }}
        onRestoreValidatedBackup={handleRestoreValidatedBackup}
        onWipeDemoData={handleWipeDemoData}
        onRequestReset={handleResetData}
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
        onSignInGoogle={handleSignInCloud}
        onSignOut={handleSignOutCloud}
        onToast={showToast}
      />

      <QuickStartGuideModal
        open={quickStartOpen}
        onClose={() => setQuickStartOpen(false)}
        companyName={state.company.name}
        companyPhone={state.company.phones}
      />

      {pinModalOpen && canToggleAccessMode && (
        <PinUnlockModal
          savedPin={state.company.ownerPin}
          onUnlock={() => {
            setAccessMode('owner');
            setPinModalOpen(false);
            showToast('Unlocked Owner Mode');
          }}
          onClose={() => setPinModalOpen(false)}
        />
      )}

      {chequeModalOpen && (
        <ChequeModal
          parties={state.parties}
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
          company={state.company}
          onClose={() => setReminderTarget(null)}
        />
      )}

      {sendQueueInvoices && sendQueueInvoices.length > 0 && (
        <SendQueueModal
          invoices={sendQueueInvoices}
          parties={state.parties}
          company={state.company}
          onToast={showToast}
          onClose={() => setSendQueueInvoices(null)}
        />
      )}

      <BillScanModal
        open={billScanMode !== null}
        isOnline={isOnline}
        mode={billScanMode ?? 'purchase'}
        products={state.products}
        parties={billScanMode === 'sale' ? customers : suppliers}
        defaultTermsDays={state.company.defaultTermsDays}
        onClose={() => setBillScanMode(null)}
        onQuickCreateProduct={handleQuickCreateProductFromScan}
        onPostPurchase={(input) => {
          void handleCreatePurchase(input);
          setActiveView('purchases');
        }}
        onPostInvoice={(input) => {
          void handleCreateInvoice(input);
          setActiveView('sales');
        }}
      />

      <AiAssistantDrawer
        open={aiAssistantOpen}
        isOnline={isOnline}
        state={state}
        accessMode={effectiveAccessMode}
        onOpen={() => setAiAssistantOpen(true)}
        onClose={() => setAiAssistantOpen(false)}
      />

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
