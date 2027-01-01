import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  History,
  Loader2,
  MessageCircle,
  Mic,
  MicOff,
  Package,
  Printer,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AgentLogEntry,
  AgentProposalOutcome,
  AgentToolTraceStep,
  AppState,
  AuditActor,
  Invoice,
} from '../types/models';
import type { ApprovalCollectionKey, CreateInvoiceInput } from '../store/stateActions';
import { createAgentLogDoc, listRecentAgentLogs } from '../store/agentLogsSync';
import { runAdminAgentLoop, type AgentHistoryTurn } from '../services/adminAgentClient';
import {
  getProposalKindFromProposals,
  type AgentActionProposal,
} from '../services/adminAgentTools';
import {
  containsUrdu,
  createId,
  formatCurrency,
  formatDisplayDate,
} from '../utils/calculations';
import {
  buildWhatsAppShareUrl,
  formatWhatsAppInvoiceMessage,
  normalizeWhatsAppPhone,
} from '../utils/whatsapp';

export interface AiAssistantDrawerProps {
  open: boolean;
  isOnline: boolean;
  state: AppState;
  actor: AuditActor;
  workspaceId: string;
  getIdToken: () => Promise<string>;
  onOpen: () => void;
  onClose: () => void;
  onExecuteCreateInvoice: (input: CreateInvoiceInput) => Promise<Invoice>;
  onExecuteApproveEntry: (collection: ApprovalCollectionKey, recordId: string) => Promise<void>;
  onExecuteAdjustStock: (productId: string, newQty: number, reason: string) => Promise<void>;
  onOpenInvoice: (invoice: Invoice) => void;
  onToast?: (text: string, tone?: 'success' | 'error') => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  proposals?: AgentActionProposal[];
  traceSteps?: AgentToolTraceStep[];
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

const ADMIN_STARTER_PROMPTS = [
  'Is mahine ka exact P&L, Net Profit aur Cash vs Credit split batao',
  '30 / 60 / 90+ days overdue udhaar aging parties dikhao',
  'Brand-wise profitability (PIPELAR, SONEX, ASI) aur dead stock batao',
  'Pending staff entries, excess discounts aur zero-rate bills audit karo',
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

export function AiAssistantDrawer({
  open,
  isOnline,
  state,
  actor,
  workspaceId,
  getIdToken,
  onOpen,
  onClose,
  onExecuteCreateInvoice,
  onExecuteApproveEntry,
  onExecuteAdjustStock,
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

  // Voice Input (Web Speech API)
  const [speechSupported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [voiceLang, setVoiceLang] = useState<'ur-PK' | 'en-PK'>('ur-PK');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  // Agent Audit Logs
  const [logs, setLogs] = useState<AgentLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState('');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  // Draggable FAB state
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
    if (activeTab === 'chat') {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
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
    if (activeTab === 'chat') {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, busy, error, activeTab]);

  const loadLogs = useCallback(async () => {
    if (!workspaceId) return;
    setLogsLoading(true);
    setLogsError('');
    try {
      const remote = await listRecentAgentLogs(workspaceId, 25);
      setLogs(remote);
    } catch (err) {
      setLogsError(
        err instanceof Error ? err.message : 'Could not load agent audit logs right now.',
      );
    } finally {
      setLogsLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (open && activeTab === 'logs' && isOnline) {
      void loadLogs();
    }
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
        // Non-blocking audit write failure should not crash active CFO workflow
      }
    },
    [isOnline],
  );

  // Stop speech cleanly on unmount
  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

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
        const parts: string[] = [];
        for (let i = 0; i < ev.results.length; i += 1) {
          const transcript = ev.results[i]?.[0]?.transcript;
          if (transcript) parts.push(transcript);
        }
        const spoken = parts.join(' ').trim();
        if (spoken) {
          setInput((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
        }
      };
      rec.onerror = () => {
        setListening(false);
        onToast?.('Voice input stopped or microphone permission denied.', 'error');
      };
      rec.onend = () => {
        setListening(false);
      };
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
    setFabPos(
      clampFabPosition(drag.originX + dx, drag.originY + dy, rect.width || 150, rect.height || 44),
    );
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
    setStepStatus('Step 1: Planning tool calls...');
    if (!isRetry) {
      setInput('');
    }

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
        getIdToken,
        onStepProgress: (step, tools) => {
          setStepStatus(
            tools.length > 0
              ? `Step ${step}/4 · Verified ${tools.slice(-2).join(', ')}...`
              : `Step ${step}/4 · Analyzing H.M TRADERS data...`,
          );
        },
      });

      const assistantMsg: ChatMessage = {
        id: createId('msg'),
        role: 'assistant',
        text: result.replyText,
        proposals: result.proposals.length > 0 ? result.proposals : undefined,
        traceSteps: result.traceSteps.length > 0 ? result.traceSteps : undefined,
        promptUsed: question,
      };
      setMessages((prev) => [...prev, assistantMsg]);

      const proposalKind = getProposalKindFromProposals(result.proposals);
      await persistAgentLog({
        uid: actor.uid,
        adminName: actor.name,
        workspaceId,
        prompt: question,
        stepCount: result.stepCount,
        toolNames: result.toolNames,
        stepsJson: JSON.stringify(result.traceSteps),
        proposalKind,
        proposalOutcome: proposalKind === 'none' ? 'none' : 'proposed',
        replyPreview: result.replyText.slice(0, 600),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Admin AI Agent could not complete this request.';
      setError(message);
      setLastFailedQuestion(question);
      await persistAgentLog({
        uid: actor.uid,
        adminName: actor.name,
        workspaceId,
        prompt: question,
        stepCount: 0,
        toolNames: [],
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
      prev.map((m) => {
        if (m.id !== messageId || !m.proposals) return m;
        return {
          ...m,
          proposals: m.proposals.map((p) => (p.id === proposalId ? updater(p) : p)),
        };
      }),
    );
  };

  const handleApproveProposal = async (msg: ChatMessage, proposal: AgentActionProposal) => {
    if (executingProposalId) return;
    setExecutingProposalId(proposal.id);
    try {
      if (proposal.kind === 'sales_invoice') {
        const savedInvoice = await onExecuteCreateInvoice(proposal.data.invoiceInput);
        updateProposalInState(msg.id, proposal.id, (p) =>
          p.kind === 'sales_invoice' ? { ...p, status: 'executed', savedInvoice } : p,
        );
        await persistAgentLog({
          uid: actor.uid,
          adminName: actor.name,
          workspaceId,
          prompt: msg.promptUsed || `Approve invoice for ${proposal.data.customerName}`,
          stepCount: msg.traceSteps?.length ?? 1,
          toolNames: ['propose_sales_invoice', 'execute_create_invoice'],
          stepsJson: JSON.stringify(msg.traceSteps ?? []),
          proposalKind: 'sales_invoice',
          proposalOutcome: 'executed',
          replyPreview: `Saved Invoice #${savedInvoice.invoiceNo} for ${savedInvoice.customerName} (${formatCurrency(savedInvoice.total)})`,
        });
      } else if (proposal.kind === 'approve_staff_entry') {
        await onExecuteApproveEntry(proposal.data.collection, proposal.data.recordId);
        updateProposalInState(msg.id, proposal.id, (p) => ({ ...p, status: 'executed' }));
        await persistAgentLog({
          uid: actor.uid,
          adminName: actor.name,
          workspaceId,
          prompt: msg.promptUsed || `Approve ${proposal.data.refNo}`,
          stepCount: msg.traceSteps?.length ?? 1,
          toolNames: ['propose_approve_staff_entry', 'execute_approve_entry'],
          stepsJson: JSON.stringify(msg.traceSteps ?? []),
          proposalKind: 'approve_staff_entry',
          proposalOutcome: 'executed',
          replyPreview: `Approved ${proposal.data.typeLabel} ${proposal.data.refNo} (${proposal.data.title})`,
        });
      } else if (proposal.kind === 'adjust_stock') {
        await onExecuteAdjustStock(
          proposal.data.productId,
          proposal.data.newQty,
          proposal.data.reason,
        );
        updateProposalInState(msg.id, proposal.id, (p) => ({ ...p, status: 'executed' }));
        await persistAgentLog({
          uid: actor.uid,
          adminName: actor.name,
          workspaceId,
          prompt: msg.promptUsed || `Adjust stock ${proposal.data.productName}`,
          stepCount: msg.traceSteps?.length ?? 1,
          toolNames: ['propose_adjust_stock', 'execute_adjust_stock'],
          stepsJson: JSON.stringify(msg.traceSteps ?? []),
          proposalKind: 'adjust_stock',
          proposalOutcome: 'executed',
          replyPreview: `Adjusted ${proposal.data.productName}: ${proposal.data.currentQty} -> ${proposal.data.newQty} ${proposal.data.unit} (${proposal.data.reason})`,
        });
      }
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
      stepsJson: JSON.stringify(msg.traceSteps ?? []),
      proposalKind: proposal.kind,
      proposalOutcome: 'rejected',
      replyPreview: `Admin cancelled ${proposal.kind} proposal`,
    });
  };

  const handleOpenWhatsAppInvoice = (savedInvoice: Invoice, phoneHint: string) => {
    const rawPhone = phoneHint || savedInvoice.customerPhone || '';
    const normalized = normalizeWhatsAppPhone(rawPhone);
    const summary = formatWhatsAppInvoiceMessage(savedInvoice, state.company);
    const url = buildWhatsAppShareUrl(normalized, summary);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const renderProposalCard = (msg: ChatMessage, proposal: AgentActionProposal) => {
    const isBusyCard = executingProposalId === proposal.id;
    const isPending = proposal.status === 'pending';
    const isExecuted = proposal.status === 'executed';
    const isRejected = proposal.status === 'rejected';

    if (proposal.kind === 'sales_invoice') {
      const { data, savedInvoice } = proposal;
      return (
        <div
          key={proposal.id}
          data-testid="agent-proposal-sales-invoice"
          className="mt-2 rounded-xl border border-blue-200 bg-white p-3 text-slate-900 shadow-sm dark:border-blue-800/80 dark:bg-slate-950 dark:text-slate-100"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-bold text-blue-800 dark:text-blue-300">
              <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Invoice Confirmation Card</span>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                isExecuted
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                  : isRejected
                    ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    : proposal.status === 'error'
                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
              }`}
            >
              {isExecuted && savedInvoice
                ? `Saved #${savedInvoice.invoiceNo}`
                : proposal.status}
            </span>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
            <div>
              <span className="text-slate-500">Customer:</span>{' '}
              <span className="font-semibold">{data.customerName}</span>
            </div>
            <div className="text-right">
              <span className="text-slate-500">Account:</span>{' '}
              <span className="font-mono font-medium">
                {data.isWalkIn ? 'Walk-in' : data.customerAccountNo}
              </span>
            </div>
            {data.customerPhone && (
              <div>
                <span className="text-slate-500">Phone:</span>{' '}
                <span className="font-mono">{data.customerPhone}</span>
              </div>
            )}
            <div className={data.customerPhone ? 'text-right' : ''}>
              <span className="text-slate-500">Date:</span>{' '}
              <span className="font-mono">{formatDisplayDate(data.date)}</span>
            </div>
          </div>

          <div className="mt-2 overflow-hidden rounded-md border border-slate-200 dark:border-slate-800">
            <table className="w-full text-[11px]">
              <thead className="bg-slate-100 text-left text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                <tr>
                  <th className="px-2 py-1">Item</th>
                  <th className="px-1.5 py-1 text-right">Qty</th>
                  <th className="px-1.5 py-1 text-right">Rate</th>
                  <th className="px-1.5 py-1 text-right">Dis</th>
                  <th className="px-2 py-1 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-2 py-1 font-medium">{item.productName}</td>
                    <td className="whitespace-nowrap px-1.5 py-1 text-right font-mono tabular-nums">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-1 text-right font-mono tabular-nums">
                      {item.rate.toFixed(2)}
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-1 text-right font-mono tabular-nums text-slate-500">
                      {item.discount > 0 ? item.discount.toFixed(0) : '0'}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1 text-right font-mono font-semibold tabular-nums">
                      {item.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="text-[10px] text-slate-500">No GST/FBR tax · Approved on save</span>
            <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
              {formatCurrency(data.total)}
            </span>
          </div>

          {proposal.errorMessage && (
            <p className="mt-2 rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {proposal.errorMessage}
            </p>
          )}

          {isPending && (
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                disabled={isBusyCard}
                onClick={() => void handleApproveProposal(msg, proposal)}
                data-testid="agent-proposal-approve-btn"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {isBusyCard ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                Approve &amp; Save
              </button>
              <button
                type="button"
                disabled={isBusyCard}
                onClick={() => void handleRejectProposal(msg, proposal)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          )}

          {isExecuted && savedInvoice && (
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  onOpenInvoice(savedInvoice);
                  onClose();
                }}
                data-testid="agent-postsave-pdf-btn"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
              >
                <Printer className="h-3.5 w-3.5" />
                Open / Print A4 PDF
              </button>
              <button
                type="button"
                onClick={() => handleOpenWhatsAppInvoice(savedInvoice, data.customerPhone)}
                data-testid="agent-postsave-whatsapp-btn"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Send on WhatsApp
                <ExternalLink className="h-3 w-3 opacity-80" />
              </button>
            </div>
          )}
        </div>
      );
    }

    if (proposal.kind === 'approve_staff_entry') {
      const { data } = proposal;
      return (
        <div
          key={proposal.id}
          data-testid="agent-proposal-approve-entry"
          className="mt-2 rounded-xl border border-amber-300 bg-white p-3 text-slate-900 shadow-sm dark:border-amber-800/80 dark:bg-slate-950 dark:text-slate-100"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
              Approve Staff Entry
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(isExecuted ? 'executed' : isRejected ? 'rejected' : proposal.status === 'error' ? 'error' : 'proposed')}`}>
              {proposal.status}
            </span>
          </div>
          <div className="mt-2 space-y-0.5 text-[11px]">
            <p className="font-semibold">
              {data.typeLabel} · <span className="font-mono">{data.refNo}</span> — {data.title}
            </p>
            <p className="text-slate-500">
              By {data.createdByName} ({data.createdByRole}) · {formatDisplayDate(data.date)}
              {data.amount > 0 ? ` · ${formatCurrency(data.amount)}` : ''}
            </p>
          </div>
          {proposal.errorMessage && (
            <p className="mt-1.5 text-[11px] text-rose-600">{proposal.errorMessage}</p>
          )}
          {isPending && (
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                disabled={isBusyCard}
                onClick={() => void handleApproveProposal(msg, proposal)}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {isBusyCard ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Approve Entry
              </button>
              <button
                type="button"
                disabled={isBusyCard}
                onClick={() => void handleRejectProposal(msg, proposal)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      );
    }

    // adjust_stock
    const { data } = proposal;
    return (
      <div
        key={proposal.id}
        data-testid="agent-proposal-adjust-stock"
        className="mt-2 rounded-xl border border-indigo-200 bg-white p-3 text-slate-900 shadow-sm dark:border-indigo-800/80 dark:bg-slate-950 dark:text-slate-100"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-800 dark:text-indigo-300">
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Stock Adjustment Card</span>
          </div>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(isExecuted ? 'executed' : isRejected ? 'rejected' : proposal.status === 'error' ? 'error' : 'proposed')}`}>
            {proposal.status}
          </span>
        </div>
        <div className="mt-2 space-y-1 text-[11px]">
          <p className="font-semibold">
            {data.productName}{' '}
            <span className="font-mono text-[10px] text-slate-500">({data.code})</span>
          </p>
          <div className="grid grid-cols-3 gap-2 rounded-md bg-slate-50 p-2 text-center font-mono dark:bg-slate-900">
            <div>
              <div className="text-[10px] text-slate-500">Current</div>
              <div className="font-bold">
                {data.currentQty} {data.unit}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">Delta</div>
              <div
                className={`font-bold ${
                  data.deltaQty >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {data.deltaQty >= 0 ? `+${data.deltaQty}` : data.deltaQty}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">New Qty</div>
              <div className="font-bold text-blue-700 dark:text-blue-400">
                {data.newQty} {data.unit}
              </div>
            </div>
          </div>
          <p className="text-slate-600 dark:text-slate-400">
            <span className="font-semibold">Reason:</span> {data.reason}
          </p>
        </div>
        {proposal.errorMessage && (
          <p className="mt-1.5 text-[11px] text-rose-600">{proposal.errorMessage}</p>
        )}
        {isPending && (
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              disabled={isBusyCard}
              onClick={() => void handleApproveProposal(msg, proposal)}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              {isBusyCard ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              Approve Stock Update
            </button>
            <button
              type="button"
              disabled={isBusyCard}
              onClick={() => void handleRejectProposal(msg, proposal)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    );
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
          aria-label="Open H.M Agentic CFO & Ops Buddy (Admin Only)"
          title="Tap to open Admin CFO & Ops AI · Drag to move"
          className={`no-print fixed z-40 inline-flex cursor-grab select-none items-center gap-1.5 rounded-full bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white shadow-lg ring-1 ring-slate-900/10 transition-colors hover:bg-blue-700 hover:shadow-xl active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 dark:bg-blue-600 dark:ring-blue-400/30 dark:hover:bg-blue-500 sm:gap-2 sm:px-4 sm:py-3 sm:text-sm ${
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
          aria-label="H.M Agentic CFO & Ops Buddy"
          data-testid="ai-assistant-drawer"
        >
          <button
            type="button"
            aria-label="Close Admin CFO & Ops Buddy"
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
                      H.M Agentic CFO &amp; Ops Buddy
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Deterministic PKR Math · Approval-Gated · Admin Only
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
                  <span>Admin-Only · No Delete Tools</span>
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
                      Connect to internet to use the Agentic CFO &amp; Ops Buddy. Manual billing,
                      stock, ledger, and PDF export still work 100% offline.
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
                        Assalam-o-Alaikum! {state.company.name} CFO &amp; Ops Buddy ready.
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        Ask in Urdu, Roman Urdu, or English for exact PKR P&amp;L, udhaar aging,
                        PDC forecast, dead stock, staff audits — or propose invoices, approvals &amp;
                        stock adjustments with confirmation cards.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Executive Quick Prompts
                      </div>
                      <div className="grid grid-cols-1 gap-2" data-testid="ai-starter-prompts">
                        {ADMIN_STARTER_PROMPTS.map((prompt) => (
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
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                        >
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
                              {msg.proposals.map((prop) => renderProposalCard(msg, prop))}
                            </div>
                          )}

                          {!isUser && msg.traceSteps && msg.traceSteps.length > 0 && (
                            <div className="mt-1 max-w-[92%]">
                              <button
                                type="button"
                                onClick={() => setExpandedTraceMsgId(traceOpen ? null : msg.id)}
                                className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                              >
                                {traceOpen ? (
                                  <ChevronDown className="h-3 w-3" />
                                ) : (
                                  <ChevronRight className="h-3 w-3" />
                                )}
                                Verified via {msg.traceSteps.length} tool{' '}
                                {msg.traceSteps.length === 1 ? 'call' : 'calls'}
                              </button>
                              {traceOpen && (
                                <div className="mt-1 space-y-1 rounded-md border border-slate-200 bg-slate-50 p-2 text-[10px] font-mono text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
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
                          <span>{stepStatus || 'Running deterministic CFO checks...'}</span>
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
                          className="mt-1.5 inline-flex items-center gap-1 font-semibold underline hover:text-red-950 dark:hover:text-red-200"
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
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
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
                  <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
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
                              {entry.stepCount === 1 ? '' : 's'} · {entry.adminName}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${outcomeBadgeClass(entry.proposalOutcome)}`}
                          >
                            {entry.proposalOutcome}
                          </span>
                        </button>
                        {entry.toolNames.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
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

            {/* Composer Footer (Chat tab) */}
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
                        ? 'Ask CFO AI or say "Ali ko 10 PIPELAR elbows ka bill bana do"...'
                        : 'AI Agent sirf online mode mein kaam karta hai'
                    }
                    aria-label="Ask H.M Agentic CFO & Ops Buddy"
                    data-testid="ai-assistant-input"
                    className={`flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:disabled:bg-slate-900 ${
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
                        title={
                          listening
                            ? `Listening (${voiceLang}) — tap to stop`
                            : `Voice input (${voiceLang})`
                        }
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
                    aria-label="Send message to Agentic CFO Buddy"
                    data-testid="ai-assistant-send"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <p className="mt-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                  {listening
                    ? `Listening in ${voiceLang === 'ur-PK' ? 'Urdu (ur-PK)' : 'English (en-PK)'}…`
                    : 'Enter to send · Proposals require Admin click to save · Zero delete tools'}
                </p>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
