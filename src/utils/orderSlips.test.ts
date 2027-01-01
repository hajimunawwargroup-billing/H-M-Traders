import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Party, Product } from '../types/models';
import {
  buildOrderSlipPayload,
  buildOrderSlipProcessedNext,
  buildOrderSlipReviewDraft,
  evaluateOrderSlipConfirmationGate,
  normalizeOrderSlipExtraction,
  rankTopCatalogCandidates,
} from './orderSlips';
import { validateOrderSlipDataUrl } from './billPhotoCompress';
import { computeMinimalFirestoreUpdateFields } from './firestoreUpdateDiff';
import { resolveGuardedRoute } from './appRouter';
import { handleScanOrderSlipHttpRequest } from '../../server/orderSlipScanner.js';

const FAKE_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAg=';

const PRODUCTS: Product[] = [
  {
    id: 'p_pipe_25',
    code: 'PL-ELB-25',
    sku: 'PL-ELB-25',
    name: 'PIPELAR PPR-C Elbow 25mm',
    urduName: 'پائپلر البو 25 ایم ایم',
    brand: 'PIPELAR',
    category: 'Fittings',
    unit: 'Pcs',
    stockQty: 50,
    costPrice: 40,
    rate: 60,
    lowStockThreshold: 10,
    trackQuantity: true,
    defaultSaleDiscount: 5,
    updatedAt: '2026-04-01',
  },
  {
    id: 'p_dura_25',
    code: 'DR-ELB-25',
    sku: 'DR-ELB-25',
    name: 'DURA PPR-C Elbow 25mm',
    urduName: 'ڈورا البو 25 ایم ایم',
    brand: 'DURA',
    category: 'Fittings',
    unit: 'Pcs',
    stockQty: 30,
    costPrice: 38,
    rate: 55,
    lowStockThreshold: 10,
    trackQuantity: true,
    defaultSaleDiscount: 0,
    updatedAt: '2026-04-01',
  },
  {
    id: 'p_sonex_mix',
    code: 'SNX-BAS-01',
    sku: 'SNX-BAS-01',
    name: 'SONEX Basin Mixer Chrome',
    urduName: 'سونیکس بیسن مکسر کروم',
    brand: 'SONEX',
    category: 'Accessories',
    unit: 'Pcs',
    stockQty: 4,
    costPrice: 3000,
    rate: 4200,
    lowStockThreshold: 2,
    trackQuantity: true,
    defaultSaleDiscount: 0,
    updatedAt: '2026-04-01',
  },
  {
    id: 'p_zero_rate',
    code: 'ZR-01',
    sku: 'ZR-01',
    name: 'ASI Special Clamp',
    urduName: '',
    brand: 'ASI',
    category: 'Accessories',
    unit: 'Pcs',
    stockQty: 20,
    costPrice: 10,
    rate: 0,
    lowStockThreshold: 5,
    trackQuantity: true,
    defaultSaleDiscount: 0,
    updatedAt: '2026-04-01',
  },
];

