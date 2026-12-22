import type { AppState, Invoice, LineItem, Party, Payment, Product, Purchase } from '../types/models';
import { calculateDocumentTotals, calculateDueDate, calculateLineAmount, getTodayIso } from '../utils/calculations';
import { numberToWords } from '../utils/numberToWords';

export const STATE_VERSION = 2;
export const DEFAULT_LETTERHEAD_PATH = '/assets/hm-traders-letterhead.png';

function makeLine(
  id: string,
  product: Product,
  quantity: number,
  rate: number = product.rate,
  discountPercent = 0,
  discount = 0,
  taxPercent = 0,
): LineItem {
  const calc = calculateLineAmount(quantity, rate, taxPercent, discount);
  return {
    id,
    productId: product.id,
    productName: product.name,
    urduName: product.urduName,
    unit: product.unit,
    quantity,
    rate,
    taxPercent,
    discountPercent,
    discount: calc.discount,
    amount: calc.amount,
  };
}

function shiftDays(dateIso: string, delta: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function createSeedState(referenceDate: Date = new Date()): AppState {
  const today = getTodayIso(referenceDate);
  const yesterday = shiftDays(today, -1);
  const threeDaysAgo = shiftDays(today, -3);
  const tenDaysAgo = shiftDays(today, -10);
  const fifteenDaysAgo = shiftDays(today, -15);
  const createdStamp = `${fifteenDaysAgo}T09:00:00.000Z`;

  const products: Product[] = [
    {
      id: 'prod_hm_conduit_4',
      sku: 'HMC-400',
      name: 'HM CONDIUT 4"',
      urduName: 'پائپ',
      category: 'Conduit',
      unit: 'Length',
      stockQty: 180,
      rate: 411,
      lowStockThreshold: 40,
      updatedAt: today,
    },
    {
      id: 'prod_shan_4',
      sku: 'SHN-400',
      name: 'SHAN 4"',
      urduName: 'پائپ',
      category: 'Pipes',
      unit: 'Length',
      stockQty: 145,
      rate: 411,
      lowStockThreshold: 35,
      updatedAt: today,
    },
    {
      id: 'prod_hm_master_4',
      sku: 'HMM-400',
      name: 'HM MASTER CONDIUT 4"',
      urduName: 'پائپ',
      category: 'Master Conduit',
      unit: 'Length',
      stockQty: 62.5,
      rate: 311,
      lowStockThreshold: 25,
      updatedAt: today,
    },
    {
      id: 'prod_hm_master_3',
      sku: 'HMM-300',
      name: 'HM MASTER CONDIUT 3"',
      urduName: 'پائپ',
      category: 'Master Conduit',
      unit: 'Length',
      stockQty: 22,
      rate: 330,
      lowStockThreshold: 30,
      updatedAt: today,
    },
    {
      id: 'prod_hm_1_4',
      sku: 'HM-125',
      name: 'HM 1/4',
      urduName: 'پائپ',
      category: 'Conduit',
      unit: 'Length',
      stockQty: 120,
      rate: 420,
      lowStockThreshold: 30,
      updatedAt: today,
    },
    {
      id: 'prod_hm_1',
      sku: 'HM-100',
      name: 'HM 1"',
      urduName: 'پائپ',
      category: 'Conduit',
      unit: 'Length',
      stockQty: 95,
      rate: 420,
      lowStockThreshold: 25,
      updatedAt: today,
    },
    {
      id: 'prod_pp_11_2',
      sku: 'PP-150',
      name: 'PP 11/2',
      urduName: 'پائپ',
      category: 'Pipes',
      unit: 'Length',
      stockQty: 84,
      rate: 330,
      lowStockThreshold: 25,
      updatedAt: today,
    },
    {
      id: 'prod_ppr_elbow_25',
      sku: 'FIT-E25',
      name: 'PP-R Elbow 25mm',
      urduName: 'پی پی آر ایلبو 25 ملی میٹر',
      category: 'Fittings',
      unit: 'Pcs',
      stockQty: 420,
      rate: 78,
      lowStockThreshold: 100,
      updatedAt: today,
    },
    {
      id: 'prod_ppr_tee_32',
      sku: 'FIT-T32',
      name: 'PP-R Tee 32mm',
      urduName: 'پی پی آر ٹی 32 ملی میٹر',
      category: 'Fittings',
      unit: 'Pcs',
      stockQty: 55,
      rate: 145,
      lowStockThreshold: 80,
      updatedAt: today,
    },
    {
      id: 'prod_brass_union_1',
      sku: 'FIT-U10',
      name: 'Brass Union 1"',
      urduName: 'براس یونین 1 انچ',
      category: 'Fittings',
      unit: 'Pcs',
      stockQty: 0,
      rate: 620,
      lowStockThreshold: 25,
      updatedAt: today,
    },
    {
      id: 'prod_gate_valve_25',
      sku: 'VLV-G25',
      name: 'PPRC Gate Valve 25mm',
      urduName: 'پی پی آر سی گیٹ والو 25 ملی میٹر',
      category: 'Valves',
      unit: 'Pcs',
      stockQty: 74,
      rate: 940,
      lowStockThreshold: 20,
      updatedAt: today,
    },
    {
      id: 'prod_solvent_250',
      sku: 'ACC-S250',
      name: 'Solvent Cement 250ml',
      urduName: 'سالونٹ سیمنٹ 250 ایم ایل',
      category: 'Accessories',
      unit: 'Tin',
      stockQty: 18,
      rate: 430,
      lowStockThreshold: 30,
      updatedAt: today,
    },
  ];

  const byId = Object.fromEntries(products.map((p) => [p.id, p]));

  const parties: Party[] = [
    {
      id: 'party_raees',
      accountNo: '1006',
      type: 'customer',
      name: 'Raees Treaders',
      urduName: 'رئیس ٹریڈرز',
      contactPerson: 'Haji Raees Ahmed',
      phone: '0321-4456781',
      address: 'Hafizabad Road Market',
      city: 'Gujranwala',
      openingBalance: 18500,
      creditLimit: 250000,
      creditTermsDays: 0,
      notes: 'Regular bulk buyer of HM Conduit 4" and SHAN pipes. Prefers morning dispatch.',
      createdAt: createdStamp,
    },
    {
      id: 'party_madina',
      accountNo: '1007',
      type: 'customer',
      name: 'Al-Madina Sanitary Store',
      urduName: 'المدینہ سینیٹری سٹور',
      contactPerson: 'Muhammad Usman',
      phone: '0300-8421190',
      address: 'Main G.T. Road',
      city: 'Gujranwala',
      openingBalance: 0,
      creditLimit: 150000,
      creditTermsDays: 10,
      notes: 'Clears invoices via Meezan Bank transfer within 10 days.',
      createdAt: createdStamp,
    },
    {
      id: 'party_bilal',
      accountNo: '1008',
      type: 'customer',
      name: 'Bilal Hardware & Pipes',
      urduName: 'بلال ہارڈویئر اینڈ پائپس',
      contactPerson: 'Bilal Hassan',
      phone: '0333-4190822',
      address: 'Sialkot Road',
      city: 'Gujranwala',
      openingBalance: 12000,
      creditLimit: 100000,
      creditTermsDays: 7,
      notes: 'Orders weekly conduit and PP-R fittings bundles.',
      createdAt: createdStamp,
    },
    {
      id: 'party_shahbaz',
      accountNo: '2001',
      type: 'supplier',
      name: 'Asli Shahbaz Industry',
      urduName: 'اصلی شہباز انڈسٹری',
      contactPerson: 'Mian Shahbaz Ali Munawar',
      phone: '0300-9772456',
      address: 'Hafizabad Road',
      city: 'Gujranwala',
      openingBalance: 85000,
      creditLimit: 0,
      creditTermsDays: 15,
      notes: 'Primary factory supplier for ASI pumps, PVC pipes, and conduits.',
      createdAt: createdStamp,
    },
    {
      id: 'party_master',
      accountNo: '2002',
      type: 'supplier',
      name: 'Master Pipe Mills',
      urduName: 'ماسٹر پائپ ملز',
      contactPerson: 'Tariq Mahmood',
      phone: '055-3259044',
      address: 'Small Industrial Estate No. 2',
      city: 'Gujranwala',
      openingBalance: 0,
      creditLimit: 0,
      creditTermsDays: 15,
      notes: 'Supplier for Master Conduit and PP-R pipe batches.',
      createdAt: createdStamp,
    },
  ];

  // Inv No. 11: Exact match to user's attached invoice PDF (Rs. 113,592.50)
  const inv11Items = [
    makeLine('li_111', byId.prod_hm_conduit_4, 80, 411, 0, 0),
    makeLine('li_112', byId.prod_shan_4, 70, 411, 0, 0),
    makeLine('li_113', byId.prod_hm_master_4, 17.5, 311, 0, 0),
    makeLine('li_114', byId.prod_hm_master_3, 25, 330, 0, 0),
    makeLine('li_115', byId.prod_hm_1_4, 50, 420, 0, 0),
    makeLine('li_116', byId.prod_hm_1, 17.5, 420, 0, 0),
    makeLine('li_117', byId.prod_pp_11_2, 30, 330, 0, 0),
  ];
  const inv11Totals = calculateDocumentTotals(inv11Items);

  // Inv No. 12: Today's sale for Bilal Hardware & Pipes
  const inv12Items = [
    makeLine('li_121', byId.prod_hm_conduit_4, 40, 411, 0, 0),
    makeLine('li_122', byId.prod_gate_valve_25, 20, 940, 0, 0),
    makeLine('li_123', byId.prod_ppr_elbow_25, 100, 78, 0, 0),
  ];
  const inv12Totals = calculateDocumentTotals(inv12Items);

  // Inv No. 10: Yesterday's sale for Al-Madina Sanitary Store
  const inv10Items = [
    makeLine('li_101', byId.prod_shan_4, 50, 411, 0, 0),
    makeLine('li_102', byId.prod_pp_11_2, 40, 330, 0, 0),
    makeLine('li_103', byId.prod_solvent_250, 12, 430, 0, 0),
  ];
  const inv10Totals = calculateDocumentTotals(inv10Items);

  const invoices: Invoice[] = [
    {
      id: 'inv_11',
      invoiceNo: '11',
      customerId: 'party_raees',
      customerAccountNo: '1006',
      customerName: 'Raees Treaders',
      customerPhone: '0321-4456781',
      customerAddress: 'Hafizabad Road Market, Gujranwala',
      date: '2026-12-19',
      termsDays: 0,
      dueDate: calculateDueDate('2026-12-19', 0),
      items: inv11Items,
      ...inv11Totals,
      totalInWords: numberToWords(inv11Totals.total),
      notes: '',
      createdAt: '2026-12-19T11:15:00.000Z',
    },
    {
      id: 'inv_12',
      invoiceNo: '12',
      customerId: 'party_bilal',
      customerAccountNo: '1008',
      customerName: 'Bilal Hardware & Pipes',
      customerPhone: '0333-4190822',
      customerAddress: 'Sialkot Road, Gujranwala',
      date: today,
      termsDays: 7,
      dueDate: calculateDueDate(today, 7),
      items: inv12Items,
      ...inv12Totals,
      totalInWords: numberToWords(inv12Totals.total),
      notes: '',
      createdAt: `${today}T10:25:00.000Z`,
    },
    {
      id: 'inv_10',
      invoiceNo: '10',
      customerId: 'party_madina',
      customerAccountNo: '1007',
      customerName: 'Al-Madina Sanitary Store',
      customerPhone: '0300-8421190',
      customerAddress: 'Main G.T. Road, Gujranwala',
      date: yesterday,
      termsDays: 0,
      dueDate: calculateDueDate(yesterday, 0),
      items: inv10Items,
      ...inv10Totals,
      totalInWords: numberToWords(inv10Totals.total),
      notes: '',
      createdAt: `${yesterday}T14:40:00.000Z`,
    },
  ];

  const pur1Items = [
    makeLine('pi_101', byId.prod_hm_conduit_4, 200, 350, 0, 0),
    makeLine('pi_102', byId.prod_shan_4, 150, 350, 0, 0),
  ];
  const pur1Totals = calculateDocumentTotals(pur1Items);

  const pur2Items = [
    makeLine('pi_201', byId.prod_hm_master_4, 120, 265, 0, 0),
    makeLine('pi_202', byId.prod_pp_11_2, 100, 280, 0, 0),
  ];
  const pur2Totals = calculateDocumentTotals(pur2Items);

  const purchases: Purchase[] = [
    {
      id: 'pur_2002',
      billNo: 'PUR-2002',
      supplierId: 'party_master',
      supplierName: 'Master Pipe Mills',
      supplierRefNo: 'MPM-7741',
      date: threeDaysAgo,
      items: pur2Items,
      ...pur2Totals,
      notes: 'Received at godown #1.',
      createdAt: `${threeDaysAgo}T09:30:00.000Z`,
    },
    {
      id: 'pur_2001',
      billNo: 'PUR-2001',
      supplierId: 'party_shahbaz',
      supplierName: 'Asli Shahbaz Industry',
      supplierRefNo: 'ASI-9024',
      date: tenDaysAgo,
      items: pur1Items,
      ...pur1Totals,
      notes: 'Factory delivery.',
      createdAt: `${tenDaysAgo}T08:45:00.000Z`,
    },
  ];

  const payments: Payment[] = [
    {
      id: 'pay_3003',
      voucherNo: 'PAY-3003',
      partyId: 'party_madina',
      partyType: 'customer',
      partyName: 'Al-Madina Sanitary Store',
      date: yesterday,
      amount: 25000,
      mode: 'Bank Transfer',
      reference: 'MEEZAN-88412',
      notes: 'Part payment received.',
      createdAt: `${yesterday}T16:10:00.000Z`,
    },
    {
      id: 'pay_3002',
      voucherNo: 'PAY-3002',
      partyId: 'party_raees',
      partyType: 'customer',
      partyName: 'Raees Treaders',
      date: '2026-12-19',
      amount: 50000,
      mode: 'Cash',
      reference: 'Counter Slip #42',
      notes: 'Cash received against Inv No. 11.',
      createdAt: '2026-12-19T13:05:00.000Z',
    },
    {
      id: 'pay_3001',
      voucherNo: 'PAY-3001',
      partyId: 'party_shahbaz',
      partyType: 'supplier',
      partyName: 'Asli Shahbaz Industry',
      date: tenDaysAgo,
      amount: 120000,
      mode: 'Bank Transfer',
      reference: 'HBL-55109',
      notes: 'Factory settlement installment.',
      createdAt: `${tenDaysAgo}T15:00:00.000Z`,
    },
  ];

  return {
    version: STATE_VERSION,
    company: {
      name: 'H.M TRADERS',
      tagline: 'Deals In Asli Shahbaz Industry',
      address: 'Head Office: Hafizabad Road, Gujranwala',
      phones: '0300-9772456, 0334-4071172, 0333-4138605',
      email: 'ASI@industry.com',
      defaultTermsDays: 0,
      preparedByName: 'MIAN ANAS SHAHBAZ MUNAWAR',
      approvedByName: '',
      preparedByLabel: 'Prepared By',
      approvedByLabel: 'Approved By',
      logoDataUrl: null,
      letterheadDataUrl: DEFAULT_LETTERHEAD_PATH,
    },
    products,
    parties,
    invoices,
    purchases,
    payments,
  };
}
