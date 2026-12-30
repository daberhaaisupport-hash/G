import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Cpu,
  History,
  Loader2,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBrandExperience } from '../context/BrandExperienceContext';
import { getBrandedModeLabel } from '../utils/brandIdentity';
import type { DaberhaEngineId, DaberhaModeId } from '../utils/freeMultiEngineLogic';
import type { EffectiveGroqQuota, GroqChatModelInfo, GroqDialect } from '../utils/groqLogic';
import { isEventStreamResponse, parseJsonResponse } from '../utils/safeJson';
import { copyFormattedAnswer, shareFormattedAnswer } from '../utils/smartCopyLogic';
import { AUTH_REQUIRED_AI_MESSAGE_AR } from '../utils/modelAccessPolicy';
import {
  consumePendingAuthDraft,
  requestAuthModalForAi,
  savePendingAuthDraft,
} from '../utils/pendingAuthDraft';
import { BrandLogo } from './BrandLogo';
import {
  DaberhaIntelligenceSelector,
  type NvidiaUltraStatusPayload,
} from './DaberhaIntelligenceSelector';
import { DaberhaUltraCard } from './DaberhaUltraCard';
import { MarkdownRenderer } from './MarkdownRenderer';

interface FreeAiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modelUsed?: string;
  createdAt: string;
}

interface FreeAiConversation {
  id: string | number;
  title: string;
  dialect: GroqDialect;
  updatedAt: string;
  messages?: FreeAiMessage[];
}

interface GroqStatusPayload {
  provider: string;
  serviceName: string;
  configured: boolean;
  connected: boolean;
  defaultModel: string | null;
  models: GroqChatModelInfo[];
  quota: EffectiveGroqQuota;
  error: string | null;
}

interface FreeAiGroqSectionProps {
  standalone?: boolean;
}

const GUEST_STORAGE_KEY = 'dabberha_free_ai_groq_conversations_v1';

const DIALECT_OPTIONS: Array<{ id: GroqDialect; label: string }> = [
  { id: 'iraqi', label: 'لهجة عراقية' },
  { id: 'msa', label: 'العربية الفصحى' },
  { id: 'english', label: 'English' },
];

const STARTER_PROMPTS: Array<{ label: string; prompt: string; dialect: GroqDialect }> = [
  {
    label: 'سؤال باللهجة العراقية',
    prompt: 'هلا! سولفلي بشرح مبسط شلون أتعلم البرمجة من الصفر وشنو أفضل لغة أبدي بيها؟',
    dialect: 'iraqi',
  },
  {
    label: 'جدول مقارنة Markdown',
    prompt: 'اعرض لي جدول مقارنة مرتب بين React و Next.js و Vue من حيث الأداء وسهولة التعلم وأفضل استخدام لكل واحد.',
    dialect: 'msa',
  },
  {
    label: 'كود بايثون عملي',
    prompt: 'اكتب لي كود Python نظيف لحساب إحصائيات المبيعات اليومية وتنسيق النتائج بوضوح مع شرح مختصر.',
    dialect: 'msa',
  },
  {
    label: 'English Technical Help',
    prompt: 'Give me a concise table comparing REST vs GraphQL and a short TypeScript fetch example.',
    dialect: 'english',
  },
];

function loadGuestConversations(): FreeAiConversation[] {
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 30) : [];
  } catch {
    return [];
  }
}

function saveGuestConversations(list: FreeAiConversation[]) {
  try {
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    // ignore storage quota errors
  }
}

function formatUtcResetTime(iso?: string | null): string {
  if (!iso) return '00:00 UTC';
  try {
    const d = new Date(iso);
    const diffMs = d.getTime() - Date.now();
    if (diffMs <= 0) return '00:00 UTC';
    const hrs = Math.floor(diffMs / (1000 * 60 * 60));
    const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    return `خلال ${hrs}س ${mins}د (00:00 UTC)`;
  } catch {
    return '00:00 UTC';
  }
}

