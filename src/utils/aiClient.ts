import type { AppAccessMode } from '../types/models';
import type {
  BillScanMode,
  DetectedProductSuggestion,
  ScannedBillResult,
} from './aiBillMatcher';

export interface AssistantChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

async function postAiJson<TResponse>(
  endpoint: string,
  payload: Record<string, unknown>,
  timeoutMs: number,
): Promise<TResponse> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'You appear to be offline. Connect to the internet to use Gemini AI features — regular billing and inventory still work offline.',
    );
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? ((await response.json()) as Record<string, unknown>)
      : null;

    if (!response.ok) {
      const serverMsg =
        data && typeof data.error === 'string' && data.error.trim()
          ? data.error.trim()
          : `AI request failed (${response.status}). Please try again.`;
      throw new Error(serverMsg);
    }

    if (!data) {
      throw new Error('Unexpected response from the AI server. Please try again.');
    }

    return data as TResponse;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('The AI request timed out. Please check your connection and try again.');
    }
    if (err instanceof TypeError) {
      throw new Error(
        'Unable to reach the AI server. Check your internet connection or retry in a moment.',
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function scanBillWithAi(params: {
  mode: BillScanMode;
  mimeType: string;
  base64Data: string;
  existingBrands: string[];
  existingCategories: string[];
}): Promise<ScannedBillResult> {
  const data = await postAiJson<{ result: ScannedBillResult }>(
    '/api/ai/scan-bill',
    params,
    90_000,
  );
  return data.result;
}

export async function detectProductFromPhotoWithAi(params: {
  mimeType: string;
  base64Data: string;
  knownBrands: string[];
  knownCategories: string[];
}): Promise<DetectedProductSuggestion> {
  const data = await postAiJson<{ suggestion: DetectedProductSuggestion }>(
    '/api/ai/detect-product',
    params,
    90_000,
  );
  return data.suggestion;
}

export async function askBusinessAssistantWithAi(params: {
  question: string;
  history: AssistantChatTurn[];
  contextSummary: string;
  accessMode: AppAccessMode;
}): Promise<string> {
  const data = await postAiJson<{ reply: string }>(
    '/api/ai/assistant',
    params,
    90_000,
  );
  return data.reply;
}
