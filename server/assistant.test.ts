import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssistantPrompt,
  formatAssistantApiError,
  generateAssistantReply,
  normalizeAssistantRequest,
} from './assistant';
import { detectProductWithAi, scanBillWithAi } from './aiHandlers';
import businessAssistant from '../netlify/functions/business-assistant.mts';
import vercelAssistant from '../api/ai/assistant';
import scanBillFunction from '../netlify/functions/scan-bill.mts';
import detectProductFunction from '../netlify/functions/detect-product.mts';
import aiAction from '../api/ai/[action]';

describe('Business assistant request handling', () => {
  it('rejects empty questions and malformed request bodies', () => {
    assert.throws(() => normalizeAssistantRequest(null), /Invalid request payload/);
    assert.throws(() => normalizeAssistantRequest({ question: '  ' }), /enter a question/);
  });

  it('keeps staff-mode restrictions and bounds context and chat history', () => {
    const request = normalizeAssistantRequest({
      question: 'How much profit?',
      accessMode: 'staff',
      contextSummary: 'x'.repeat(60_001),
      history: Array.from({ length: 10 }, (_, index) => ({
        role: 'user',
        text: `message ${index}`,
      })),
    });
    const prompt = buildAssistantPrompt(request);

    assert.equal(request.contextSummary.length, 60_000);
    assert.equal(request.history.length, 8);
    assert.match(prompt.systemInstruction, /STAFF MODE ACTIVE/);
    assert.match(prompt.systemInstruction, /NEVER guess or calculate profit/);
    assert.match(prompt.input, /message 2/);
    assert.doesNotMatch(prompt.input, /message 1\n/);
  });

  it('reports an explicit configuration error when the server key is missing', async () => {
    const previousKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      await assert.rejects(
        generateAssistantReply({ question: 'How were sales today?' }),
        (error: unknown) => {
          const formatted = formatAssistantApiError(error, 'fallback');
          assert.equal(formatted.status, 503);
          assert.match(formatted.message, /GEMINI_API_KEY/);
          return true;
        },
      );
    } finally {
      if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previousKey;
    }
  });

  it('returns JSON method and payload errors from the Netlify function', async () => {
    const methodResponse = await businessAssistant(new Request('https://example.test', {
      method: 'GET',
    }));
    assert.equal(methodResponse.status, 405);

    const payloadResponse = await businessAssistant(
      new Request('https://example.test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: '  ' }),
      }),
    );
    assert.equal(payloadResponse.status, 400);
    assert.match((await payloadResponse.json()).error, /enter a question/);
  });

  it('uses the shared handler for Vercel API requests', async () => {
    const captured: { status?: number; body?: Record<string, unknown> } = {};
    const response = {
      status(statusCode: number) {
        captured.status = statusCode;
        return this;
      },
      json(body: Record<string, unknown>) {
        captured.body = body;
        return this;
      },
    };

    await vercelAssistant({ method: 'POST', body: { question: '  ' } }, response);

    assert.equal(captured.status, 400);
    assert.match(String(captured.body?.error), /enter a question/);
  });

  it('validates bill scan and product detection payloads before calling Gemini', async () => {
    await assert.rejects(
      scanBillWithAi({ mode: 'invalid' }),
      (error: unknown) => {
        assert.equal((error as { status?: number }).status, 400);
        assert.match((error as Error).message, /scan mode/);
        return true;
      },
    );
    await assert.rejects(
      detectProductWithAi({ mimeType: 'application/pdf', base64Data: 'x'.repeat(20) }),
      (error: unknown) => {
        assert.equal((error as { status?: number }).status, 400);
        assert.match((error as Error).message, /JPG, PNG, or WebP/);
        return true;
      },
    );
  });

  it('routes Netlify and Vercel image AI endpoints to their shared handlers', async () => {
    const scanResponse = await scanBillFunction(
      new Request('https://example.test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'invalid' }),
      }),
    );
    assert.equal(scanResponse.status, 400);
    assert.match((await scanResponse.json()).error, /scan mode/);

    const detectResponse = await detectProductFunction(
      new Request('https://example.test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mimeType: 'application/pdf', base64Data: 'x'.repeat(20) }),
      }),
    );
    assert.equal(detectResponse.status, 400);

    const captured: { status?: number; body?: Record<string, unknown> } = {};
    const response = {
      status(statusCode: number) {
        captured.status = statusCode;
        return this;
      },
      json(body: Record<string, unknown>) {
        captured.body = body;
        return this;
      },
    };
    await aiAction(
      { method: 'POST', query: { action: 'detect-product' }, body: { mimeType: 'application/pdf' } },
      response,
    );
    assert.equal(captured.status, 400);
    assert.match(String(captured.body?.error), /JPG, PNG, or WebP/);
  });
});