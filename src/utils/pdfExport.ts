import { jsPDF } from 'jspdf';
import { toPng } from 'html-to-image';
import type { CompanyProfile, Invoice } from '../types/models';
import { DEFAULT_LOGO_PATH } from '../store/seedData';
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

async function captureElementPng(element: HTMLElement): Promise<{ dataUrl: string; width: number; height: number }> {
  await waitForImages(element);
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }
  const rect = element.getBoundingClientRect();
  const width = Math.max(rect.width, element.scrollWidth, 794);
  const height = Math.max(rect.height, element.scrollHeight, 1080);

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
    },
  });

  return { dataUrl, width, height };
}

function addImageFitA4(pdf: jsPDF, dataUrl: string, pxWidth: number, pxHeight: number, isFirstPage: boolean) {
  if (!isFirstPage) {
    pdf.addPage('a4', 'portrait');
  }
  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const marginMm = 6;
  const usableW = pageWidthMm - marginMm * 2;
  const usableH = pageHeightMm - marginMm * 2;

  const imgRatio = pxWidth / Math.max(1, pxHeight);
  let drawW = usableW;
  let drawH = drawW / imgRatio;

  if (drawH > usableH) {
    drawH = usableH;
    drawW = drawH * imgRatio;
  }

  const offsetX = (pageWidthMm - drawW) / 2;
  const offsetY = marginMm;
  pdf.addImage(dataUrl, 'PNG', offsetX, offsetY, drawW, drawH, undefined, 'FAST');
}

