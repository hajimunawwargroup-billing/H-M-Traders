export type ViewId =
  | 'dashboard'
  | 'inventory'
  | 'sales'
  | 'purchases'
  | 'accounts'
  | 'reports'
  | 'tracking'
  | 'chat'
  | 'billPhotos'
  | 'orderSlips';

export type ProductCategory = string;

export const PRODUCT_CATEGORIES: string[] = [
  'Conduit',
  'Master Conduit',
  'Pipes',
  'Fittings',
  'Valves',
  'Accessories',
];

export const PRODUCT_BRANDS: string[] = [
  'HM',
  'SHAN',
  'ASI',
  'PIPELAR',
  'SONEX',
  'IFAN',
  'DURA',
  'MASTER PLAST',
  'PIPE PLAST',
  'KP',
  'PP',
  'General / Sanitary',
];

export type PartyType = 'customer' | 'supplier';

export type PaymentMode = 'Cash' | 'Bank Transfer' | 'Cheque';

export type AppAccessMode = 'owner' | 'staff';

export type StaffDepartmentRole = 'market' | 'office' | 'shop' | 'staff';

export type UserRole = 'admin' | 'ceo' | StaffDepartmentRole;

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface ApprovalMeta {
  createdBy?: string;
  createdByName?: string;
  createdByRole?: UserRole;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  workspaceId: string;
  active: boolean;
  canViewAllRecords?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuditActor {
  uid: string;
  name: string;
  role?: UserRole;
}

export interface SyncErrorEntry {
  id: string;
  timestamp: string;
  operation: string;
  path: string | null;
  message: string;
}

export interface FieldVisit {
  id: string;
  uid: string;
  staffName: string;
  role: UserRole;
  partyId?: string;
  partyName: string;
  city: string;
  areaNote: string;
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  timestamp: string;
  linkedInvoiceId?: string;
  createdBy: string;
  createdAt: string;
}

export interface StaffMessage {
  id: string;
  threadStaffUid: string;
  threadStaffName: string;
  senderUid: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  linkedInvoiceId?: string;
  createdAt: string;
  readByAdmin: boolean;
  readByStaff: boolean;
}

export type CeoDirectiveTargetType = 'invoice' | 'employee' | 'visit' | 'billPhoto' | 'general';

export type CeoDirectiveStatus = 'open' | 'resolved';

export interface CeoDirective {
  id: string;
  targetType: CeoDirectiveTargetType;
  targetId?: string;
  targetLabel: string;
  assignedStaffUid?: string;
  message: string;
  status: CeoDirectiveStatus;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  resolvedBy?: string;
  resolvedByName?: string;
  resolvedAt?: string;
  adminReply?: string;
}

export type BillPhotoStatus = 'pending' | 'invoiced' | 'rejected';

export interface BillPhotoSubmission {
  id: string;
  imageDataUrl: string;
  customerHint?: string;
  cityHint?: string;
  note?: string;
  status: BillPhotoStatus;
  linkedInvoiceId?: string;
  createdBy: string;
  createdByName: string;
  createdByRole: UserRole;
  createdAt: string;
  processedBy?: string;
  processedAt?: string;
}

export type OrderSlipStatus = 'pending' | 'processed';
export type OrderSlipConfidence = 'high' | 'medium' | 'low';

export interface OrderSlip {
  id: string;
  staffUid: string;
  staffName: string;
  staffRole: UserRole;
  partyId?: string;
  partyName: string;
  note: string;
  imageDataUrl: string;
  status: OrderSlipStatus;
  linkedInvoiceId?: string;
  linkedInvoiceNo?: string;
  processedBy?: string;
  processedByName?: string;
  processedAt?: string;
  createdAt: string;
}

export interface OrderSlipExtractedItem {
  rawText: string;
  matchedQuery: string;
  qty: number;
  unit: string;
  rate: number;
  confidence: OrderSlipConfidence;
  ambiguityQuestion?: string;
}

export interface OrderSlipExtractionResult {
  partyName: string;
  phone: string;
  items: OrderSlipExtractedItem[];
  overallQuestions: string[];
}

export type AdminSubAgentId =
  | 'inventory_agent'
  | 'billing_purchases_agent'
  | 'accounts_cfo_agent'
  | 'field_team_ops_agent';

export type AgentProposalKind =
  | 'none'
  | 'sales_invoice'
  | 'sales_return'
  | 'purchase_stock_in'
  | 'add_product'
  | 'update_product'
  | 'bulk_price_update'
  | 'toggle_track_quantity'
  | 'adjust_stock'
  | 'add_party'
  | 'record_payment_or_receipt'
  | 'add_shop_expense'
  | 'manage_pdc_cheque'
  | 'send_team_chat_message'
  | 'navigate_to_item'
  | 'approve_staff_entry';

export type AgentProposalOutcome =
  | 'none'
  | 'proposed'
  | 'executed'
  | 'rejected'
  | 'error';

export interface AgentToolTraceStep {
  step: number;
  toolName: string;
  sanitizedArgs: Record<string, unknown>;
  resultSummary: string;
}

export interface AgentLogEntry {
  id: string;
  uid: string;
  adminName: string;
  workspaceId: string;
  prompt: string;
  stepCount: number;
  toolNames: string[];
  subAgents?: AdminSubAgentId[];
  stepsJson: string;
  proposalKind: AgentProposalKind;
  proposalOutcome: AgentProposalOutcome;
  replyPreview: string;
  createdAtIso: string;
  createdAt?: string;
}

export type SalesReturnCondition = 'resellable' | 'damaged';

export type ChequeDirection = 'received' | 'issued';

export type ChequeStatus = 'Pending' | 'Cleared' | 'Bounced';

export type ExpenseCategory =
  | 'Freight / Mazdoori'
  | 'Shop Rent'
  | 'Electricity & Utilities'
  | 'Fuel / Transport'
  | 'Tea & Hospitality'
  | 'Staff Salaries'
  | 'Maintenance'
  | 'Miscellaneous';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Freight / Mazdoori',
  'Shop Rent',
  'Electricity & Utilities',
  'Fuel / Transport',
  'Tea & Hospitality',
  'Staff Salaries',
  'Maintenance',
  'Miscellaneous',
];

