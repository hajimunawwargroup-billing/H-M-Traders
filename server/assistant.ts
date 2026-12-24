import type { GoogleGenAI } from '@google/genai';

interface AssistantPrompt {
  systemInstruction: string;
  inputPrompt: string;
}

export function buildAssistantPrompt(payload: unknown): AssistantPrompt | { error: string } {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return { error: 'Invalid request payload.' };
  }

  const { question, history, contextSummary, accessMode } = payload as Record<string, unknown>;
  if (typeof question !== 'string' || !question.trim()) {
    return { error: 'Please enter a question for H.M AI Assistant.' };
  }

  const trimmedQuestion = question.trim();
  const safeMode = accessMode === 'staff' ? 'staff' : 'owner';
  const safeContext = typeof contextSummary === 'string' ? contextSummary.slice(0, 60_000) : '';
  const safeHistory = Array.isArray(history)
    ? history.slice(-8).filter((turn): turn is { role: 'user' | 'assistant'; text: string } =>
        turn &&
        (turn.role === 'user' || turn.role === 'assistant') &&
        typeof turn.text === 'string' &&
        turn.text.trim().length > 0,
      )
    : [];

  const staffGuard =
    safeMode === 'staff'
      ? [
          'CRITICAL SECURITY RULE (STAFF MODE ACTIVE):',
          '- Profit margins, gross profit, net profit, COGS, product cost/purchase prices, and supplier purchase costs are STRICTLY CONFIDENTIAL and excluded from your data.',
          '- If the user asks about profit, margins, cost prices, purchase rates, or supplier bills, politely refuse in their language and tell them that Profit & Cost data is only visible in Owner Mode (unlock with the 4-digit Owner PIN).',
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
    safeContext,
    '=== END LIVE DATA SNAPSHOT ===',
  ].join('\n');

  const transcriptLines = safeHistory.map(
    (m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text.trim().slice(0, 1000)}`,
  );
  const inputPrompt =
    transcriptLines.length > 0
      ? `Recent conversation:\n${transcriptLines.join('\n')}\n\nLatest user question: ${trimmedQuestion}`
      : trimmedQuestion;

  return { systemInstruction, inputPrompt };
}

export async function generateAssistantReply(ai: GoogleGenAI, prompt: AssistantPrompt): Promise<string> {
  const result = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: prompt.inputPrompt,
    config: {
      systemInstruction: prompt.systemInstruction,
      maxOutputTokens: 2048,
      httpOptions: { timeout: 40_000, retryOptions: { attempts: 1 } },
    },
  });
  return result.text?.trim() ?? '';
}
