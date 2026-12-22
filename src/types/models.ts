export type ViewId = 'dashboard' | 'inventory' | 'sales' | 'purchases' | 'accounts';

export type ProductCategory =
  | 'Conduit'
  | 'Master Conduit'
  | 'Pipes'
  | 'Fittings'
  | 'Valves'
  | 'Accessories';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Conduit',
  'Master Conduit',
  'Pipes',
  'Fittings',
  'Valves',
  'Accessories',
];

export type PartyType = 'customer' | 'supplier';

export type PaymentMode = 'Cash' | 'Bank Transfer' | 'Cheque';

export interface CompanyProfile {
  name: string;
  tagline: string;
  address: string;
  phones: string;
  email: string;
  defaultTermsDays: number;
  preparedByName: string;
  approvedByName: string;
  preparedByLabel: string;
  approvedByLabel: string;
  logoDataUrl: string | null;
  letterheadDataUrl: string | null;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  urduName: string;
  category: ProductCategory;
  unit: string;
  stockQty: number;
  rate: number;
  lowStockThreshold: number;
  updatedAt: string;
}

export interface Party {
  id: string;
  accountNo: string;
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
  createdAt: string;
}

export interface LineItem {
  id: string;
  productId: string;
  productName: string;
  urduName: string;
  unit: string;
  quantity: number;
  rate: number;
  taxPercent: number;
  discountPercent: number;
  discount: number;
  amount: number;
}

export interface Invoice {
  id: string;
  invoiceNo: string;
  customerId: string;
  customerAccountNo: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  date: string;
  termsDays: number;
  dueDate: string;
  items: LineItem[];
  subTotal: number;
  totalDiscount: number;
  totalTax: number;
  total: number;
  totalInWords: string;
  notes: string;
  createdAt: string;
}

export interface Purchase {
  id: string;
  billNo: string;
  supplierId: string;
  supplierName: string;
  supplierRefNo: string;
  date: string;
  items: LineItem[];
  subTotal: number;
  totalDiscount: number;
  totalTax: number;
  total: number;
  notes: string;
  createdAt: string;
}

export interface Payment {
  id: string;
  voucherNo: string;
  partyId: string;
  partyType: PartyType;
  partyName: string;
  date: string;
  amount: number;
  mode: PaymentMode;
  reference: string;
  notes: string;
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  date: string;
  refNo: string;
  description: string;
  kind: 'opening' | 'invoice' | 'purchase' | 'payment';
  debit: number;
  credit: number;
  runningBalance: number;
}

export interface AppState {
  version: number;
  company: CompanyProfile;
  products: Product[];
  parties: Party[];
  invoices: Invoice[];
  purchases: Purchase[];
  payments: Payment[];
}
