import type { jsPDF as JsPdfInstance } from 'jspdf';
import type { CompanyProfile, Invoice } from '../types/models';
import {
  DEFAULT_LETTERHEAD_PATH,
  DEFAULT_LOGO_PATH,
  isLegacyLetterheadPath,
} from '../store/seedData';
import { formatFixedAmount, formatInvoiceDate } from './calculations';
import {
  loadInvoiceTypography,
  resolveInvoiceFontStack,
  type InvoiceTypographyPrefs,
} from './invoiceTypography';
import { numberToWords } from './numberToWords';

function sanitizeFileSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function buildPdfFilename(
  docType: 'invoice' | 'challan' | 'statement' | 'bulk-invoices',
  identifier: string,
  partyName = '',
): string {
  const safeId = sanitizeFileSegment(identifier) || 'Doc';
  const safeParty = sanitizeFileSegment(partyName);
  if (docType === 'invoice') {
    return safeParty
      ? `HM-Traders-Inv-${safeId}-${safeParty}.pdf`
      : `HM-Traders-Inv-${safeId}.pdf`;
  }
  if (docType === 'challan') {
    return safeParty
      ? `HM-Traders-Challan-DC-${safeId}-${safeParty}.pdf`
      : `HM-Traders-Challan-DC-${safeId}.pdf`;
  }
  if (docType === 'statement') {
    return safeParty
      ? `HM-Traders-Statement-${safeParty}-${safeId}.pdf`
      : `HM-Traders-Statement-${safeId}.pdf`;
  }
  return `HM-Traders-Invoices-${safeId}.pdf`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function waitForImages(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        window.setTimeout(done, 2500);
      });
    }),
  );
}

async function captureElementPng(
  element: HTMLElement,
  options?: { stripPadding?: boolean; targetWidthPx?: number },
): Promise<{ dataUrl: string; width: number; height: number }> {
  await waitForImages(element);
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }
  const rect = element.getBoundingClientRect();
  const width = options?.targetWidthPx ?? Math.max(Math.round(rect.width), 733);
  const height = Math.max(Math.round(rect.height), element.scrollHeight, 200);

  element.classList.add('invoice-pdf-capturing');
  try {
    const { toPng } = await import('html-to-image');
    const dataUrl = await toPng(element, {
      cacheBust: false,
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      width,
      height,
      style: {
        margin: '0',
        boxShadow: 'none',
        borderRadius: '0',
        border: 'none',
        overflow: 'visible',
        ...(options?.stripPadding ? { padding: '0' } : {}),
      },
    });

    return { dataUrl, width, height };
  } finally {
    element.classList.remove('invoice-pdf-capturing');
  }
}

async function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = dataUrl;
  });
}

interface PdfPageMargins {
  topMm: number;
  rightMm: number;
  bottomMm: number;
  leftMm: number;
}

const A4_PRINT_MARGINS: PdfPageMargins = {
  topMm: 7,
  rightMm: 8,
  bottomMm: 7,
  leftMm: 8,
};

const A4_FULL_BLEED_MARGINS: PdfPageMargins = {
  topMm: 0,
  rightMm: 0,
  bottomMm: 0,
  leftMm: 0,
};

/**
 * Adds a captured invoice PNG to the A4 PDF at full printable width (never shrinking
 * the 4:1 header width). If the rendered content exceeds one A4 page (>25 items),
 * slices cleanly across consecutive portrait A4 pages at full width.
 */