export function FreeAiGroqSection({ standalone = false }: FreeAiGroqSectionProps) {
  const { user, apiFetch } = useAuth();
  const { playSound } = useBrandExperience();

  const [status, setStatus] = useState<GroqStatusPayload | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [selectedMode, setSelectedMode] = useState<DaberhaModeId>('auto');
  const [selectedEngine, setSelectedEngine] = useState<DaberhaEngineId>('auto');
  const [nvidiaStatus, setNvidiaStatus] = useState<NvidiaUltraStatusPayload | null>(null);
  const [nvidiaAdminDisabled, setNvidiaAdminDisabled] = useState(false);
  const [enginesReady, setEnginesReady] = useState(true);
  const [dialect, setDialect] = useState<GroqDialect>('iraqi');

  const [conversations, setConversations] = useState<FreeAiConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | number | null>(null);
  const [messages, setMessages] = useState<FreeAiMessage[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | number | null>(null);

  const [input, setInput] = useState('');
  const [lastPrompt, setLastPrompt] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamPhase, setStreamPhase] = useState<'idle' | 'thinking' | 'generating'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sharedId, setSharedId] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [messageRatings, setMessageRatings] = useState<Record<string, 'up' | 'down' | null>>({});

  const toggleMessageRating = (id: string, next: 'up' | 'down') => {
    setMessageRatings((prev) => ({
      ...prev,
      [id]: prev[id] === next ? null : next,
    }));
  };

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const copyFeedbackTimerRef = useRef<number | null>(null);

  const showCopyFeedback = useCallback((message: string) => {
    setCopyFeedback(message);
    if (copyFeedbackTimerRef.current !== null) {
      window.clearTimeout(copyFeedbackTimerRef.current);
    }
    copyFeedbackTimerRef.current = window.setTimeout(() => {
      setCopyFeedback(null);
      copyFeedbackTimerRef.current = null;
    }, 1900);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
    };
  }, []);

  const fetchStatus = useCallback(async (modelOverride?: string) => {
    try {
      const qs = modelOverride ? `?model=${encodeURIComponent(modelOverride)}` : '';
      const res = await apiFetch(`/api/groq/status${qs}`);
      const parsed = await parseJsonResponse<GroqStatusPayload>(
        res,
        'تعذّر تحميل حالة وضع DABERHA AI السريع المجاني. يرجى إعادة المحاولة.'
      );
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر تحميل حالة وضع DABERHA AI السريع المجاني. يرجى إعادة المحاولة.');
        return;
      }
      const data = parsed.data;
      setStatus(data);
      setError(null);
    } catch {
      // non-fatal if multi-engine hub has other verified free engines available
    } finally {
      setLoadingStatus(false);
    }
  }, [apiFetch]);

  const loadConversations = useCallback(async () => {
    if (!user) {
      setConversations(loadGuestConversations());
      return;
    }
    try {
      const res = await apiFetch('/api/groq/conversations');
      const parsed = await parseJsonResponse<{
        conversations?: Array<{ id: number; title: string; dialect?: string; updatedAt: string }>;
      }>(res);
      if (parsed.ok && parsed.data) {
        const mapped: FreeAiConversation[] = (parsed.data.conversations || []).map((c) => ({
          id: c.id,
          title: c.title,
          dialect: (c.dialect as GroqDialect) || 'iraqi',
          updatedAt: c.updatedAt,
        }));
        setConversations(mapped);
      }
    } catch {
      // ignore non-fatal history errors
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (messages.length > 0 || streaming) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages, streaming]);

  // Multi-engine mode & engine selection handled via DaberhaIntelligenceSelector modal

  const handleNewChat = () => {
    abortRef.current?.abort();
    setStreaming(false);
    setActiveConvId(null);
    setMessages([]);
    setError(null);
    setSidebarOpen(false);
    textareaRef.current?.focus();
  };

  const handleSelectConversation = async (conv: FreeAiConversation) => {
    abortRef.current?.abort();
    setStreaming(false);
    setActiveConvId(conv.id);
    setDialect(conv.dialect || 'iraqi');
    setError(null);
    setSidebarOpen(false);

    if (!user) {
      setMessages(conv.messages || []);
      return;
    }

    try {
      const res = await apiFetch(`/api/groq/conversations/${conv.id}/messages`);
      const parsed = await parseJsonResponse<{
        messages?: Array<{ id: number; role: 'user' | 'assistant'; content: string; modelUsed?: string; createdAt: string }>;
      }>(res, 'تعذّر تحميل رسائل المحادثة المحددة.');
      if (parsed.ok && parsed.data) {
        const mapped: FreeAiMessage[] = (parsed.data.messages || []).map((m) => ({
          id: String(m.id),
          role: m.role,
          content: m.content,
          modelUsed: m.modelUsed || undefined,
          createdAt: m.createdAt,
        }));
        setMessages(mapped);
      } else if (parsed.errorAr) {
        setError(parsed.errorAr);
      }
    } catch {
      setError('تعذّر تحميل رسائل المحادثة المحددة.');
    }
  };

  const handleDeleteConversation = async (id: string | number) => {
    setConfirmDeleteId(null);
    if (!user) {
      const next = conversations.filter((c) => c.id !== id);
      setConversations(next);
      saveGuestConversations(next);
      if (activeConvId === id) {
        setActiveConvId(null);
        setMessages([]);
      }
      return;
    }

    try {
      const res = await apiFetch(`/api/groq/conversations/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c.id !== id));
        if (activeConvId === id) {
          setActiveConvId(null);
          setMessages([]);
        }
      }
    } catch {
      setError('تعذّر حذف المحادثة.');
    }
  };

  const persistGuestTurn = useCallback(
    (convKey: string, title: string, updatedMessages: FreeAiMessage[], activeDialect: GroqDialect) => {
      setConversations((prev) => {
        const existingIdx = prev.findIndex((c) => c.id === convKey);
        const entry: FreeAiConversation = {
          id: convKey,
          title: existingIdx >= 0 ? prev[existingIdx].title : title.slice(0, 60),
          dialect: activeDialect,
          updatedAt: new Date().toISOString(),
          messages: updatedMessages,
        };
        const next =
          existingIdx >= 0
            ? [entry, ...prev.filter((c) => c.id !== convKey)]
            : [entry, ...prev];
        saveGuestConversations(next);
        return next;
      });
    },
    []
  );

  useEffect(() => {
    if (!user) return;
    const pending = consumePendingAuthDraft('free-ai');
    if (!pending) return;
    if (pending.text) setInput(pending.text);
    if (pending.mode && ['auto', 'flash', 'smart', 'pro', 'ultra'].includes(pending.mode)) {
      setSelectedMode(pending.mode as DaberhaModeId);
    }
    if (
      pending.engine &&
      ['auto', 'groq', 'gemini', 'openrouter', 'gpt', 'daberha-ultra', 'claude'].includes(
        pending.engine
      )
    ) {
      setSelectedEngine(pending.engine as DaberhaEngineId);
    }
    if (pending.dialect && ['iraqi', 'msa', 'english'].includes(pending.dialect)) {
      setDialect(pending.dialect as GroqDialect);
    }
  }, [user]);

  const sendMessage = async (
    textOverride?: string,
    options?: { isRegenerate?: boolean; baseMessages?: FreeAiMessage[]; dialectOverride?: GroqDialect }
  ) => {
    const promptText = (textOverride ?? input).trim();
    if (!promptText || streaming) return;

    // Mandatory Authentication Gate: block guests BEFORE any network call, preserve typed message & open AuthModal
    if (!user) {
      if (textOverride && !input.trim()) {
        setInput(textOverride);
      }
      savePendingAuthDraft({
        source: 'free-ai',
        text: promptText,
        routePath: '/free-ai',
        mode: selectedMode,
        engine: selectedEngine,
        dialect: options?.dialectOverride || dialect,
      });
      requestAuthModalForAi({ mode: 'login' });
      return;
    }

    if (!enginesReady && !status?.connected && !nvidiaStatus?.connected) {
      setError(status?.error || 'لا توجد محركات متصلة حالياً.');
      return;
    }

    const activeDialect = options?.dialectOverride || dialect;
    const baseMsgs = options?.baseMessages ?? messages;
    const historyPayload = baseMsgs.slice(-16).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const userMsg: FreeAiMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: promptText,
      createdAt: new Date().toISOString(),
    };
    const assistantMsgId = `a-${Date.now() + 1}`;
    const placeholderAssistant: FreeAiMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      modelUsed:
        selectedEngine === 'daberha-ultra'
          ? 'DABERHA ULTRA'
          : `DABERHA AI ${selectedMode.toUpperCase()}`,
      createdAt: new Date().toISOString(),
    };

    const nextMessages = options?.isRegenerate
      ? [...baseMsgs, placeholderAssistant]
      : [...baseMsgs, userMsg, placeholderAssistant];

    setMessages(nextMessages);
    setLastPrompt(promptText);
    if (!options?.isRegenerate) {
      setInput('');
    }
    setError(null);
    setStreaming(true);
    setStreamPhase('thinking');

    const guestConvId =
      !user && typeof activeConvId === 'string'
        ? activeConvId
        : !user
          ? `guest-${Date.now()}`
          : null;
    if (!user && guestConvId && !activeConvId) {
      setActiveConvId(guestConvId);
    }

    const controller = new AbortController();
    abortRef.current = controller;
    let streamTimedOut = false;
    let stallTimer: number | null = null;
    const resetStallTimer = (ms: number) => {
      if (stallTimer !== null) window.clearTimeout(stallTimer);
      stallTimer = window.setTimeout(() => {
        streamTimedOut = true;
        controller.abort();
      }, ms);
    };
    resetStallTimer(28_000);

    let accumulated = '';
    let resolvedModel = `DABERHA AI ${selectedMode.toUpperCase()}`;

    try {
      const res = await apiFetch('/api/engines/chat', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: user && typeof activeConvId === 'number' ? activeConvId : null,
          message: promptText,
          mode: selectedMode,
          engine: selectedEngine,
          toolType: 'free-ai',
          dialect: activeDialect,
          history: historyPayload,
        }),
      });

      if (!res.ok) {
        const parsedErr = await parseJsonResponse<{
          error?: string;
          code?: string;
          quota?: EffectiveGroqQuota;
        }>(res, `تعذّر إتمام الطلب (${res.status}).`);
        if (res.status === 401 || parsedErr.data?.code === 'AUTH_REQUIRED') {
          setInput(promptText);
          savePendingAuthDraft({
            source: 'free-ai',
            text: promptText,
            routePath: '/free-ai',
            mode: selectedMode,
            engine: selectedEngine,
            dialect: activeDialect,
          });
          setMessages(baseMsgs);
          requestAuthModalForAi({
            mode: 'login',
            noticeAr: parsedErr.errorAr || AUTH_REQUIRED_AI_MESSAGE_AR,
          });
          return;
        }
        if (parsedErr.data?.quota) {
          setStatus((prev) => (prev ? { ...prev, quota: parsedErr.data!.quota! } : prev));
        }
        throw new Error(parsedErr.errorAr || `تعذّر إتمام الطلب (${res.status}).`);
      }

      if (!isEventStreamResponse(res)) {
        const fallbackParsed = await parseJsonResponse<{ error?: string }>(
          res,
          'استجاب الخادم بصيغة غير صالحة بدلاً من تدفق المحادثة. يرجى تحديث الصفحة والمحاولة مجدداً.'
        );
        throw new Error(
          fallbackParsed.errorAr ||
            'استجاب الخادم بصيغة غير صالحة بدلاً من تدفق المحادثة. يرجى تحديث الصفحة والمحاولة مجدداً.'
        );
      }

      if (!res.body) {
        throw new Error('لم يتم استلام تدفق الإجابة من الخادم.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        resetStallTimer(28_000);
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';

        for (const frame of chunks) {
          const line = frame
            .split('\n')
            .find((l) => l.startsWith('data:'));
          if (!line) continue;
          const rawJson = line.slice(5).trim();
          if (!rawJson) continue;

          try {
            const ev = JSON.parse(rawJson) as {
              type: string;
              phase?: 'thinking' | 'generating';
              text?: string;
              modeLabel?: string;
              engineLabel?: string;
              conversationId?: number;
              error?: string;
            };

            if (ev.type === 'meta') {
              if (ev.conversationId && user) {
                setActiveConvId(ev.conversationId);
              }
              if (ev.modeLabel || ev.engineLabel) {
                resolvedModel = [ev.modeLabel, ev.engineLabel].filter(Boolean).join(' · ');
              }
            } else if (ev.type === 'status' && ev.phase) {
              setStreamPhase(ev.phase);
            } else if (ev.type === 'chunk' && ev.text) {
              setStreamPhase('generating');
              accumulated += ev.text;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, content: accumulated, modelUsed: resolvedModel }
                    : m
                )
              );
            } else if (ev.type === 'done') {
              if (ev.conversationId && user) {
                setActiveConvId(ev.conversationId);
              }
              if (ev.modeLabel || ev.engineLabel) {
                resolvedModel = [ev.modeLabel, ev.engineLabel].filter(Boolean).join(' · ');
              }
              void fetchStatus();
            } else if (ev.type === 'error') {
              throw new Error(ev.error || 'حدث خطأ أثناء توليد الإجابة.');
            }
          } catch (innerErr) {
            if (innerErr instanceof Error && innerErr.message && !innerErr.message.includes('JSON')) {
              throw innerErr;
            }
          }
        }
      }

      if (!accumulated.trim()) {
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
      } else if (!user && guestConvId) {
        const finalMsgs = nextMessages.map((m) =>
          m.id === assistantMsgId ? { ...m, content: accumulated, modelUsed: resolvedModel } : m
        );
        persistGuestTurn(guestConvId, promptText, finalMsgs, activeDialect);
      } else if (user) {
        void loadConversations();
      }
    } catch (err: unknown) {
      if (streamTimedOut) {
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId || m.content.length > 0));
        setError('انقطع الاتصال أو تأخر الرد أكثر من 25 ثانية وتم إيقافه تلقائياً. يمكنك إعادة المحاولة الآن.');
      } else if (err instanceof DOMException && err.name === 'AbortError') {
        if (!accumulated.trim()) {
          setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
        } else if (!user && guestConvId) {
          const finalMsgs = nextMessages.map((m) =>
            m.id === assistantMsgId ? { ...m, content: accumulated, modelUsed: resolvedModel } : m
          );
          persistGuestTurn(guestConvId, promptText, finalMsgs, activeDialect);
        }
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
        setError(err instanceof Error ? err.message : 'تعذّر الاتصال بخدمة FREE AI حالياً.');
      }
    } finally {
      if (stallTimer !== null) window.clearTimeout(stallTimer);
      setStreaming(false);
      setStreamPhase('idle');
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleRegenerate = (assistantIndex: number) => {
    if (streaming) return;
    // Find nearest preceding user message
    let userIdx = -1;
    for (let i = assistantIndex - 1; i >= 0; i--) {
      if (messages[i].role === 'user') {
        userIdx = i;
        break;
      }
    }
    if (userIdx === -1) return;
    const baseUpToUser = messages.slice(0, userIdx + 1);
    void sendMessage(messages[userIdx].content, {
      isRegenerate: true,
      baseMessages: baseUpToUser,
    });
  };

  const handleCopy = async (id: string, text: string) => {
    const res = await copyFormattedAnswer(text);
    if (res.ok) {
      setCopiedId(id);
      playSound('success');
      showCopyFeedback('تم نسخ الإجابة بالتنسيق');
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } else {
      playSound('alert');
    }
  };

  const handleShare = async (msg: FreeAiMessage) => {
    const res = await shareFormattedAnswer(msg.content, msg.modelUsed);
    if (res.ok) {
      setSharedId(msg.id);
      playSound('success');
      showCopyFeedback(
        res.method === 'native-share'
          ? 'تمت مشاركة الإجابة بنجاح'
          : 'تم نسخ نص الإجابة للمشاركة بالتنسيق'
      );
      window.setTimeout(() => setSharedId((curr) => (curr === msg.id ? null : curr)), 1900);
    } else if (res.method === 'error') {
      playSound('alert');
    }
  };

  const quota = status?.quota;
  const usagePercent = useMemo(() => {
    if (!quota || quota.effectiveDailyLimit <= 0) return 0;
    return Math.min(100, Math.round((quota.usedToday / quota.effectiveDailyLimit) * 100));
  }, [quota]);

  return (
    <section
      id="free-ai-section"
      aria-label="قسم DABERHA AI · FREE AI"
      className={
        standalone
          ? 'max-w-7xl mx-auto px-3 sm:px-6 py-6 sm:py-8'
          : 'max-w-7xl mx-auto px-4 sm:px-6 py-12 border-t border-sky-400/15'
      }
    >
      {/* Section Header + Honest Daily UTC Quota Meter */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 mb-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300">
            <Zap className="w-4 h-4 text-emerald-400" />
            <span>DABERHA AI Fast · وضع تشغيل سريع ومجاني</span>
            <span className="text-slate-600">·</span>
            <span className={status?.connected ? 'text-emerald-300' : 'text-amber-300'}>
              {loadingStatus
                ? 'جارٍ التحقق من الاتصال...'
                : status?.connected
                  ? 'متصل ونشط'
                  : 'غير متصل'}
            </span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="neon-text-gradient whitespace-nowrap shrink-0">DABERHA AI · FREE AI</span>
            <span className="text-base sm:text-lg font-medium text-slate-300">
              — محادثة ذكاء اصطناعي فورية متعددة الأوضاع
            </span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 max-w-2xl leading-6">
            مساحة محادثة مجانية فائقة السرعة ضمن DABERHA AI بالعربية واللهجة العراقية والإنجليزية مع دعم Markdown والأكواد والجداول وسجل المحادثات.
          </p>
        </div>

        {/* Daily UTC Quota Card */}
        <div
          className="rounded-2xl glass-panel border-emerald-400/20 px-4 py-3.5 min-w-[270px] sm:min-w-[330px] space-y-2"
          data-testid="free-ai-quota-card"
        >
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-sky-400" />
              <span>الحصة اليومية (UTC)</span>
            </span>
            <span className="font-mono text-emerald-300 tabular-nums" dir="ltr">
              {quota ? `${quota.remainingToday} / ${quota.effectiveDailyLimit}` : '...'}
            </span>
          </div>

          <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-l from-emerald-400 via-sky-400 to-violet-500 transition-all duration-300"
              style={{ width: `${Math.max(usagePercent, quota && quota.usedToday > 0 ? 3 : 0)}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span className="tabular-nums">
              المستخدم: <strong className="text-white">{quota?.usedToday ?? 0}</strong> · المتبقي:{' '}
              <strong className="text-emerald-300">{quota?.remainingToday ?? 0}</strong>
            </span>
            <span>{formatUtcResetTime(quota?.nextUtcResetIso)}</span>
          </div>

          {quota && (
            <p className="text-[11px] text-slate-400/90 leading-5 border-t border-white/[0.06] pt-1.5">
              {quota.quotaSource === 'provider_and_internal' ? (
                quota.cappedByProvider ? (
                  <>
                    الحد الفعلي للمزوّد الخلفي لهذا الوضع هو{' '}
                    <strong className="text-amber-300 tabular-nums">{quota.providerLimitRequests}</strong> طلب/يوم
                    (أقل من الهدف 1000) · الطلبات الفاشلة لا تُحتسب.
                  </>
                ) : (
                  <>
                    حد المزوّد الفعلي لهذا الوضع:{' '}
                    <strong className="text-sky-300 tabular-nums">{quota.providerLimitRequests}</strong> طلب/يوم
                    (المتبقي بالمزوّد: {quota.providerRemainingRequests}) · السقف اليومي للمنصة: 1000.
                  </>
                )
              ) : (
                <>
                  الهدف اليومي 1000 طلب وفق حدود المزوّد الفعلي · الطلبات الفاشلة لا تُحتسب.
                </>
              )}
            </p>
          )}
        </div>
      </div>

      {/* Main Independent FREE AI Chat Workspace */}
      <div className="rounded-2xl glass-panel border border-sky-400/20 overflow-hidden shadow-[0_24px_70px_-30px_rgba(56,189,248,0.28)]">
        {/* Top Controls Toolbar */}
        <div className="px-3.5 sm:px-5 py-3 border-b border-white/10 bg-[#060914]/90 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? 'إخفاء سجل محادثات DABERHA AI' : 'عرض سجل محادثات DABERHA AI'}
              className="lg:hidden p-2 rounded-lg bg-white/[0.05] hover:bg-white/10 text-slate-200 border border-white/10 shrink-0"
            >
              {sidebarOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-xs font-semibold text-sky-200 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>محادثة جديدة</span>
            </button>

            {/* Redesigned Multi-Engine Intelligence Selector (Zero Old Dropdowns) */}
            <DaberhaIntelligenceSelector
              selectedMode={selectedMode}
              selectedEngine={selectedEngine}
              onSelectMode={setSelectedMode}
              onSelectEngine={setSelectedEngine}
              disabled={streaming}
              compact
              streaming={streaming}
              streamPhase={streamPhase}
              error={error}
              canRetry={Boolean(lastPrompt)}
              onStop={handleStop}
              onRetry={() => {
                if (lastPrompt) void sendMessage(lastPrompt, { isRegenerate: true });
              }}
              onStatusLoaded={(p) => {
                setEnginesReady(p.totalVerifiedFreeModels > 0 || Boolean(p.nvidiaStatus?.connected));
                if (p.nvidiaStatus) setNvidiaStatus(p.nvidiaStatus);
                const ultraCard = p.engines.find((e) => e.id === 'daberha-ultra');
                setNvidiaAdminDisabled(ultraCard?.statusLabelAr === 'متوقف من الإدارة');
              }}
            />
          </div>

          {/* Dialect / Language Switcher */}
          <div className="flex items-center gap-1 bg-[#090E1E] p-1 rounded-lg border border-white/10" role="group" aria-label="اختر لغة أو لهجة الرد">
            {DIALECT_OPTIONS.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setDialect(d.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                  dialect === d.id
                    ? 'bg-gradient-to-l from-sky-500/30 to-violet-500/30 text-white border border-sky-400/45'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        {/* Workspace Body: Sidebar + Chat Stream */}
        <div className="relative grid grid-cols-1 lg:grid-cols-12 min-h-[540px] max-h-[720px]">
          {/* Conversations Sidebar */}
          <aside
            aria-label="سجل محادثات FREE AI"
            className={`${
              sidebarOpen
                ? 'flex absolute inset-y-0 right-0 z-20 w-72 shadow-2xl'
                : 'hidden'
            } lg:static lg:flex lg:col-span-3 flex-col border-l border-white/10 bg-[#050814]/95 overflow-hidden`}
          >
            <div className="px-3.5 py-3 border-b border-white/[0.08] flex items-center justify-between text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <History className="w-3.5 h-3.5 text-sky-400" />
                <span>سجل FREE AI</span>
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums">{conversations.length}</span>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {conversations.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500 leading-6">
                  لا توجد محادثات محفوظة بعد. ابدأ أول محادثة مع FREE AI وستُحفظ هنا تلقائياً.
                </div>
              ) : (
                conversations.map((conv) => {
                  const isActive = activeConvId === conv.id;
                  return (
                    <div
                      key={String(conv.id)}
                      className={`group rounded-xl border transition-colors ${
                        isActive
                          ? 'bg-sky-500/15 border-sky-400/40 text-white'
                          : 'bg-transparent border-transparent hover:bg-white/[0.04] text-slate-300'
                      }`}
                    >
                      {confirmDeleteId === conv.id ? (
                        <div className="p-2 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-rose-200">حذف المحادثة؟</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteConversation(conv.id)}
                              className="px-2 py-0.5 rounded bg-rose-500/30 text-rose-100 hover:bg-rose-500/45"
                            >
                              نعم
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-0.5 rounded bg-white/10 text-slate-300"
                            >
                              لا
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 p-1.5">
                          <button
                            type="button"
                            onClick={() => void handleSelectConversation(conv)}
                            className="flex-1 min-w-0 text-right px-1.5 py-1 flex items-center gap-2"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-sky-400/80 shrink-0" />
                            <span className="text-xs truncate">{conv.title}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(conv.id)}
                            aria-label={`حذف محادثة ${conv.title}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 opacity-80 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* Main Chat Column */}
          <div className="lg:col-span-9 flex flex-col min-h-[540px] max-h-[720px] bg-[#070B17]/60">
            {(selectedEngine === 'daberha-ultra' || selectedMode === 'ultra') && (
              <div className="mx-3.5 sm:mx-6 mt-3 shrink-0">
                <DaberhaUltraCard
                  compact
                  status={nvidiaStatus}
                  selected={selectedEngine === 'daberha-ultra'}
                  disabled={streaming}
                  adminDisabled={nvidiaAdminDisabled}
                  streaming={streaming}
                  streamPhase={streamPhase}
                  error={selectedEngine === 'daberha-ultra' ? error : null}
                  canRetry={Boolean(lastPrompt)}
                  onSelect={() => {
                    setSelectedEngine('daberha-ultra');
                    setSelectedMode('ultra');
                  }}
                  onStop={handleStop}
                  onRetry={() => {
                    if (lastPrompt) void sendMessage(lastPrompt, { isRegenerate: true });
                  }}
                />
              </div>
            )}

            {!loadingStatus && status && !status.connected && status.error && selectedEngine !== 'daberha-ultra' && (
              <div
                role="alert"
                className="mx-3.5 sm:mx-6 mt-3.5 p-3 rounded-xl bg-amber-500/10 border border-amber-400/35 text-amber-100 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2.5 shrink-0"
              >
                <div className="flex items-start gap-2 flex-1 min-w-[200px]">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                  <p>{status.error}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLoadingStatus(true);
                    void fetchStatus();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-xs font-semibold text-amber-100 inline-flex items-center gap-1.5 shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>إعادة فحص الاتصال</span>
                </button>
              </div>
            )}

            {/* Scrollable Messages Area */}
            <div className="flex-1 overflow-y-auto px-3.5 sm:px-6 py-5 space-y-5">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-6 space-y-6">
                  <div className="space-y-2.5 max-w-lg">
                    <div className="mx-auto flex items-center justify-center">
                      <BrandLogo size={46} showWordmark={false} />
                    </div>
                    <h3 className="font-display text-xl font-bold text-white">
                      أهلاً بك في DABERHA AI · FREE AI
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-400 leading-6">
                      اسأل بالعربية، اللهجة العراقية، أو الإنجليزية — احصل على ردود فائقة السرعة عبر أوضاع DABERHA AI مع تنسيق Markdown وأكواد وجداول جاهزة للنسخ.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-2xl">
                    {STARTER_PROMPTS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          setDialect(item.dialect);
                          void sendMessage(item.prompt, { dialectOverride: item.dialect });
                        }}
                        disabled={!status?.connected || streaming}
                        className="text-right p-3.5 rounded-xl bg-white/[0.03] hover:bg-sky-500/10 border border-white/10 hover:border-sky-400/35 transition-all disabled:opacity-50"
                      >
                        <div className="text-xs font-semibold text-sky-300 mb-1">{item.label}</div>
                        <div className="text-xs text-slate-300 line-clamp-2 leading-5">{item.prompt}</div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg, idx) => {
                  const isUser = msg.role === 'user';
                  const isLastAssistant = !isUser && idx === messages.length - 1;
                  const isActivelyStreaming = streaming && isLastAssistant;
                  const msgRating = messageRatings[msg.id] ?? null;
                  return (
                    <div
                      key={msg.id}
                      className={`daberha-msg-enter flex ${isUser ? 'justify-start' : 'justify-end'}`}
                    >
                      <div
                        className={`max-w-[94%] sm:max-w-[85%] rounded-2xl px-3.5 sm:px-4 py-3 sm:py-3.5 ${
                          isUser
                            ? 'bg-gradient-to-l from-sky-500/20 to-violet-500/20 border border-sky-400/30 text-white'
                            : `bg-[#0B1124]/90 border border-white/10 text-slate-100 w-full ${
                                isActivelyStreaming ? 'daberha-stream-active' : ''
                              }`
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5 text-[11px]">
                          <span className={isUser ? 'font-semibold text-sky-200' : 'font-semibold text-emerald-300 inline-flex items-center gap-1.5 shrink-0'}>
                            {!isUser && (
                              <BrandLogo size={16} showWordmark={false} processing={isActivelyStreaming} />
                            )}
                            <span>{isUser ? 'أنت' : 'DABERHA AI'}</span>
                          </span>
                          {!isUser && msg.modelUsed && (
                            <span className="font-mono text-[10px] text-sky-300/85 bg-white/[0.04] border border-white/10 px-2 py-0.5 rounded-md truncate max-w-[165px] sm:max-w-[190px]" dir="ltr">
                              {getBrandedModeLabel(msg.modelUsed)}
                            </span>
                          )}
                        </div>

                        {isUser ? (
                          <p className="text-sm leading-7 whitespace-pre-wrap break-words">{msg.content}</p>
                        ) : msg.content ? (
                          <div>
                            <MarkdownRenderer content={msg.content} />
                            {isActivelyStreaming && (
                              <span className="daberha-stream-caret" aria-hidden="true" />
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-xs text-sky-300 py-1">
                            <BrandLogo size={18} showWordmark={false} processing />
                            <span>
                              {streamPhase === 'thinking'
                                ? 'جارٍ معالجة الطلب وتجهيز الإجابة...'
                                : 'DABERHA AI يكتب الإجابة الآن...'}
                            </span>
                          </div>
                        )}

                        {!isUser && msg.content && !isActivelyStreaming && (
                          <div className="mt-3 pt-2.5 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                              <button
                                type="button"
                                data-sound-custom="true"
                                data-smart-copy="answer"
                                onClick={() => void handleCopy(msg.id, msg.content)}
                                aria-label="نسخ الإجابة بالتنسيق"
                                title="نسخ الإجابة مع الحفاظ على التنسيق والجداول"
                                className={`daberha-action-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-lg border text-[11px] font-medium ${
                                  copiedId === msg.id
                                    ? 'daberha-copy-success-ring bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                                    : 'bg-white/[0.04] hover:bg-sky-500/15 border-white/10 hover:border-sky-400/35 text-slate-300 hover:text-sky-200'
                                }`}
                              >
                                {copiedId === msg.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400 daberha-icon-pop" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                <span>{copiedId === msg.id ? 'تم النسخ' : 'نسخ الإجابة'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleRegenerate(idx)}
                                disabled={streaming}
                                aria-label="إعادة توليد الإجابة"
                                className="daberha-action-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-lg bg-white/[0.04] hover:bg-violet-500/15 border border-white/10 hover:border-violet-400/35 text-[11px] text-slate-300 hover:text-violet-200 disabled:opacity-50"
                              >
                                <RefreshCw className="w-3.5 h-3.5 daberha-icon-retry" />
                                <span>إعادة توليد</span>
                              </button>

                              <button
                                type="button"
                                data-sound-custom="true"
                                onClick={() => void handleShare(msg)}
                                aria-label="مشاركة نص الإجابة"
                                title="مشاركة الإجابة كنص منسّق بأمان دون حفظ عام"
                                className={`daberha-action-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-lg border text-[11px] font-medium ${
                                  sharedId === msg.id
                                    ? 'daberha-copy-success-ring bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                                    : 'bg-white/[0.04] hover:bg-sky-500/15 border-white/10 hover:border-sky-400/35 text-slate-300 hover:text-sky-200'
                                }`}
                              >
                                {sharedId === msg.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400 daberha-icon-pop" />
                                ) : (
                                  <Share2 className="w-3.5 h-3.5" />
                                )}
                                <span>{sharedId === msg.id ? 'تم النسخ للمشاركة' : 'مشاركة'}</span>
                              </button>
                            </div>

                            <div className="flex items-center gap-1.5" role="group" aria-label="تقييم الإجابة">
                              <button
                                type="button"
                                onClick={() => toggleMessageRating(msg.id, 'up')}
                                aria-label="إجابة مفيدة"
                                aria-pressed={msgRating === 'up'}
                                title="إجابة مفيدة"
                                className={`daberha-action-btn p-1.5 rounded-lg border ${
                                  msgRating === 'up'
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45 shadow-[0_0_14px_-4px_rgba(16,185,129,0.5)]'
                                    : 'bg-white/[0.04] border-white/10 text-slate-400 hover:text-emerald-300 hover:border-emerald-400/35 hover:bg-emerald-500/10'
                                }`}
                              >
                                <ThumbsUp
                                  className={`w-3.5 h-3.5 ${
                                    msgRating === 'up' ? 'fill-current daberha-icon-pop' : ''
                                  }`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleMessageRating(msg.id, 'down')}
                                aria-label="إجابة تحتاج تحسيناً"
                                aria-pressed={msgRating === 'down'}
                                title="تحتاج تحسيناً"
                                className={`daberha-action-btn p-1.5 rounded-lg border ${
                                  msgRating === 'down'
                                    ? 'bg-rose-500/20 text-rose-300 border-rose-400/45 shadow-[0_0_14px_-4px_rgba(244,63,94,0.45)]'
                                    : 'bg-white/[0.04] border-white/10 text-slate-400 hover:text-rose-300 hover:border-rose-400/35 hover:bg-rose-500/10'
                                }`}
                              >
                                <ThumbsDown
                                  className={`w-3.5 h-3.5 ${
                                    msgRating === 'down' ? 'fill-current daberha-icon-pop' : ''
                                  }`}
                                />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {error && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs sm:text-sm flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-start gap-2.5 flex-1">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                    <p>{error}</p>
                  </div>
                  {lastPrompt && !streaming && (
                    <button
                      type="button"
                      onClick={() => void sendMessage(lastPrompt, { isRegenerate: true })}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-xs text-rose-100"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>إعادة المحاولة</span>
                    </button>
                  )}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              className="p-2.5 sm:p-4 border-t border-white/10 bg-[#050814]/95"
            >
              <div className="daberha-composer-glow flex items-end gap-1.5 sm:gap-2 rounded-xl bg-[#0A1022] border border-white/15 p-2">
                <label htmlFor="free-ai-input" className="sr-only">
                  اكتب رسالتك إلى FREE AI
                </label>
                <textarea
                  id="free-ai-input"
                  ref={textareaRef}
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                  placeholder={
                    dialect === 'english'
                      ? 'Ask FREE AI anything in English...'
                      : 'اكتب سؤالك هنا بالعربية أو اللهجة العراقية... (Enter للإرسال)'
                  }
                  disabled={streaming}
                  className="flex-1 min-w-0 bg-transparent px-2.5 py-1.5 text-sm text-white placeholder:text-slate-500 focus:outline-none resize-none max-h-36"
                />

                {streaming ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    aria-label="إيقاف التوليد"
                    className="daberha-composer-btn daberha-pressable px-3.5 py-2.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/45 text-rose-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>إيقاف</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={
                      !input.trim() ||
                      (!status?.connected && !enginesReady && !nvidiaStatus?.connected) ||
                      (selectedEngine !== 'daberha-ultra' && quota?.canSend === false)
                    }
                    aria-label="إرسال الرسالة إلى FREE AI"
                    className="daberha-composer-btn px-3.5 sm:px-4 py-2.5 rounded-lg neon-btn-primary text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-45"
                  >
                    <Send className="w-4 h-4" />
                    <span>إرسال</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      </div>
      {copyFeedback && (
        <div
          role="status"
          aria-live="polite"
          className="daberha-copy-toast fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-xl bg-[#070E1E]/95 border border-emerald-400/45 text-emerald-100 text-xs font-medium shadow-[0_12px_30px_-10px_rgba(16,185,129,0.45)] backdrop-blur-md inline-flex items-center gap-2 pointer-events-none"
        >
          <Check className="w-3.5 h-3.5 text-emerald-400 daberha-icon-pop shrink-0" />
          <span>{copyFeedback}</span>
        </div>
      )}
    </section>
  );
}
