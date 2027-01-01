import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AppState } from '../types/models';
import { createCleanInitialState } from '../store/seedData';
import {
  auditStaffEntriesTool,
  executeAdminAgentTool,
  getBrandProfitabilityTool,
  getDeadSlowStockTool,
  getPdcCashForecastTool,
  getPnlSummaryTool,
  getUdhaarAgingTool,
  searchCustomersTool,
  searchProductsTool,
} from '../services/adminAgentTools';
import {
  ADMIN_AGENT_FUNCTION_DECLARATIONS,
  buildAdminAgentSystemInstruction,
  handleAdminAgentHttpRequest,
} from '../../server/adminAgent.js';
import { buildWhatsAppShareUrl, normalizeWhatsAppPhone } from './whatsapp';
import { computeMinimalFirestoreUpdateFields } from './firestoreUpdateDiff';

function buildFixtureState(): AppState {
  const base = createCleanInitialState();
  return {
    ...base,
    company: {
      ...base.company,
      name: 'H.M TRADERS',
      maxStaffDiscountPercent: 10,
    },
    products: [
      {
        id: 'p_pipelar',
        code: 'PL-25',
        sku: 'PL-25',
        name: 'PIPELAR PPR-C Elbow 25mm',
        urduName: 'پائپلر البو 25 ایم ایم',
        brand: 'PIPELAR',
        category: 'Fittings',
        unit: 'Pcs',
        stockQty: 100,
        costPrice: 40,
        rate: 60,
        lowStockThreshold: 10,
        trackQuantity: true,
        defaultSaleDiscount: 5,
        updatedAt: '2026-04-01',
      },
      {
        id: 'p_sonex_slow',
        code: 'SNX-01',
        sku: 'SNX-01',
        name: 'SONEX Slow Mixer Chrome',
        urduName: 'سونیکس مکسر',
        brand: 'SONEX',
        category: 'Accessories',
        unit: 'Pcs',
        stockQty: 10,
        costPrice: 2000,
        rate: 3000,
        lowStockThreshold: 2,
        trackQuantity: true,
        defaultSaleDiscount: 0,
        updatedAt: '2026-01-01',
      },
      {
        id: 'p_untracked',
        code: 'UNT-01',
        sku: 'UNT-01',
        name: 'ASI Service Charge',
        urduName: '',
        brand: 'ASI',
        category: 'Accessories',
        unit: 'Pcs',
        stockQty: 50,
        costPrice: 100,
        rate: 0,
        lowStockThreshold: 0,
        trackQuantity: false,
        defaultSaleDiscount: 0,
        updatedAt: '2026-01-01',
      },
      // Add extra items to verify search cap <= 15
      ...Array.from({ length: 18 }, (_, i) => ({
        id: `p_extra_${i}`,
        code: `EX-${i + 1}`,
        sku: `EX-${i + 1}`,
        name: `PIPE Extra Item ${i + 1}`,
        urduName: '',
        brand: 'PIPELAR',
        category: 'Pipes',
        unit: 'Pcs',
        stockQty: 20 + i,
        costPrice: 50,
        rate: 80,
        lowStockThreshold: 5,
        trackQuantity: true,
        defaultSaleDiscount: 0,
        updatedAt: '2026-04-01',
      })),
    ],
    parties: [
      {
        id: 'c_ali',
        accountNo: '1001',
        type: 'customer',
        name: 'Ali Sanitary Store',
        urduName: '',
        phone: '03008813750',
        address: 'Gujranwala',
        city: 'Gujranwala',
        openingBalance: 0,
        creditTermsDays: 15,
        createdAt: '2025-11-01T00:00:00.000Z',
      },
      {
        id: 'c_bilal',
        accountNo: '1002',
        type: 'customer',
        name: 'Bilal Pipe Mart',
        urduName: '',
        phone: '03211234567',
        address: 'Lahore',
        city: 'Lahore',
        openingBalance: 0,
        creditTermsDays: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    invoices: [
      // Recent invoice (2026-04-10)
      {
        id: 'inv_1',
        invoiceNo: '1001',
        customerId: 'c_ali',
        customerAccountNo: '1001',
        customerName: 'Ali Sanitary Store',
        customerPhone: '03008813750',
        customerAddress: 'Gujranwala',
        date: '2026-04-10',
        termsDays: 15,
        dueDate: '2026-04-25',
        items: [
          {
            id: 'li_1',
            productId: 'p_pipelar',
            productName: 'PIPELAR PPR-C Elbow 25mm',
            urduName: 'پائپلر البو 25 ایم ایم',
            unit: 'Pcs',
            quantity: 10,
            rate: 60,
            taxPercent: 0,
            discountPercent: 10,
            discount: 60, // 10% > defaultSaleDiscount 5%
            amount: 540,
          },
        ],
        subTotal: 600,
        totalDiscount: 60,
        totalTax: 0,
        total: 540,
        totalInWords: 'Five Hundred Forty Rupees Only.',
        notes: '',
        createdBy: 'staff_1',
        createdByName: 'Usman',
        createdByRole: 'market',
        approvalStatus: 'pending',
        createdAt: '2026-04-10T10:00:00.000Z',
      },
      // Old overdue invoice (95 days overdue on 2026-04-15)
      {
        id: 'inv_old_90',
        invoiceNo: '900',
        customerId: 'c_ali',
        customerAccountNo: '1001',
        customerName: 'Ali Sanitary Store',
        customerPhone: '03008813750',
        customerAddress: 'Gujranwala',
        date: '2025-12-25',
        termsDays: 15,
        dueDate: '2026-01-10',
        items: [
          {
            id: 'li_old',
            productId: 'p_pipelar',
            productName: 'PIPELAR PPR-C Elbow 25mm',
            urduName: '',
            unit: 'Pcs',
            quantity: 50,
            rate: 60,
            taxPercent: 0,
            discountPercent: 0,
            discount: 0,
            amount: 3000,
          },
        ],
        subTotal: 3000,
        totalDiscount: 0,
        totalTax: 0,
        total: 3000,
        totalInWords: 'Three Thousand Rupees Only.',
        notes: '',
        createdBy: 'admin_1',
        createdByName: 'Admin',
        createdByRole: 'admin',
        approvalStatus: 'approved',
        createdAt: '2025-12-25T10:00:00.000Z',
      },
      // Negative-margin / zero-rate bill on 2026-04-11
      {
        id: 'inv_loss',
        invoiceNo: '1002',
        customerId: 'walk-in',
        customerAccountNo: 'Walk-in',
        customerName: 'Walk-in Cash Buyer',
        customerPhone: '',
        customerAddress: '',
        date: '2026-04-11',
        termsDays: 0,
        dueDate: '2026-04-11',
        items: [
          {
            id: 'li_loss',
            productId: 'p_pipelar',
            productName: 'PIPELAR PPR-C Elbow 25mm',
            urduName: '',
            unit: 'Pcs',
            quantity: 5,
            rate: 30, // below costPrice 40
            taxPercent: 0,
            discountPercent: 0,
            discount: 0,
            amount: 150,
          },
          {
            id: 'li_zero',
            productId: 'p_untracked',
            productName: 'ASI Service Charge',
            urduName: '',
            unit: 'Pcs',
            quantity: 1,
            rate: 0,
            taxPercent: 0,
            discountPercent: 0,
            discount: 0,
            amount: 0,
          },
        ],
        subTotal: 150,
        totalDiscount: 0,
        totalTax: 0,
        total: 150,
        totalInWords: 'One Hundred Fifty Rupees Only.',
        notes: '',
        createdBy: 'staff_2',
        createdByName: 'Ahmed',
        createdByRole: 'shop',
        approvalStatus: 'approved',
        createdAt: '2026-04-11T10:00:00.000Z',
      },
    ],
    salesReturns: [
      {
        id: 'sr_1',
        returnNo: 'SR-101',
        invoiceId: 'inv_1',
        invoiceNo: '1001',
        customerId: 'c_ali',
        customerName: 'Ali Sanitary Store',
        date: '2026-04-12',
        reason: 'Damaged',
        condition: 'damaged',
        items: [
          {
            id: 'li_sr',
            productId: 'p_pipelar',
            productName: 'PIPELAR PPR-C Elbow 25mm',
            urduName: '',
            unit: 'Pcs',
            quantity: 1,
            rate: 60,
            taxPercent: 0,
            discountPercent: 0,
            discount: 0,
            amount: 60,
          },
        ],
        total: 60,
        createdAt: '2026-04-12T00:00:00.000Z',
      },
    ],
    payments: [
      {
        id: 'pay_1',
        voucherNo: 'PAY-1',
        partyId: 'c_ali',
        partyType: 'customer',
        partyName: 'Ali Sanitary Store',
        date: '2026-04-12',
        amount: 200,
        mode: 'Cash',
        reference: '',
        notes: '',
        createdAt: '2026-04-12T00:00:00.000Z',
      },
    ],
    expenses: [
      {
        id: 'exp_1',
        voucherNo: 'EXP-1',
        date: '2026-04-10',
        category: 'Fuel / Transport',
        amount: 100,
        mode: 'Cash',
        description: 'Delivery bike',
        createdAt: '2026-04-10T00:00:00.000Z',
      },
    ],
    cheques: [
      {
        id: 'chq_1',
        chequeNo: 'CHQ-555',
        bankName: 'HBL',
        partyId: 'c_ali',
        partyType: 'customer',
        partyName: 'Ali Sanitary Store',
        direction: 'received',
        amount: 50000,
        issueDate: '2026-04-01',
        dueDate: '2026-04-22',
        status: 'Pending',
        remarks: '',
        createdAt: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 'chq_2',
        chequeNo: 'CHQ-888',
        bankName: 'Meezan',
        partyId: 'sup_1',
        partyType: 'supplier',
        partyName: 'ASI Factory',
        direction: 'issued',
        amount: 15000,
        issueDate: '2026-04-01',
        dueDate: '2026-04-25',
        status: 'Pending',
        remarks: '',
        createdAt: '2026-04-01T00:00:00.000Z',
      },
    ],
  };
}

describe('Agentic CFO deterministic accounting tools', () => {
  const today = '2026-04-15';

  it('search_products matches English/Urdu/SKU and strictly caps to 15 results', () => {
    const state = buildFixtureState();
    const urduMatches = searchProductsTool(state, { query: 'پائپلر' });
    assert.equal(urduMatches[0]?.id, 'p_pipelar');
    assert.equal(urduMatches[0]?.salePrice, 60);
    assert.equal(urduMatches[0]?.purchasePrice, 40);

    const capped = searchProductsTool(state, { query: 'PIPE', brand: 'PIPELAR', inStockOnly: true });
    assert.equal(capped.length, 15);
  });

  it('search_customers returns exact udhaar balance and last invoice date', () => {
    const state = buildFixtureState();
    const matches = searchCustomersTool(state, { query: '03008813750' });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].id, 'c_ali');
    // 540 + 3000 - 60 (return) - 200 (payment) = 3280
    assert.equal(matches[0].balance, 3280);
    assert.equal(matches[0].lastInvoiceDate, '2026-04-10');
  });

  it('get_pnl_summary computes exact PKR sales, COGS, gross/net profit, and cash vs credit split', () => {
    const state = buildFixtureState();
    const pnl = getPnlSummaryTool(state, { fromDate: '2026-04-01', toDate: '2026-04-30' }, today);
    // Sales: 540 + 150 = 690; Returns: 60; NetSales: 630
    assert.equal(pnl.totalSales, 690);
    assert.equal(pnl.salesReturns, 60);
    assert.equal(pnl.netSales, 630);
    // COGS: (10*40) + (5*40 + 1*100) - (1*40) = 660
    assert.equal(pnl.cogs, 660);
    assert.equal(pnl.grossProfit, -30);
    assert.equal(pnl.expenses, 100);
    assert.equal(pnl.netProfit, -130);
    assert.equal(pnl.cashVsCreditSplit.walkInCashSales, 150);
    assert.equal(pnl.cashVsCreditSplit.customerCashReceipts, 200);
  });

  it('get_udhaar_aging buckets FIFO overdue into 30/60/90+ days', () => {
    const state = buildFixtureState();
    const aging = getUdhaarAgingTool(state, { minDaysOverdue: 30 }, today);
    assert.equal(aging.totalOverdueParties, 1);
    // 3000 - 60 return - 200 payment = 2740 unpaid on 95-days-overdue invoice
    assert.equal(aging.bucketTotals.days90Plus, 2740);
    assert.equal(aging.parties[0].name, 'Ali Sanitary Store');
    assert.equal(aging.parties[0].maxDaysOverdue, 95);
  });

  it('get_pdc_cash_forecast returns upcoming cash inflow and outflow', () => {
    const state = buildFixtureState();
    const pdc = getPdcCashForecastTool(state, { daysAhead: 30 }, today);
    assert.equal(pdc.expectedCashInflow, 50000);
    assert.equal(pdc.expectedCashOutflow, 15000);
    assert.equal(pdc.netPdcForecast, 35000);
  });

  it('get_brand_profitability aggregates revenue, COGS, margin %, and volume per brand', () => {
    const state = buildFixtureState();
    const report = getBrandProfitabilityTool(state, { fromDate: '2026-04-01', toDate: '2026-04-30' });
    const pipelar = report.brands.find((b) => b.brand === 'PIPELAR');
    assert.ok(pipelar);
    // 540 + 150 - 60 = 630; volume = 10 + 5 - 1 = 14
    assert.equal(pipelar.revenue, 630);
    assert.equal(pipelar.unitVolume, 14);
    assert.equal(pipelar.cogs, 560);
    assert.equal(pipelar.grossProfit, 70);
  });

  it('get_dead_slow_stock excludes untracked items and computes blocked capital', () => {
    const state = buildFixtureState();
    const slow = getDeadSlowStockTool(state, { daysUnsold: 60 }, today);
    assert.ok(slow.items.some((i) => i.id === 'p_sonex_slow'));
    assert.equal(slow.items.some((i) => i.id === 'p_untracked'), false);
    const sonex = slow.items.find((i) => i.id === 'p_sonex_slow');
    assert.equal(sonex?.blockedCapitalCostPkr, 20000);
  });

  it('audit_staff_entries flags pending entries, excess discounts, zero-rate & negative-margin bills', () => {
    const state = buildFixtureState();
    const audit = auditStaffEntriesTool(state, { fromDate: '2026-04-01', toDate: '2026-04-30' });
    assert.equal(audit.pendingCount, 1);
    assert.equal(audit.pendingApprovals[0].refNo, 'Inv #1001');
    assert.equal(audit.excessDiscountFlags.length, 1);
    assert.equal(audit.excessDiscountFlags[0].appliedDiscountPercent, 10);
    assert.equal(audit.zeroRateOrNegativeMarginFlags.length, 2);
    assert.ok(audit.zeroRateOrNegativeMarginFlags.some((f) => f.reason === 'negative_margin'));
    assert.ok(audit.zeroRateOrNegativeMarginFlags.some((f) => f.reason === 'zero_rate'));
  });
});

