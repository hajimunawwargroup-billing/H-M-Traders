import type {
  AppState,
  CompanyProfile,
  Invoice,
  LineItem,
  Party,
  PartyType,
  Payment,
  PaymentMode,
  Product,
  ProductCategory,
  Purchase,
} from '../types/models';
import {
  calculateDocumentTotals,
  calculateDueDate,
  calculateLineAmount,
  createId,
  getNextNumber,
  getTodayIso,
  roundMoney,
} from '../utils/calculations';
import { numberToWords } from '../utils/numberToWords';

export interface ProductInput {
  id?: string;
  sku: string;
  name: string;
  urduName: string;
  category: ProductCategory;
  unit: string;
  stockQty: number;
  rate: number;
  lowStockThreshold: number;
}

export function saveProduct(state: AppState, input: ProductInput): { state: AppState; product: Product } {
  const today = getTodayIso();
  if (input.id) {
    let updatedProduct: Product | null = null;
    const products = state.products.map((p) => {
      if (p.id !== input.id) return p;
      updatedProduct = {
        ...p,
        sku: input.sku.trim(),
        name: input.name.trim(),
        urduName: input.urduName.trim(),
        category: input.category,
        unit: input.unit.trim() || 'Pcs',
        stockQty: Math.max(0, roundMoney(input.stockQty)),
        rate: Math.max(0, roundMoney(input.rate)),
        lowStockThreshold: Math.max(0, roundMoney(input.lowStockThreshold)),
        updatedAt: today,
      };
      return updatedProduct;
    });
    if (updatedProduct) {
      return { state: { ...state, products }, product: updatedProduct };
    }
  }

  const product: Product = {
    id: createId('prod'),
    sku: input.sku.trim() || getNextNumber('SKU-', state.products.map((p) => p.sku), 101),
    name: input.name.trim(),
    urduName: input.urduName.trim(),
    category: input.category,
    unit: input.unit.trim() || 'Pcs',
    stockQty: Math.max(0, roundMoney(input.stockQty)),
    rate: Math.max(0, roundMoney(input.rate)),
    lowStockThreshold: Math.max(0, roundMoney(input.lowStockThreshold)),
    updatedAt: today,
  };

  return {
    state: { ...state, products: [product, ...state.products] },
    product,
  };
}

export function deleteProduct(state: AppState, productId: string): AppState {
  return {
    ...state,
    products: state.products.filter((p) => p.id !== productId),
  };
}

export interface LineItemDraft {
  id?: string;
  productId: string;
  productName: string;
  urduName: string;
  unit: string;
  quantity: number;
  rate: number;
  taxPercent: number;
  discountPercent?: number;
  discount: number;
}

function normalizeLineItems(drafts: LineItemDraft[]): LineItem[] {
  return drafts
    .filter((d) => d.productName.trim() !== '' && d.quantity > 0)
    .map((d) => {
      const calc = calculateLineAmount(d.quantity, d.rate, d.taxPercent, d.discount);
      return {
        id: d.id || createId('li'),
        productId: d.productId,
        productName: d.productName.trim(),
        urduName: d.urduName.trim(),
        unit: d.unit.trim() || 'Pcs',
        quantity: roundMoney(d.quantity),
        rate: roundMoney(d.rate),
        taxPercent: roundMoney(d.taxPercent),
        discountPercent: roundMoney(d.discountPercent ?? 0),
        discount: calc.discount,
        amount: calc.amount,
      };
    });
}

function adjustProductStock(
  products: Product[],
  items: Pick<LineItem, 'productId' | 'quantity'>[],
  direction: -1 | 1,
): Product[] {
  const deltaById = new Map<string, number>();
  for (const item of items) {
    if (!item.productId) continue;
    deltaById.set(item.productId, (deltaById.get(item.productId) ?? 0) + item.quantity * direction);
  }
  if (deltaById.size === 0) return products;
  const today = getTodayIso();
  return products.map((product) => {
    const delta = deltaById.get(product.id);
    if (delta === undefined) return product;
    return {
      ...product,
      stockQty: Math.max(0, roundMoney(product.stockQty + delta)),
      updatedAt: today,
    };
  });
}

