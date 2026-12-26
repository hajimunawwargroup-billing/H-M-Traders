import { jsPDF } from 'jspdf';
import { toPng } from 'html-to-image';
import type { CompanyProfile, Invoice } from '../types/models';
import {
  DEFAULT_LETTERHEAD_PATH,
  DEFAULT_LOGO_PATH,
  isLegacyLetterheadPath,
} from '../store/seedData';
import { formatFixedAmount, formatInvoiceDate } from './calculations';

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
  const width = options?.targetWidthPx ?? Math.max(Math.round(rect.width), element.scrollWidth, 718);
  const height = Math.max(Math.round(rect.height), element.scrollHeight, 200);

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
      ...(options?.stripPadding ? { padding: '0' } : {}),
    },
  });

  return { dataUrl, width, height };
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
  topMm: 8,
  rightMm: 10,
  bottomMm: 10,
  leftMm: 10,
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
  pdf: jsPDF,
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

function buildStandaloneInvoiceSheetHtml(invoice: Invoice, company: CompanyProfile): string {
  const safeLogoSrc = sanitizeImageSrc(company.logoDataUrl, DEFAULT_LOGO_PATH);
  const rawLetterhead = isLegacyLetterheadPath(company.letterheadDataUrl)
    ? DEFAULT_LETTERHEAD_PATH
    : company.letterheadDataUrl;
  const safeLetterheadSrc = sanitizeImageSrc(rawLetterhead, DEFAULT_LETTERHEAD_PATH);
  const headerHtml = safeLetterheadSrc
    ? `<img src="${escapeHtml(safeLetterheadSrc)}" alt="${escapeHtml(company.name)}" style="display:block;width:100%;height:auto;border:1px solid #d1d5db;margin-bottom:8px;" />`
    : `
      <div style="border-bottom:2px solid #1f2937;padding-bottom:8px;margin-bottom:8px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
          <div style="display:flex;align-items:center;gap:10px;">
            <div style="width:52px;height:52px;border-radius:6px;overflow:hidden;background:#000;border:1px solid #d4a11e;">
              <img src="${escapeHtml(safeLogoSrc)}" alt="H.M TRADERS Logo" style="width:100%;height:100%;object-fit:cover;object-position:center;" />
            </div>
            <div style="font-size:11px;color:#111827;">
              <div>${escapeHtml(company.address)}</div>
              <div style="font-family:monospace;">${escapeHtml(company.phones)}</div>
              ${company.email ? `<div>${escapeHtml(company.email)}</div>` : ''}
            </div>
          </div>
          <div style="font-size:28px;font-weight:800;color:#6D1B18;letter-spacing:-0.02em;">${escapeHtml(company.name)}</div>
        </div>
        <div style="margin-top:4px;text-align:center;font-size:13px;font-weight:700;color:#111827;">${escapeHtml(company.tagline)}</div>
      </div>`;

  const rowsHtml = invoice.items
    .map((item, idx) => {
      const showUrdu = Boolean(item.urduName) && !item.productName.includes(item.urduName);
      return `
        <tr style="break-inside:avoid;page-break-inside:avoid;">
          <td style="border:1px solid #1f2937;padding:2.8px 6px;text-align:center;font-size:10pt;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;">${idx + 1}</td>
          <td style="border:1px solid #1f2937;padding:2.8px 6px;text-align:left;font-size:10pt;line-height:1.2;word-break:break-word;">
            <span>${escapeHtml(item.productName)}</span>${showUrdu ? ` <span dir="rtl" lang="ur" style="unicode-bidi:isolate;font-family:'Noto Sans Arabic',sans-serif;line-height:1.2;">${escapeHtml(item.urduName)}</span>` : ''}
          </td>
          <td style="border:1px solid #1f2937;padding:2.8px 6px;text-align:right;font-size:10pt;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;">${Number(item.quantity) || 0}${item.unit ? ` <span style="font-size:8.5pt;color:#334155;">${escapeHtml(item.unit)}</span>` : ''}</td>
          <td style="border:1px solid #1f2937;padding:2.8px 6px;text-align:right;font-size:10pt;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;">${Number(item.rate) || 0}</td>
          <td style="border:1px solid #1f2937;padding:2.8px 6px;text-align:right;font-size:10pt;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;">${(Number(item.discountPercent) || 0) > 0 ? `${Number(item.discountPercent) || 0}%` : ''}</td>
          <td style="border:1px solid #1f2937;padding:2.8px 6px;text-align:right;font-size:10pt;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;">${formatFixedAmount(item.discount)}</td>
          <td style="border:1px solid #1f2937;padding:2.8px 6px;text-align:right;font-size:10pt;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums;">${formatFixedAmount(item.amount)}</td>
        </tr>`;
    })
    .join('');

  return `
    <div style="width:718px;box-sizing:border-box;background:#fff;color:#111827;padding:0;display:flex;flex-direction:column;font-family:'Public Sans','Noto Sans Arabic',system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
      ${headerHtml}
      <div style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:flex-start;gap:16px;">
        <div style="min-width:0;flex:1;">
          <div style="font-size:15.5pt;font-weight:700;line-height:1.15;color:#111827;">Invoice</div>
          <div style="margin-top:2px;font-size:10.5pt;font-weight:700;line-height:1.25;color:#111827;">${escapeHtml(invoice.customerName)}</div>
        </div>
        <div style="display:grid;grid-template-columns:auto auto;column-gap:12px;row-gap:2px;font-size:10pt;line-height:1.2;color:#111827;flex-shrink:0;">
          <strong>Inv No.</strong><span style="text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;">${escapeHtml(invoice.invoiceNo)}</span>
          <strong>Date</strong><span style="text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;">${escapeHtml(formatInvoiceDate(invoice.date))}</span>
          <strong>Term Days</strong><span style="text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;">${Number(invoice.termsDays) || 0}</span>
          <strong>Due Date</strong><span style="text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;">${escapeHtml(formatInvoiceDate(invoice.dueDate))}</span>
          <strong>Account No</strong><span style="text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;">${escapeHtml(invoice.customerAccountNo || '—')}</span>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:10pt;line-height:1.2;color:#111827;">
        <colgroup>
          <col style="width:8%;" />
          <col style="width:35%;" />
          <col style="width:11.5%;" />
          <col style="width:10%;" />
          <col style="width:8.5%;" />
          <col style="width:13%;" />
          <col style="width:14%;" />
        </colgroup>
        <thead style="display:table-header-group;">
          <tr style="background:#f8fafc;">
            <th style="border:1px solid #1f2937;padding:2.8px 6px;text-align:center;font-weight:700;white-space:nowrap;">SrNo</th>
            <th style="border:1px solid #1f2937;padding:2.8px 6px;text-align:left;font-weight:700;white-space:nowrap;">Product Name</th>
            <th style="border:1px solid #1f2937;padding:2.8px 6px;text-align:right;font-weight:700;white-space:nowrap;">Quantity</th>
            <th style="border:1px solid #1f2937;padding:2.8px 6px;text-align:right;font-weight:700;white-space:nowrap;">Rate</th>
            <th style="border:1px solid #1f2937;padding:2.8px 6px;text-align:right;font-weight:700;white-space:nowrap;">Dis %</th>
            <th style="border:1px solid #1f2937;padding:2.8px 6px;text-align:right;font-weight:700;white-space:nowrap;">Discount</th>
            <th style="border:1px solid #1f2937;padding:2.8px 6px;text-align:right;font-weight:700;white-space:nowrap;">Amount</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div style="margin-top:10px;break-inside:avoid;page-break-inside:avoid;">
        <div style="margin-left:auto;width:58%;font-size:10pt;line-height:1.25;">
          <div style="display:flex;justify-content:flex-end;gap:16px;padding-bottom:2px;">
            <span style="font-weight:500;">Sub Total:</span>
            <span style="min-width:105px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;">${formatFixedAmount(invoice.subTotal)}</span>
          </div>
          ${
            invoice.totalDiscount > 0
              ? `<div style="display:flex;justify-content:flex-end;gap:16px;padding-bottom:2px;">
                  <span style="font-weight:500;">Discount:</span>
                  <span style="min-width:105px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;">-${formatFixedAmount(invoice.totalDiscount)}</span>
                </div>`
              : ''
          }
          <div style="border-top:1px solid #1f2937;"></div>
          <div style="display:flex;justify-content:flex-end;gap:16px;padding:4px 0;font-size:11.5pt;font-weight:700;">
            <span>Total:</span>
            <span style="min-width:105px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;">Rs. ${formatFixedAmount(invoice.total)}</span>
          </div>
          <div style="border-top:1px solid #1f2937;"></div>
        </div>

        <p style="margin:6px 0 0 0;font-size:9.5pt;line-height:1.3;">
          <strong style="margin-right:6px;">Total in Words:</strong>${escapeHtml(invoice.totalInWords)}
        </p>
        ${
          invoice.notes
            ? `<p style="margin:4px 0 0 0;font-size:9pt;line-height:1.25;color:#334155;"><strong style="color:#111827;margin-right:4px;">Remarks:</strong>${escapeHtml(invoice.notes)}</p>`
            : ''
        }
      </div>

      <div style="margin-top:28px;break-inside:avoid;page-break-inside:avoid;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:40px;">
          <div>
            <div style="min-height:18px;padding-bottom:2px;text-align:center;font-size:9.5pt;font-weight:700;text-transform:uppercase;">${escapeHtml(company.preparedByName)}</div>
            <div style="border-top:1px solid #1f2937;padding-top:2px;text-align:center;font-size:9.5pt;font-weight:700;">${escapeHtml(company.preparedByLabel)}</div>
          </div>
          <div>
            <div style="min-height:18px;padding-bottom:2px;text-align:center;font-size:9.5pt;font-weight:700;text-transform:uppercase;">${escapeHtml(company.approvedByName)}</div>
            <div style="border-top:1px solid #1f2937;padding-top:2px;text-align:center;font-size:9.5pt;font-weight:700;">${escapeHtml(company.approvedByLabel)}</div>
          </div>
        </div>
        <div style="margin-top:16px;border-top:1px solid #1f2937;"></div>
      </div>
    </div>
  `;
}

async function renderInvoicesToPdf(invoices: Invoice[], company: CompanyProfile): Promise<Blob> {
  if (invoices.length === 0) {
    throw new Error('Select at least one invoice to export.');
  }
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '718px';
  host.style.background = '#ffffff';
  host.style.zIndex = '-1';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);

  try {
    for (let i = 0; i < invoices.length; i++) {
      host.innerHTML = buildStandaloneInvoiceSheetHtml(invoices[i], company);
      const sheetEl = host.firstElementChild as HTMLElement;
      const { dataUrl, width, height } = await captureElementPng(sheetEl, { targetWidthPx: 718 });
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