describe('Approval-gated proposals & hard prohibitions', () => {
  const today = '2026-04-15';

  it('propose_sales_invoice auto-fills salePrice, excludes GST/FBR, blocks missing rate & oversell', () => {
    const state = buildFixtureState();

    const ok = executeAdminAgentTool(
      state,
      'propose_sales_invoice',
      {
        customerName: 'Ali Sanitary Store',
        items: [{ productId: 'p_pipelar', quantity: 5 }],
      },
      today,
    );
    assert.equal(ok.proposal?.kind, 'sales_invoice');
    if (ok.proposal?.kind === 'sales_invoice') {
      assert.equal(ok.proposal.data.total, 285); // 5 * 60 = 300 minus 5% defaultSaleDiscount = 285
      assert.equal(ok.proposal.data.items[0].taxPercent, 0);
      assert.equal(ok.proposal.data.customerPhone, '03008813750');
      assert.equal(normalizeWhatsAppPhone(ok.proposal.data.customerPhone), '923008813750');
      assert.match(buildWhatsAppShareUrl(ok.proposal.data.customerPhone, 'Hi'), /^https:\/\/wa\.me\/923008813750\?text=/);
    }

    const zeroRate = executeAdminAgentTool(
      state,
      'propose_sales_invoice',
      {
        customerName: 'Walk-in',
        items: [{ productId: 'p_untracked', quantity: 1 }],
      },
      today,
    );
    assert.equal(zeroRate.observation.ok, false);
    assert.equal(zeroRate.observation.needsRateFromAdmin, true);

    const oversell = executeAdminAgentTool(
      state,
      'propose_sales_invoice',
      {
        customerName: 'Walk-in',
        items: [{ productId: 'p_pipelar', quantity: 999 }],
      },
      today,
    );
    assert.equal(oversell.observation.ok, false);
    assert.match(String(oversell.observation.error), /Insufficient stock/);
  });

  it('propose_approve_staff_entry & propose_adjust_stock build valid confirmation cards', () => {
    const state = buildFixtureState();
    const approve = executeAdminAgentTool(
      state,
      'propose_approve_staff_entry',
      { collection: 'invoices', recordId: 'inv_1' },
      today,
    );
    assert.equal(approve.proposal?.kind, 'approve_staff_entry');

    const stock = executeAdminAgentTool(
      state,
      'propose_adjust_stock',
      { productId: 'p_pipelar', deltaQty: -5, reason: 'Damaged in store' },
      today,
    );
    assert.equal(stock.proposal?.kind, 'adjust_stock');
    if (stock.proposal?.kind === 'adjust_stock') {
      assert.equal(stock.proposal.data.currentQty, 100);
      assert.equal(stock.proposal.data.newQty, 95);
    }

    const diff = computeMinimalFirestoreUpdateFields(
      'products',
      { stockQty: 100, rate: 60, updatedDate: '2026-04-01' },
      { stockQty: 95, rate: 60, updatedDate: '2026-04-15' },
      true,
    );
    assert.deepEqual(diff, { stockQty: 95, updatedDate: '2026-04-15' });
  });

  it('exposes ZERO delete/remove/wipe tools and blocks any attempted delete call', () => {
    for (const decl of ADMIN_AGENT_FUNCTION_DECLARATIONS) {
      const n = String(decl.name || '').toLowerCase();
      assert.equal(n.includes('delete'), false, `Prohibited delete tool: ${decl.name}`);
      assert.equal(n.includes('remove'), false, `Prohibited remove tool: ${decl.name}`);
      assert.equal(n.includes('wipe'), false, `Prohibited wipe tool: ${decl.name}`);
    }

    const blocked = executeAdminAgentTool(buildFixtureState(), 'delete_invoice', { id: 'inv_1' });
    assert.equal(blocked.observation.ok, false);
    assert.match(String(blocked.observation.error), /zero delete/i);
  });
});