export interface CreateInvoiceInput {
  invoiceNo?: string;
  customerId: string;
  date: string;
  termsDays: number;
  dueDate?: string;
  items: LineItemDraft[];
  notes: string;
}

export function createInvoice(state: AppState, input: CreateInvoiceInput): { state: AppState; invoice: Invoice } {
  const customer = state.parties.find((p) => p.id === input.customerId);
  if (!customer) {
    throw new Error('Please select a valid customer.');
  }
  const items = normalizeLineItems(input.items);
  if (items.length === 0) {
    throw new Error('Please add at least one line item with quantity greater than 0.');
  }

  const totals = calculateDocumentTotals(items);
  const invoiceNo =
    input.invoiceNo?.trim() ||
    getNextNumber('', state.invoices.map((i) => i.invoiceNo), 11);
  const dueDate = input.dueDate?.trim() || calculateDueDate(input.date, input.termsDays);

  const invoice: Invoice = {
    id: createId('inv'),
    invoiceNo,
    customerId: customer.id,
    customerAccountNo: customer.accountNo,
    customerName: customer.name,
    customerPhone: customer.phone,
    customerAddress: [customer.address, customer.city].filter(Boolean).join(', '),
    date: input.date,
    termsDays: Math.max(0, Math.round(input.termsDays)),
    dueDate,
    items,
    ...totals,
    totalInWords: numberToWords(totals.total),
    notes: input.notes.trim(),
    createdAt: new Date().toISOString(),
  };

  const products = adjustProductStock(state.products, items, -1);

  return {
    state: {
      ...state,
      products,
      invoices: [invoice, ...state.invoices],
    },
    invoice,
  };
}

export function deleteInvoice(state: AppState, invoiceId: string): AppState {
  const target = state.invoices.find((inv) => inv.id === invoiceId);
  if (!target) return state;
  const products = adjustProductStock(state.products, target.items, 1);
  return {
    ...state,
    products,
    invoices: state.invoices.filter((inv) => inv.id !== invoiceId),
  };
}

export interface CreatePurchaseInput {
  billNo?: string;
  supplierId: string;
  supplierRefNo: string;
  date: string;
  items: LineItemDraft[];
  notes: string;
}

export function createPurchase(state: AppState, input: CreatePurchaseInput): { state: AppState; purchase: Purchase } {
  const supplier = state.parties.find((p) => p.id === input.supplierId);
  if (!supplier) {
    throw new Error('Please select a valid supplier.');
  }
  const items = normalizeLineItems(input.items);
  if (items.length === 0) {
    throw new Error('Please add at least one line item with quantity greater than 0.');
  }

  const totals = calculateDocumentTotals(items);
  const billNo =
    input.billNo?.trim() ||
    getNextNumber('PUR-', state.purchases.map((p) => p.billNo), 2001);

  const purchase: Purchase = {
    id: createId('pur'),
    billNo,
    supplierId: supplier.id,
    supplierName: supplier.name,
    supplierRefNo: input.supplierRefNo.trim(),
    date: input.date,
    items,
    ...totals,
    notes: input.notes.trim(),
    createdAt: new Date().toISOString(),
  };

  const products = adjustProductStock(state.products, items, 1);

  return {
    state: {
      ...state,
      products,
      purchases: [purchase, ...state.purchases],
    },
    purchase,
  };
}

export function deletePurchase(state: AppState, purchaseId: string): AppState {
  const target = state.purchases.find((p) => p.id === purchaseId);
  if (!target) return state;
  const products = adjustProductStock(state.products, target.items, -1);
  return {
    ...state,
    products,
    purchases: state.purchases.filter((p) => p.id !== purchaseId),
  };
}

export interface PartyInput {
  id?: string;
  accountNo?: string;
  type: PartyType;
  name: string;
  urduName: string;
  contactPerson?: string;
  phone: string;
  address: string;
  city: string;
  openingBalance: number;
  creditLimit?: number;
  creditTermsDays?: number;
  notes?: string;
}