async function addImageFullWidthA4(
  pdf: JsPdfInstance,
  dataUrl: string,
  pxWidth: number,
  pxHeight: number,
  isFirstPage: boolean,
  margins: PdfPageMargins = A4_PRINT_MARGINS,
): Promise<void> {
  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const usableW = pageWidthMm - margins.leftMm - margins.rightMm;
  const usableH = pageHeightMm - margins.topMm - margins.bottomMm;

  const drawW = usableW;
  const totalDrawH = (Math.max(1, pxHeight) / Math.max(1, pxWidth)) * drawW;

  if (totalDrawH <= usableH + 0.5) {
    if (!isFirstPage) {
      pdf.addPage('a4', 'portrait');
    }
    pdf.addImage(dataUrl, 'PNG', margins.leftMm, margins.topMm, drawW, totalDrawH, undefined, 'FAST');
    return;
  }

  // Multi-page vertical slicing at full printable width (preserves 4:1 header scale)
  const img = await loadImageFromDataUrl(dataUrl);
  const srcWidth = img.naturalWidth || pxWidth;
  const srcHeight = img.naturalHeight || pxHeight;
  const pxPerMm = srcWidth / drawW;
  const sliceHeightPx = Math.max(1, Math.floor(usableH * pxPerMm));

  let offsetY = 0;
  let pageIdx = 0;
  while (offsetY < srcHeight) {
    const chunkH = Math.min(sliceHeightPx, srcHeight - offsetY);
    const canvas = document.createElement('canvas');
    canvas.width = srcWidth;
    canvas.height = chunkH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, srcWidth, chunkH);
      ctx.drawImage(img, 0, offsetY, srcWidth, chunkH, 0, 0, srcWidth, chunkH);
    }
    const sliceUrl = canvas.toDataURL('image/png');
    const sliceDrawH = chunkH / pxPerMm;

    if (!isFirstPage || pageIdx > 0) {
      pdf.addPage('a4', 'portrait');
    }
    pdf.addImage(sliceUrl, 'PNG', margins.leftMm, margins.topMm, drawW, sliceDrawH, undefined, 'FAST');

    offsetY += chunkH;
    pageIdx += 1;
  }
}

export async function generateA4PdfBlobFromElement(element: HTMLElement): Promise<Blob> {
  // Live print-sheet already has A4 padding (8mm 10mm 10mm 10mm), so render full-bleed 210mm
  // without double margins or shrinking the 4:1 header banner.
  const hasBuiltInA4Padding = element.classList.contains('invoice-a4-sheet');
  const { dataUrl, width, height } = await captureElementPng(element);
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  await addImageFullWidthA4(
    pdf,
    dataUrl,
    width,
    height,
    true,
    hasBuiltInA4Padding ? A4_FULL_BLEED_MARGINS : A4_PRINT_MARGINS,
  );
  return pdf.output('blob');
}

