import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  MAX_DIAGNOSTIC_ENTRIES,
  buildDiagnosticReportText,
  clearClientDiagnostics,
  getClientDiagnostics,
  recordClientDiagnostic,
  sanitizeDiagnosticContext,
  sanitizeDiagnosticText,
} from './clientDiagnostics';

describe('clientDiagnostics', () => {
  beforeEach(() => {
    clearClientDiagnostics();
  });

  it('caps the ring buffer at MAX_DIAGNOSTIC_ENTRIES keeping newest first', () => {
    assert.equal(MAX_DIAGNOSTIC_ENTRIES, 50);

    for (let i = 1; i <= 75; i += 1) {
      recordClientDiagnostic({
        source: 'runtime',
        operation: 'op',
        message: `Entry ${i}`,
      });
    }

    const entries = getClientDiagnostics();
    assert.equal(entries.length, 50);
    assert.equal(entries[0]?.message, 'Entry 75');
    assert.equal(entries[49]?.message, 'Entry 26');

    // Returned list is a shallow copy
    entries.pop();
    assert.equal(getClientDiagnostics().length, 50);
  });

  it('redacts API keys, Bearer tokens, JWTs, emails, phone numbers, PINs, and cost/profit values', () => {
    const fakeApiKey = 'AIzaSyD1234567890abcdefghijklmnop';
    const fakeJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.signaturePart_456';
    const raw = [
      `key=${fakeApiKey}`,
      `Authorization: Bearer secret_bearer.token-123`,
      `jwt=${fakeJwt}`,
      `GEMINI_API_KEY="gemini-super-secret"`,
      `apiKey: "my-api-key"`,
      `token=tok_abc987`,
      `password: "pass1234"`,
      `ownerPin=9876`,
      `pin: 4321`,
      `user=owner@example.com`,
      `mobile=+92 300 1234567`,
      `alt=0321-7654321`,
      `plain=03009998887`,
      `costPrice: 1250`,
      `defaultPurchaseDiscount=12`,
      `purchasePrice: "Rs. 980"`,
      `netProfit=45000`,
      `grossProfit: 52000`,
    ].join(' | ');

    const sanitized = sanitizeDiagnosticText(raw);

    assert.ok(sanitized.includes('[REDACTED_KEY]'));
    assert.ok(sanitized.includes('[REDACTED_TOKEN]'));
    assert.ok(sanitized.includes('[REDACTED_SECRET]'));
    assert.ok(sanitized.includes('[REDACTED_EMAIL]'));
    assert.ok(sanitized.includes('[REDACTED_PHONE]'));
    assert.ok(sanitized.includes('[REDACTED_COST]'));

    for (const secret of [
      fakeApiKey,
      'secret_bearer.token-123',
      fakeJwt,
      'gemini-super-secret',
      'my-api-key',
      'tok_abc987',
      'pass1234',
      '9876',
      '4321',
      'owner@example.com',
      '300 1234567',
      '0321-7654321',
      '03009998887',
      '1250',
      '980',
      '45000',
      '52000',
    ]) {
      assert.ok(!sanitized.includes(secret), `Expected "${secret}" to be redacted`);
    }

    const longInput = 'x'.repeat(600);
    const truncated = sanitizeDiagnosticText(longInput);
    assert.equal(truncated.length, 400);
    assert.ok(truncated.endsWith('...'));
  });

  it('strips forbidden keys from context while preserving safe primitives', () => {
    const cleaned = sanitizeDiagnosticContext({
      costPrice: 500,
      netProfit: 1200,
      ownerPin: '1234',
      email: 'test@example.com',
      apiKey: 'AIzaSyD1234567890abcdefghijklmnop',
      phone: '03001234567',
      defaultPurchaseDiscount: 10,
      password: 'secret',
      token: 'abc',
      authorization: 'Bearer xyz',
      view: 'sales',
      pendingWrites: 3,
      online: true,
      badNumber: Number.NaN,
      nested: { a: 1 },
      note: 'Contact owner@example.com',
    });

    assert.deepEqual(cleaned, {
      view: 'sales',
      pendingWrites: 3,
      online: true,
      note: 'Contact [REDACTED_EMAIL]',
    });

    assert.equal(sanitizeDiagnosticContext({ costPrice: 100, email: 'a@b.com' }), undefined);
    assert.equal(sanitizeDiagnosticContext(undefined), undefined);
  });

  it('builds a sanitized diagnostic report without leaking sensitive strings', () => {
    recordClientDiagnostic({
      source: 'error-boundary',
      operation: 'react-render',
      message: 'Crash for buyer@example.com costPrice=1450',
      code: 'ERR_RENDER',
      context: {
        view: 'dashboard',
        ownerPin: '5555',
      },
    });

    const reportText = buildDiagnosticReportText({
      isOnline: true,
      persistenceMode: 'multi-tab',
      pendingWriteCount: 2,
      appVersion: '1.0.0',
      syncErrors: [
        {
          id: 'sync-1',
          timestamp: '2026-12-29T10:00:00.000Z',
          operation: 'write',
          path: 'workspaces/default/invoices/inv-1',
          message: 'Failed with AIzaSyD1234567890abcdefghijklmnop for 0300-1112223 netProfit=9999',
        },
      ],
    });

    const parsed = JSON.parse(reportText) as {
      isOnline: boolean;
      persistenceMode: string;
      pendingWriteCount: number;
      appVersion: string;
      counts: { syncErrors: number; clientDiagnostics: number };
      syncErrors: Array<{ message: string }>;
      clientDiagnostics: Array<{ message: string; context?: Record<string, unknown> }>;
    };

    assert.equal(parsed.isOnline, true);
    assert.equal(parsed.persistenceMode, 'multi-tab');
    assert.equal(parsed.pendingWriteCount, 2);
    assert.equal(parsed.appVersion, '1.0.0');
    assert.equal(parsed.counts.syncErrors, 1);
    assert.equal(parsed.counts.clientDiagnostics, 1);

    assert.ok(!reportText.includes('buyer@example.com'));
    assert.ok(!reportText.includes('1450'));
    assert.ok(!reportText.includes('5555'));
    assert.ok(!reportText.includes('AIzaSyD1234567890abcdefghijklmnop'));
    assert.ok(!reportText.includes('0300-1112223'));
    assert.ok(!reportText.includes('9999'));
    assert.ok(reportText.includes('[REDACTED_EMAIL]'));
    assert.ok(reportText.includes('[REDACTED_COST]'));
    assert.ok(reportText.includes('[REDACTED_KEY]'));
    assert.ok(reportText.includes('[REDACTED_PHONE]'));
    assert.equal(parsed.clientDiagnostics[0]?.context?.view, 'dashboard');
    assert.equal(parsed.clientDiagnostics[0]?.context?.ownerPin, undefined);
  });

  it('clears buffered diagnostics cleanly', () => {
    recordClientDiagnostic({
      source: 'sync',
      operation: 'flush',
      message: 'Temporary error',
    });
    assert.equal(getClientDiagnostics().length, 1);

    clearClientDiagnostics();
    assert.equal(getClientDiagnostics().length, 0);
  });
});
