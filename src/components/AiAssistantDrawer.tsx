import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  GitBranch,
  History,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AdminSubAgentId,
  AgentLogEntry,
  AgentProposalOutcome,
  AgentToolTraceStep,
  AppState,
  AuditActor,
  BillPhotoSubmission,
  FieldVisit,
  Invoice,
  OrderSlip,
  Payment,
  StaffMessage,
  UserProfile,
} from '../types/models';
import { createAgentLogDoc, listRecentAgentLogs } from '../store/agentLogsSync';
import { runAdminAgentLoop, type AgentHistoryTurn } from '../services/adminAgentClient';
import {
  SUB_AGENT_DISPLAY_LABELS,
  getProposalKindFromProposals,
  type AgentActionProposal,
} from '../services/adminAgentTools';
import { containsUrdu, createId } from '../utils/calculations';
import { AdminAgentProposalCard } from './AdminAgentProposalCards';

export interface AgentProposalExecutionResult {
  savedInvoice?: Invoice;
  savedPayment?: Payment;
  summary: string;
}

export interface AiAssistantDrawerProps {
  open: boolean;
  isOnline: boolean;
  state: AppState;
  fieldVisits?: FieldVisit[];
  staffMessages?: StaffMessage[];
  workspaceUsers?: UserProfile[];
  billPhotoSubmissions?: BillPhotoSubmission[];
  orderSlips?: OrderSlip[];
  actor: AuditActor;
  workspaceId: string;
  getIdToken: () => Promise<string>;
  onOpen: () => void;
  onClose: () => void;
  onExecuteProposal: (proposal: AgentActionProposal) => Promise<AgentProposalExecutionResult>;
  onNavigateFromAgent: (proposal: Extract<AgentActionProposal, { kind: 'navigate_to_item' }>['data']) => void;
  onOpenInvoice: (invoice: Invoice) => void;
  onToast?: (text: string, tone?: 'success' | 'error') => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  proposals?: AgentActionProposal[];
  traceSteps?: AgentToolTraceStep[];
  subAgents?: AdminSubAgentId[];
  promptUsed?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

const AI_FAB_POS_KEY = 'hm_traders_ai_fab_pos_v1';

const DEPARTMENT_STARTER_PROMPTS = [
  'Inventory: Zero price ya cost wali products aur dead stock dikhao',
  'Billing & Purchases: Aaj ki invoices, returns aur recent Stock-In summary batao',
  'Accounts & CFO: Roznamcha cash book, P&L, udhaar aging aur PDC forecast do',
  'Field & Team Ops: Pending slips, bill photos, field visits aur unread chat summary do',
];

interface FabPosition {
  x: number;
  y: number;
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function clampFabPosition(x: number, y: number, fabW: number, fabH: number): FabPosition {
  if (typeof window === 'undefined') return { x, y };
  const margin = 12;
  const bottomMargin = window.innerWidth < 1024 ? 76 : 16;
  const maxX = Math.max(margin, window.innerWidth - fabW - margin);
  const maxY = Math.max(margin, window.innerHeight - fabH - bottomMargin);
  return {
    x: Math.round(Math.max(margin, Math.min(maxX, x))),
    y: Math.round(Math.max(margin, Math.min(maxY, y))),
  };
}

function loadSavedFabPosition(): FabPosition | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(AI_FAB_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FabPosition>;
    if (
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function formatRichLine(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((segment, idx) =>
    segment.startsWith('**') && segment.endsWith('**') && segment.length > 4 ? (
      <strong key={idx} className="font-semibold">
        {segment.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={idx}>{segment}</Fragment>
    ),
  );
}

function outcomeBadgeClass(outcome: AgentProposalOutcome): string {
  switch (outcome) {
    case 'executed':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300';
    case 'rejected':
      return 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200';
    case 'proposed':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300';
    case 'error':
      return 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300';
    default:
      return 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300';
  }
}

function subAgentPillClass(id: AdminSubAgentId): string {
  switch (id) {
    case 'inventory_agent':
      return 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300';
    case 'billing_purchases_agent':
      return 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300';
    case 'accounts_cfo_agent':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300';
    case 'field_team_ops_agent':
      return 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300';
  }
}

export function AiAssistantDrawer({
  open,
  isOnline,
  state,
  fieldVisits = [],
  staffMessages = [],
  workspaceUsers = [],
  billPhotoSubmissions = [],
  orderSlips = [],
  actor,
  workspaceId,
  getIdToken,
  onOpen,
  onClose,
  onExecuteProposal,
  onNavigateFromAgent,
  onOpenInvoice,
  onToast,
}: AiAssistantDrawerProps) {
  const [activeTab, setActiveTab] = useState<'chat' | 'logs'>('chat');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [stepStatus, setStepStatus] = useState('');
  const [error, setError] = useState('');
  const [lastFailedQuestion, setLastFailedQuestion] = useState('');
  const [executingProposalId, setExecutingProposalId] = useState<string | null>(null);
  const [expandedTraceMsgId, setExpandedTraceMsgId] = useState<string | null>(null);

  const [speechSupported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [voiceLang, setVoiceLang] = useState<'ur-PK' | 'en-PK'>('ur-PK');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const [logs, setLogs] = useState<AgentLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState('');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  const [fabPos, setFabPos] = useState<FabPosition | null>(() => loadSavedFabPosition());
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const reClampFab = useCallback(() => {
    setFabPos((prev) => {
      if (!prev) return null;
      const rect = fabRef.current?.getBoundingClientRect();
      const w = rect?.width || (window.innerWidth < 640 ? 72 : 185);
      const h = rect?.height || 44;
      return clampFabPosition(prev.x, prev.y, w, h);
    });
  }, []);

  useEffect(() => {
    reClampFab();
    window.addEventListener('resize', reClampFab);
    window.addEventListener('orientationchange', reClampFab);
    return () => {
      window.removeEventListener('resize', reClampFab);
      window.removeEventListener('orientationchange', reClampFab);
    };
  }, [reClampFab]);

  useEffect(() => {
    if (!open) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    if (activeTab === 'chat') requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, activeTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (activeTab === 'chat') scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy, error, activeTab]);

  const loadLogs = useCallback(async () => {
    if (!workspaceId) return;
    setLogsLoading(true);
    setLogsError('');
    try {
      setLogs(await listRecentAgentLogs(workspaceId, 25));
    } catch (err) {
      setLogsError(err instanceof Error ? err.message : 'Could not load agent audit logs.');
    } finally {
      setLogsLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (open && activeTab === 'logs' && isOnline) void loadLogs();
  }, [open, activeTab, isOnline, loadLogs]);

  const persistAgentLog = useCallback(
    async (entry: Omit<AgentLogEntry, 'id' | 'createdAtIso'>) => {
      const full: AgentLogEntry = {
        ...entry,
        id: createId('alog'),
        createdAtIso: new Date().toISOString(),
      };
      setLogs((prev) => [full, ...prev].slice(0, 40));
      if (!isOnline) return;
      try {
        await createAgentLogDoc(full);
      } catch {
        // Non-blocking audit log write
      }
    },
    [isOnline],
  );

  useEffect(() => () => recognitionRef.current?.stop(), []);

  const toggleVoiceInput = () => {
    if (!speechSupported || !isOnline || busy) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    try {
      const rec = new Ctor();
      rec.lang = voiceLang;
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const spoken = Array.from({ length: ev.results.length }, (_, i) => ev.results[i]?.[0]?.transcript || '')
          .join(' ')
          .trim();
        if (spoken) setInput((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
      };
      rec.onerror = () => {
        setListening(false);
        onToast?.('Voice input stopped or microphone permission denied.', 'error');
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      onToast?.('Could not start microphone voice input.', 'error');
    }
  };

  const handleFabPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const btn = e.currentTarget;
    const rect = btn.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleFabPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    const rect = e.currentTarget.getBoundingClientRect();
    setFabPos(clampFabPosition(drag.originX + dx, drag.originY + dy, rect.width || 150, rect.height || 44));
  };

  const handleFabPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (!drag.moved) {
      onOpen();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const finalPos = clampFabPosition(rect.left, rect.top, rect.width || 150, rect.height || 44);
    setFabPos(finalPos);
    try {
      window.localStorage.setItem(AI_FAB_POS_KEY, JSON.stringify(finalPos));
    } catch {
      // ignore
    }
  };

  const handleFabPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
  };

  const sendQuestion = async (rawQuestion: string, isRetry = false) => {
    const question = rawQuestion.trim();
    if (!question || busy) return;
    if (!isOnline) {
      setError('AI Agent sirf online mode mein kaam karta hai. Internet connect karein.');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
    }
    setActiveTab('chat');
    setError('');
    setLastFailedQuestion('');
    setStepStatus('Orchestrator routing to specialist agent...');
    if (!isRetry) setInput('');

    const historyTurns: AgentHistoryTurn[] = messages.slice(-6).map((m) => ({
      role: m.role,
      text: m.text,
    }));
    if (!isRetry) {
      setMessages((prev) => [...prev, { id: createId('msg'), role: 'user', text: question }]);
    }

    setBusy(true);
    try {
      const result = await runAdminAgentLoop({
        prompt: question,
        history: historyTurns,
        state,
        contextData: {
          fieldVisits,
          staffMessages,
          workspaceUsers,
          billPhotoSubmissions,
          orderSlips,
        },
        getIdToken,
        onStepProgress: (step, _tools, subAgents) => {
          const labels = subAgents.map((id) => SUB_AGENT_DISPLAY_LABELS[id]).join(' + ');
          setStepStatus(
            labels
              ? `Orchestrator → ${labels} · Step ${step}/4`
              : `Orchestrator routing · Step ${step}/4`,
          );
        },
      });

      setMessages((prev) => [
        ...prev,
        {
          id: createId('msg'),
          role: 'assistant',
          text: result.replyText,
          proposals: result.proposals.length > 0 ? result.proposals : undefined,
          traceSteps: result.traceSteps.length > 0 ? result.traceSteps : undefined,
          subAgents: result.subAgents.length > 0 ? result.subAgents : undefined,
          promptUsed: question,
        },
      ]);

      const proposalKind = getProposalKindFromProposals(result.proposals);
      await persistAgentLog({
        uid: actor.uid,
        adminName: actor.name,
        workspaceId,
        prompt: question,
        stepCount: result.stepCount,
        toolNames: result.toolNames,
        subAgents: result.subAgents,
        stepsJson: JSON.stringify(result.traceSteps),
        proposalKind,
        proposalOutcome: proposalKind === 'none' ? 'none' : 'proposed',
        replyPreview: result.replyText.slice(0, 600),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Admin AI Orchestrator failed.';
      setError(message);
      setLastFailedQuestion(question);
      await persistAgentLog({
        uid: actor.uid,
        adminName: actor.name,
        workspaceId,
        prompt: question,
        stepCount: 0,
        toolNames: [],
        subAgents: [],
        stepsJson: '[]',
        proposalKind: 'none',
        proposalOutcome: 'error',
        replyPreview: message.slice(0, 400),
      });
    } finally {
      setBusy(false);
      setStepStatus('');
    }
  };

  const updateProposalInState = (
    messageId: string,
    proposalId: string,
    updater: (p: AgentActionProposal) => AgentActionProposal,
  ) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id !== messageId || !m.proposals
          ? m
          : { ...m, proposals: m.proposals.map((p) => (p.id === proposalId ? updater(p) : p)) },
      ),
    );
  };

  const handleApproveProposal = async (msg: ChatMessage, proposal: AgentActionProposal) => {
    if (executingProposalId) return;
    setExecutingProposalId(proposal.id);
    try {
      const res = await onExecuteProposal(proposal);
      updateProposalInState(msg.id, proposal.id, (p) => {
        if (p.kind === 'sales_invoice' && res.savedInvoice) {
          return { ...p, status: 'executed', savedInvoice: res.savedInvoice };
        }
        if (p.kind === 'record_payment_or_receipt' && res.savedPayment) {
          return { ...p, status: 'executed', savedPayment: res.savedPayment };
        }
        return { ...p, status: 'executed' };
      });
      await persistAgentLog({
        uid: actor.uid,
        adminName: actor.name,
        workspaceId,
        prompt: msg.promptUsed || `Execute ${proposal.kind}`,
        stepCount: msg.traceSteps?.length ?? 1,
        toolNames: [proposal.kind, 'executed'],
        subAgents: msg.subAgents ?? [],
        stepsJson: JSON.stringify(msg.traceSteps ?? []),
        proposalKind: proposal.kind,
        proposalOutcome: 'executed',
        replyPreview: res.summary.slice(0, 400),
      });
    } catch (err) {
      const msgText = err instanceof Error ? err.message : 'Action failed.';
      updateProposalInState(msg.id, proposal.id, (p) => ({
        ...p,
        status: 'error',
        errorMessage: msgText,
      }));
      await persistAgentLog({
        uid: actor.uid,
        adminName: actor.name,
        workspaceId,
        prompt: msg.promptUsed || `Execute ${proposal.kind}`,
        stepCount: msg.traceSteps?.length ?? 1,
        toolNames: [proposal.kind],
        subAgents: msg.subAgents ?? [],
        stepsJson: JSON.stringify(msg.traceSteps ?? []),
        proposalKind: proposal.kind,
        proposalOutcome: 'error',
        replyPreview: msgText.slice(0, 400),
      });
      onToast?.(msgText, 'error');
    } finally {
      setExecutingProposalId(null);
    }
  };

  const handleRejectProposal = async (msg: ChatMessage, proposal: AgentActionProposal) => {
    updateProposalInState(msg.id, proposal.id, (p) => ({ ...p, status: 'rejected' }));
    await persistAgentLog({
      uid: actor.uid,
      adminName: actor.name,
      workspaceId,
      prompt: msg.promptUsed || `Rejected ${proposal.kind}`,
      stepCount: msg.traceSteps?.length ?? 1,
      toolNames: [proposal.kind],
      subAgents: msg.subAgents ?? [],
      stepsJson: JSON.stringify(msg.traceSteps ?? []),
      proposalKind: proposal.kind,
      proposalOutcome: 'rejected',
      replyPreview: `Admin cancelled ${proposal.kind}`,
    });
  };

  return (
    <>
      {!open && (
        <button
          ref={fabRef}
          type="button"
          onPointerDown={handleFabPointerDown}
          onPointerMove={handleFabPointerMove}
          onPointerUp={handleFabPointerUp}
          onPointerCancel={handleFabPointerCancel}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpen();
            }
          }}
          style={
            fabPos
              ? { left: `${fabPos.x}px`, top: `${fabPos.y}px`, touchAction: 'none' }
              : { touchAction: 'none' }
          }
          data-testid="ai-assistant-fab"
          aria-label="Open H.M Multi-Agent CFO & Ops AI (Admin Only)"
          title="Tap to open Multi-Agent Orchestrator · Drag to move"
          className={`no-print fixed z-40 inline-flex cursor-grab select-none items-center gap-1.5 rounded-full bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white shadow-lg ring-1 ring-slate-900/10 transition-colors hover:bg-blue-700 hover:shadow-xl active:cursor-grabbing dark:bg-blue-600 dark:ring-blue-400/30 dark:hover:bg-blue-500 sm:gap-2 sm:px-4 sm:py-3 sm:text-sm ${
            fabPos ? '' : 'bottom-20 right-3 sm:bottom-5 sm:right-5'
          }`}
        >
          <Sparkles className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <span className="sm:hidden">CFO AI</span>
          <span className="hidden sm:inline">H.M CFO &amp; Ops AI</span>
          {!isOnline && (
            <span
              data-testid="ai-fab-offline-badge"
              className="hidden items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-amber-300/40 sm:inline-flex"
            >
              <WifiOff className="h-2.5 w-2.5" aria-hidden="true" />
              Offline
            </span>
          )}
        </button>
      )}

      {open && (
        <div
          className="no-print fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="H.M Multi-Agent CFO & Ops Orchestrator"
          data-testid="ai-assistant-drawer"
        >
          <button
            type="button"
            aria-label="Close Admin CFO AI"
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/45 transition-opacity dark:bg-black/70"
          />

          <div className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            {/* Header */}
            <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-amber-300 dark:bg-blue-600 dark:text-white">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      H.M Multi-Agent CFO &amp; Ops
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Orchestrator → 4 Specialist Sub-Agents · Admin Only
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {activeTab === 'chat' && messages.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setMessages([]);
                        setError('');
                        setLastFailedQuestion('');
                      }}
                      title="Clear conversation"
                      aria-label="Clear chat history"
                      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close CFO AI drawer"
                    className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2">
                <div
                  data-testid="ai-access-mode-banner"
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50/80 px-2 py-1 text-[10px] font-semibold text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Approval-Gated · Zero Delete</span>
                </div>

                <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setActiveTab('chat')}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      activeTab === 'chat'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('logs')}
                    data-testid="agent-logs-tab-btn"
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${
                      activeTab === 'logs'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <History className="h-3 w-3" />
                    Recent Logs
                  </button>
                </div>
              </div>

              {!isOnline && (
                <div
                  role="status"
                  data-testid="ai-assistant-offline-badge"
                  className="mt-2 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200"
                >
                  <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                  <div>
                    <div className="font-semibold">AI Agent sirf online mode mein kaam karta hai</div>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-amber-800/90 dark:text-amber-300/90">
                      Manual billing, stock, ledger, and PDF export still work 100% offline.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Body */}
            {activeTab === 'chat' ? (
              <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
                {messages.length === 0 ? (
                  <div className="space-y-4">
                    <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {state.company.name} Multi-Agent Orchestrator Ready
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        Routes your Urdu, Roman Urdu, or English prompt to the right specialist:
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(Object.keys(SUB_AGENT_DISPLAY_LABELS) as AdminSubAgentId[]).map((id) => (
                          <span
                            key={id}
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${subAgentPillClass(id)}`}
                          >
                            {SUB_AGENT_DISPLAY_LABELS[id]}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Department Quick Prompts
                      </div>
                      <div className="grid grid-cols-1 gap-2" data-testid="ai-starter-prompts">
                        {DEPARTMENT_STARTER_PROMPTS.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            disabled={busy || !isOnline}
                            onClick={() => void sendQuestion(prompt)}
                            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-left text-xs font-medium text-slate-800 transition-colors hover:border-blue-300 hover:bg-blue-50/60 hover:text-blue-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/40 dark:hover:text-blue-200"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {messages.map((msg) => {
                      const isUser = msg.role === 'user';
                      const isUrdu = containsUrdu(msg.text);
                      const traceOpen = expandedTraceMsgId === msg.id;
                      return (
                        <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                          {!isUser && msg.subAgents && msg.subAgents.length > 0 && (
                            <div
                              data-testid="agent-route-pills"
                              className="mb-1 flex flex-wrap items-center gap-1 text-[10px]"
                            >
                              <span className="inline-flex items-center gap-0.5 font-semibold text-slate-400">
                                <GitBranch className="h-2.5 w-2.5" />
                                Orchestrator →
                              </span>
                              {msg.subAgents.map((sa) => (
                                <span
                                  key={sa}
                                  className={`rounded-full px-2 py-0.5 font-bold ${subAgentPillClass(sa)}`}
                                >
                                  {SUB_AGENT_DISPLAY_LABELS[sa]}
                                </span>
                              ))}
                            </div>
                          )}

                          <div
                            dir={isUrdu ? 'rtl' : 'ltr'}
                            lang={isUrdu ? 'ur' : undefined}
                            className={`max-w-[92%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                              isUrdu ? 'font-urdu text-right' : 'text-left'
                            } ${
                              isUser
                                ? 'rounded-br-sm bg-blue-700 text-white dark:bg-blue-600'
                                : 'rounded-bl-sm border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-100'
                            }`}
                          >
                            {isUser ? msg.text : formatRichLine(msg.text)}
                          </div>

                          {!isUser && msg.proposals && msg.proposals.length > 0 && (
                            <div className="w-full max-w-[96%]">
                              {msg.proposals.map((prop) => (
                                <AdminAgentProposalCard
                                  key={prop.id}
                                  proposal={prop}
                                  company={state.company}
                                  busy={executingProposalId === prop.id}
                                  onApprove={() => void handleApproveProposal(msg, prop)}
                                  onCancel={() => void handleRejectProposal(msg, prop)}
                                  onOpenInvoice={(inv) => {
                                    onOpenInvoice(inv);
                                    onClose();
                                  }}
                                  onNavigate={() => {
                                    if (prop.kind === 'navigate_to_item') {
                                      onNavigateFromAgent(prop.data);
                                      onClose();
                                    }
                                  }}
                                />
                              ))}
                            </div>
                          )}

                          {!isUser && msg.traceSteps && msg.traceSteps.length > 0 && (
                            <div className="mt-1 max-w-[92%]">
                              <button
                                type="button"
                                onClick={() => setExpandedTraceMsgId(traceOpen ? null : msg.id)}
                                className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                              >
                                {traceOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                                Verified via {msg.traceSteps.length} tool {msg.traceSteps.length === 1 ? 'call' : 'calls'}
                              </button>
                              {traceOpen && (
                                <div className="mt-1 space-y-1 rounded-md border border-slate-200 bg-slate-50 p-2 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
                                  {msg.traceSteps.map((st, idx) => (
                                    <div key={idx}>
                                      <span className="font-bold text-blue-700 dark:text-blue-400">
                                        #{st.step} {st.toolName}
                                      </span>{' '}
                                      → {st.resultSummary}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {busy && (
                      <div className="flex justify-start">
                        <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-300">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700 dark:text-blue-400" />
                          <span>{stepStatus || 'Routing to specialist agent...'}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div className="flex-1">
                      <p>{error}</p>
                      {lastFailedQuestion && !busy && (
                        <button
                          type="button"
                          onClick={() => void sendQuestion(lastFailedQuestion, true)}
                          className="mt-1.5 inline-flex items-center gap-1 font-semibold underline"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Retry
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <div ref={scrollEndRef} />
              </div>
            ) : (
              <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Recent Agent Logs (`agent_logs`)
                  </h3>
                  <button
                    type="button"
                    disabled={logsLoading || !isOnline}
                    onClick={() => void loadLogs()}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                  >
                    <RotateCcw className={`h-3 w-3 ${logsLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>

                {logsError && (
                  <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
                    {logsError}
                  </p>
                )}

                {logs.length === 0 && !logsLoading ? (
                  <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
                    No agent runs logged yet.
                  </div>
                ) : (
                  logs.map((entry) => {
                    const isExpanded = expandedLogId === entry.id;
                    let parsedSteps: AgentToolTraceStep[] = [];
                    if (isExpanded) {
                      try {
                        const raw = JSON.parse(entry.stepsJson);
                        if (Array.isArray(raw)) parsedSteps = raw as AgentToolTraceStep[];
                      } catch {
                        parsedSteps = [];
                      }
                    }
                    return (
                      <div
                        key={entry.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedLogId(isExpanded ? null : entry.id)}
                          className="flex w-full items-start justify-between gap-2 text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                              {entry.prompt}
                            </p>
                            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                              {new Date(entry.createdAtIso).toLocaleString()} · {entry.stepCount} step
                              {entry.stepCount === 1 ? '' : 's'}
                            </p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(entry.proposalOutcome)}`}>
                            {entry.proposalOutcome}
                          </span>
                        </button>
                        {entry.subAgents && entry.subAgents.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {entry.subAgents.map((sa) => (
                              <span key={sa} className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${subAgentPillClass(sa)}`}>
                                {SUB_AGENT_DISPLAY_LABELS[sa]}
                              </span>
                            ))}
                          </div>
                        )}
                        {entry.toolNames.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {entry.toolNames.map((tn, idx) => (
                              <span
                                key={`${entry.id}_${idx}`}
                                className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700"
                              >
                                {tn}
                              </span>
                            ))}
                          </div>
                        )}
                        {isExpanded && (
                          <div className="mt-2 space-y-1.5 border-t border-slate-200 pt-2 text-[10px] dark:border-slate-800">
                            {entry.replyPreview && (
                              <p className="text-slate-700 dark:text-slate-300">
                                <span className="font-semibold">Outcome:</span> {entry.replyPreview}
                              </p>
                            )}
                            {parsedSteps.length > 0 && (
                              <div className="space-y-1 font-mono text-slate-600 dark:text-slate-400">
                                {parsedSteps.map((st, idx) => (
                                  <div key={idx}>
                                    <span className="font-bold text-blue-700 dark:text-blue-400">
                                      #{st.step} {st.toolName}
                                    </span>{' '}
                                    {JSON.stringify(st.sanitizedArgs)} → {st.resultSummary}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Composer */}
            {activeTab === 'chat' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendQuestion(input);
                }}
                className="border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-end gap-1.5">
                  <textarea
                    ref={inputRef}
                    rows={2}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void sendQuestion(input);
                      }
                    }}
                    dir={containsUrdu(input) ? 'rtl' : 'ltr'}
                    disabled={!isOnline}
                    placeholder={
                      isOnline
                        ? 'Ask Inventory, Billing, CFO, or Field Ops in Urdu / English...'
                        : 'AI Agent sirf online mode mein kaam karta hai'
                    }
                    aria-label="Ask H.M Multi-Agent CFO & Ops Orchestrator"
                    data-testid="ai-assistant-input"
                    className={`flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:cursor-not-allowed disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 ${
                      containsUrdu(input) ? 'font-urdu' : ''
                    }`}
                  />

                  {speechSupported && (
                    <div className="flex flex-col items-center gap-1">
                      <button
                        type="button"
                        disabled={!isOnline || busy}
                        onClick={() => setVoiceLang((l) => (l === 'ur-PK' ? 'en-PK' : 'ur-PK'))}
                        data-testid="ai-voice-lang-toggle"
                        title="Toggle voice recognition language (Urdu / English)"
                        className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {voiceLang === 'ur-PK' ? 'UR' : 'EN'}
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline || busy}
                        onClick={toggleVoiceInput}
                        data-testid="ai-voice-mic-btn"
                        aria-label={listening ? 'Stop voice recording' : 'Start voice input'}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors disabled:opacity-40 ${
                          listening
                            ? 'animate-pulse border-rose-500 bg-rose-600 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy || !isOnline || !input.trim()}
                    aria-label="Send message to Multi-Agent Orchestrator"
                    data-testid="ai-assistant-send"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                  {listening
                    ? `Listening in ${voiceLang === 'ur-PK' ? 'Urdu (ur-PK)' : 'English (en-PK)'}…`
                    : 'Orchestrator → 4 specialist agents · Approval-gated · Zero delete tools'}
                </p>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
