import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Lock,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { AppAccessMode, AppState } from '../types/models';
import {
  ASSISTANT_STARTER_PROMPTS,
  buildAssistantBusinessContext,
  serializeAssistantContext,
} from '../utils/aiBusinessContext';
import { askBusinessAssistantWithAi, type AssistantChatTurn } from '../utils/aiClient';
import { containsUrdu, createId } from '../utils/calculations';
import { getAiOfflineMessage } from '../utils/networkStatus';

interface AiAssistantDrawerProps {
  open: boolean;
  isOnline: boolean;
  state: AppState;
  accessMode: AppAccessMode;
  onOpen: () => void;
  onClose: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

const AI_FAB_POS_KEY = 'hm_traders_ai_fab_pos_v1';

interface FabPosition {
  x: number;
  y: number;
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
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number' && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function AiAssistantDrawer({
  open,
  isOnline,
  state,
  accessMode,
  onOpen,
  onClose,
}: AiAssistantDrawerProps) {
  const offlineNotice = getAiOfflineMessage('assistant');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lastFailedQuestion, setLastFailedQuestion] = useState('');
  const [fabPos, setFabPos] = useState<FabPosition | null>(() => loadSavedFabPosition());

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevAccessModeRef = useRef<AppAccessMode>(accessMode);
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
      const w = rect?.width || (window.innerWidth < 640 ? 72 : 170);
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
      // ignore pointer capture issues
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
    const clamped = clampFabPosition(drag.originX + dx, drag.originY + dy, rect.width || 120, rect.height || 44);
    setFabPos(clamped);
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
    const finalPos = clampFabPosition(rect.left, rect.top, rect.width || 120, rect.height || 44);
    setFabPos(finalPos);
    try {
      window.localStorage.setItem(AI_FAB_POS_KEY, JSON.stringify(finalPos));
    } catch {
      // ignore
    }
  };

  const handleFabPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  // Security hygiene: if switching from Owner -> Staff mode, clear prior Owner-mode conversation
  useEffect(() => {
    if (prevAccessModeRef.current === 'owner' && accessMode === 'staff') {
      setMessages([]);
      setError('');
      setLastFailedQuestion('');
    }
    prevAccessModeRef.current = accessMode;
  }, [accessMode]);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy, error]);

  // Build grounded live snapshot whenever drawer is open and app data or accessMode changes
  const serializedContext = useMemo(() => {
    if (!open) return '';
    const snapshot = buildAssistantBusinessContext(state, accessMode);
    return serializeAssistantContext(snapshot);
  }, [open, state, accessMode]);

  const sendQuestion = async (rawQuestion: string, isRetry = false) => {
    const question = rawQuestion.trim();
    if (!question || busy) return;
    if (!isOnline) {
      setError(offlineNotice.description);
      return;
    }

    setError('');
    setLastFailedQuestion('');
    if (!isRetry) {
      setInput('');
    }

    const historyTurns: AssistantChatTurn[] = messages.slice(-8).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    const nextMessages: ChatMessage[] = isRetry
      ? messages
      : [...messages, { id: createId('msg'), role: 'user', text: question }];

    if (!isRetry) {
      setMessages(nextMessages);
    }

    setBusy(true);
    try {
      const freshContext =
        serializedContext || serializeAssistantContext(buildAssistantBusinessContext(state, accessMode));
      const reply = await askBusinessAssistantWithAi({
        question,
        history: historyTurns,
        contextSummary: freshContext,
        accessMode,
      });

      setMessages((prev) => [
        ...prev,
        {
          id: createId('msg'),
          role: 'assistant',
          text: reply,
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'H.M AI Assistant could not respond right now. Please try again.',
      );
      setLastFailedQuestion(question);
    } finally {
      setBusy(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  return (
    <>
      {/* Draggable Floating Launcher Button (tap to open, drag anywhere to reposition) */}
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
          aria-label="Open H.M AI Business Assistant (draggable)"
          title="Tap to open H.M AI Assistant · Drag to move"
          className={`no-print fixed z-40 inline-flex cursor-grab select-none items-center gap-1.5 rounded-full bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white shadow-lg ring-1 ring-slate-900/10 transition-colors hover:bg-blue-700 hover:shadow-xl active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 dark:bg-blue-600 dark:ring-blue-400/30 dark:hover:bg-blue-500 sm:gap-2 sm:px-4 sm:py-3 sm:text-sm ${
            fabPos ? '' : 'bottom-20 right-3 sm:bottom-5 sm:right-5'
          }`}
        >
          <Sparkles className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <span className="sm:hidden">AI</span>
          <span className="hidden sm:inline">H.M AI Assistant</span>
          {!isOnline && (
            <span
              data-testid="ai-fab-offline-badge"
              className="hidden items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-amber-300/40 sm:inline-flex"
            >
              <WifiOff className="h-2.5 w-2.5" aria-hidden="true" />
              Internet required for AI
            </span>
          )}
        </button>
      )}

      {/* Slide-Over Chat Drawer */}
      {open && (
        <div
          className="no-print fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="H.M AI Business Assistant"
          data-testid="ai-assistant-drawer"
        >
          {/* Backdrop */}
          <button
            type="button"
            aria-label="Close H.M AI Assistant"
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/45 transition-opacity dark:bg-black/70"
          />

          {/* Drawer Panel */}
          <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            {/* Drawer Header */}
            <div className="border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-amber-300 dark:bg-blue-600 dark:text-white">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      H.M AI Business Assistant
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Live shop data · Urdu, Roman Urdu &amp; English
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {messages.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setMessages([]);
                        setError('');
                        setLastFailedQuestion('');
                      }}
                      title="Clear conversation"
                      aria-label="Clear AI chat history"
                      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close AI assistant drawer"
                    className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Role-Aware Security Indicator */}
              <div
                data-testid="ai-access-mode-banner"
                className={`mt-3 flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-[11px] font-medium ${
                  accessMode === 'staff'
                    ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300'
                    : 'border-emerald-200 bg-emerald-50/75 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                }`}
              >
                {accessMode === 'staff' ? (
                  <>
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Staff Mode active · Profit margins &amp; cost rates are hidden from AI</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Owner Mode · Grounded in live sales, stock, cash, cheques &amp; reports</span>
                  </>
                )}
              </div>

              {!isOnline && (
                <div
                  role="status"
                  data-testid="ai-assistant-offline-badge"
                  className="mt-2 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200"
                >
                  <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                  <div>
                    <div className="font-semibold">{offlineNotice.badge}</div>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-amber-800/90 dark:text-amber-300/90">
                      {offlineNotice.description}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Messages Area */}
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {messages.length === 0 ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Assalam-o-Alaikum! Ask anything about {state.company.name}.
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      Ask in English, Roman Urdu, or Urdu script about today&apos;s sales, closing
                      cash, brand-wise sales, customer udhaar, overdue aging, low stock, or upcoming
                      cheques.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Quick Questions
                    </div>
                    <div className="grid grid-cols-1 gap-2" data-testid="ai-starter-prompts">
                      {ASSISTANT_STARTER_PROMPTS.map((prompt) => (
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
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          dir={isUrdu ? 'rtl' : 'ltr'}
                          lang={isUrdu ? 'ur' : undefined}
                          className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                            isUrdu ? 'font-urdu text-right' : 'text-left'
                          } ${
                            isUser
                              ? 'rounded-br-sm bg-blue-700 text-white dark:bg-blue-600'
                              : 'rounded-bl-sm border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-100'
                          }`}
                        >
                          {isUser
                            ? msg.text
                            : msg.text.split(/(\*\*[^*]+\*\*)/g).map((segment, idx) =>
                                segment.startsWith('**') && segment.endsWith('**') && segment.length > 4 ? (
                                  <strong key={idx} className="font-semibold">
                                    {segment.slice(2, -2)}
                                  </strong>
                                ) : (
                                  <Fragment key={idx}>{segment}</Fragment>
                                ),
                              )}
                        </div>
                      </div>
                    );
                  })}

                  {busy && (
                    <div className="flex justify-start">
                      <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-300">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700 dark:text-blue-400" />
                        <span>Checking live H.M TRADERS records...</span>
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

            {/* Composer Footer */}
            <form
              onSubmit={handleFormSubmit}
              className="border-t border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-end gap-2">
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
                      ? 'Ask in Urdu, Roman Urdu, or English...'
                      : 'Internet required for AI — billing & stock still work offline'
                  }
                  aria-label="Ask H.M AI Business Assistant"
                  data-testid="ai-assistant-input"
                  className={`flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:disabled:bg-slate-900 ${
                    containsUrdu(input) ? 'font-urdu' : ''
                  }`}
                />
                <button
                  type="submit"
                  disabled={busy || !isOnline || !input.trim()}
                  aria-label="Send message to H.M AI Assistant"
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
                Enter to send · Shift+Enter for new line · Live H.M TRADERS data
              </p>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
