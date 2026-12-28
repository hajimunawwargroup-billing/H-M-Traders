import {
  detectProductWithAi,
  formatAiApiError,
  scanBillWithAi,
} from '../../server/aiHandlers.js';

interface VercelRequest {
  method?: string;
  query: { action?: string | string[] };
  body?: unknown;
}

interface VercelResponse {
  status(statusCode: number): VercelResponse;
  json(body: Record<string, unknown>): VercelResponse;
}

export default async function aiAction(
  request: VercelRequest,
  response: VercelResponse,
): Promise<void> {
  if (request.method !== 'POST') {
    response.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const action = Array.isArray(request.query.action)
    ? request.query.action[0]
    : request.query.action;
  const handler =
    action === 'scan-bill'
      ? scanBillWithAi
      : action === 'detect-product'
        ? detectProductWithAi
        : undefined;
  if (!handler) {
    response.status(404).json({ error: 'AI endpoint not found.' });
    return;
  }

  try {
    response.status(200).json(await handler(request.body));
  } catch (error) {
    const formatted = formatAiApiError(error, 'The AI request could not be completed.');
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('[H.M AI API Error]', error);
    }
    response.status(formatted.status).json({ error: formatted.message });
  }
}
