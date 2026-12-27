interface VercelRequest {
  method?: string;
}

interface VercelResponse {
  status(statusCode: number): VercelResponse;
  json(body: Record<string, unknown>): VercelResponse;
}

export default function health(
  request: VercelRequest,
  response: VercelResponse,
): void {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  response.status(200).json({
    ok: true,
    platform: 'vercel',
    aiConfigured: Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY'),
  });
}
