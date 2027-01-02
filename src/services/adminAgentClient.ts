import type { AdminSubAgentId, AgentToolTraceStep, AppState } from '../types/models';
import { getTodayIso } from '../utils/calculations';
import {
  buildTraceStep,
  executeAdminAgentTool,
  type AgentActionProposal,
  type AdminAgentContextData,
} from './adminAgentTools';

export const MAX_REACT_STEPS = 4;

export interface AgentHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: {
    id?: string;
    name?: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    id?: string;
    name: string;
    response: Record<string, unknown>;
  };
  [key: string]: unknown;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface ServerToolCall {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

interface AdminAgentApiResponse {
  ok: boolean;
  replyText: string;
  toolCalls: ServerToolCall[];
  modelContent: GeminiContent | null;
  activeSubAgents?: AdminSubAgentId[];
  error?: string;
}

export interface RunAdminAgentResult {
  replyText: string;
  proposals: AgentActionProposal[];
  traceSteps: AgentToolTraceStep[];
  stepCount: number;
  toolNames: string[];
  subAgents: AdminSubAgentId[];
}

export interface RunAdminAgentParams {
  prompt: string;
  history: AgentHistoryTurn[];
  state: AppState;
  contextData?: Omit<AdminAgentContextData, 'state'>;
  getIdToken: () => Promise<string>;
  onStepProgress?: (step: number, toolsUsed: string[], subAgents: AdminSubAgentId[]) => void;
  todayIso?: string;
}

async function postAdminAgentStep(
  idToken: string,
  payload: {
    contents: GeminiContent[];
    meta: { todayIso: string; companyName: string };
    forceTextOnly: boolean;
  },
): Promise<AdminAgentApiResponse> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'AI Agent sirf online mode mein kaam karta hai. Internet connect karein aur dobara try karein.',
    );
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30_000);

  try {
    const response = await fetch('/api/admin-agent', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? ((await response.json()) as AdminAgentApiResponse)
      : null;

    if (!response.ok) {
      const msg =
        data && typeof data.error === 'string' && data.error.trim()
          ? data.error.trim()
          : `Admin Agent request failed (${response.status}).`;
      throw new Error(msg);
    }

    if (!data) {
      throw new Error('Unexpected response from Admin AI server.');
    }

    return data;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('AI request timed out. Please retry with a shorter question.');
    }
    if (err instanceof TypeError) {
      throw new Error('Unable to reach Admin AI server. Check your internet connection.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Runs the Hybrid ReAct Loop (max 4 steps):
 * Gemini picks tools -> local TypeScript computes exact PKR data in 0ms -> compact observations
 * return to /api/admin-agent -> final CFO answer + optional approval-gated proposal cards.
 */
export async function runAdminAgentLoop({
  prompt,
  history,
  state,
  contextData,
  getIdToken,
  onStepProgress,
  todayIso = getTodayIso(),
}: RunAdminAgentParams): Promise<RunAdminAgentResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'AI Agent sirf online mode mein kaam karta hai. Internet connect karein aur dobara try karein.',
    );
  }

  const idToken = await getIdToken();
  if (!idToken) {
    throw new Error('Authentication token unavailable. Please sign in again as Admin.');
  }

  const contents: GeminiContent[] = [
    ...history
      .slice(-6)
      .filter((t) => t.text.trim().length > 0)
      .map(
        (turn): GeminiContent => ({
          role: turn.role === 'user' ? 'user' : 'model',
          parts: [{ text: turn.text.trim().slice(0, 1500) }],
        }),
      ),
    { role: 'user', parts: [{ text: prompt.trim() }] },
  ];

  const meta = {
    todayIso,
    companyName: state.company.name || 'H.M TRADERS',
  };

  const proposals: AgentActionProposal[] = [];
  const traceSteps: AgentToolTraceStep[] = [];
  const toolNames: string[] = [];
  const subAgentSet = new Set<AdminSubAgentId>();
  let replyText = '';
  let stepCount = 0;

  const fullContext: AdminAgentContextData = {
    state,
    ...(contextData ?? {}),
  };

  for (let step = 1; step <= MAX_REACT_STEPS; step += 1) {
    stepCount = step;
    onStepProgress?.(step, toolNames, Array.from(subAgentSet));

    const apiRes = await postAdminAgentStep(idToken, {
      contents,
      meta,
      forceTextOnly: false,
    });

    if (Array.isArray(apiRes.activeSubAgents)) {
      for (const sa of apiRes.activeSubAgents) subAgentSet.add(sa);
    }

    if (!apiRes.toolCalls || apiRes.toolCalls.length === 0) {
      replyText = apiRes.replyText || '';
      break;
    }

    // Preserve Gemini's exact modelContent (keeps thoughtSignature & functionCall IDs intact)
    const modelContent: GeminiContent = apiRes.modelContent ?? {
      role: 'model',
      parts: apiRes.toolCalls.map((tc) => ({
        functionCall: {
          ...(tc.id ? { id: tc.id } : {}),
          name: tc.name,
          args: tc.args,
        },
      })),
    };
    contents.push(modelContent);

    const responseParts: GeminiPart[] = [];
    for (const tc of apiRes.toolCalls) {
      toolNames.push(tc.name);
      const outcome = executeAdminAgentTool(fullContext, tc.name, tc.args, todayIso);
      if (outcome.proposal) {
        proposals.push(outcome.proposal);
      }
      traceSteps.push(buildTraceStep(step, tc.name, tc.args, outcome.resultSummary));

      responseParts.push({
        functionResponse: {
          ...(tc.id ? { id: tc.id } : {}),
          name: tc.name,
          response: outcome.observation,
        },
      });
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });

    if (step === MAX_REACT_STEPS) {
      // Final synthesis turn so Admin always gets a crisp answer after step 4's tool results
      const finalRes = await postAdminAgentStep(idToken, {
        contents,
        meta,
        forceTextOnly: true,
      });
      replyText =
        finalRes.replyText ||
        (proposals.length > 0
          ? 'Confirmation card taiyar hai. Meharbani farma kar card review karein aur Approve click karein.'
          : 'Data analyze kar liya gaya hai. Mazeed detail ke liye dobara poochein.');
    }
  }

  if (!replyText && proposals.length > 0) {
    replyText =
      'Confirmation card neeche ready hai. Abhi database mein kuch save nahi hua — review kar ke **Approve** click karein.';
  }

  return {
    replyText: replyText || 'Could not generate a response. Please retry.',
    proposals,
    traceSteps,
    stepCount,
    toolNames,
    subAgents: Array.from(subAgentSet),
  };
}