export async function generateA4PdfBlobFromElement(element: HTMLElement): Promise<Blob> {
  const { dataUrl, width, height } = await captureElementPng(element);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  addImageFitA4(pdf, dataUrl, width, height, true);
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
  const safeLetterheadSrc = sanitizeImageSrc(company.letterheadDataUrl, '');
  const headerHtml = safeLetterheadSrc
    ? `
      <div style="width:100%;overflow:hidden;">
        <img src="${escapeHtml(safeLetterheadSrc)}" alt="${escapeHtml(company.name)}" style="display:block;width:100%;height:auto;object-fit:contain;" />
      </div>`
    : `
      <div style="border-bottom:3px solid #000;padding-bottom:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;">
          <div style="display:flex;align-items:center;gap:12px;">
            <div style="width:64px;height:64px;border-radius:6px;overflow:hidden;background:#000;border:1px solid #d4a11e;">
              <img src="${escapeHtml(safeLogoSrc)}" alt="H.M TRADERS Logo" style="width:100%;height:100%;object-fit:cover;object-position:center;" />
            </div>
            <div style="font-size:12px;color:#000;">
              <div>${escapeHtml(company.address)}</div>
              <div style="font-family:monospace;">${escapeHtml(company.phones)}</div>
              ${company.email ? `<div>${escapeHtml(company.email)}</div>` : ''}
            </div>
          </div>
          <div style="font-size:32px;font-weight:800;color:#6D1B18;letter-spacing:-0.02em;">${escapeHtml(company.name)}</div>
        </div>
        <div style="margin-top:8px;text-align:center;font-size:15px;font-weight:700;color:#000;">${escapeHtml(company.tagline)}</div>
      </div>`;

  const rowsHtml = invoice.items
    .map((item, idx) => {
      const showUrdu = Boolean(item.urduName) && !item.productName.includes(item.urduName);
      return `
        <tr>
          <td style="border:1px solid #000;padding:6px 8px;text-align:left;">${idx + 1}</td>
          <td style="border:1px solid #000;padding:6px 8px;text-align:left;">
            <span>${escapeHtml(item.productName)}</span>
            ${showUrdu ? ` <span dir="rtl" lang="ur" style="font-family:'Noto Nastaliq Urdu',serif;display:inline-block;">${escapeHtml(item.urduName)}</span>` : ''}
          </td>
          <td style="border:1px solid #000;padding:6px 8px;text-align:right;white-space:nowrap;">${Number(item.quantity) || 0}${item.unit ? ` <span style="font-size:11px;color:#334155;">${escapeHtml(item.unit)}</span>` : ''}</td>
          <td style="border:1px solid #000;padding:6px 8px;text-align:right;">${Number(item.rate) || 0}</td>
          <td style="border:1px solid #000;padding:6px 8px;text-align:right;">${(Number(item.discountPercent) || 0) > 0 ? `${Number(item.discountPercent) || 0}%` : ''}</td>
          <td style="border:1px solid #000;padding:6px 8px;text-align:right;">${formatFixedAmount(item.discount)}</td>
          <td style="border:1px solid #000;padding:6px 8px;text-align:right;">${formatFixedAmount(item.amount)}</td>
        </tr>`;
    })
    .join('');

  return `
    <div style="width:794px;min-height:1120px;box-sizing:border-box;background:#fff;color:#000;padding:28px 36px;display:flex;flex-direction:column;font-family:'IBM Plex Sans',system-ui,sans-serif;">
      ${headerHtml}
      <div style="margin-top:24px;display:flex;justify-content:space-between;align-items:flex-start;gap:16px;">
        <div style="width:62%;">
          <div style="font-size:22px;font-weight:400;line-height:1.2;">Invoice</div>
          <div style="margin-top:6px;font-size:13px;font-weight:700;">${escapeHtml(invoice.customerName)}</div>
          ${invoice.customerAddress ? `<div style="font-size:12px;margin-top:2px;">${escapeHtml(invoice.customerAddress)}</div>` : ''}
          ${invoice.customerPhone ? `<div style="font-size:12px;margin-top:2px;">Ph: ${escapeHtml(invoice.customerPhone)}</div>` : ''}
        </div>
        <div style="width:36%;padding-top:20px;font-size:13px;line-height:1.5;">
          <div><strong>Inv No.</strong> ${escapeHtml(invoice.invoiceNo)}</div>
          <div><strong>Date</strong> ${escapeHtml(formatInvoiceDate(invoice.date))}</div>
          <div><strong>Term Days</strong> ${Number(invoice.termsDays) || 0}</div>
          <div><strong>Due Date</strong> ${escapeHtml(formatInvoiceDate(invoice.dueDate))}</div>
          <div><strong>Account No</strong> ${escapeHtml(invoice.customerAccountNo || '—')}</div>
        </div>
      </div>

      <table style="width:100%;margin-top:16px;border-collapse:collapse;border:1px solid #000;font-size:13px;color:#000;">
        <thead>
          <tr style="background:#fff;">
            <th style="width:7.5%;border:1px solid #000;padding:6px 8px;text-align:left;font-weight:700;">SrNo</th>
            <th style="width:36.5%;border:1px solid #000;padding:6px 8px;text-align:left;font-weight:700;">Product Name</th>
            <th style="width:12%;border:1px solid #000;padding:6px 8px;text-align:right;font-weight:700;">Quantity</th>
            <th style="width:10%;border:1px solid #000;padding:6px 8px;text-align:right;font-weight:700;">Rate</th>
            <th style="width:9%;border:1px solid #000;padding:6px 8px;text-align:right;font-weight:700;">Dis %</th>
            <th style="width:11.5%;border:1px solid #000;padding:6px 8px;text-align:right;font-weight:700;">Discount</th>
            <th style="width:13.5%;border:1px solid #000;padding:6px 8px;text-align:right;font-weight:700;">Amount</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div style="margin-top:20px;">
        <div style="margin-left:auto;width:68%;font-size:13px;">
          <div style="display:flex;justify-content:flex-end;gap:24px;padding-bottom:6px;">
            <span>Sub Total:</span>
            <span style="min-width:115px;text-align:right;">${formatFixedAmount(invoice.subTotal)}</span>
          </div>
          ${
            invoice.totalDiscount > 0
              ? `<div style="display:flex;justify-content:flex-end;gap:24px;padding-bottom:6px;">
                  <span>Discount:</span>
                  <span style="min-width:115px;text-align:right;">-${formatFixedAmount(invoice.totalDiscount)}</span>
                </div>`
              : ''
          }
          <div style="border-top:1px solid #94a3b8;"></div>
          <div style="display:flex;justify-content:flex-end;gap:24px;padding:6px 0;font-size:17px;font-weight:700;">
            <span>Total:</span>
            <span style="min-width:115px;text-align:right;white-space:nowrap;">Rs. ${formatFixedAmount(invoice.total)}</span>
          </div>
          <div style="border-top:1px solid #94a3b8;"></div>
        </div>

        <p style="margin-top:10px;font-size:13px;line-height:1.5;">
          <strong style="margin-right:8px;">Total in Words</strong>${escapeHtml(invoice.totalInWords)}
        </p>
        ${
          invoice.notes
            ? `<p style="margin-top:6px;font-size:12px;color:#334155;"><strong style="color:#000;margin-right:6px;">Remarks:</strong>${escapeHtml(invoice.notes)}</p>`
            : ''
        }
      </div>

      <div style="margin-top:64px;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:40px;">
          <div>
            <div style="min-height:22px;padding-bottom:4px;text-align:center;font-size:13px;font-weight:700;text-transform:uppercase;">${escapeHtml(company.preparedByName)}</div>
            <div style="border-top:1px solid #000;padding-top:4px;text-align:center;font-size:13px;font-weight:700;">${escapeHtml(company.preparedByLabel)}</div>
          </div>
          <div>
            <div style="min-height:22px;padding-bottom:4px;text-align:center;font-size:13px;font-weight:700;text-transform:uppercase;">${escapeHtml(company.approvedByName)}</div>
            <div style="border-top:1px solid #000;padding-top:4px;text-align:center;font-size:13px;font-weight:700;">${escapeHtml(company.approvedByLabel)}</div>
          </div>
        </div>
        <div style="margin-top:32px;border-top:1px solid #000;"></div>
      </div>

      <div style="margin-top:auto;padding-top:36px;text-align:right;font-size:12px;">Page 1</div>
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
  host.style.width = '794px';
  host.style.background = '#ffffff';
  host.style.zIndex = '-1';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);

  try {
    for (let i = 0; i < invoices.length; i++) {
      host.innerHTML = buildStandaloneInvoiceSheetHtml(invoices[i], company);
      const sheetEl = host.firstElementChild as HTMLElement;
      const { dataUrl, width, height } = await captureElementPng(sheetEl);
      addImageFitA4(pdf, dataUrl, width, height, i === 0);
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
