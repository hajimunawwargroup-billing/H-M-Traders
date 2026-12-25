import { detectProductWithAi, formatAiApiError } from '../../server/aiHandlers';

export default async function detectProduct(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  try {
    return Response.json(await detectProductWithAi(payload));
  } catch (error) {
    const formatted = formatAiApiError(
      error,
      'Could not detect product details from the photo.',
    );
    if (formatted.status >= 500 && formatted.status !== 503) {
      console.error('[H.M AI Product Detection Error]', error);
    }
    return Response.json({ error: formatted.message }, { status: formatted.status });
  }
}
