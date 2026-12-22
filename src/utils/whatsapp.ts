import type { CompanyProfile, Invoice } from '../types/models';
import { formatFixedAmount, formatInvoiceDate } from './calculations';

/**
 * Normalizes local Pakistani or international phone numbers into
 * digits-only E.164 format suitable for https://wa.me/<number>.
 */
export function normalizeWhatsAppPhone(rawPhone: string): string {
  const trimmed = rawPhone.trim();
  if (!trimmed) return '';

  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith('00')) {
    return digits.slice(2);
  }
  if (digits.startsWith('92') && digits.length >= 12) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 11) {
    return `92${digits.slice(1)}`;
  }
  if (digits.startsWith('3') && digits.length === 10) {
    return `92${digits}`;
  }
  return digits;
}

export function formatWhatsAppInvoiceMessage(
  invoice: Invoice,
  company: CompanyProfile,
): string {
  const lines: string[] = [
    `*${company.name}*`,
    company.tagline,
    '',
    `*Invoice #${invoice.invoiceNo}*`,
    `Customer: ${invoice.customerName}${invoice.customerAccountNo ? ` (Acc #${invoice.customerAccountNo})` : ''}`,
    `Date: ${formatInvoiceDate(invoice.date)}`,
  ];

  if (invoice.termsDays > 0) {
    lines.push(`Due Date: ${formatInvoiceDate(invoice.dueDate)} (${invoice.termsDays} Days)`);
  } else {
    lines.push(`Due Date: ${formatInvoiceDate(invoice.dueDate)}`);
  }

  lines.push('', '*Items:*');

  invoice.items.forEach((item, index) => {
    const showUrdu = Boolean(item.urduName) && !item.productName.includes(item.urduName);
    const label = showUrdu ? `${item.productName} ${item.urduName}` : item.productName;
    const discountNote =
      item.discount > 0 ? ` (Dis: -${formatFixedAmount(item.discount)})` : '';
    lines.push(
      `${index + 1}. ${label} — ${item.quantity} × ${item.rate}${discountNote} = Rs. ${formatFixedAmount(item.amount)}`,
    );
  });

  lines.push('');
  lines.push(`Sub Total: Rs. ${formatFixedAmount(invoice.subTotal)}`);
  if (invoice.totalDiscount > 0) {
    lines.push(`Discount: -Rs. ${formatFixedAmount(invoice.totalDiscount)}`);
  }
  lines.push(`*Total: Rs. ${formatFixedAmount(invoice.total)}*`);
  lines.push(`_${invoice.totalInWords}_`);

  if (invoice.notes) {
    lines.push('', `Notes: ${invoice.notes}`);
  }

  if (company.phones) {
    lines.push('', `Contact: ${company.phones}`);
  }

  return lines.join('\n');
}

export function buildWhatsAppShareUrl(rawPhone: string, message: string): string {
  const phone = normalizeWhatsAppPhone(rawPhone);
  const encodedText = encodeURIComponent(message);
  return phone
    ? `https://wa.me/${phone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}
