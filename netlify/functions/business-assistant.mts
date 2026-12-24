import { ApiError, GoogleGenAI } from '@google/genai';
import type { Config } from '@netlify/functions';
import { buildAssistantPrompt, generateAssistantReply } from '../../server/assistant.ts';

export const config: Config = {
  path: '/api/ai/assistant',
};

export default async function handler(request: Request): Promise<Response> {
  const headers = { 'Cache-Control': 'no-store' };
  if (request.method !== 'POST') {
    return Response.json(
      { error: 'Send assistant questions with POST.' },
      { status: 405, headers: { ...headers, Allow: 'POST' } },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON request.' }, { status: 400, headers });
  }

  const prompt = buildAssistantPrompt(payload);
  if ('error' in prompt) {
    return Response.json(prompt, { status: 400, headers });
  }

  try {
    const reply = await generateAssistantReply(new GoogleGenAI({}), prompt);
    if (!reply) {
      return Response.json(
        { error: 'H.M AI Assistant returned an empty response. Please try asking again.' },
        { status: 502, headers },
      );
    }
    return Response.json({ reply }, { headers });
  } catch (error) {
    const providerStatus = error instanceof ApiError ? error.status : undefined;
    console.error('[H.M AI Assistant] Gemini request failed', providerStatus ?? 'network or runtime error');
    if (providerStatus === 429) {
      return Response.json(
        { error: 'H.M AI Assistant is busy. Please wait a moment and try again.' },
        { status: 429, headers },
      );
    }
    return Response.json(
      { error: 'H.M AI Assistant could not respond right now. Please try again.' },
      { status: 502, headers },
    );
  }
}
