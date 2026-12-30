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