export interface CompanyProfile {
  name: string;
  tagline: string;
  address: string;
  phones: string;
  email: string;
  defaultTermsDays: number;
  openingCashBalance: number;
  ownerPin: string;
  maxStaffDiscountPercent?: number;
  preparedByName: string;
  approvedByName: string;
  preparedByLabel: string;
  approvedByLabel: string;
  logoDataUrl: string | null;
  letterheadDataUrl: string | null;
}

export const PRODUCT_UNITS: string[] = [
  'Pcs',
  'Length',
  'Bundle',
  'Box',
  'Carton',
  'Feet',
  'Kg',
  'Set',
];

export interface Product {
  id: string;
  code: string;
  sku: string;
  name: string;
  urduName: string;
  brand?: string;
  packing?: string;
  category: ProductCategory;
  unit: string;
  stockQty: number;
  costPrice: number;
  rate: number;
  lowStockThreshold: number;
  trackQuantity?: boolean;
  defaultSaleDiscount?: number;
  defaultPurchaseDiscount?: number;
  preferredSupplierId?: string;
  kgPerPcs?: number;
  thumbnailDataUrl?: string;
  createdBy?: string;
  createdByName?: string;
  createdByRole?: UserRole;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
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
  email?: string;
  address: string;
  city: string;
  openingBalance: number;
  creditLimit?: number;
  creditTermsDays?: number;
  notes?: string;
  createdBy?: string;
  createdByName?: string;
  createdByRole?: UserRole;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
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
  kgPerPcs?: number;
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
  createdBy?: string;
  createdByName?: string;
  createdByRole?: UserRole;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  createdAt: string;
}

export interface SalesReturn {
  id: string;
  returnNo: string;
  invoiceId: string;
  invoiceNo: string;
  customerId: string;
  customerName: string;
  date: string;
  reason: string;
  condition?: SalesReturnCondition;
  items: LineItem[];
  total: number;
  createdBy?: string;
  createdByName?: string;
  createdByRole?: UserRole;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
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
  createdBy?: string;
  createdByName?: string;
  createdByRole?: UserRole;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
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
  createdBy?: string;
  createdByName?: string;
  createdByRole?: UserRole;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  createdAt: string;
}

export interface Cheque {
  id: string;
  chequeNo: string;
  bankName: string;
  partyId: string;
  partyType: PartyType;
  partyName: string;
  direction: ChequeDirection;
  amount: number;
  issueDate: string;
  dueDate: string;
  status: ChequeStatus;
  remarks: string;
  bounceReason?: string;
  clearedPaymentId?: string;
  createdBy?: string;
  createdByName?: string;
  createdByRole?: UserRole;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  createdAt: string;
}

export interface Expense {
  id: string;
  voucherNo: string;
  date: string;
  category: ExpenseCategory;
  amount: number;
  mode: PaymentMode;
  description: string;
  createdBy?: string;
  createdByName?: string;
  createdByRole?: UserRole;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  date: string;
  refNo: string;
  description: string;
  kind: 'opening' | 'invoice' | 'return' | 'purchase' | 'payment';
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
  salesReturns: SalesReturn[];
  purchases: Purchase[];
  payments: Payment[];
  expenses: Expense[];
  cheques: Cheque[];
}