describe('/api/admin-agent backend double-lock & zero fake-save prompt', () => {
  it('returns HTTP 403 when token is missing or caller is ceo/office/shop/market/inactive', async () => {
    const makeRes = () => {
      const out: { status?: number; body?: Record<string, unknown> } = {};
      return {
        out,
        res: {
          status(code: number) {
            out.status = code;
            return this;
          },
          json(body: Record<string, unknown>) {
            out.body = body;
            return this;
          },
        },
      };
    };

    // Missing Authorization header
    const missing = makeRes();
    await handleAdminAgentHttpRequest({ method: 'POST', headers: {}, body: { contents: [] } }, missing.res);
    assert.equal(missing.out.status, 403);

    // Non-admin roles + inactive admin
    for (const profile of [
      { uid: 'u1', role: 'ceo', active: true },
      { uid: 'u2', role: 'office', active: true },
      { uid: 'u3', role: 'shop', active: true },
      { uid: 'u4', role: 'market', active: true },
      { uid: 'u5', role: 'staff', active: true },
      { uid: 'u6', role: 'admin', active: false },
    ]) {
      const m = makeRes();
      await handleAdminAgentHttpRequest(
        { method: 'POST', headers: { authorization: 'Bearer test' }, body: { contents: [] } },
        m.res,
        { verifyAdminFn: async () => profile },
      );
      assert.equal(m.out.status, 403, `Expected 403 for ${profile.role} active=${profile.active}`);
    }

    // Active admin passes auth gate and gets 200 from step handler
    const ok = makeRes();
    await handleAdminAgentHttpRequest(
      { method: 'POST', headers: { authorization: 'Bearer ok' }, body: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] } },
      ok.res,
      {
        verifyAdminFn: async () => ({ uid: 'admin_1', role: 'admin', active: true }),
        runStepFn: async () => ({ ok: true, replyText: 'Salam', toolCalls: [], modelContent: null }),
      },
    );
    assert.equal(ok.out.status, 200);
    assert.equal(ok.out.body?.replyText, 'Salam');
  });

  it('embeds explicit Zero Fake-Save guardrail in system instruction', () => {
    const prompt = buildAdminAgentSystemInstruction({ todayIso: '2026-04-15' });
    assert.match(prompt, /ZERO FAKE-SAVE/i);
    assert.match(prompt, /NEVER claim an invoice, stock adjustment, or staff approval was saved/i);
    assert.match(prompt, /NO delete\/remove\/wipe tools/i);
  });
});
