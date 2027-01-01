export interface CompressedBillPhoto {
  base64Data: string;
  mimeType: 'image/jpeg';
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
}

const DEFAULT_MAX_WIDTH = 1280;
const DEFAULT_JPEG_QUALITY = 0.75;
// Safe cap well below Vercel's 4.5 MB serverless body limit
const MAX_COMPRESSED_BASE64_LEN = 3_000_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected photo.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read photo file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid or unsupported image file.'));
    img.src = src;
  });
}

/**
 * Resizes and compresses a mobile/desktop bill photo client-side via canvas
 * (max width ~1280px, JPEG quality ~0.75) for fast upload under Vercel's payload limit.
 */
export async function compressBillPhotoFile(
  file: File,
  maxWidth = DEFAULT_MAX_WIDTH,
  quality = DEFAULT_JPEG_QUALITY,
): Promise<CompressedBillPhoto> {
  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(dataUrl);

  const srcWidth = img.naturalWidth || img.width || maxWidth;
  const srcHeight = img.naturalHeight || img.height || maxWidth;
  const scale = srcWidth > maxWidth ? maxWidth / srcWidth : 1;
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable for image compression.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  let currentQuality = quality;
  let jpegDataUrl = canvas.toDataURL('image/jpeg', currentQuality);
  let base64Data = jpegDataUrl.split(',')[1] ?? '';

  while (base64Data.length > MAX_COMPRESSED_BASE64_LEN && currentQuality > 0.45) {
    currentQuality = Math.round((currentQuality - 0.1) * 100) / 100;
    jpegDataUrl = canvas.toDataURL('image/jpeg', currentQuality);
    base64Data = jpegDataUrl.split(',')[1] ?? '';
  }

  if (base64Data.length > MAX_COMPRESSED_BASE64_LEN) {
    throw new Error('Photo is still too large after compression. Please capture a smaller image.');
  }

  return {
    base64Data,
    mimeType: 'image/jpeg',
    originalBytes: file.size,
    compressedBytes: Math.round((base64Data.length * 3) / 4),
    width: targetWidth,
    height: targetHeight,
  };
}

// Strict cap < 300 KB base64 so bill photos fit safely in Firestore Spark plan without Firebase Storage
export const FIRESTORE_BILL_PHOTO_MAX_CHARS = 300_000;

export function validateFirestoreBillPhotoDataUrl(dataUrl: string): boolean {
  if (typeof dataUrl !== 'string') return false;
  const trimmed = dataUrl.trim();
  if (!trimmed.startsWith('data:image/jpeg;base64,')) return false;
  return trimmed.length >= 32 && trimmed.length < FIRESTORE_BILL_PHOTO_MAX_CHARS;
}

export interface CompressedFirestoreBillPhoto {
  imageDataUrl: string;
  originalBytes: number;
  dataUrlChars: number;
  width: number;
  height: number;
}

/**
 * Compresses a manual bill photo client-side (max width ~1000px, JPEG ~0.65)
 * and guarantees the resulting data URL stays strictly under `300_000` chars
 * for Firestore Spark free-tier storage.
 */
export async function compressBillPhotoForFirestore(
  file: File,
): Promise<CompressedFirestoreBillPhoto> {
  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(dataUrl);

  const srcWidth = img.naturalWidth || img.width || 1000;
  const srcHeight = img.naturalHeight || img.height || 1000;

  let maxW = 1000;
  let quality = 0.65;
  let bestDataUrl = '';
  let targetWidth = srcWidth;
  let targetHeight = srcHeight;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable for image compression.');
  }

  for (let pass = 0; pass < 7; pass++) {
    const scale = srcWidth > maxW ? maxW / srcWidth : 1;
    targetWidth = Math.max(1, Math.round(srcWidth * scale));
    targetHeight = Math.max(1, Math.round(srcHeight * scale));
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    bestDataUrl = canvas.toDataURL('image/jpeg', quality);
    if (bestDataUrl.length < FIRESTORE_BILL_PHOTO_MAX_CHARS) {
      return {
        imageDataUrl: bestDataUrl,
        originalBytes: file.size,
        dataUrlChars: bestDataUrl.length,
        width: targetWidth,
        height: targetHeight,
      };
    }

    if (quality > 0.42) {
      quality = Math.round((quality - 0.08) * 100) / 100;
    } else if (maxW > 720) {
      maxW = Math.max(720, maxW - 140);
      quality = 0.55;
    } else {
      break;
    }
  }

  throw new Error(
    'Bill photo is still above 300 KB after compression. Please retake a clearer, closer photo.',
  );
}

// Order slips use slightly higher resolution (~1200px, JPEG ~0.75) for handwritten Urdu/English legibility
export const FIRESTORE_ORDER_SLIP_MAX_CHARS = 450_000;

export function validateOrderSlipDataUrl(dataUrl: string): boolean {
  if (typeof dataUrl !== 'string') return false;
  const trimmed = dataUrl.trim();
  if (!trimmed.startsWith('data:image/jpeg;base64,')) return false;
  return trimmed.length >= 32 && trimmed.length < FIRESTORE_ORDER_SLIP_MAX_CHARS;
}

/**
 * Compresses a handwritten market order slip photo client-side via Canvas
 * (starting at max width ~1200px, JPEG quality ~0.75) while keeping the final
 * base64 data URL strictly below 450 KB for Firestore Spark plan & /api/ limits.
 */
export async function compressOrderSlipForFirestore(
  file: File,
): Promise<CompressedFirestoreBillPhoto> {
  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(dataUrl);

  const srcWidth = img.naturalWidth || img.width || 1200;
  const srcHeight = img.naturalHeight || img.height || 1200;

  let maxW = 1200;
  let quality = 0.75;
  let bestDataUrl = '';
  let targetWidth = srcWidth;
  let targetHeight = srcHeight;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable for image compression.');
  }

  for (let pass = 0; pass < 8; pass++) {
    const scale = srcWidth > maxW ? maxW / srcWidth : 1;
    targetWidth = Math.max(1, Math.round(srcWidth * scale));
    targetHeight = Math.max(1, Math.round(srcHeight * scale));
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    bestDataUrl = canvas.toDataURL('image/jpeg', quality);
    if (bestDataUrl.length < FIRESTORE_ORDER_SLIP_MAX_CHARS) {
      return {
        imageDataUrl: bestDataUrl,
        originalBytes: file.size,
        dataUrlChars: bestDataUrl.length,
        width: targetWidth,
        height: targetHeight,
      };
    }

    if (quality > 0.45) {
      quality = Math.round((quality - 0.08) * 100) / 100;
    } else if (maxW > 800) {
      maxW = Math.max(800, maxW - 140);
      quality = 0.62;
    } else {
      break;
    }
  }

  throw new Error(
    'Order slip photo is still too large after compression. Please retake a closer photo.',
  );
}
