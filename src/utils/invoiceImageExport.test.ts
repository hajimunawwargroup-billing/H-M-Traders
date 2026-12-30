import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInvoiceImageFilename,
  computeInvoiceCanvasLayout,
  copyImageBlobToClipboard,
} from './invoiceImageExport';

test('ADR-001: buildInvoiceImageFilename sanitizes customer names and supports png/jpeg', () => {
  assert.equal(
    buildInvoiceImageFilename('5950', 'Al-Madina Sanitary & Pipes', 'png'),
    'HM-Traders-Inv-5950-Al-Madina-Sanitary-Pipes.png',
  );
  assert.equal(
    buildInvoiceImageFilename('5950', 'Al-Madina', 'jpeg'),
    'HM-Traders-Inv-5950-Al-Madina.jpg',
  );
  assert.equal(
    buildInvoiceImageFilename('5950', '', 'png'),
    'HM-Traders-Inv-5950.png',
  );
});

test('ADR-001: computeInvoiceCanvasLayout scales cleanly without overlap for 1, 8, 25, and 50 items', () => {
  const layout1 = computeInvoiceCanvasLayout(1, false, false);
  const layout8 = computeInvoiceCanvasLayout(8, false, false);
  const layout25 = computeInvoiceCanvasLayout(25, true, true);
  const layout50 = computeInvoiceCanvasLayout(50, true, true);

  // Fixed 1240px high-DPI width prevents <640px mobile viewport clipping
  for (const l of [layout1, layout8, layout25, layout50]) {
    assert.equal(l.width, 1240);
    assert.equal(l.bannerH, 288); // exact 4:1 ratio for 1152px content width
    assert.ok(l.metaTop > l.bannerTop + l.bannerH);
    assert.ok(l.tableTop > l.metaTop + l.metaH);
    assert.ok(l.footerTop > l.tableTop + l.tableH);
    assert.ok(l.height > l.footerTop + l.footerH);
  }

  assert.ok(layout8.height > layout1.height);
  assert.ok(layout25.height > layout8.height);
  assert.ok(layout50.height > layout25.height);
});

test('ADR-001: copyImageBlobToClipboard degrades safely to false in unsupported environments', async () => {
  const blob = new Blob(['test'], { type: 'image/png' });
  const copied = await copyImageBlobToClipboard(blob);
  assert.equal(copied, false);
});
