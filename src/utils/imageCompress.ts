const MAX_THUMBNAIL_CHARS = 32_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The selected image could not be decoded.'));
    img.src = dataUrl;
  });
}

function renderResizedJpeg(
  img: HTMLImageElement,
  maxDim: number,
  quality: number,
): string {
  const naturalW = img.naturalWidth || img.width || 1;
  const naturalH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas image compression is not supported in this browser.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Compresses any product photo to a lightweight JPEG thumbnail (~5–15 KB, <= 32,000 chars)
 * safe for both localStorage and Firebase Firestore syncing.
 */
export async function compressImageToThumbnail(
  file: File,
  maxDim = 160,
  quality = 0.72,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }
  const rawUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawUrl);

  let currentDim = maxDim;
  let currentQuality = quality;
  let dataUrl = renderResizedJpeg(img, currentDim, currentQuality);

  while (dataUrl.length > MAX_THUMBNAIL_CHARS && currentQuality > 0.35) {
    currentQuality = Math.max(0.35, currentQuality - 0.12);
    currentDim = Math.max(96, Math.round(currentDim * 0.85));
    dataUrl = renderResizedJpeg(img, currentDim, currentQuality);
  }

  return dataUrl;
}

export interface PreparedVisionMedia {
  mimeType: string;
  base64Data: string;
  previewUrl: string;
  isPdf: boolean;
  fileName: string;
}

/**
 * Prepares an uploaded bill photo or PDF for Gemini Vision API.
 * Large camera photos are resized cleanly to <= 1600px JPEG for crisp OCR and fast upload.
 */
export async function prepareMediaForVision(
  file: File,
  allowPdf = true,
): Promise<PreparedVisionMedia> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (isPdf) {
    if (!allowPdf) {
      throw new Error('Please upload an image photo (JPG, PNG, or WebP).');
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error('PDF file is larger than 10 MB. Please upload a smaller file.');
    }
    const dataUrl = await readFileAsDataUrl(file);
    const commaIdx = dataUrl.indexOf(',');
    return {
      mimeType: 'application/pdf',
      base64Data: commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl,
      previewUrl: '',
      isPdf: true,
      fileName: file.name,
    };
  }

  if (!file.type.startsWith('image/')) {
    throw new Error(
      allowPdf
        ? 'Unsupported file type. Upload a JPG, PNG, WebP photo, or PDF.'
        : 'Unsupported file type. Upload a JPG, PNG, or WebP photo.',
    );
  }

  const rawUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawUrl);
  const resizedDataUrl = renderResizedJpeg(img, 1600, 0.84);
  const commaIdx = resizedDataUrl.indexOf(',');

  return {
    mimeType: 'image/jpeg',
    base64Data: commaIdx !== -1 ? resizedDataUrl.slice(commaIdx + 1) : resizedDataUrl,
    previewUrl: resizedDataUrl,
    isPdf: false,
    fileName: file.name,
  };
}