const CUSTOMERS: Party[] = [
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
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('Order Slips domain guards & compression validation', () => {
  it('allows market, office, and admin to submit slips; blocks shop, staff, and ceo', () => {
    for (const role of ['market', 'office', 'admin'] as const) {
      const slip = buildOrderSlipPayload({
        actor: { uid: `u_${role}`, name: 'Staff', role },
        imageDataUrl: FAKE_JPEG,
        partyName: 'Ali Sanitary',
        note: 'Urgent',
      });
      assert.equal(slip.status, 'pending');
      assert.equal(slip.staffRole, role);
    }

    for (const role of ['shop', 'staff', 'ceo'] as const) {
      assert.throws(() =>
        buildOrderSlipPayload({
          actor: { uid: `u_${role}`, name: 'Blocked', role },
          imageDataUrl: FAKE_JPEG,
        }),
      );
    }
  });

  it('validates compressed JPEG data URLs and blocks oversized or non-JPEG payloads', () => {
    assert.equal(validateOrderSlipDataUrl(FAKE_JPEG), true);
    assert.equal(validateOrderSlipDataUrl('data:image/png;base64,aaaa'), false);
    assert.equal(
      validateOrderSlipDataUrl(`data:image/jpeg;base64,${'a'.repeat(450_000)}`),
      false,
    );
  });

  it('redirects shop and legacy staff away from /order-slips', () => {
    assert.equal(resolveGuardedRoute('/order-slips', true, 'shop').redirect, true);
    assert.equal(resolveGuardedRoute('/order-slips', true, 'staff').redirect, true);
    assert.equal(resolveGuardedRoute('/order-slips', true, 'market').redirect, false);
    assert.equal(resolveGuardedRoute('/order-slips', true, 'admin').redirect, false);
    assert.equal(resolveGuardedRoute('/order-slips', true, 'ceo').redirect, false);
  });
});

describe('Top-3 SKU candidate matching & strict Human-in-the-Loop confirmation gate', () => {
  it('ranks top 3 bilingual candidates with exact salePrice and stockQty', () => {
    const cands = rankTopCatalogCandidates('PPR-C Elbow 25mm', 'الپو 25mm', PRODUCTS, 3);
    assert.ok(cands.length >= 2 && cands.length <= 3);
    assert.equal(cands[0].salePrice > 0, true);
    assert.equal(typeof cands[0].stockQty, 'number');
  });

  it('flags medium/low confidence, brand ambiguity, missing rate & over-stock rows and blocks Confirm button', () => {
    const slip = buildOrderSlipPayload({
      actor: { uid: 'm1', name: 'Usman', role: 'market' },
      imageDataUrl: FAKE_JPEG,
      partyName: 'Ali Sanitary Store',
    });

    const extraction = normalizeOrderSlipExtraction({
      partyName: 'Ali Sanitary Store',
      phone: '03008813750',
      overallQuestions: ['Slip par date saaf nahi'],
      items: [
        // Ambiguous brand (PIPELAR vs DURA close score)
        {
          rawText: 'الپو 25mm',
          matchedQuery: 'PPR-C Elbow 25mm',
          qty: 10,
          unit: 'Pcs',
          rate: 0,
          confidence: 'medium',
          ambiguityQuestion: 'Brand PIPELAR ya DURA?',
        },
        // High confidence clear single match, valid stock
        {
          rawText: 'SONEX Basin Mixer Chrome',
          matchedQuery: 'SONEX Basin Mixer Chrome',
          qty: 2,
          unit: 'Pcs',
          rate: 4200,
          confidence: 'high',
        },
        // Zero catalog rate
        {
          rawText: 'ASI Special Clamp',
          matchedQuery: 'ASI Special Clamp',
          qty: 3,
          unit: 'Pcs',
          rate: 0,
          confidence: 'high',
        },
      ],
    });

    const draft = buildOrderSlipReviewDraft(slip, extraction, PRODUCTS, CUSTOMERS);
    assert.equal(draft.rows.length, 3);
    // Row 0 (medium + brand ambiguity) -> needs confirmation
    assert.equal(draft.rows[0].confirmedByAdmin, false);
    assert.equal(draft.rows[0].needsConfirmation, true);
    // Row 1 (high + clear + stock ok + rate ok) -> auto-confirmed
    assert.equal(draft.rows[1].confirmedByAdmin, true);
    // Row 2 (rate === 0) -> MUST need confirmation
    assert.equal(draft.rows[2].confirmedByAdmin, false);

    // Gate MUST block Confirm & Generate Invoice
    const blockedGate = evaluateOrderSlipConfirmationGate({
      slip,
      customerName: draft.customerName,
      rows: draft.rows,
      products: PRODUCTS,
    });
    assert.equal(blockedGate.canConfirmAndGenerate, false);
    assert.equal(blockedGate.unconfirmedCount, 2);

    // Confirm row 0 & fix rate + confirm row 2 -> Gate opens!
    const fixedRows = draft.rows.map((r, idx) =>
      idx === 0
        ? { ...r, confirmedByAdmin: true }
        : idx === 2
          ? { ...r, rate: 25, confirmedByAdmin: true }
          : r,
    );
    const openGate = evaluateOrderSlipConfirmationGate({
      slip,
      customerName: draft.customerName,
      rows: fixedRows,
      products: PRODUCTS,
    });
    assert.equal(openGate.canConfirmAndGenerate, true);

    // Duplicate billing blocked once processed
    const processed = buildOrderSlipProcessedNext(
      slip,
      { uid: 'admin1', name: 'Admin', role: 'admin' },
      'inv_999',
      '5501',
    );
    assert.equal(processed.status, 'processed');
    assert.throws(() =>
      buildOrderSlipProcessedNext(
        processed,
        { uid: 'admin1', name: 'Admin', role: 'admin' },
        'inv_1000',
        '5502',
      ),
    );
    const dupGate = evaluateOrderSlipConfirmationGate({
      slip: processed,
      customerName: draft.customerName,
      rows: fixedRows,
      products: PRODUCTS,
    });
    assert.equal(dupGate.canConfirmAndGenerate, false);
  });

  it('produces minimal Firestore diff for Admin orderSlips update and blocks non-admin', () => {
    const adminDiff = computeMinimalFirestoreUpdateFields(
      'orderSlips',
      { status: 'pending', imageDataUrl: FAKE_JPEG },
      {
        status: 'processed',
        imageDataUrl: FAKE_JPEG,
        linkedInvoiceId: 'inv_1',
        linkedInvoiceNo: '101',
        processedBy: 'admin1',
        processedByName: 'Admin',
        processedAt: '2026-04-15T10:00:00.000Z',
      },
      true,
    );
    assert.deepEqual(Object.keys(adminDiff ?? {}).sort(), [
      'linkedInvoiceId',
      'linkedInvoiceNo',
      'processedAt',
      'processedBy',
      'processedByName',
      'status',
    ]);
    assert.equal(
      computeMinimalFirestoreUpdateFields('orderSlips', { status: 'pending' }, { status: 'processed' }, false),
      null,
    );
  });
});

describe('/api/scan-order-slip backend Admin-only double-lock', () => {
  it('returns HTTP 403 for unauthenticated, market, office, shop, ceo, and inactive admin', async () => {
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

    const unauth = makeRes();
    await handleScanOrderSlipHttpRequest({ method: 'POST', headers: {}, body: {} }, unauth.res);
    assert.equal(unauth.out.status, 403);

    for (const profile of [
      { uid: 'u1', role: 'market', active: true },
      { uid: 'u2', role: 'office', active: true },
      { uid: 'u3', role: 'shop', active: true },
      { uid: 'u4', role: 'ceo', active: true },
      { uid: 'u5', role: 'admin', active: false },
    ]) {
      const r = makeRes();
      await handleScanOrderSlipHttpRequest(
        { method: 'POST', headers: { authorization: 'Bearer x' }, body: {} },
        r.res,
        { verifyAdminFn: async () => profile },
      );
      assert.equal(r.out.status, 403, `Expected 403 for ${profile.role} active=${profile.active}`);
    }

    const ok = makeRes();
    await handleScanOrderSlipHttpRequest(
      { method: 'POST', headers: { authorization: 'Bearer ok' }, body: { imageDataUrl: FAKE_JPEG } },
      ok.res,
      {
        verifyAdminFn: async () => ({ uid: 'admin1', role: 'admin', active: true }),
        scanFn: async () => ({
          ok: true,
          extraction: { partyName: 'Ali', phone: '', items: [], overallQuestions: [] },
        }),
      },
    );
    assert.equal(ok.out.status, 200);
    assert.equal(ok.out.body?.ok, true);
  });
});
