import {
  formatAssistantApiError,
  generateAssistantReply,
} from '../../server/assistant.js';

interface VercelRequest {
  method?: string;
  body?: unknown;
}

interface VercelResponse {
  status(statusCode: number): VercelResponse;
  json(body: Record<string, unknown>): VercelResponse;
}

export default async function assistant(
  request: VercelRequest,
  response: VercelResponse,
): Promise<void> {
  if (request.method !== 'POST') {
    response.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  try {
    const reply = await generateAssistantReply(request.body);
    response.status(200).json({ reply });
  } catch (error) {
    const formatted = formatAssistantApiError(
      error,
      'H.M AI Assistant could not respond right now. Please try again.',
    );
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('[H.M AI Assistant Error]', error);
    }
    response.status(formatted.status).json({ error: formatted.message });
  }
}
