import { GoogleGenAI } from '@google/genai';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';

export interface AssistantChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantRequest {
  question: string;
  history: AssistantChatTurn[];
  contextSummary: string;
  accessMode: 'owner' | 'staff';
}

interface AssistantError extends Error {
  status?: number;
}

function createAssistantError(message: string, status = 500): AssistantError {
  const error = new Error(message) as AssistantError;
  error.status = status;
  return error;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeAssistantRequest(value: unknown): AssistantRequest {
  if (!isPlainObject(value)) {
    throw createAssistantError('Invalid request payload.', 400);
  }

  const { question, history = [], contextSummary = '', accessMode = 'owner' } = value;
  if (typeof question !== 'string' || question.trim().length === 0) {
    throw createAssistantError('Please enter a question for H.M AI Assistant.', 400);
  }

  const safeHistory = Array.isArray(history)
    ? history
        .slice(-8)
        .filter(
          (message): message is AssistantChatTurn =>
            isPlainObject(message) &&
            (message.role === 'user' || message.role === 'assistant') &&
            typeof message.text === 'string' &&
            message.text.trim().length > 0,
        )
    : [];

  return {
    question: question.trim(),
    history: safeHistory,
    contextSummary: String(contextSummary ?? '').slice(0, 60_000),
    accessMode: accessMode === 'staff' ? 'staff' : 'owner',
  };
}

export function buildAssistantPrompt(request: AssistantRequest) {
  const staffGuard =
    request.accessMode === 'staff'
      ? [
          'CRITICAL SECURITY RULE (STAFF MODE ACTIVE):',
          '- Profit margins, gross profit, net profit, COGS, product cost/purchase prices, and supplier purchase costs are STRICTLY CONFIDENTIAL and excluded from your data.',
          '- If the user asks about profit, margins, cost prices, purchase rates, or supplier bills, politely refuse in their language and tell them that Profit & Cost data is restricted to Admin accounts only.',
          '- NEVER guess or calculate profit or cost rates in Staff Mode.',
        ].join('\n')
      : 'OWNER MODE ACTIVE: You may share all figures present in the live data, including margins, profits, purchases, receivables, cash book, and inventory valuation.';

  const systemInstruction = [
    'You are the H.M AI Business Assistant for H.M TRADERS (Deals In Asli Shahbaz Industry), a wholesale sanitary, pipes, conduits, and fittings business in Pakistan.',
    'LANGUAGE RULE: Automatically reply in the exact language and script of the user’s latest message:',
    '- If the user writes in Urdu script (اردو), answer in clear, polite Urdu.',
    '- If the user writes in Roman Urdu (e.g., "Aaj ki sales aur closing cash kitna hai?"), answer in natural, clear Roman Urdu.',
    '- If the user writes in English, answer in concise business English.',
    'ACCURACY & GROUNDING RULE:',
    '- Answer STRICTLY using the LIVE H.M TRADERS DATA SNAPSHOT provided below. Do not invent customers, invoices, cheques, brands, or amounts.',
    '- Format PKR amounts clearly like Rs. 125,000.',
    '- If a brand, customer, or timeframe has 0 sales or no matching records in the data, state that clearly.',
    '- Keep replies scannable and concise with bullet points when listing customers, brands, low-stock items, or cheques.',
    staffGuard,
    '',
    '=== LIVE H.M TRADERS DATA SNAPSHOT ===',
    request.contextSummary,
    '=== END LIVE DATA SNAPSHOT ===',
  ].join('\n');

  const transcriptLines = request.history.map(
    (message) =>
      `${message.role === 'user' ? 'User' : 'Assistant'}: ${message.text.trim().slice(0, 1000)}`,
  );

  return {
    systemInstruction,
    input:
      transcriptLines.length > 0
        ? `Recent conversation:\n${transcriptLines.join('\n')}\n\nLatest user question: ${request.question}`
        : request.question,
  };
}

function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const value = interaction as {
    output_text?: unknown;
    outputs?: Array<{ text?: unknown }>;
  };

  if (typeof value.output_text === 'string' && value.output_text.trim()) {
    return value.output_text.trim();
  }

  if (Array.isArray(value.outputs)) {
    return value.outputs
      .filter((output) => output && typeof output.text === 'string')
      .map((output) => output.text as string)
      .join('\n')
      .trim();
  }

  return '';
}

function getErrorStatus(error: unknown): number {
  if (!error || typeof error !== 'object') return 500;
  const value = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  const status = Number(value.status ?? value.statusCode ?? value.code);
  return Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
}

function isTransientError(error: unknown): boolean {
  const status = getErrorStatus(error);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    message.includes('timeout') ||
    message.includes('econnreset') ||
    message.includes('unavailable')
  );
}

async function withGeminiRetry<T>(operation: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxRetries || !isTransientError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 600 * 2 ** attempt));
      attempt += 1;
    }
  }
}

export async function generateAssistantReply(value: unknown): Promise<string> {
  const request = normalizeAssistantRequest(value);
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw createAssistantError(
      'Gemini AI is not configured on the server. Add GEMINI_API_KEY in your hosting environment variables and retry.',
      503,
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const { systemInstruction, input } = buildAssistantPrompt(request);
  const interaction = await withGeminiRetry(() =>
    ai.interactions.create({
      model: GEMINI_MODEL,
      store: false,
      system_instruction: systemInstruction,
      input,
    } as Parameters<typeof ai.interactions.create>[0]),
  );
  const reply = extractInteractionText(interaction);
  if (!reply) {
    throw createAssistantError(
      'H.M AI Assistant returned an empty response. Please try asking again.',
      502,
    );
  }

  return reply;
}

export function formatAssistantApiError(
  error: unknown,
  fallbackMessage: string,
): { status: number; message: string } {
  const status = getErrorStatus(error);
  const rawMessage = error instanceof Error ? error.message : fallbackMessage;
  let message = rawMessage || fallbackMessage;

  if (status === 401 || status === 403 || message.toLowerCase().includes('api key')) {
    message = 'Gemini API authentication failed. Please verify GEMINI_API_KEY in your hosting settings.';
  } else if (status === 429) {
    message = 'Gemini AI is currently busy (rate limit reached). Please wait a moment and try again.';
  } else if (status >= 500 && status !== 503) {
    message = 'Gemini AI service encountered a temporary error. Please retry in a few seconds.';
  }

  return { status, message };
}