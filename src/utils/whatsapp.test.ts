import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsAppShareUrl,
  formatWhatsAppInvoiceMessage,
  normalizeWhatsAppPhone,
} from './whatsapp';
import { createSeedState } from '../store/seedData';

test('normalizeWhatsAppPhone converts Pakistani and international formats', () => {
  assert.equal(normalizeWhatsAppPhone('0321-4456781'), '923214456781');
  assert.equal(normalizeWhatsAppPhone('+92 333 4138605'), '923334138605');
  assert.equal(normalizeWhatsAppPhone('00923009772456'), '923009772456');
  assert.equal(normalizeWhatsAppPhone('300-8421190'), '923008421190');
  assert.equal(normalizeWhatsAppPhone(''), '');
});

test('formatWhatsAppInvoiceMessage includes company, invoice meta, items, and totals', () => {
  const seed = createSeedState(new Date('2026-12-22T10:00:00Z'));
  const inv11 = seed.invoices.find((i) => i.invoiceNo === '11')!;
  const msg = formatWhatsAppInvoiceMessage(inv11, seed.company);

  assert.ok(msg.includes('*H.M TRADERS*'));
  assert.ok(msg.includes('*Invoice #11*'));
  assert.ok(msg.includes('Raees Treaders (Acc #1006)'));
  assert.ok(msg.includes('Date: 19/12/2026'));
  assert.ok(msg.includes('1. HM CONDIUT 4" پائپ — 80 × 411 = Rs. 32,880.00'));
  assert.ok(msg.includes('*Total: Rs. 113,592.50*'));
  assert.ok(
    msg.includes('One Hundred Thirteen Thousand Five Hundred Ninety-Two Rupees and Fifty Paisa Only.'),
  );
});

test('buildWhatsAppShareUrl produces valid wa.me links with and without phone', () => {
  const withPhone = buildWhatsAppShareUrl('0321-4456781', 'Hello H.M Traders');
  assert.equal(withPhone, 'https://wa.me/923214456781?text=Hello%20H.M%20Traders');

  const withoutPhone = buildWhatsAppShareUrl('', 'Hello');
  assert.equal(withoutPhone, 'https://wa.me/?text=Hello');
});