export function saveParty(state: AppState, input: PartyInput): { state: AppState; party: Party } {
  const safeCreditLimit = Math.max(0, roundMoney(input.creditLimit ?? 0));
  const safeTerms = Math.max(0, Math.round(input.creditTermsDays ?? 0));

  if (input.id) {
    let updatedParty: Party | null = null;
    const parties = state.parties.map((p) => {
      if (p.id !== input.id) return p;
      updatedParty = {
        ...p,
        accountNo: input.accountNo?.trim() || p.accountNo,
        type: input.type,
        name: input.name.trim(),
        urduName: input.urduName.trim(),
        contactPerson: input.contactPerson?.trim() || '',
        phone: input.phone.trim(),
        address: input.address.trim(),
        city: input.city.trim(),
        openingBalance: roundMoney(input.openingBalance),
        creditLimit: safeCreditLimit,
        creditTermsDays: safeTerms,
        notes: input.notes?.trim() || '',
      };
      return updatedParty;
    });
    if (updatedParty) {
      return { state: { ...state, parties }, party: updatedParty };
    }
  }

  const nextAccountNo =
    input.accountNo?.trim() ||
    getNextNumber(
      '',
      state.parties.filter((p) => p.type === input.type).map((p) => p.accountNo),
      input.type === 'customer' ? 1006 : 2001,
    );

  const party: Party = {
    id: createId('party'),
    accountNo: nextAccountNo,
    type: input.type,
    name: input.name.trim(),
    urduName: input.urduName.trim(),
    contactPerson: input.contactPerson?.trim() || '',
    phone: input.phone.trim(),
    address: input.address.trim(),
    city: input.city.trim(),
    openingBalance: roundMoney(input.openingBalance),
    creditLimit: safeCreditLimit,
    creditTermsDays: safeTerms,
    notes: input.notes?.trim() || '',
    createdAt: new Date().toISOString(),
  };

  return {
    state: { ...state, parties: [party, ...state.parties] },
    party,
  };
}

export function deleteParty(state: AppState, partyId: string): AppState {
  return {
    ...state,
    parties: state.parties.filter((p) => p.id !== partyId),
  };
}

export interface PaymentInput {
  partyId: string;
  date: string;
  amount: number;
  mode: PaymentMode;
  reference: string;
  notes: string;
}

export function recordPayment(state: AppState, input: PaymentInput): { state: AppState; payment: Payment } {
  const party = state.parties.find((p) => p.id === input.partyId);
  if (!party) {
    throw new Error('Please select a valid customer or supplier.');
  }
  const amount = roundMoney(input.amount);
  if (amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  const payment: Payment = {
    id: createId('pay'),
    voucherNo: getNextNumber('PAY-', state.payments.map((p) => p.voucherNo), 3001),
    partyId: party.id,
    partyType: party.type,
    partyName: party.name,
    date: input.date,
    amount,
    mode: input.mode,
    reference: input.reference.trim(),
    notes: input.notes.trim(),
    createdAt: new Date().toISOString(),
  };

  return {
    state: { ...state, payments: [payment, ...state.payments] },
    payment,
  };
}

export function deletePayment(state: AppState, paymentId: string): AppState {
  return {
    ...state,
    payments: state.payments.filter((p) => p.id !== paymentId),
  };
}

export function updateCompanyProfile(state: AppState, company: CompanyProfile): AppState {
  return {
    ...state,
    company: {
      ...company,
      name: company.name.trim() || 'H.M TRADERS',
      tagline: company.tagline.trim(),
      address: company.address.trim(),
      phones: company.phones.trim(),
      email: company.email.trim(),
      defaultTermsDays: Math.max(0, Math.round(company.defaultTermsDays)),
      preparedByName: company.preparedByName.trim(),
      approvedByName: company.approvedByName.trim(),
      preparedByLabel: company.preparedByLabel.trim() || 'Prepared By',
      approvedByLabel: company.approvedByLabel.trim() || 'Approved By',
    },
  };
}