export async function downloadElementAsA4Pdf(element: HTMLElement, filename: string): Promise<Blob> {
  const blob = await generateA4PdfBlobFromElement(element);
  triggerBlobDownload(blob, filename);
  return blob;
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeImageSrc(rawUrl: string | undefined | null, fallback = ''): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

export function buildStandaloneInvoiceSheetHtml(
  invoice: Invoice,
  company: CompanyProfile,
  typography?: InvoiceTypographyPrefs,
): string {
  const effectiveTypography = typography ?? loadInvoiceTypography();
  const baseFontPx = effectiveTypography.fontSizePx;
  const headerFontPx = Math.max(7.5, Math.round((baseFontPx - 0.3) * 10) / 10);
  const fontStack = resolveInvoiceFontStack(effectiveTypography.fontFamily);
  const safeLogoSrc = sanitizeImageSrc(company.logoDataUrl, DEFAULT_LOGO_PATH);
  const rawLetterhead = isLegacyLetterheadPath(company.letterheadDataUrl)
    ? DEFAULT_LETTERHEAD_PATH
    : company.letterheadDataUrl;
  const safeLetterheadSrc = sanitizeImageSrc(rawLetterhead, DEFAULT_LETTERHEAD_PATH);
  const headerHtml = safeLetterheadSrc
    ? `<img src="${escapeHtml(safeLetterheadSrc)}" alt="${escapeHtml(company.name)}" style="display:block;width:100%;max-height:46mm;height:auto;object-fit:contain;border:1px solid #d1d5db;margin-bottom:5px;" />`
    : `
      <div style="border-bottom:2px solid #1e293b;padding-bottom:6px;margin-bottom:5px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
          <div style="display:flex;align-items:center;gap:10px;">
            <div style="width:48px;height:48px;border-radius:6px;overflow:hidden;background:#000;border:1px solid #d4a11e;">
              <img src="${escapeHtml(safeLogoSrc)}" alt="H.M TRADERS Logo" style="width:100%;height:100%;object-fit:cover;object-position:center;" />
            </div>
            <div style="font-size:10px;color:#111827;">
              <div>${escapeHtml(company.address)}</div>
              <div style="font-family:monospace;">${escapeHtml(company.phones)}</div>
              ${company.email ? `<div>${escapeHtml(company.email)}</div>` : ''}
            </div>
          </div>
          <div style="font-size:26px;font-weight:800;color:#6D1B18;letter-spacing:-0.02em;">${escapeHtml(company.name)}</div>
        </div>
        <div style="margin-top:3px;text-align:center;font-size:12px;font-weight:700;color:#111827;">${escapeHtml(company.tagline)}</div>
      </div>`;

  const rowsHtml = invoice.items
    .map((item, idx) => {
      const showUrdu = Boolean(item.urduName) && !item.productName.includes(item.urduName);
      const rowBg = idx % 2 === 1 ? 'background:#f8fafc;' : 'background:#ffffff;';
      return `
        <tr style="${rowBg}break-inside:avoid;page-break-inside:avoid;">
          <td style="border:1px solid #94a3b8;padding:3.2px 5px;text-align:center;font-size:${baseFontPx}px;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;vertical-align:middle;">${idx + 1}</td>
          <td style="border:1px solid #94a3b8;padding:3.2px 5px;text-align:left;font-size:${baseFontPx}px;line-height:1.2;vertical-align:middle;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;">
              <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(item.productName)}</span>${showUrdu ? `<span dir="rtl" lang="ur" style="direction:rtl;unicode-bidi:isolate;font-family:'Noto Sans Arabic',sans-serif;line-height:1.2;white-space:nowrap;flex-shrink:0;">${escapeHtml(item.urduName)}</span>` : ''}
            </div>
          </td>
          <td style="border:1px solid #94a3b8;padding:3.2px 5px;text-align:right;font-size:${baseFontPx}px;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;vertical-align:middle;">${Number(item.quantity) || 0}${item.unit ? ` <span style="font-size:8px;color:#64748b;font-weight:400;">${escapeHtml(item.unit)}</span>` : ''}</td>
          <td style="border:1px solid #94a3b8;padding:3.2px 5px;text-align:right;font-size:${baseFontPx}px;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;vertical-align:middle;">${Number(item.rate || 0).toFixed(2)}</td>
          <td style="border:1px solid #94a3b8;padding:3.2px 5px;text-align:right;font-size:${baseFontPx}px;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;vertical-align:middle;">${Number(item.discountPercent) || 0}%</td>
          <td style="border:1px solid #94a3b8;padding:3.2px 5px;text-align:right;font-size:${baseFontPx}px;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;vertical-align:middle;">${formatFixedAmount(item.discount)}</td>
          <td style="border:1px solid #94a3b8;padding:3.2px 5px;text-align:right;font-size:${baseFontPx}px;line-height:1.2;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums;vertical-align:middle;">${formatFixedAmount(item.amount)}</td>
        </tr>`;
    })
    .join('');

  const preparedName = company.preparedByName || 'FAIZAN GILLANI';
  const preparedLabel = (company.preparedByLabel || 'PREPARED BY').toUpperCase();
  const approvedName = company.approvedByName || 'MIAN ANAS SHAHBAZ MUNAWAR';
  const approvedLabel = (company.approvedByLabel || 'APPROVED BY (CEO)').toUpperCase();

  return `
    <div style="width:733px;box-sizing:border-box;overflow:visible;background:#fff;color:#111827;padding:0;display:flex;flex-direction:column;font-family:${escapeHtml(fontStack)};-webkit-print-color-adjust:exact;print-color-adjust:exact;">
      ${headerHtml}
      <div style="margin-bottom:5px;padding:4px 8px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:3px;display:flex;justify-content:space-between;align-items:center;gap:8px;box-sizing:border-box;">
        <div style="min-width:0;flex:0 0 54%;padding-right:8px;box-sizing:border-box;">
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
            <span style="font-size:13px;font-weight:800;line-height:1.15;letter-spacing:0.02em;text-transform:uppercase;color:#0f172a;">INVOICE</span>
            <span style="display:inline-flex;align-items:center;border-radius:3px;background:#e2e8f0;padding:1px 6px;font-size:9px;font-weight:600;line-height:1.25;color:#334155;white-space:nowrap;">Account No: ${escapeHtml(invoice.customerAccountNo || '—')}</span>
          </div>
          <div style="margin-top:2px;font-size:11px;font-weight:700;line-height:1.2;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(invoice.customerName)}</div>
        </div>
        <div style="min-width:0;flex:0 0 46%;border-left:1px solid #cbd5e1;padding-left:10px;display:grid;grid-template-columns:auto 1fr auto 1fr;column-gap:8px;row-gap:2px;font-size:9.5px;line-height:1.25;color:#111827;align-items:center;box-sizing:border-box;">
          <span style="font-weight:600;color:#475569;white-space:nowrap;">Inv No:</span>
          <span style="font-weight:700;color:#0f172a;white-space:nowrap;font-variant-numeric:tabular-nums;">${escapeHtml(invoice.invoiceNo)}</span>
          <span style="font-weight:600;color:#475569;white-space:nowrap;">Date:</span>
          <span style="font-weight:700;color:#0f172a;white-space:nowrap;font-variant-numeric:tabular-nums;">${escapeHtml(formatInvoiceDate(invoice.date))}</span>
          <span style="font-weight:600;color:#475569;white-space:nowrap;">Term Days:</span>
          <span style="font-weight:700;color:#0f172a;white-space:nowrap;font-variant-numeric:tabular-nums;">${Number(invoice.termsDays) || 0}</span>
          <span style="font-weight:600;color:#475569;white-space:nowrap;">Due Date:</span>
          <span style="font-weight:700;color:#0f172a;white-space:nowrap;font-variant-numeric:tabular-nums;">${escapeHtml(formatInvoiceDate(invoice.dueDate))}</span>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:${baseFontPx}px;line-height:1.2;color:#111827;">
        <colgroup>
          <col style="width:5.5%;" />
          <col style="width:47.5%;" />
          <col style="width:10.5%;" />
          <col style="width:9.5%;" />
          <col style="width:6.5%;" />
          <col style="width:8.5%;" />
          <col style="width:12%;" />
        </colgroup>
        <thead style="display:table-header-group;">
          <tr style="background:#1e293b;color:#ffffff;">
            <th style="border:1px solid #94a3b8;padding:3.6px 5px;text-align:center;font-size:${headerFontPx}px;font-weight:700;white-space:nowrap;color:#ffffff;background:#1e293b;">SrNo</th>
            <th style="border:1px solid #94a3b8;padding:3.6px 5px;text-align:left;font-size:${headerFontPx}px;font-weight:700;white-space:nowrap;color:#ffffff;background:#1e293b;">Product Name</th>
            <th style="border:1px solid #94a3b8;padding:3.6px 5px;text-align:right;font-size:${headerFontPx}px;font-weight:700;white-space:nowrap;color:#ffffff;background:#1e293b;">Quantity</th>
            <th style="border:1px solid #94a3b8;padding:3.6px 5px;text-align:right;font-size:${headerFontPx}px;font-weight:700;white-space:nowrap;color:#ffffff;background:#1e293b;">Rate</th>
            <th style="border:1px solid #94a3b8;padding:3.6px 5px;text-align:right;font-size:${headerFontPx}px;font-weight:700;white-space:nowrap;color:#ffffff;background:#1e293b;">Dis %</th>
            <th style="border:1px solid #94a3b8;padding:3.6px 5px;text-align:right;font-size:${headerFontPx}px;font-weight:700;white-space:nowrap;color:#ffffff;background:#1e293b;">Discount</th>
            <th style="border:1px solid #94a3b8;padding:3.6px 5px;text-align:right;font-size:${headerFontPx}px;font-weight:700;white-space:nowrap;color:#ffffff;background:#1e293b;">Amount</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div style="margin-top:4px;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;break-inside:avoid;page-break-inside:avoid;">
        <div style="min-width:0;flex:0 0 68%;">
          <div style="margin-bottom:10px;border-left:2px solid #64748b;background:#f8fafc;padding:3px 6px;font-size:8px;line-height:1.3;color:#334155;">
            <strong style="margin-right:4px;color:#0f172a;">Total in Words:</strong>${escapeHtml(numberToWords(invoice.total))}
          </div>
          ${
            invoice.notes
              ? `<p style="margin:0 0 8px 0;font-size:8px;line-height:1.25;color:#475569;"><strong style="color:#0f172a;margin-right:4px;">Remarks:</strong>${escapeHtml(invoice.notes)}</p>`
              : ''
          }
          <div style="display:flex;align-items:flex-end;gap:28px;">
            <div style="min-width:110px;">
              <div style="border-bottom:1px solid #475569;padding-bottom:2px;text-align:center;font-size:8px;font-weight:700;line-height:1.2;text-transform:uppercase;color:#0f172a;">${escapeHtml(preparedName)}</div>
              <div style="padding-top:2px;text-align:center;font-size:7px;font-weight:600;line-height:1.2;letter-spacing:0.03em;text-transform:uppercase;color:#64748b;">${escapeHtml(preparedLabel)}</div>
            </div>
            <div style="min-width:145px;">
              <div style="border-bottom:1px solid #475569;padding-bottom:2px;text-align:center;font-size:8px;font-weight:700;line-height:1.2;text-transform:uppercase;color:#0f172a;">${escapeHtml(approvedName)}</div>
              <div style="padding-top:2px;text-align:center;font-size:7px;font-weight:600;line-height:1.2;letter-spacing:0.03em;text-transform:uppercase;color:#64748b;">${escapeHtml(approvedLabel)}</div>
            </div>
          </div>
        </div>

        <div style="min-width:0;flex:0 0 calc(32% - 12px);border:1px solid #94a3b8;border-radius:3px;overflow:hidden;box-sizing:border-box;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px;font-size:9.5px;line-height:1.25;color:#111827;">
            <span style="font-weight:600;color:#334155;">Sub Total</span>
            <span style="font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums;">${formatFixedAmount(invoice.subTotal)}</span>
          </div>
          ${
            invoice.totalDiscount > 0
              ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid #e2e8f0;padding:4px 8px;font-size:9.5px;line-height:1.25;color:#111827;">
                  <span style="font-weight:600;color:#334155;">Discount</span>
                  <span style="font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums;">-${formatFixedAmount(invoice.totalDiscount)}</span>
                </div>`
              : ''
          }
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;background:#1e293b;color:#ffffff;padding:6px 8px;font-size:10px;font-weight:700;line-height:1.2;">
            <span>Total</span>
            <span style="white-space:nowrap;font-variant-numeric:tabular-nums;">Rs. ${formatFixedAmount(invoice.total)}</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

async function renderInvoicesToPdf(invoices: Invoice[], company: CompanyProfile): Promise<Blob> {
  if (invoices.length === 0) {
    throw new Error('Select at least one invoice to export.');
  }
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '733px';
  host.style.overflow = 'visible';
  host.style.background = '#ffffff';
  host.style.zIndex = '-1';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);

  try {
    for (let i = 0; i < invoices.length; i++) {
      host.innerHTML = buildStandaloneInvoiceSheetHtml(invoices[i], company);
      const sheetEl = host.firstElementChild as HTMLElement;
      const { dataUrl, width, height } = await captureElementPng(sheetEl, { targetWidthPx: 733 });
      await addImageFullWidthA4(pdf, dataUrl, width, height, i === 0, A4_PRINT_MARGINS);
    }
  } finally {
    document.body.removeChild(host);
  }

  return pdf.output('blob');
}

export async function generateInvoicePdfFile(
  invoice: Invoice,
  company: CompanyProfile,
  sourceElement?: HTMLElement | null,
): Promise<{ file: File; blob: Blob; filename: string }> {
  const filename = buildPdfFilename('invoice', invoice.invoiceNo, invoice.customerName);
  const blob = sourceElement
    ? await generateA4PdfBlobFromElement(sourceElement)
    : await renderInvoicesToPdf([invoice], company);
  const file = new File([blob], filename, { type: 'application/pdf' });
  return { file, blob, filename };
}

export async function downloadCombinedInvoicesPdf(
  invoices: Invoice[],
  company: CompanyProfile,
  label = 'Selected',
): Promise<string> {
  const blob = await renderInvoicesToPdf(invoices, company);
  const filename =
    invoices.length === 1
      ? buildPdfFilename('invoice', invoices[0].invoiceNo, invoices[0].customerName)
      : buildPdfFilename('bulk-invoices', `${label}-${invoices.length}`);
  triggerBlobDownload(blob, filename);
  return filename;
}
