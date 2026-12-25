import {
  formatAssistantApiError,
  generateAssistantReply,
} from '../../server/assistant';

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export default async function businessAssistant(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid request payload.' }, 400);
  }

  try {
    const reply = await generateAssistantReply(payload);
    return jsonResponse({ reply });
  } catch (error) {
    const formatted = formatAssistantApiError(
      error,
      'H.M AI Assistant could not respond right now. Please try again.',
    );
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('[H.M AI Assistant Error]', error);
    }
    return jsonResponse({ error: formatted.message }, formatted.status);
  }
}
