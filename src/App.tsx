import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AppState, Invoice, Party, PartyType, Payment, Product, Purchase, ViewId } from './types/models';
import { localStorageRepository } from './store/repository';
import {
  createInvoice,
  createPurchase,
  deleteInvoice,
  deleteParty,
  deleteProduct,
  deletePayment,
  deletePurchase,
  recordPayment,
  saveParty,
  saveProduct,
  updateCompanyProfile,
  type CreateInvoiceInput,
  type CreatePurchaseInput,
  type PartyInput,
  type PaymentInput,
  type ProductInput,
} from './store/stateActions';
import { computePartyBalance, createId, formatCurrency, getStockStatus } from './utils/calculations';
import {
  applyThemeToDocument,
  loadThemePreference,
  saveThemePreference,
  type ThemeMode,
} from './utils/theme';
import { AppShell } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { InventoryView } from './components/InventoryView';
import { SalesView, type SalesSubView } from './components/SalesView';
import { PurchasesView } from './components/PurchasesView';
import { AccountsView } from './components/AccountsView';
import { ProductModal } from './components/ProductModal';
import { PaymentModal } from './components/PaymentModal';
import { PartyModal } from './components/PartyModal';
import { SettingsModal } from './components/SettingsModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { Toast, type ToastMessage } from './components/Toast';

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

  // Modals
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentInitialPartyId, setPaymentInitialPartyId] = useState<string | null>(null);
  const [partyModalOpen, setPartyModalOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [partyDefaultType, setPartyDefaultType] = useState<PartyType>('customer');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    localStorageRepository.save(state);
  }, [state]);

  useEffect(() => {
    applyThemeToDocument(theme);
    saveThemePreference(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    const id = createId('toast');
    setToast({ id, tone, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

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
      map[party.id] = computePartyBalance(party, state.invoices, state.purchases, state.payments);
    }
    return map;
  }, [state.parties, state.invoices, state.purchases, state.payments]);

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
      setActiveView('purchases');
      setPurchaseInitialSupplierId(supplierId ?? null);
      if (Array.isArray(prefill)) {
        setPrefillPurchaseProducts(prefill);
      } else if (prefill) {
        setPrefillPurchaseProducts([prefill]);
      } else {
        setPrefillPurchaseProducts([]);
      }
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

  // Invoice actions
  const handleCreateInvoice = (input: CreateInvoiceInput) => {
    try {
      const { state: next, invoice } = createInvoice(state, input);
      setState(next);
      setSelectedInvoiceId(invoice.id);
      setSalesMode('preview');
      showToast(`Saved ${invoice.invoiceNo} and updated stock`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save invoice.', 'error');
    }
  };

  const handleDeleteInvoice = (invoice: Invoice) => {
    setPendingConfirm({
      title: `Delete ${invoice.invoiceNo}?`,
      message: `Deleting this invoice for ${invoice.customerName} (${formatCurrency(invoice.total)}) will automatically add its item quantities back into stock.`,
      confirmLabel: 'Delete Invoice',
      destructive: true,
      action: () => {
        setState((prev) => deleteInvoice(prev, invoice.id));
        setSalesMode('list');
        setSelectedInvoiceId(null);
        setPendingConfirm(null);
        showToast(`Deleted ${invoice.invoiceNo} and restored stock`);
      },
    });
  };

  // Purchase actions
  const handleCreatePurchase = (input: CreatePurchaseInput) => {
    try {
      const { state: next, purchase } = createPurchase(state, input);
      setState(next);
      setShowPurchaseForm(false);
      setPrefillPurchaseProducts([]);
      setPurchaseInitialSupplierId(null);
      showToast(`Recorded ${purchase.billNo} and added stock`);
    } catch (err) {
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

  const handleResetData = () => {
    setSettingsOpen(false);
    setPendingConfirm({
      title: 'Reset sample data?',
      message:
        'This replaces all saved products, invoices, purchases, and payments in this browser with the default H.M TRADERS sample records.',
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
        showTopNewInvoice={activeView !== 'dashboard' && !(activeView === 'sales' && salesMode === 'new')}
        onNavigate={handleNavigate}
        onQuickNewInvoice={handleQuickNewInvoice}
        onQuickNewPurchase={() => handleQuickNewPurchase()}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleTheme={handleToggleTheme}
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
            onNavigateAccounts={() => handleNavigate('accounts')}
          />
        )}

        {activeView === 'inventory' && (
          <InventoryView
            key={inventoryLowFilterKey}
            products={state.products}
            initialLowStockOnly={inventoryLowOnly}
            onAddProduct={() => {
              setEditingProduct(null);
              setProductModalOpen(true);
            }}
            onEditProduct={(product) => {
              setEditingProduct(product);
              setProductModalOpen(true);
            }}
            onDeleteProduct={handleDeleteProduct}
            onRestockProduct={handleQuickNewPurchase}
            onRestockAllLowStock={(lowItems) => handleQuickNewPurchase(lowItems)}
          />
        )}

        {activeView === 'sales' && (
          <SalesView
            mode={salesMode}
            selectedInvoiceId={selectedInvoiceId}
            initialCustomerId={invoiceInitialCustomerId}
            company={state.company}
            invoices={state.invoices}
            customers={customers}
            products={state.products}
            onChangeMode={(mode, invoiceId = null) => {
              if (mode !== 'new') setInvoiceInitialCustomerId(null);
              setSalesMode(mode);
              setSelectedInvoiceId(invoiceId);
            }}
            onCreateInvoice={(input) => {
              setInvoiceInitialCustomerId(null);
              handleCreateInvoice(input);
            }}
            onDeleteInvoice={handleDeleteInvoice}
            onEditCompany={() => setSettingsOpen(true)}
          />
        )}

        {activeView === 'purchases' && (
          <PurchasesView
            showForm={showPurchaseForm}
            formSessionKey={purchaseFormSessionKey}
            initialSupplierId={purchaseInitialSupplierId}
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
            onCreatePurchase={handleCreatePurchase}
            onDeletePurchase={handleDeletePurchase}
          />
        )}

        {activeView === 'accounts' && (
          <AccountsView
            company={state.company}
            parties={state.parties}
            invoices={state.invoices}
            purchases={state.purchases}
            payments={state.payments}
            onAddParty={(defaultType) => {
              setEditingParty(null);
              setPartyDefaultType(defaultType);
              setPartyModalOpen(true);
            }}
            onEditParty={(party) => {
              setEditingParty(party);
              setPartyModalOpen(true);
            }}
            onDeleteParty={handleDeleteParty}
            onOpenPaymentModal={(partyId) => {
              setPaymentInitialPartyId(partyId ?? null);
              setPaymentModalOpen(true);
            }}
            onDeletePayment={handleDeletePayment}
            onOpenInvoice={handleOpenInvoice}
            onNewInvoiceForCustomer={handleNewInvoiceForCustomer}
            onNewPurchaseForSupplier={(supplierId) => handleQuickNewPurchase(undefined, supplierId)}
          />
        )}
      </AppShell>

      <ProductModal
        open={productModalOpen}
        editingProduct={editingProduct}
        onClose={() => {
          setProductModalOpen(false);
          setEditingProduct(null);
        }}
        onSave={handleSaveProduct}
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
        open={settingsOpen}
        company={state.company}
        onClose={() => setSettingsOpen(false)}
        onSave={(company) => {
          setState((prev) => updateCompanyProfile(prev, company));
          setSettingsOpen(false);
          showToast('Saved company settings');
        }}
        onRequestReset={handleResetData}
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

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}

export default App;
