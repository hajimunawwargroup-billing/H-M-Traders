import type { CompanyProfile, Invoice } from '../types/models';
import {
  DEFAULT_LETTERHEAD_PATH,
  isLegacyLetterheadPath,
} from '../store/seedData';
import { formatFixedAmount, formatInvoiceDate } from './calculations';
import { numberToWords } from './numberToWords';
import { sanitizeProductName } from './wholesaleProduct';

export type InvoiceImageFormat = 'png' | 'jpeg';

export interface InvoiceCanvasLayout {
  width: number;
  height: number;
  padX: number;
  padY: number;
  contentW: number;
  bannerTop: number;
  bannerH: number;
  metaTop: number;
  metaH: number;
  tableTop: number;
  tableHeaderH: number;
  rowH: number;
  tableH: number;
  footerTop: number;
  footerH: number;
}

export interface GeneratedInvoiceImage {
  file: File;
  blob: Blob;
  filename: string;
  width: number;
  height: number;
}

function sanitizeFileSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function buildInvoiceImageFilename(
  invoiceNo: string,
  customerName = '',
  format: InvoiceImageFormat = 'png',
): string {
  const safeId = sanitizeFileSegment(invoiceNo) || 'Invoice';
  const safeParty = sanitizeFileSegment(customerName);
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  return safeParty
    ? `HM-Traders-Inv-${safeId}-${safeParty}.${ext}`
    : `HM-Traders-Inv-${safeId}.${ext}`;
}

/**
 * Computes fixed-width high-DPI (1240px) Canvas2D layout coordinates so invoices
 * never clip on mobile `< 640px` viewports and scale cleanly for 1 to 100+ items.
 */
export function computeInvoiceCanvasLayout(
  itemCount: number,
  hasNotes: boolean,
  hasDiscount: boolean,
): InvoiceCanvasLayout {
  const width = 1240;
  const padX = 44;
  const padY = 36;
  const contentW = width - padX * 2; // 1152px
  const bannerTop = padY;
  const bannerH = Math.round(contentW / 4); // exact 4:1 ratio = 288px
  const metaTop = bannerTop + bannerH + 16;
  const metaH = 92;
  const tableTop = metaTop + metaH + 16;
  const tableHeaderH = 42;
  const rowH = 38;
  const safeCount = Math.max(1, itemCount);
  const tableH = tableHeaderH + safeCount * rowH;
  const footerTop = tableTop + tableH + 18;
  const footerH = (hasNotes ? 210 : 182) + (hasDiscount ? 22 : 0);
  const height = footerTop + footerH + padY;

  return {
    width,
    height,
    padX,
    padY,
    contentW,
    bannerTop,
    bannerH,
    metaTop,
    metaH,
    tableTop,
    tableHeaderH,
    rowH,
    tableH,
    footerTop,
    footerH,
  };
}

function loadImageWithTimeout(src: string, timeoutMs = 2500): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    let settled = false;
    const done = (img: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(img);
    };
    const timer = globalThis.setTimeout(() => done(null), timeoutMs);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      globalThis.clearTimeout(timer);
      done(img.naturalWidth > 0 ? img : null);
    };
    img.onerror = () => {
      globalThis.clearTimeout(timer);
      done(null);
    };
    img.src = src;
  });
}

function drawEllipsizedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
): void {
  if (maxWidth <= 8) return;
  if (ctx.measureText(text).width <= maxWidth) {
    ctx.fillText(text, x, y);
    return;
  }
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  ctx.fillText(text.slice(0, Math.max(0, lo)) + ellipsis, x, y);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const remaining = [current, ...words.slice(i + 1)].join(' ');
        lines.push(remaining);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Renders a crisp high-DPI invoice picture directly via native HTML5 Canvas2D
 * (zero `html-to-image` SVG foreignObject glitches and zero `jsPDF` overhead).
 * Works 100% offline in the PWA using cached letterhead media.
 */
export async function generateInvoiceImageFile(
  invoice: Invoice,
  company: CompanyProfile,
  format: InvoiceImageFormat = 'png',
): Promise<GeneratedInvoiceImage> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas invoice image export requires a browser environment.');
  }
  if ('fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font loading timeout
    }
  }

  const hasNotes = Boolean(invoice.notes && invoice.notes.trim());
  const hasDiscount = invoice.totalDiscount > 0;
  const layout = computeInvoiceCanvasLayout(invoice.items.length, hasNotes, hasDiscount);

  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  const sansFont = 'system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
  const urduFont = '"Noto Naskh Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif';

  // White page background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, layout.width, layout.height);

  // 1. 4:1 Letterhead Banner
  const letterheadUrl =
    !company.letterheadDataUrl || isLegacyLetterheadPath(company.letterheadDataUrl)
      ? DEFAULT_LETTERHEAD_PATH
      : company.letterheadDataUrl;
  const bannerImg =
    (await loadImageWithTimeout(letterheadUrl)) ??
    (letterheadUrl !== DEFAULT_LETTERHEAD_PATH
      ? await loadImageWithTimeout(DEFAULT_LETTERHEAD_PATH)
      : null);

  if (bannerImg) {
    ctx.drawImage(bannerImg, layout.padX, layout.bannerTop, layout.contentW, layout.bannerH);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(layout.padX, layout.bannerTop, layout.contentW, layout.bannerH);
  } else {
    // Graceful text banner fallback if offline image cache is empty
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(layout.padX, layout.bannerTop, layout.contentW, layout.bannerH);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 54px ${sansFont}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(company.name || 'H.M TRADERS', layout.width / 2, layout.bannerTop + 112);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `600 24px ${sansFont}`;
    ctx.fillText(
      company.tagline || 'DEALS IN ASLI SHAHBAZ INDUSTRY',
      layout.width / 2,
      layout.bannerTop + 174,
    );
    if (company.phones) {
      ctx.font = `500 20px ${sansFont}`;
      ctx.fillText(company.phones, layout.width / 2, layout.bannerTop + 220);
    }
    ctx.textAlign = 'left';
  }

  // 2. Compact Metadata Strip
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(layout.padX, layout.metaTop, layout.contentW, layout.metaH);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(layout.padX, layout.metaTop, layout.contentW, layout.metaH);

  const splitX = layout.padX + Math.round(layout.contentW * 0.54);
  ctx.beginPath();
  ctx.moveTo(splitX, layout.metaTop);
  ctx.lineTo(splitX, layout.metaTop + layout.metaH);
  ctx.stroke();

  // Left metadata: INVOICE + Account No pill + Customer Name
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0f172a';
  ctx.font = `800 24px ${sansFont}`;
  ctx.fillText('INVOICE', layout.padX + 18, layout.metaTop + 28);

  const accText = `Account No: ${invoice.customerAccountNo || 'Walk-in'}`;
  ctx.font = `600 15px ${sansFont}`;
  const pillW = Math.min(ctx.measureText(accText).width + 20, splitX - (layout.padX + 145));
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(layout.padX + 132, layout.metaTop + 15, pillW, 26);
  ctx.fillStyle = '#334155';
  drawEllipsizedText(ctx, accText, layout.padX + 142, layout.metaTop + 28, pillW - 16);

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 21px ${sansFont}`;
  drawEllipsizedText(
    ctx,
    invoice.customerName || 'Walk-in Customer',
    layout.padX + 18,
    layout.metaTop + 66,
    splitX - layout.padX - 34,
  );

  // Right metadata: 2x2 grid (Inv No, Date, Term Days, Due Date)
  const rightCol1X = splitX + 18;
  const rightCol2X = splitX + Math.round((layout.padX + layout.contentW - splitX) * 0.5);
  const drawMetaPair = (label: string, val: string, x: number, y: number, maxW: number) => {
    ctx.fillStyle = '#64748b';
    ctx.font = `600 15px ${sansFont}`;
    ctx.fillText(label, x, y);
    const labelW = ctx.measureText(label).width + 8;
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 16px ${sansFont}`;
    drawEllipsizedText(ctx, val, x + labelW, y, Math.max(40, maxW - labelW));
  };
  const halfRightW = Math.round((layout.padX + layout.contentW - splitX) * 0.48) - 16;
  drawMetaPair('Inv No:', invoice.invoiceNo, rightCol1X, layout.metaTop + 30, halfRightW);
  drawMetaPair('Date:', formatInvoiceDate(invoice.date), rightCol2X, layout.metaTop + 30, halfRightW);
  drawMetaPair('Term Days:', `${invoice.termsDays} Days`, rightCol1X, layout.metaTop + 64, halfRightW);
  drawMetaPair('Due Date:', formatInvoiceDate(invoice.dueDate), rightCol2X, layout.metaTop + 64, halfRightW);

  // 3. 7-Column Items Table (no GST/FBR or GL codes)
  const colSpecs = [
    { label: 'SrNo', pct: 0.055, align: 'center' as const },
    { label: 'Product Name', pct: 0.475, align: 'left' as const },
    { label: 'Quantity', pct: 0.105, align: 'right' as const },
    { label: 'Rate', pct: 0.095, align: 'right' as const },
    { label: 'Dis %', pct: 0.065, align: 'right' as const },
    { label: 'Discount', pct: 0.085, align: 'right' as const },
    { label: 'Amount', pct: 0.12, align: 'right' as const },
  ];
  const colBounds: Array<{ x: number; w: number; label: string; align: 'left' | 'center' | 'right' }> = [];
  let cursorX = layout.padX;
  for (let i = 0; i < colSpecs.length; i++) {
    const w =
      i === colSpecs.length - 1
        ? layout.padX + layout.contentW - cursorX
        : Math.round(layout.contentW * colSpecs[i].pct);
    colBounds.push({ x: cursorX, w, label: colSpecs[i].label, align: colSpecs[i].align });
    cursorX += w;
  }

  // Table header row (#1e293b)
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(layout.padX, layout.tableTop, layout.contentW, layout.tableHeaderH);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 16px ${sansFont}`;
  ctx.textBaseline = 'middle';
  const headerMidY = layout.tableTop + layout.tableHeaderH / 2;

  for (const col of colBounds) {
    ctx.textAlign = col.align;
    const textX =
      col.align === 'center'
        ? col.x + col.w / 2
        : col.align === 'right'
          ? col.x + col.w - 10
          : col.x + 10;
    ctx.fillText(col.label, textX, headerMidY);
  }

  // Table body rows
  const itemsToDraw = invoice.items.length > 0 ? invoice.items : [];
  for (let idx = 0; idx < itemsToDraw.length; idx++) {
    const item = itemsToDraw[idx];
    const rowTop = layout.tableTop + layout.tableHeaderH + idx * layout.rowH;
    const rowMidY = rowTop + layout.rowH / 2;

    if (idx % 2 === 1) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(layout.padX, rowTop, layout.contentW, layout.rowH);
    }

    // Row bottom border
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(layout.padX, rowTop + layout.rowH);
    ctx.lineTo(layout.padX + layout.contentW, rowTop + layout.rowH);
    ctx.stroke();

    // SrNo
    ctx.fillStyle = '#334155';
    ctx.font = `600 15px ${sansFont}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(idx + 1), colBounds[0].x + colBounds[0].w / 2, rowMidY);

    // Product Name (English left + optional Urdu right-aligned RTL)
    const cleanEng = sanitizeProductName(item.productName);
    const cleanUrdu = (item.urduName || '').trim();
    const showUrdu = Boolean(cleanUrdu) && !cleanEng.includes(cleanUrdu);
    let engMaxW = colBounds[1].w - 20;

    if (showUrdu) {
      ctx.save();
      ctx.font = `600 16px ${urduFont}`;
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#1e293b';
      const urduW = Math.min(ctx.measureText(cleanUrdu).width, colBounds[1].w * 0.44);
      ctx.fillText(cleanUrdu, colBounds[1].x + colBounds[1].w - 10, rowMidY, urduW);
      ctx.restore();
      engMaxW = Math.max(80, colBounds[1].w - urduW - 28);
    }

    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `600 16px ${sansFont}`;
    drawEllipsizedText(ctx, cleanEng, colBounds[1].x + 10, rowMidY, engMaxW);

    // Quantity + unit
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = `600 15px ${sansFont}`;
    const qtyLabel = `${item.quantity} ${item.unit || 'Pcs'}`;
    drawEllipsizedText(ctx, qtyLabel, colBounds[2].x + colBounds[2].w - 10, rowMidY, colBounds[2].w - 16);

    // Rate (2 decimals)
    ctx.font = `500 15px ${sansFont}`;
    ctx.fillText(formatFixedAmount(item.rate), colBounds[3].x + colBounds[3].w - 10, rowMidY);

    // Dis %
    const discPctText = item.discountPercent > 0 ? `${item.discountPercent}%` : '0%';
    ctx.fillStyle = '#475569';
    ctx.fillText(discPctText, colBounds[4].x + colBounds[4].w - 10, rowMidY);

    // Discount
    ctx.fillText(formatFixedAmount(item.discount), colBounds[5].x + colBounds[5].w - 10, rowMidY);

    // Amount (bold)
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 16px ${sansFont}`;
    ctx.fillText(formatFixedAmount(item.amount), colBounds[6].x + colBounds[6].w - 10, rowMidY);
  }

  // Outer table border + vertical column dividers
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(layout.padX, layout.tableTop, layout.contentW, layout.tableH);
  for (let i = 1; i < colBounds.length; i++) {
    ctx.beginPath();
    ctx.moveTo(colBounds[i].x, layout.tableTop);
    ctx.lineTo(colBounds[i].x, layout.tableTop + layout.tableH);
    ctx.stroke();
  }

  // 4. Bottom Summary: Left (Total in Words + Remarks + Signatures) & Right (Totals Box)
  const leftW = Math.round(layout.contentW * 0.66);
  const rightX = layout.padX + leftW + 20;
  const rightW = layout.contentW - leftW - 20;

  // Total in Words strip (live Pakistani currency words)
  const wordsText = `Total in Words: ${numberToWords(invoice.total)}`;
  ctx.font = `600 14px ${sansFont}`;
  const wordLines = wrapTextLines(ctx, wordsText, leftW - 24, 3);
  const wordsBoxH = Math.max(38, wordLines.length * 20 + 16);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(layout.padX, layout.footerTop, leftW, wordsBoxH);
  ctx.fillStyle = '#64748b';
  ctx.fillRect(layout.padX, layout.footerTop, 4, wordsBoxH);
  ctx.fillStyle = '#1e293b';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  wordLines.forEach((line, idx) => {
    drawEllipsizedText(ctx, line, layout.padX + 14, layout.footerTop + 8 + idx * 20, leftW - 22);
  });

  let sigBaseY = layout.footerTop + wordsBoxH + 22;
  if (hasNotes) {
    ctx.fillStyle = '#475569';
    ctx.font = `500 14px ${sansFont}`;
    drawEllipsizedText(ctx, `Remarks: ${invoice.notes.trim()}`, layout.padX + 4, sigBaseY - 10, leftW - 10);
    sigBaseY += 26;
  }

  // Compact signatures (Prepared By + Approved By CEO)
  const preparedName = (company.preparedByName || 'FAIZAN GILLANI').toUpperCase();
  const preparedLabel = (company.preparedByLabel || 'PREPARED BY').toUpperCase();
  const approvedName = (company.approvedByName || 'MIAN ANAS SHAHBAZ MUNAWAR').toUpperCase();
  const approvedLabel = (company.approvedByLabel || 'APPROVED BY (CEO)').toUpperCase();

  const drawSignature = (name: string, role: string, x: number, w: number, y: number) => {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 15px ${sansFont}`;
    ctx.fillText(name, x + w / 2, y + 26, w);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(x, y + 32);
    ctx.lineTo(x + w, y + 32);
    ctx.stroke();
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#64748b';
    ctx.font = `600 12px ${sansFont}`;
    ctx.fillText(role, x + w / 2, y + 38, w);
  };

  drawSignature(preparedName, preparedLabel, layout.padX + 6, 220, sigBaseY + 18);
  drawSignature(approvedName, approvedLabel, layout.padX + 270, 290, sigBaseY + 18);

  // Right Totals Box
  const subRowH = 38;
  const discRowH = hasDiscount ? 36 : 0;
  const totalRowH = 48;
  const totalsBoxH = subRowH + discRowH + totalRowH;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(rightX, layout.footerTop, rightW, totalsBoxH);
  ctx.textBaseline = 'middle';

  // Sub Total row
  ctx.textAlign = 'left';
  ctx.fillStyle = '#334155';
  ctx.font = `600 16px ${sansFont}`;
  ctx.fillText('Sub Total', rightX + 14, layout.footerTop + subRowH / 2);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 17px ${sansFont}`;
  ctx.fillText(formatFixedAmount(invoice.subTotal), rightX + rightW - 14, layout.footerTop + subRowH / 2);

  // Discount row (if > 0)
  if (hasDiscount) {
    const discTop = layout.footerTop + subRowH;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rightX, discTop);
    ctx.lineTo(rightX + rightW, discTop);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = `600 16px ${sansFont}`;
    ctx.fillText('Discount', rightX + 14, discTop + discRowH / 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 17px ${sansFont}`;
    ctx.fillText(`-${formatFixedAmount(invoice.totalDiscount)}`, rightX + rightW - 14, discTop + discRowH / 2);
  }

  // Grand Total dark slate row
  const grandTop = layout.footerTop + subRowH + discRowH;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(rightX, grandTop, rightW, totalRowH);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 18px ${sansFont}`;
  ctx.fillText('Total', rightX + 14, grandTop + totalRowH / 2);
  ctx.textAlign = 'right';
  ctx.fillText(`Rs. ${formatFixedAmount(invoice.total)}`, rightX + rightW - 14, grandTop + totalRowH / 2);

  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(rightX, layout.footerTop, rightW, totalsBoxH);

  // Export Blob + File
  const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  const quality = format === 'jpeg' ? 0.92 : undefined;
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error('Could not encode invoice picture.'));
      },
      mimeType,
      quality,
    );
  });

  const filename = buildInvoiceImageFilename(invoice.invoiceNo, invoice.customerName, format);
  const file = new File([blob], filename, { type: mimeType });
  return { file, blob, filename, width: layout.width, height: layout.height };
}

/**
 * Copies a PNG invoice image blob directly to the system clipboard so desktop
 * users can paste (`Ctrl+V`) straight into WhatsApp Web without hunting Downloads.
 * Never throws; returns `false` when ClipboardItem is unsupported or denied.
 */
export async function copyImageBlobToClipboard(blob: Blob): Promise<boolean> {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const ClipboardItemCtor = (
      globalThis as typeof globalThis & {
        ClipboardItem?: new (items: Record<string, Blob>) => ClipboardItem;
      }
    ).ClipboardItem;
    if (!nav?.clipboard?.write || !ClipboardItemCtor) {
      return false;
    }
    const pngBlob = blob.type === 'image/png' ? blob : new Blob([blob], { type: 'image/png' });
    await nav.clipboard.write([new ClipboardItemCtor({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}
