import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AppState, Party, Product } from '../types/models';
import { createSeedState } from '../store/seedData';
import { saveProduct } from '../store/stateActions';
import {
  fuzzyMatchParty,
  fuzzyMatchProduct,
  matchScannedBillToCatalog,
} from './aiBillMatcher';
import {
  ASSISTANT_STARTER_PROMPTS,
  buildAssistantBusinessContext,
  serializeAssistantContext,
} from './aiBusinessContext';

const CATALOG: Product[] = [
  {
    id: 'p1',
    code: 'PL-ELB-25',
    sku: 'PL-ELB-25',
    name: 'PIPELAR PPR-C Elbow 25mm',
    urduName: 'پائپلر پی پی آر سی البو 25 ایم ایم',
    brand: 'PIPELAR',
    packing: '50 Pcs/Bag',
    category: 'Fittings',
    unit: 'Pcs',
    stockQty: 120,
    costPrice: 45,
    rate: 60,
    lowStockThreshold: 20,
    updatedAt: '2026-03-01',
  },
  {
    id: 'p2',
    code: 'PL-ELB-32',
    sku: 'PL-ELB-32',
    name: 'PIPELAR PPR-C Elbow 32mm',
    urduName: 'پائپلر پی پی آر سی البو 32 ایم ایم',
    brand: 'PIPELAR',
    packing: '40 Pcs/Bag',
    category: 'Fittings',
    unit: 'Pcs',
    stockQty: 80,
    costPrice: 70,
    rate: 95,
    lowStockThreshold: 15,
    updatedAt: '2026-03-01',
  },
  {
    id: 'p3',
    code: 'SNX-MIX-01',
    sku: 'SNX-MIX-01',
    name: 'SONEX Basin Mixer Chrome',
    urduName: 'سونیکس بیسن مکسر کروم',
    brand: 'SONEX',
    packing: '1 Pc/Box',
    category: 'Accessories',
    unit: 'Pcs',
    stockQty: 18,
    costPrice: 3200,
    rate: 4100,
    lowStockThreshold: 5,
    updatedAt: '2026-03-01',
  },
];

