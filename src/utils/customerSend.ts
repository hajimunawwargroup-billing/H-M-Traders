import type { CompanyProfile, Invoice } from '../types/models';
import { formatFixedAmount, formatInvoiceDate } from './calculations';
import { numberToWords } from './numberToWords';
import { triggerBlobDownload } from './pdfExport';
import { buildWhatsAppShareUrl, formatWhatsAppInvoiceMessage } from './whatsapp';

export function toggleSelectionId(selectedIds: string[], id: string): string[] {
  return selectedIds.includes(id)
    ? selectedIds.filter((x) => x !== id)
    : [...selectedIds, id];
}

export function toggleSelectAllIds(selectedIds: string[], visibleIds: string[]): string[] {
  if (visibleIds.length === 0) return [];
  const allSelected = visibleIds.every((id) => selectedIds.includes(id));
  if (allSelected) {
    return selectedIds.filter((id) => !visibleIds.includes(id));
  }
  const merged = new Set([...selectedIds, ...visibleIds]);
  return Array.from(merged);
}

export function getSelectedInvoices(invoices: Invoice[], selectedIds: string[]): Invoice[] {
  const set = new Set(selectedIds);
  return invoices.filter((inv) => set.has(inv.id));
}

export function openExternalLinkSafely(url: string, newTab = true): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  if (newTab) {
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  }
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export function buildInvoiceEmailUrl(
  recipientEmail: string,
  invoice: Invoice,
  company: CompanyProfile,
): string {
  const subject = `${company.name} — Invoice #${invoice.invoiceNo} (Rs. ${formatFixedAmount(invoice.total)})`;
  const itemLines = invoice.items.map(
    (item, idx) =>
      `${idx + 1}. ${item.productName}${item.urduName && !item.productName.includes(item.urduName) ? ` (${item.urduName})` : ''} — ${item.quantity} x ${item.rate} = Rs. ${formatFixedAmount(item.amount)}`,
  );

  const body = [
    `Assalam-o-Alaikum ${invoice.customerName},`,
    '',
    `Please find below the details of Invoice #${invoice.invoiceNo} dated ${formatInvoiceDate(invoice.date)} (Due: ${formatInvoiceDate(invoice.dueDate)}):`,
    '',
    ...itemLines,
    '',
    `Sub Total: Rs. ${formatFixedAmount(invoice.subTotal)}`,
    invoice.totalDiscount > 0 ? `Discount: -Rs. ${formatFixedAmount(invoice.totalDiscount)}` : null,
    `Total: Rs. ${formatFixedAmount(invoice.total)}`,
    `In Words: ${numberToWords(invoice.total)}`,
    '',
    `Note: The official A4 PDF copy (${invoice.invoiceNo}) has been downloaded so you can attach it to this email.`,
    '',
    `${company.name}`,
    company.tagline,
    company.phones ? `Contact: ${company.phones}` : null,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  return `mailto:${encodeURIComponent(recipientEmail.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export type SendCustomerResult =
  | { method: 'native_share'; filename: string; format: 'image' }
  | { method: 'desktop_whatsapp'; filename: string; format: 'image'; copiedToClipboard: boolean }
  | { method: 'cancelled'; filename: string; format: 'image' };

/**
 * Primary "Send to Customer" WhatsApp flow (ADR-001):
 * - Renders a crisp high-DPI native Canvas2D PNG picture of the invoice (zero PDF corruption).
 * - On mobile / browsers supporting Web Share API with files: shares the PNG picture + caption directly to WhatsApp.
 * - On desktop PCs: copies the PNG picture to clipboard (`Ctrl+V` ready in WhatsApp Web), downloads a backup copy,
 *   and opens the customer's +92 WhatsApp chat with itemized summary.
 */
export async function sendInvoiceToCustomer(
  invoice: Invoice,
  company: CompanyProfile,
  _sourceElement?: HTMLElement | null,
  overridePhone?: string,
): Promise<SendCustomerResult> {
  const { generateInvoiceImageFile, copyImageBlobToClipboard } = await import(
    './invoiceImageExport'
  );
  const { file, blob, filename } = await generateInvoiceImageFile(invoice, company, 'png');
  const message = formatWhatsAppInvoiceMessage(invoice, company);

  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const canShareFiles =
    Boolean(nav && typeof nav.share === 'function' && typeof nav.canShare === 'function') &&
    (() => {
      try {
        return nav!.canShare({ files: [file] });
      } catch {
        return false;
      }
    })();

  if (canShareFiles && nav) {
    try {
      await nav.share({
        title: `${company.name} — Invoice #${invoice.invoiceNo}`,
        text: message,
        files: [file],
      });
      return { method: 'native_share', filename, format: 'image' };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { method: 'cancelled', filename, format: 'image' };
      }
      // Fall through to desktop clipboard copy + download + WhatsApp chat
    }
  }

  const copiedToClipboard = await copyImageBlobToClipboard(blob);
  triggerBlobDownload(blob, filename);
  const waUrl = buildWhatsAppShareUrl(overridePhone ?? invoice.customerPhone, message);
  openExternalLinkSafely(waUrl, true);
  return { method: 'desktop_whatsapp', filename, format: 'image', copiedToClipboard };
}
