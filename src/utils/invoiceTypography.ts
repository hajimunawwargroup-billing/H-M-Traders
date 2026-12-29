export type InvoiceFontFamilyId = 'default' | 'arial' | 'system' | 'roboto' | 'classic';

export interface InvoiceFontFamilyOption {
  id: InvoiceFontFamilyId;
  label: string;
  stack: string;
}

export const INVOICE_FONT_FAMILIES: readonly InvoiceFontFamilyOption[] = [
  {
    id: 'default',
    label: 'Default (Sans)',
    stack: '"Public Sans", "Noto Sans Arabic", "Noto Naskh Arabic", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'arial',
    label: 'Arial',
    stack: 'Arial, Helvetica, "Noto Sans Arabic", "Noto Naskh Arabic", sans-serif',
  },
  {
    id: 'system',
    label: 'Inter / System UI',
    stack: '"Inter", system-ui, -apple-system, "Segoe UI", "Noto Sans Arabic", sans-serif',
  },
  {
    id: 'roboto',
    label: 'Roboto',
    stack: '"Roboto", "Public Sans", "Noto Sans Arabic", Arial, sans-serif',
  },
  {
    id: 'classic',
    label: 'Times / Classic',
    stack: '"Times New Roman", Times, "Noto Naskh Arabic", "Noto Sans Arabic", serif',
  },
];

export const DEFAULT_INVOICE_FONT_SIZE = 9.8;
export const MIN_INVOICE_FONT_SIZE = 8;
export const MAX_INVOICE_FONT_SIZE = 13;
export const INVOICE_FONT_STEP = 0.5;
export const INVOICE_TYPOGRAPHY_STORAGE_KEY = 'hm_traders_invoice_typography_v1';

export interface InvoiceTypographyPrefs {
  fontSizePx: number;
  fontFamily: InvoiceFontFamilyId;
}

export const DEFAULT_INVOICE_TYPOGRAPHY: InvoiceTypographyPrefs = {
  fontSizePx: DEFAULT_INVOICE_FONT_SIZE,
  fontFamily: 'default',
};

export function clampInvoiceFontSize(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_INVOICE_FONT_SIZE;
  const clamped = Math.max(MIN_INVOICE_FONT_SIZE, Math.min(MAX_INVOICE_FONT_SIZE, num));
  return Math.round(clamped * 2) / 2 === Math.round(clamped * 10) / 10
    ? Math.round(clamped * 10) / 10
    : Math.round(clamped * 10) / 10;
}

export function isValidInvoiceFontFamily(value: unknown): value is InvoiceFontFamilyId {
  return INVOICE_FONT_FAMILIES.some((opt) => opt.id === value);
}

export function resolveInvoiceFontStack(id: InvoiceFontFamilyId): string {
  return (
    INVOICE_FONT_FAMILIES.find((opt) => opt.id === id)?.stack ??
    INVOICE_FONT_FAMILIES[0].stack
  );
}

export function loadInvoiceTypography(): InvoiceTypographyPrefs {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_INVOICE_TYPOGRAPHY };
  }
  try {
    const raw = window.localStorage.getItem(INVOICE_TYPOGRAPHY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_INVOICE_TYPOGRAPHY };
    const parsed = JSON.parse(raw) as Partial<InvoiceTypographyPrefs>;
    const fontFamily: InvoiceFontFamilyId = isValidInvoiceFontFamily(parsed.fontFamily)
      ? parsed.fontFamily
      : 'default';
    const fontSizePx = clampInvoiceFontSize(Number(parsed.fontSizePx));
    return { fontSizePx, fontFamily };
  } catch {
    return { ...DEFAULT_INVOICE_TYPOGRAPHY };
  }
}

export function saveInvoiceTypography(prefs: InvoiceTypographyPrefs): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const normalized: InvoiceTypographyPrefs = {
      fontSizePx: clampInvoiceFontSize(prefs.fontSizePx),
      fontFamily: isValidInvoiceFontFamily(prefs.fontFamily) ? prefs.fontFamily : 'default',
    };
    window.localStorage.setItem(INVOICE_TYPOGRAPHY_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors
  }
}