const PARTIES: Party[] = [
  {
    id: 'sup1',
    accountNo: '2001',
    type: 'supplier',
    name: 'Asli Shahbaz Industry Pvt Ltd',
    urduName: 'اصلی شہباز انڈسٹری',
    contactPerson: 'Haji Imran',
    phone: '03001112233',
    address: 'Gujranwala',
    city: 'Gujranwala',
    openingBalance: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'cust1',
    accountNo: '1001',
    type: 'customer',
    name: 'Al-Noor Sanitary Store',
    urduName: 'النور سینیٹری اسٹور',
    contactPerson: 'Bilal',
    phone: '03214445566',
    address: 'Hall Road',
    city: 'Lahore',
    openingBalance: 145000,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('AI Bill Fuzzy Matching', () => {
  it('matches exact Product Code with high confidence regardless of punctuation or casing', () => {
    const res = fuzzyMatchProduct(
      { rawName: 'Elbow', urduName: '', brand: '', productCode: 'pl_elb_25' },
      CATALOG,
    );
    assert.equal(res.product?.id, 'p1');
    assert.equal(res.confidence, 'high');
    assert.equal(res.score, 100);
  });

  it('distinguishes pipe/fitting sizes cleanly when matching Brand + English name', () => {
    const res25 = fuzzyMatchProduct(
      { rawName: 'PPR-C Elbow 25mm', urduName: '', brand: 'PIPELAR', productCode: '' },
      CATALOG,
    );
    const res32 = fuzzyMatchProduct(
      { rawName: 'PPR-C Elbow 32mm', urduName: '', brand: 'PIPELAR', productCode: '' },
      CATALOG,
    );
    assert.equal(res25.product?.id, 'p1');
    assert.equal(res32.product?.id, 'p2');
  });

  it('matches items written in Urdu script against catalog urduName', () => {
    const res = fuzzyMatchProduct(
      { rawName: '', urduName: 'سونیکس بیسن مکسر کروم', brand: '', productCode: '' },
      CATALOG,
    );
    assert.equal(res.product?.id, 'p3');
    assert.equal(res.confidence, 'high');
  });

  it('flags unknown products cleanly as unmatched with createAsNew=true', () => {
    const draft = matchScannedBillToCatalog(
      {
        partyName: 'Shahbaz Industry',
        date: '2026-04-10',
        invoiceNo: 'ASI-554',
        notes: 'Bilti paid',
        items: [
          {
            rawName: 'PIPELAR PPR-C Elbow 25mm',
            urduName: '',
            brand: 'PIPELAR',
            productCode: '',
            unit: 'Pcs',
            quantity: 20,
            rate: 44,
            discount: 0,
          },
          {
            rawName: 'Italian Jacuzzi Steam Unit 5000W',
            urduName: '',
            brand: 'LUXURY',
            productCode: 'LUX-999',
            unit: 'Set',
            quantity: 1,
            rate: 85000,
            discount: 0,
          },
        ],
      },
      CATALOG,
      PARTIES,
      'purchase',
    );

    assert.equal(draft.matchedPartyId, 'sup1');
    assert.equal(draft.items.length, 2);
    assert.equal(draft.items[0].matchedProductId, 'p1');
    assert.equal(draft.items[0].createAsNew, false);
    assert.equal(draft.items[1].matchedProductId, '');
    assert.equal(draft.items[1].createAsNew, true);
  });

  it('fuzzy matches customer names for sales slips', () => {
    const match = fuzzyMatchParty('Al Noor Sanitary', PARTIES, 'customer');
    assert.equal(match.party?.id, 'cust1');
    assert.equal(match.confidence, 'high');
  });
});

describe('H.M AI Business Assistant Context & Staff Mode Redaction', () => {
  it('provides all 4 requested starter prompts', () => {
    assert.equal(ASSISTANT_STARTER_PROMPTS.length, 4);
    assert.ok(ASSISTANT_STARTER_PROMPTS.some((p) => p.includes('PIPELAR') && p.includes('SONEX')));
    assert.ok(ASSISTANT_STARTER_PROMPTS.some((p) => p.includes('1 lakh')));
  });

  it('includes profit, COGS, cost values, and purchases in Owner Mode', () => {
    const state = createSeedState();
    const today = '2026-04-12';
    const ctx = buildAssistantBusinessContext(state, 'owner', today);

    assert.equal(ctx.accessMode, 'owner');
    assert.equal(typeof ctx.thisMonth.grossProfit, 'number');
    assert.equal(typeof ctx.thisMonth.netProfit, 'number');
    assert.equal(typeof ctx.allTimeSummary.grossMarginPercent, 'number');
    assert.equal(typeof ctx.inventory.totalStockCostValue, 'number');
    assert.ok(Array.isArray(ctx.recentPurchases));
    assert.equal(ctx.redactedFields, undefined);
  });

  it('strictly excludes all profit margins, cost prices, COGS, and purchase bills in Staff Mode', () => {
    const base = createSeedState();
    const state: AppState = {
      ...base,
      parties: [
        ...base.parties,
        {
          id: 'cust_big',
          accountNo: '1099',
          type: 'customer',
          name: 'Mega Sanitary Mart',
          urduName: '',
          phone: '03009998877',
          address: 'Main Blvd',
          city: 'Lahore',
          openingBalance: 185000,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      cheques: [
        ...(base.cheques ?? []),
        {
          id: 'chq_week',
          chequeNo: 'CHQ-778899',
          bankName: 'Meezan Bank',
          partyId: 'cust_big',
          partyType: 'customer',
          partyName: 'Mega Sanitary Mart',
          direction: 'received',
          amount: 55000,
          issueDate: '2026-04-10',
          dueDate: '2026-04-15',
          status: 'Pending',
          remarks: '',
          createdAt: '2026-04-10T00:00:00.000Z',
        },
      ],
    };

    const staffCtx = buildAssistantBusinessContext(state, 'staff', '2026-04-12');
    const serialized = serializeAssistantContext(staffCtx);

    assert.equal(staffCtx.accessMode, 'staff');
    assert.ok(Array.isArray(staffCtx.redactedFields) && staffCtx.redactedFields.length > 0);
    assert.equal(staffCtx.recentPurchases, undefined);
    assert.equal(staffCtx.inventory.totalStockCostValue, undefined);
    assert.equal(staffCtx.thisMonth.grossProfit, undefined);
    assert.equal(staffCtx.thisMonth.netProfit, undefined);
    assert.equal(staffCtx.thisMonth.estimatedCogs, undefined);
    assert.equal(staffCtx.thisMonth.totalPurchases, undefined);

    // Ensure sensitive keys never appear anywhere in the serialized payload sent to Gemini
    for (const forbiddenKey of [
      '"grossProfit"',
      '"grossMarginPercent"',
      '"netProfit"',
      '"estimatedCogs"',
      '"cogs"',
      '"stockCostValue"',
      '"totalStockCostValue"',
      '"totalPurchases"',
      '"recentPurchases"',
      '"thisMonthGrossProfit"',
      '"allTimeGrossProfit"',
      '"costPrice"',
    ]) {
      assert.equal(
        serialized.includes(forbiddenKey),
        false,
        `Staff Mode context must NOT include ${forbiddenKey}`,
      );
    }

    // Operational counter data remains intact
    assert.ok(
      staffCtx.receivables.customersWithBalanceOver100k.some((c) => c.name === 'Mega Sanitary Mart'),
    );
    assert.ok(
      staffCtx.chequesPdc.dueThisWeekOrOverdue.some((c) => c.chequeNo === 'CHQ-778899'),
    );
  });
});

describe('Product Thumbnail Persistence', () => {
  it('stores valid image data URLs and rejects invalid non-image strings', () => {
    const state = createSeedState();
    const fakeThumb = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
    const { state: s1, product: p1 } = saveProduct(state, {
      sku: 'TH-100',
      name: 'Brass Valve 1"',
      urduName: '',
      brand: 'HM',
      category: 'Valves',
      unit: 'Pcs',
      stockQty: 15,
      rate: 650,
      lowStockThreshold: 5,
      thumbnailDataUrl: fakeThumb,
    });
    assert.equal(p1.thumbnailDataUrl, fakeThumb);

    const { product: p2 } = saveProduct(s1, {
      sku: 'TH-101',
      name: 'Invalid Thumb Item',
      urduName: '',
      category: 'Valves',
      unit: 'Pcs',
      stockQty: 5,
      rate: 200,
      lowStockThreshold: 2,
      thumbnailDataUrl: 'javascript:alert(1)',
    });
    assert.equal(p2.thumbnailDataUrl, '');
  });
});
