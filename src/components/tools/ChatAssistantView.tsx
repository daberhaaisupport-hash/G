import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bookmark,
  Brain,
  Check,
  Copy,
  Download,
  FileText,
  Flag,
  Globe,
  History,
  Image as ImageIcon,
  Layers,
  Lightbulb,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Wand2,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBrandExperience } from '../../context/BrandExperienceContext';
import { useI18n } from '../../context/I18nContext';
import { getBrandedModeLabel } from '../../utils/brandIdentity';
import type { DaberhaEngineId, DaberhaModeId } from '../../utils/freeMultiEngineLogic';
import {
  filterAndSearchConversations,
  getImageFileExtension,
  SUPPORTED_IMAGE_ASPECT_RATIOS,
  type SupportedImageAspectRatio,
} from '../../utils/geminiHelpers';
import { validateUploadedFile, type ConversationListItem } from '../../utils/platformLogic';
import { isEventStreamResponse, parseJsonResponse } from '../../utils/safeJson';
import { copyFormattedAnswer, shareFormattedAnswer } from '../../utils/smartCopyLogic';
import { getRedesignCopy, interpolateCopy } from '../../i18n/redesignCopy';
import {
  clearActiveChatSession,
  consumeChatHandoff,
  loadActiveChatSession,
  saveActiveChatSession,
  subscribeChatHandoff,
} from '../../utils/chatHandoff';
import { getMessageAlignmentSpec, resolveChatViewMode } from '../../utils/chatUiLayoutLogic';
import {
  AUTH_REQUIRED_AI_MESSAGE_AR,
  SUBSCRIPTION_EXPIRED_MESSAGE_AR,
} from '../../utils/modelAccessPolicy';
import {
  consumePendingAuthDraft,
  requestAuthModalForAi,
  savePendingAuthDraft,
} from '../../utils/pendingAuthDraft';
import { BrandLogo } from '../BrandLogo';
import {
  DaberhaIntelligenceSelector,
  type IntelligenceSelectorPayload,
  type NvidiaUltraStatusPayload,
} from '../DaberhaIntelligenceSelector';
import { DaberhaUltraCard } from '../DaberhaUltraCard';
import { MarkdownRenderer } from '../MarkdownRenderer';
import { AiIssueReportModal } from '../AiIssueReportModal';
import type { AppRoute } from '../Navbar';

interface ChatMessage {
  id: string;
  dbId?: number | null;
  role: 'user' | 'assistant';
  content: string;
  attachmentName?: string | null;
  imageDataUrl?: string | null;
  imagePrompt?: string | null;
  rating?: 'up' | 'down' | null;
  modelUsed?: string | null;
  actualModelId?: string | null;
  memoriesUsedCount?: number;
  qualityPassed?: boolean | null;
  qualityScore?: number | null;
  detectedLanguageName?: string | null;
  resolvedLanguageName?: string | null;
  isMixedLanguage?: boolean;
}

interface GuestConversationRecord extends ConversationListItem {
  messages: ChatMessage[];
}

interface ChatAssistantViewProps {
  onNavigate?: (next: AppRoute) => void;
  isHomeMode?: boolean;
  homeTopBanner?: React.ReactNode;
  homeDashboardBelow?: React.ReactNode;
  onChatActiveChange?: (active: boolean) => void;
}

const HERO_SUGGESTION_ICONS: Record<string, typeof Sparkles> = {
  study: Lightbulb,
  summarize: Search,
  code: FileText,
  ideas: Sparkles,
  research: Zap,
};

type ReasoningMode = 'fast' | 'balanced' | 'deep';
type StreamPhase = 'idle' | 'thinking' | 'generating' | 'imaging';

const GUEST_STORAGE_KEY = 'dabberha_guest_chats_v3';

const DIALECTS = [
  { id: 'auto', label: '🌐 Auto-Detect' },
  { id: 'iraqi', label: 'اللهجة العراقية' },
  { id: 'msa', label: 'العربية الفصحى' },
  { id: 'gulf', label: 'اللهجة الخليجية' },
  { id: 'egyptian', label: 'اللهجة المصرية' },
  { id: 'levantine', label: 'اللهجة الشامية' },
  { id: 'english', label: 'English' },
];

const REASONING_MODES: Array<{ id: ReasoningMode; label: string; hint: string }> = [
  { id: 'fast', label: 'سريع', hint: 'رد فوري مختصر' },
  { id: 'balanced', label: 'متوازن', hint: 'أفضل توازن للسرعة والدقة' },
  { id: 'deep', label: 'عميق', hint: 'تحليل أعمق للبرمجة والمسائل المعقدة' },
];

const QUICK_PROMPTS: Array<{ text: string; mode: 'chat' | 'image'; tag: string }> = [
  {
    text: 'اشرحلي الذكاء الاصطناعي ببساطة باللهجة العراقية مع أمثلة يومية',
    mode: 'chat',
    tag: 'لهجة عراقية',
  },
  {
    text: 'قارن في جدول بين React وNext.js مع مثال كود عملي جاهز',
    mode: 'chat',
    tag: 'برمجة وجداول',
  },
  {
    text: 'مدينة بغداد المستقبلية ليلاً بإضاءة نيون سماوية وبنفسجية انعكاس على نهر دجلة بتصوير سينمائي واقعي',
    mode: 'image',
    tag: 'توليد صورة حقيقية',
  },
  {
    text: 'اكتب لي خطة دراسة منظمة لتعلّم البرمجة وبناء أول موقع خلال 30 يوماً',
    mode: 'chat',
    tag: 'تخطيط وتعلّم',
  },
];

function loadGuestConversations(): GuestConversationRecord[] {
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveGuestConversations(records: GuestConversationRecord[]): void {
  try {
    // Strip oversized data URLs if storage quota is tight so text history always persists cleanly
    const compact = records.slice(0, 20).map((conv) => ({
      ...conv,
      messages: conv.messages.map((m) => ({
        ...m,
        imageDataUrl: m.imageDataUrl && m.imageDataUrl.length < 350_000 ? m.imageDataUrl : null,
      })),
    }));
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore private browsing quota errors gracefully
  }
}

function triggerImageDownload(dataUrl: string, filenameBase: string) {
  const mimeMatch = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
  const ext = getImageFileExtension(mimeMatch?.[1] || 'image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${filenameBase}-${Date.now()}.${ext}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function ChatAssistantView({
  onNavigate,
  isHomeMode = false,
  homeTopBanner,
  homeDashboardBelow,
  onChatActiveChange,
}: ChatAssistantViewProps) {
  const {
    user,
    subscription,
    quota,
    isSubscriptionExpired,
    expiredNoticeAr,
    aiStatus,
    apiFetch,
    refreshProfile,
  } = useAuth();
  const { playSound } = useBrandExperience();
  const { t, locale, dir, activeEntry, aiLanguageMode, setSelectorOpen } = useI18n();
  const redesignCopy = getRedesignCopy(locale);

  // History Drawer & Conversation State
  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [reportModalTarget, setReportModalTarget] = useState<{
    providerKey?: string | null;
    modelId?: string | null;
  } | null>(null);
  const [guestRecords, setGuestRecords] = useState<GuestConversationRecord[]>(() =>
    typeof window !== 'undefined' ? loadGuestConversations() : []
  );
  const [historyFilter, setHistoryFilter] = useState<'all' | 'pinned'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const hasRestoredSessionRef = useRef(false);

  // Active Chat State
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [dialect, setDialect] = useState('auto');
  const [lastDetectedLang, setLastDetectedLang] = useState<string | null>(null);
  const [reasoningMode, setReasoningMode] = useState<ReasoningMode>('balanced');
  const [selectedMode, setSelectedMode] = useState<DaberhaModeId>('auto');
  const [selectedEngine, setSelectedEngine] = useState<DaberhaEngineId>('auto');
  const [nvidiaStatus, setNvidiaStatus] = useState<NvidiaUltraStatusPayload | null>(null);
  const [nvidiaAdminDisabled, setNvidiaAdminDisabled] = useState(false);
  const [refreshingUltra, setRefreshingUltra] = useState(false);
  const [temperature, setTemperature] = useState<number>(0.6);
  const [topP, setTopP] = useState<number>(0.95);
  const [maxTokens, setMaxTokens] = useState<number>(4096);
  const [composerMode, setComposerMode] = useState<'chat' | 'image'>('chat');
  const [imageAspectRatio, setImageAspectRatio] = useState<SupportedImageAspectRatio>('1:1');

  // Rename & Delete inline confirmation state (never window.confirm)
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Composer & Streaming State
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<{
    name: string;
    mimeType: string;
    base64: string;
    sizeBytes: number;
  } | null>(null);

  const [streaming, setStreaming] = useState(false);
  const [streamPhase, setStreamPhase] = useState<StreamPhase>('idle');
  const [activeModel, setActiveModel] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sharedId, setSharedId] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [pinningId, setPinningId] = useState<number | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [voiceActive, setVoiceActive] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const messagesViewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const sendMessageRef = useRef<typeof sendMessage | null>(null);
  const openConvRef = useRef<typeof openConversation | null>(null);
  const startNewChatRef = useRef<typeof startNewChat | null>(null);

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

  // Restore guest's preserved draft immediately after login/registration without leaving the screen
  useEffect(() => {
    if (!user) return;
    const draftSource = isHomeMode ? 'home-chat' : 'tool-chat';
    const pending = consumePendingAuthDraft(draftSource);
    if (!pending) return;
    if (pending.text) {
      setInput(pending.text);
    }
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
    if (pending.dialect) {
      setDialect(pending.dialect);
    }
    window.setTimeout(() => {
      const heroInput = document.getElementById('daberha-hero-chat-input');
      if (heroInput instanceof HTMLInputElement) {
        heroInput.focus();
      } else {
        textareaRef.current?.focus();
      }
    }, 60);
  }, [user, isHomeMode]);

  // Sync reasoning quick toggle with selected intelligence mode when user clicks reasoning buttons
  const handleReasoningModeChange = (next: ReasoningMode) => {
    setReasoningMode(next);
    if (next === 'fast') setSelectedMode('flash');
    else if (next === 'deep') setSelectedMode('ultra');
    else setSelectedMode('smart');
  };

  const handleSelectorStatusLoaded = useCallback((payload: IntelligenceSelectorPayload) => {
    if (payload.nvidiaStatus) {
      setNvidiaStatus(payload.nvidiaStatus);
    }
    const ultraCard = payload.engines.find((e) => e.id === 'daberha-ultra');
    setNvidiaAdminDisabled(ultraCard?.statusLabelAr === 'متوقف من الإدارة');
  }, []);

  const refreshNvidiaStatus = useCallback(async () => {
    setRefreshingUltra(true);
    try {
      const res = await apiFetch('/api/engines/nvidia/status?refresh=1');
      const parsed = await parseJsonResponse<NvidiaUltraStatusPayload>(res);
      if (parsed.ok && parsed.data) {
        setNvidiaStatus(parsed.data);
      }
    } catch {
      // non-fatal
    } finally {
      setRefreshingUltra(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
    };
  }, []);

  const toggleVoiceDictation = () => {
    if (voiceActive && speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      setVoiceActive(false);
      return;
    }

    type SpeechRecCtor = new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecCtor;
      webkitSpeechRecognition?: SpeechRecCtor;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setError(redesignCopy.chatUi.voiceUnavailable);
      return;
    }

    try {
      const rec = new Rec();
      rec.lang = locale.startsWith('ar') ? 'ar-SA' : locale;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => setVoiceActive(false);
      rec.onend = () => setVoiceActive(false);
      speechRecRef.current = rec;
      setVoiceActive(true);
      rec.start();
    } catch {
      setVoiceActive(false);
      setError(redesignCopy.chatUi.voiceUnavailable);
    }
  };

  const loadConversations = useCallback(async () => {
    if (!user) {
      const local = loadGuestConversations();
      setGuestRecords(local);
      setConversations(
        local.map(({ id, title, dialect: d, isPinned, updatedAt }) => ({
          id,
          title,
          dialect: d,
          isPinned,
          updatedAt,
        }))
      );
      return;
    }
    try {
      const res = await apiFetch('/api/ai/conversations');
      const parsed = await parseJsonResponse<{ conversations?: ConversationListItem[] }>(res);
      if (parsed.ok && parsed.data) {
        setConversations(parsed.data.conversations || []);
      }
    } catch {
      // ignore transient network errors
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  // Process pending handoffs from Sidebar, History, or Favorites — and restore active conversation on reload
  useEffect(() => {
    const applyHandoffOrRestore = (allowAutoRestore: boolean) => {
      const payload = consumeChatHandoff();
      if (payload) {
        hasRestoredSessionRef.current = true;
        if (payload.returnHome || payload.newChat) {
          clearActiveChatSession();
          startNewChatRef.current?.();
          return;
        }

        if (payload.conversationId !== undefined) {
          const numericId = Number(payload.conversationId);
          if (Number.isFinite(numericId)) {
            void openConvRef.current?.(numericId);
          }
          return;
        }

        if (payload.attachmentDataUrl && payload.attachmentName) {
          setAttachment({
            name: payload.attachmentName,
            mimeType: payload.attachmentMime || 'application/octet-stream',
            base64: payload.attachmentDataUrl,
            sizeBytes: payload.attachmentDataUrl.length,
          });
        }

        if (payload.prompt) {
          if (payload.autoSend && !payload.attachmentDataUrl) {
            setInput(payload.prompt);
            window.setTimeout(() => {
              void sendMessageRef.current?.(payload.prompt, false, 'chat');
            }, 60);
          } else {
            setInput(payload.prompt);
            textareaRef.current?.focus();
          }
        }
        return;
      }

      if (allowAutoRestore && !hasRestoredSessionRef.current) {
        hasRestoredSessionRef.current = true;
        const saved = loadActiveChatSession();
        if (saved && (!isHomeMode || saved.origin === 'home')) {
          void openConvRef.current?.(saved.conversationId);
        }
      }
    };

    const timer = window.setTimeout(() => applyHandoffOrRestore(true), 40);
    const unsub = subscribeChatHandoff(() => applyHandoffOrRestore(false));
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, [user, isHomeMode]);

  const isChatActive = messages.length > 0 || streaming || loadingHistory;
  const viewMode = resolveChatViewMode(isHomeMode);

  useEffect(() => {
    onChatActiveChange?.(isChatActive);
  }, [isChatActive, onChatActiveChange]);

  // Auto-resize composer textarea cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [input]);

  useEffect(() => {
    if (messages.length > 0 || streaming) {
      const viewport = messagesViewportRef.current;
      if (viewport) {
        viewport.scrollTo({ top: viewport.scrollHeight, behavior: 'smooth' });
      } else {
        endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [messages, streaming, streamPhase]);

  useEffect(() => {
    if (!streaming) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [streaming]);

  // Persist active guest chat automatically into localStorage
  const persistGuestConversation = useCallback(
    (convId: number, title: string, nextMessages: ChatMessage[], currentDialect: string) => {
      if (user) return;
      setGuestRecords((prev) => {
        const existing = prev.find((c) => c.id === convId);
        const nowIso = new Date().toISOString();
        const updatedRecord: GuestConversationRecord = existing
          ? { ...existing, messages: nextMessages, dialect: currentDialect, updatedAt: nowIso }
          : {
              id: convId,
              title: title.slice(0, 60) || 'محادثة جديدة',
              dialect: currentDialect,
              isPinned: false,
              updatedAt: nowIso,
              messages: nextMessages,
            };
        const nextList = [updatedRecord, ...prev.filter((c) => c.id !== convId)];
        saveGuestConversations(nextList);
        setConversations(
          nextList.map(({ id, title: t, dialect: d, isPinned, updatedAt }) => ({
            id,
            title: t,
            dialect: d,
            isPinned,
            updatedAt,
          }))
        );
        return nextList;
      });
    },
    [user]
  );

  const visibleConversations = useMemo(
    () => filterAndSearchConversations(conversations, historyFilter, searchQuery),
    [conversations, historyFilter, searchQuery]
  );

  const pinnedCount = useMemo(
    () => conversations.filter((c) => Boolean(c.isPinned)).length,
    [conversations]
  );

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  const openConversation = async (convId: number) => {
    setConfirmDeleteId(null);
    setRenamingId(null);
    setHistoryDrawerOpen(false);
    setError(null);

    if (!user) {
      const pool = guestRecords.length > 0 ? guestRecords : loadGuestConversations();
      const local = pool.find((c) => c.id === convId);
      if (local) {
        setActiveConvId(convId);
        setDialect(local.dialect || 'auto');
        setMessages(local.messages || []);
        saveActiveChatSession(convId, isHomeMode ? 'home' : 'chat');
      } else {
        clearActiveChatSession();
      }
      return;
    }

    setLoadingHistory(true);
    try {
      const res = await apiFetch(`/api/ai/conversations/${convId}/messages`);
      const parsed = await parseJsonResponse<{
        conversation?: { dialect?: string };
        messages?: Array<{
          id: number;
          role: 'user' | 'assistant';
          content: string;
          attachmentName?: string;
          imageDataUrl?: string | null;
          rating?: 'up' | 'down' | null;
          modelUsed?: string;
        }>;
      }>(res);
      if (parsed.ok && parsed.data) {
        const data = parsed.data;
        setActiveConvId(convId);
        setDialect(data.conversation?.dialect || 'auto');
        saveActiveChatSession(convId, isHomeMode ? 'home' : 'chat');
        setMessages(
          (data.messages || []).map(
            (m: {
              id: number;
              role: 'user' | 'assistant';
              content: string;
              attachmentName?: string;
              imageDataUrl?: string | null;
              rating?: 'up' | 'down' | null;
              modelUsed?: string;
            }) => ({
              id: String(m.id),
              dbId: m.id,
              role: m.role,
              content: m.content,
              attachmentName: m.attachmentName,
              imageDataUrl: m.imageDataUrl || null,
              rating: m.rating || null,
              modelUsed: m.modelUsed,
            })
          )
        );
      } else {
        clearActiveChatSession();
      }
    } catch {
      setError('تعذّر تحميل سجل المحادثة.');
    } finally {
      setLoadingHistory(false);
    }
  };

  const startNewChat = () => {
    abortRef.current?.abort();
    clearActiveChatSession();
    setStreaming(false);
    setStreamPhase('idle');
    setActiveConvId(null);
    setMessages([]);
    setAttachment(null);
    setError(null);
    setComposerMode('chat');
    setHistoryDrawerOpen(false);
  };

  const togglePinConversation = async (convId: number, currentPinned: boolean) => {
    if (pinningId === convId) return;
    const nextPinned = !currentPinned;

    if (!user) {
      setGuestRecords((prev) => {
        const next = prev.map((c) => (c.id === convId ? { ...c, isPinned: nextPinned } : c));
        saveGuestConversations(next);
        setConversations(
          next.map(({ id, title, dialect: d, isPinned, updatedAt }) => ({
            id,
            title,
            dialect: d,
            isPinned,
            updatedAt,
          }))
        );
        return next;
      });
      return;
    }

    setPinningId(convId);
    try {
      const res = await apiFetch(`/api/ai/conversations/${convId}/pin`, {
        method: 'PATCH',
        body: JSON.stringify({ isPinned: nextPinned }),
      });
      if (res.ok) {
        setConversations((prev) =>
          prev.map((c) => (c.id === convId ? { ...c, isPinned: nextPinned } : c))
        );
      } else {
        setError('تعذّر تحديث حالة حفظ المحادثة.');
      }
    } catch {
      setError('تعذّر تحديث حالة حفظ المحادثة.');
    } finally {
      setPinningId(null);
    }
  };

  const submitRenameConversation = async (convId: number) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }

    if (!user) {
      setGuestRecords((prev) => {
        const next = prev.map((c) =>
          c.id === convId ? { ...c, title: trimmed, updatedAt: new Date().toISOString() } : c
        );
        saveGuestConversations(next);
        setConversations(
          next.map(({ id, title, dialect: d, isPinned, updatedAt }) => ({
            id,
            title,
            dialect: d,
            isPinned,
            updatedAt,
          }))
        );
        return next;
      });
      setRenamingId(null);
      return;
    }

    try {
      const res = await apiFetch(`/api/ai/conversations/${convId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: trimmed }),
      });
      if (res.ok) {
        setConversations((prev) =>
          prev.map((c) => (c.id === convId ? { ...c, title: trimmed } : c))
        );
      } else {
        setError('تعذّر تغيير عنوان المحادثة.');
      }
    } catch {
      setError('تعذّر تغيير عنوان المحادثة.');
    } finally {
      setRenamingId(null);
    }
  };

  const deleteConversation = async (convId: number) => {
    setConfirmDeleteId(null);
    if (!user) {
      setGuestRecords((prev) => {
        const next = prev.filter((c) => c.id !== convId);
        saveGuestConversations(next);
        setConversations(
          next.map(({ id, title, dialect: d, isPinned, updatedAt }) => ({
            id,
            title,
            dialect: d,
            isPinned,
            updatedAt,
          }))
        );
        return next;
      });
      if (activeConvId === convId) startNewChat();
      return;
    }

    try {
      const res = await apiFetch(`/api/ai/conversations/${convId}`, { method: 'DELETE' });
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c.id !== convId));
        if (activeConvId === convId) {
          startNewChat();
        }
      }
    } catch {
      setError('تعذّر حذف المحادثة.');
    }
  };

  const rateMessage = async (msg: ChatMessage, nextRating: 'up' | 'down') => {
    const resolved: 'up' | 'down' | null = msg.rating === nextRating ? null : nextRating;
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, rating: resolved } : m))
    );

    if (user && msg.dbId) {
      try {
        await apiFetch(`/api/ai/messages/${msg.dbId}/rating`, {
          method: 'PATCH',
          body: JSON.stringify({ rating: resolved }),
        });
      } catch {
        // non-blocking
      }
    } else if (!user && activeConvId) {
      setGuestRecords((prev) => {
        const next = prev.map((c) =>
          c.id === activeConvId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === msg.id ? { ...m, rating: resolved } : m
                ),
              }
            : c
        );
        saveGuestConversations(next);
        return next;
      });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validation = validateUploadedFile(file.type, file.size);
    if (!validation.valid) {
      setError(validation.errorAr || 'نوع الملف غير مدعوم.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachment({
        name: file.name,
        mimeType: file.type,
        base64: String(reader.result || ''),
        sizeBytes: file.size,
      });
      setError(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const generateImageInChat = async (
    promptText: string,
    refImg?: { name: string; mimeType: string; base64: string; sizeBytes: number }
  ) => {
    const cleanPrompt = promptText.trim();
    if (!cleanPrompt && !refImg) return;

    if (!user) {
      savePendingAuthDraft({
        source: isHomeMode ? 'home-chat' : 'tool-chat',
        text: cleanPrompt || input,
        routePath: typeof window !== 'undefined' ? window.location.pathname : '/',
        mode: selectedMode,
        engine: selectedEngine,
        dialect,
      });
      requestAuthModalForAi({ mode: 'login' });
      return;
    }

    setError(null);
    setLastPrompt(cleanPrompt);

    const guestConvId = activeConvId || Date.now();
    if (!user && !activeConvId) {
      setActiveConvId(guestConvId);
    }

    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;
    const userBubble: ChatMessage = {
      id: userMsgId,
      role: 'user',
      content: cleanPrompt || 'تعديل الصورة المرفقة',
      attachmentName: refImg?.name || null,
      imageDataUrl: refImg?.mimeType.startsWith('image/') ? refImg.base64 : null,
    };

    const nextInitial: ChatMessage[] = [
      ...messages,
      userBubble,
      { id: assistantMsgId, role: 'assistant', content: '', imagePrompt: cleanPrompt },
    ];
    setMessages(nextInitial);
    setInput('');
    setAttachment(null);
    if (!user) {
      persistGuestConversation(guestConvId, `صورة: ${cleanPrompt}`, nextInitial, dialect);
      saveActiveChatSession(guestConvId, isHomeMode ? 'home' : 'chat');
    }

    const controller = new AbortController();
    abortRef.current = controller;
    let imageTimedOut = false;
    const imageTimer = window.setTimeout(() => {
      imageTimedOut = true;
      controller.abort();
    }, 65_000);
    setStreaming(true);
    setStreamPhase('imaging');

    try {
      const res = await apiFetch('/api/ai/image-generate', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          prompt: cleanPrompt,
          mode: refImg ? 'edit' : 'generate',
          aspectRatio: imageAspectRatio,
          quality: '1K',
          conversationId: user ? activeConvId : null,
          fromChat: true,
          referenceImage: refImg,
        }),
      });

      const parsed = await parseJsonResponse<{
        imageDataUrl?: string;
        conversationId?: number;
        assistantMessageId?: number | null;
        caption?: string;
        model?: string;
        error?: string;
      }>(res, 'تعذّر توليد الصورة من محرك الصور.');
      if (!parsed.ok || !parsed.data?.imageDataUrl) {
        throw new Error(parsed.errorAr || 'تعذّر توليد الصورة من محرك الصور.');
      }
      const data = parsed.data;

      if (data.conversationId) {
        setActiveConvId(data.conversationId);
        saveActiveChatSession(data.conversationId, isHomeMode ? 'home' : 'chat');
      }

      const caption =
        data.caption ||
        `تم توليد الصورة بنجاح عبر **${data.model}** بأبعاد **${imageAspectRatio}**.`;

      const finalMessages = nextInitial.map((m) =>
        m.id === assistantMsgId
          ? {
              ...m,
              dbId: data.assistantMessageId ?? null,
              content: caption,
              imageDataUrl: data.imageDataUrl,
              imagePrompt: cleanPrompt,
              modelUsed: data.model,
            }
          : m
      );

      setMessages(finalMessages);
      if (!user) {
        persistGuestConversation(guestConvId, `صورة: ${cleanPrompt}`, finalMessages, dialect);
      } else {
        void loadConversations();
      }
      void refreshProfile();
    } catch (err: unknown) {
      if (imageTimedOut) {
        setError('استغرق توليد الصورة وقتاً أطول من 65 ثانية وتم إيقافه تلقائياً. يمكنك إعادة المحاولة.');
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
      } else if ((err as { name?: string })?.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, content: 'تم إيقاف توليد الصورة بناءً على طلبك.' } : m
          )
        );
      } else {
        const msg = err instanceof Error ? err.message : 'تعذّر توليد الصورة حالياً.';
        setError(msg);
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
      }
    } finally {
      window.clearTimeout(imageTimer);
      setStreaming(false);
      setStreamPhase('idle');
      abortRef.current = null;
    }
  };

  const sendMessage = async (
    overrideText?: string,
    isRegenerate = false,
    forceMode?: 'chat' | 'image'
  ) => {
    const text = (overrideText ?? input).trim();
    const activeAttachment = isRegenerate ? undefined : attachment || undefined;
    const modeToUse = forceMode || composerMode;

    if ((!text && !activeAttachment) || streaming) return;

    // Mandatory Authentication Gate: block guests BEFORE any network call, preserve typed message & open AuthModal
    if (!user) {
      if (overrideText && !input.trim()) {
        setInput(overrideText);
      }
      savePendingAuthDraft({
        source: isHomeMode ? 'home-chat' : 'tool-chat',
        text: text || input,
        routePath: typeof window !== 'undefined' ? window.location.pathname : '/',
        mode: selectedMode,
        engine: selectedEngine,
        dialect,
      });
      requestAuthModalForAi({ mode: 'login' });
      return;
    }

    if (modeToUse === 'image') {
      const refImg =
        activeAttachment && activeAttachment.mimeType.startsWith('image/')
          ? activeAttachment
          : undefined;
      await generateImageInChat(text, refImg);
      return;
    }

    setError(null);
    setLastPrompt(text);

    const guestConvId = activeConvId || Date.now();
    if (!user && !activeConvId) {
      setActiveConvId(guestConvId);
    }

    const historySnapshot = isRegenerate
      ? messages.slice(0, -1).map((m) => ({ role: m.role, content: m.content }))
      : messages.map((m) => ({ role: m.role, content: m.content }));

    const userMsgId = `u-${Date.now()}`;
    const assistantMsgId = `a-${Date.now() + 1}`;

    let seededMessages: ChatMessage[];
    if (isRegenerate) {
      const base =
        messages[messages.length - 1]?.role === 'assistant' ? messages.slice(0, -1) : messages;
      seededMessages = [...base, { id: assistantMsgId, role: 'assistant', content: '' }];
      setMessages(seededMessages);
    } else {
      seededMessages = [
        ...messages,
        {
          id: userMsgId,
          role: 'user',
          content: text || `تحليل الملف المرفق: ${activeAttachment?.name}`,
          attachmentName: activeAttachment?.name,
          imageDataUrl: activeAttachment?.mimeType.startsWith('image/')
            ? activeAttachment.base64
            : null,
        },
        { id: assistantMsgId, role: 'assistant', content: '' },
      ];
      setMessages(seededMessages);
      setInput('');
      setAttachment(null);
    }

    if (!user) {
      persistGuestConversation(
        guestConvId,
        text || activeAttachment?.name || 'محادثة جديدة',
        seededMessages,
        dialect
      );
      saveActiveChatSession(guestConvId, isHomeMode ? 'home' : 'chat');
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
    const isUltraRequest = selectedEngine === 'daberha-ultra' || selectedMode === 'ultra';
    resetStallTimer(activeAttachment ? 45_000 : isUltraRequest ? 55_000 : 28_000);

    setStreaming(true);
    setStreamPhase('thinking');

    let accumulatedText = '';
    let finalModelUsed =
      selectedEngine === 'daberha-ultra'
        ? 'DABERHA ULTRA'
        : `DABERHA AI ${selectedMode.toUpperCase()}`;
    let finalAssistantDbId: number | null = null;

    const cleanAttachment = activeAttachment
      ? {
          name: activeAttachment.name,
          mimeType: activeAttachment.mimeType,
          base64: activeAttachment.base64.includes(',')
            ? activeAttachment.base64.split(',')[1]
            : activeAttachment.base64,
        }
      : undefined;

    try {
      const res = await apiFetch('/api/engines/chat', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: user ? activeConvId : null,
          message: text || `حلّل الملف المرفق (${activeAttachment?.name}) وقدّم خلاصة دقيقة`,
          dialect,
          responseLanguageMode: dialect !== 'auto' ? 'manual' : aiLanguageMode,
          targetLanguage:
            dialect !== 'auto'
              ? dialect
              : aiLanguageMode === 'manual'
                ? activeEntry.code
                : null,
          uiLanguage: activeEntry.code,
          customLanguageMeta: {
            code: activeEntry.code,
            iso6393: activeEntry.iso6393,
            nameEn: activeEntry.nameEn,
            nativeName: activeEntry.nativeName,
            dir: activeEntry.dir,
            script: activeEntry.script,
            category: activeEntry.category,
            supportTier: activeEntry.supportTier,
          },
          mode: selectedMode,
          engine: selectedEngine,
          toolType: 'chat',
          ...(isUltraRequest ? { temperature, topP, maxTokens } : {}),
          history: historySnapshot.slice(-18),
          attachment: cleanAttachment,
        }),
      });

      if (!res.ok) {
        const errParsed = await parseJsonResponse<{ error?: string; code?: string }>(
          res,
          t('common.errorGeneric')
        );
        if (res.status === 401 || errParsed.data?.code === 'AUTH_REQUIRED') {
          if (text) {
            setInput(text);
            savePendingAuthDraft({
              source: isHomeMode ? 'home-chat' : 'tool-chat',
              text,
              routePath: typeof window !== 'undefined' ? window.location.pathname : '/',
              mode: selectedMode,
              engine: selectedEngine,
              dialect,
            });
          }
          setMessages((prev) => prev.filter((m) => m.id !== userMsgId && m.id !== assistantMsgId));
          requestAuthModalForAi({
            mode: 'login',
            noticeAr: errParsed.errorAr || AUTH_REQUIRED_AI_MESSAGE_AR,
          });
          return;
        }
        throw new Error(errParsed.errorAr || t('common.errorGeneric'));
      }

      if (!isEventStreamResponse(res)) {
        const fallbackParsed = await parseJsonResponse<{ error?: string }>(
          res,
          t('common.errorGeneric')
        );
        throw new Error(fallbackParsed.errorAr || t('common.errorGeneric'));
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error(t('common.errorGeneric'));

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        resetStallTimer(isUltraRequest ? 45_000 : 28_000);
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          let payload: {
            type?: string;
            phase?: 'thinking' | 'generating';
            conversationId?: number;
            modeLabel?: string;
            engineLabel?: string;
            modelId?: string;
            memoriesUsedCount?: number;
            qualityReport?: { passed?: boolean; score?: number } | null;
            detectedLanguageName?: string;
            resolvedLanguageName?: string;
            isMixedLanguage?: boolean;
            text?: string;
            assistantMessageId?: number | null;
            error?: string;
          };
          try {
            payload = JSON.parse(line.slice(6));
          } catch {
            continue;
          }
          if (payload.type === 'meta') {
            if (payload.conversationId) {
              setActiveConvId(payload.conversationId);
              saveActiveChatSession(payload.conversationId, isHomeMode ? 'home' : 'chat');
            }
            if (payload.modeLabel || payload.engineLabel) {
              finalModelUsed = [payload.modeLabel, payload.engineLabel].filter(Boolean).join(' · ');
              setActiveModel(finalModelUsed);
            }
            if (payload.resolvedLanguageName || payload.detectedLanguageName) {
              setLastDetectedLang(payload.resolvedLanguageName || payload.detectedLanguageName || null);
            }
            if (
              payload.modelId ||
              typeof payload.memoriesUsedCount === 'number' ||
              payload.resolvedLanguageName ||
              payload.detectedLanguageName
            ) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        actualModelId: payload.modelId || m.actualModelId,
                        detectedLanguageName: payload.detectedLanguageName || m.detectedLanguageName,
                        resolvedLanguageName: payload.resolvedLanguageName || m.resolvedLanguageName,
                        isMixedLanguage:
                          typeof payload.isMixedLanguage === 'boolean'
                            ? payload.isMixedLanguage
                            : m.isMixedLanguage,
                        memoriesUsedCount:
                          typeof payload.memoriesUsedCount === 'number'
                            ? payload.memoriesUsedCount
                            : m.memoriesUsedCount,
                      }
                    : m
                )
              );
            }
          } else if (payload.type === 'status' && payload.phase) {
            setStreamPhase(payload.phase === 'thinking' ? 'thinking' : 'generating');
          } else if (payload.type === 'chunk' && payload.text) {
            setStreamPhase('generating');
            accumulatedText += payload.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content + payload.text } : m
              )
            );
          } else if (payload.type === 'done') {
            if (payload.conversationId) {
              setActiveConvId(payload.conversationId);
              saveActiveChatSession(payload.conversationId, isHomeMode ? 'home' : 'chat');
            }
            if (payload.modeLabel || payload.engineLabel) {
              finalModelUsed = [payload.modeLabel, payload.engineLabel].filter(Boolean).join(' · ');
              setActiveModel(finalModelUsed);
            }
            if (payload.resolvedLanguageName || payload.detectedLanguageName) {
              setLastDetectedLang(payload.resolvedLanguageName || payload.detectedLanguageName || null);
            }
            if (payload.assistantMessageId) {
              finalAssistantDbId = payload.assistantMessageId;
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      modelUsed: finalModelUsed,
                      actualModelId: payload.modelId || m.actualModelId,
                      detectedLanguageName: payload.detectedLanguageName || m.detectedLanguageName,
                      resolvedLanguageName: payload.resolvedLanguageName || m.resolvedLanguageName,
                      isMixedLanguage:
                        typeof payload.isMixedLanguage === 'boolean'
                          ? payload.isMixedLanguage
                          : m.isMixedLanguage,
                      memoriesUsedCount:
                        typeof payload.memoriesUsedCount === 'number'
                          ? payload.memoriesUsedCount
                          : m.memoriesUsedCount,
                      qualityPassed:
                        payload.qualityReport && typeof payload.qualityReport.passed === 'boolean'
                          ? payload.qualityReport.passed
                          : m.qualityPassed,
                      qualityScore:
                        payload.qualityReport && typeof payload.qualityReport.score === 'number'
                          ? payload.qualityReport.score
                          : m.qualityScore,
                      dbId: finalAssistantDbId,
                    }
                  : m
              )
            );
          } else if (payload.type === 'error') {
            throw new Error(payload.error || t('common.errorGeneric'));
          }
        }
      }

      if (!user) {
        const finalGuestMsgs = seededMessages.map((m) =>
          m.id === assistantMsgId
            ? { ...m, content: accumulatedText, modelUsed: finalModelUsed }
            : m
        );
        persistGuestConversation(
          guestConvId,
          text || activeAttachment?.name || 'محادثة جديدة',
          finalGuestMsgs,
          dialect
        );
        saveActiveChatSession(guestConvId, isHomeMode ? 'home' : 'chat');
      } else {
        void loadConversations();
      }
      void refreshProfile();
    } catch (err: unknown) {
      if (streamTimedOut) {
        setError('انقطع تدفق الإجابة أو استغرق وقتاً طويلاً وتم إيقافه تلقائياً. اضغط إعادة المحاولة.');
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId || m.content.length > 0));
      } else if ((err as { name?: string })?.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId && !m.content
              ? { ...m, content: 'تم إيقاف التوليد بناءً على طلبك.' }
              : m
          )
        );
      } else {
        const msg = err instanceof Error ? err.message : 'حدث خطأ غير متوقع.';
        setError(msg);
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId || m.content.length > 0));
      }
    } finally {
      if (stallTimer !== null) window.clearTimeout(stallTimer);
      setStreaming(false);
      setStreamPhase('idle');
      abortRef.current = null;
    }
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
  };

  const regenerateLast = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    const promptToRetry = lastUser?.content || lastPrompt;
    if (promptToRetry) {
      void sendMessage(promptToRetry, true, 'chat');
    }
  };

  const editGeneratedImageInChat = (imageDataUrl: string, originalPrompt?: string | null) => {
    const mimeMatch = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    const mimeType = mimeMatch?.[1] || 'image/png';
    setAttachment({
      name: `edited-image.${getImageFileExtension(mimeType)}`,
      mimeType,
      base64: imageDataUrl,
      sizeBytes: Math.floor((imageDataUrl.length * 3) / 4),
    });
    setComposerMode('image');
    setInput(originalPrompt ? `عدّل هذه الصورة: ` : '');
    textareaRef.current?.focus();
  };

  const copyMessage = async (id: string, content: string) => {
    const res = await copyFormattedAnswer(content);
    if (res.ok) {
      setCopiedId(id);
      playSound('success');
      showCopyFeedback('تم نسخ الإجابة بالتنسيق');
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } else {
      playSound('alert');
    }
  };

  const shareMessage = async (msg: ChatMessage) => {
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

  sendMessageRef.current = sendMessage;
  openConvRef.current = openConversation;
  startNewChatRef.current = startNewChat;

  const isConnected =
    selectedEngine === 'daberha-ultra'
      ? Boolean(nvidiaStatus?.connected && !nvidiaAdminDisabled)
      : aiStatus
        ? aiStatus.geminiReady || Boolean(nvidiaStatus?.connected)
        : true;
  const displayedModel =
    activeModel ||
    (selectedEngine === 'daberha-ultra'
      ? 'DABERHA ULTRA'
      : `DABERHA AI ${selectedMode.charAt(0).toUpperCase() + selectedMode.slice(1)}`);

  const sidebarContent = (
    <div className="flex flex-col h-full gap-3">
      {/* Brand + New Chat Button */}
      <div className="flex items-center justify-between gap-2 pb-1">
        <div className="flex items-center gap-2.5">
          <BrandLogo size={32} showWordmark={false} processing={streaming} />
          <div>
            <div className="font-display text-sm font-bold text-white leading-tight">DABERHA AI</div>
            <div className="text-[10px] text-sky-300/80">{t('tool.chat.name')}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setHistoryDrawerOpen(false)}
          aria-label={t('common.close')}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <button
        type="button"
        onClick={startNewChat}
        className="w-full py-2.5 px-4 rounded-xl neon-btn-primary font-semibold text-sm flex items-center justify-center gap-2 shrink-0"
      >
        <Plus className="w-4 h-4" />
        <span>{t('chat.newConversation')}</span>
      </button>

      {/* Search inside conversations */}
      <div className="relative shrink-0">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t('chat.searchHistory')}
          aria-label={t('chat.searchHistory')}
          className="w-full ps-9 pe-3 py-2 rounded-xl bg-[#050812]/90 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/60"
        />
      </div>

      {/* All vs Saved Important Tabs */}
      <div
        className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#060914]/80 border border-white/10 shrink-0"
        role="tablist"
        aria-label={t('chat.allChats')}
      >
        <button
          type="button"
          role="tab"
          aria-selected={historyFilter === 'all'}
          onClick={() => setHistoryFilter('all')}
          className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-all ${
            historyFilter === 'all'
              ? 'bg-sky-400/20 text-sky-200 border border-sky-400/35'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          {t('chat.allChats')} ({conversations.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={historyFilter === 'pinned'}
          onClick={() => setHistoryFilter('pinned')}
          className={`py-1.5 px-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 transition-all ${
            historyFilter === 'pinned'
              ? 'bg-violet-500/25 text-violet-200 border border-violet-400/40'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Bookmark className="w-3 h-3" />
          <span>{t('chat.pinnedChats')} ({pinnedCount})</span>
        </button>
      </div>

      {/* Conversation List */}
      <div className="pt-2 border-t border-white/[0.08] flex-1 flex flex-col min-h-0">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400 mb-2 shrink-0">
          <span>{historyFilter === 'pinned' ? 'المحادثات المثبّتة' : 'سجل المحادثات'}</span>
          {!user && <span className="text-sky-400/80">حفظ محلي تلقائي</span>}
        </div>

        {visibleConversations.length === 0 ? (
          <p className="text-xs text-slate-400 leading-6 px-1">
            {searchQuery.trim()
              ? `لا توجد محادثات تطابق «${searchQuery}».`
              : historyFilter === 'pinned'
                ? 'لم تثبّت أي محادثة بعد. اضغط على أيقونة الحفظ بجانب أي محادثة.'
                : 'ابدأ أول محادثة وسنحفظها هنا تلقائياً للرجوع إليها لاحقاً.'}
          </p>
        ) : (
          <ul className="space-y-1.5 flex-1 overflow-y-auto pl-0.5">
            {visibleConversations.map((conv) => {
              const isPinned = Boolean(conv.isPinned);
              const isRenaming = renamingId === conv.id;
              const isConfirmingDelete = confirmDeleteId === conv.id;

              return (
                <li
                  key={conv.id}
                  className={`rounded-xl px-2.5 py-2 text-xs transition-all border ${
                    activeConvId === conv.id
                      ? 'bg-gradient-to-l from-sky-500/20 to-violet-500/15 text-white border-sky-400/40'
                      : 'text-slate-300 border-transparent hover:bg-white/[0.05] hover:border-white/10'
                  }`}
                >
                  {isRenaming ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submitRenameConversation(conv.id);
                      }}
                      className="flex items-center gap-1"
                    >
                      <input
                        type="text"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        autoFocus
                        maxLength={120}
                        className="flex-1 min-w-0 px-2 py-1 rounded-md bg-[#050812] border border-sky-400/50 text-xs text-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        aria-label="حفظ العنوان الجديد"
                        className="p-1 rounded bg-sky-500/25 text-sky-200 hover:bg-sky-500/40"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        aria-label="إلغاء التعديل"
                        className="p-1 rounded text-slate-400 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  ) : isConfirmingDelete ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-rose-200 font-medium truncate">تأكيد الحذف؟</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void deleteConversation(conv.id)}
                          className="px-2 py-0.5 rounded bg-rose-500/30 border border-rose-400/50 text-rose-100 hover:bg-rose-500/45 font-semibold"
                        >
                          حذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-0.5 rounded bg-white/10 text-slate-300 hover:text-white"
                        >
                          إلغاء
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openConversation(conv.id)}
                        className="flex-1 text-right truncate flex items-center gap-1.5 min-w-0"
                      >
                        {isPinned && (
                          <Bookmark className="w-3 h-3 text-violet-300 fill-violet-400/70 shrink-0" />
                        )}
                        <span className="truncate">{conv.title}</span>
                      </button>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(conv.id);
                            setRenameDraft(conv.title);
                            setConfirmDeleteId(null);
                          }}
                          aria-label={`تعديل عنوان ${conv.title}`}
                          title="تعديل العنوان"
                          className="p-1 rounded-md text-slate-500 hover:text-sky-300 transition-colors"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={pinningId === conv.id}
                          onClick={() => void togglePinConversation(conv.id, isPinned)}
                          aria-label={isPinned ? `إلغاء تثبيت ${conv.title}` : `تثبيت ${conv.title}`}
                          title={isPinned ? 'إزالة من المحفوظة' : 'حفظ كمهمة'}
                          className={`p-1 rounded-md transition-colors ${
                            isPinned
                              ? 'text-violet-300 bg-violet-500/15'
                              : 'text-slate-500 hover:text-violet-300'
                          }`}
                        >
                          <Bookmark className={`w-3 h-3 ${isPinned ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(conv.id);
                            setRenamingId(null);
                          }}
                          aria-label={`حذف المحادثة ${conv.title}`}
                          title="حذف المحادثة"
                          className="p-1 rounded-md text-slate-500 hover:text-rose-400 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Quick Studio & Settings Shortcuts */}
      <div className="pt-2.5 border-t border-white/[0.08] space-y-1.5 shrink-0">
        {onNavigate && (
          <>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'tool', slug: 'images' })}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-violet-500/10 hover:bg-violet-500/20 border border-violet-400/25 text-xs text-violet-100 transition-colors"
            >
              <span className="flex items-center gap-2 font-medium">
                <ImageIcon className="w-3.5 h-3.5 text-violet-300" />
                <span>{t('tool.images.name')}</span>
              </span>
              <span className="text-[10px] text-violet-300">AI</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'home' })}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-slate-300 hover:text-white hover:bg-white/[0.05] transition-colors"
            >
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              <span>{t('home.allToolsTitle')}</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setShowSettingsDrawer((v) => !v)}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-slate-300 hover:text-white hover:bg-white/[0.05] transition-colors"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
          <span>{t('chat.settings')}</span>
        </button>
      </div>
    </div>
  );

  const heroGreeting = user
    ? interpolateCopy(redesignCopy.home.welcomeUser, { name: user.displayName })
    : redesignCopy.home.welcomeGuest;

  const renderMessageBubbles = () =>
    messages.map((msg, idx) => {
      const isLastAssistant = msg.role === 'assistant' && idx === messages.length - 1;
      const isActivelyStreaming = streaming && isLastAssistant;
      const align = getMessageAlignmentSpec(msg.role);
      return (
        <div
          key={msg.id}
          data-testid={msg.role === 'user' ? 'chat-msg-user' : 'chat-msg-assistant'}
          data-role={msg.role}
          dir={align.rowDir}
          className={`daberha-msg-enter flex w-full ${align.rowJustifyClass}`}
        >
          <div
            dir={dir}
            className={`rounded-2xl px-3.5 sm:px-5 py-3.5 sm:py-4 transition-colors text-start ${
              msg.role === 'user'
                ? 'bg-sky-500/15 border border-sky-400/35 text-white w-fit max-w-[85%] sm:max-w-[72%] shadow-[0_8px_24px_-14px_rgba(56,189,248,0.4)]'
                : `bg-[#070B16]/85 border border-white/10 text-slate-100 w-fit min-w-[220px] max-w-[92%] sm:max-w-[82%] shadow-[0_10px_30px_-18px_rgba(0,0,0,0.7)] ${
                    isActivelyStreaming ? 'daberha-stream-active' : ''
                  }`
            }`}
          >
            <div className="flex items-center justify-between gap-2 sm:gap-4 mb-2 text-xs text-slate-400">
              <span className="font-semibold flex items-center gap-1.5 text-slate-200 shrink-0">
                {msg.role === 'assistant' && (
                  <BrandLogo size={18} showWordmark={false} processing={isActivelyStreaming} />
                )}
                <span>{msg.role === 'user' ? 'أنت' : 'DABERHA AI'}</span>
              </span>
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                {msg.attachmentName && (
                  <span className="text-sky-300 font-mono text-[11px] px-2 py-0.5 rounded bg-sky-400/10 border border-sky-400/20 truncate max-w-[140px] sm:max-w-none">
                    مرفق: {msg.attachmentName}
                  </span>
                )}
                {msg.role === 'assistant' &&
                  typeof msg.memoriesUsedCount === 'number' &&
                  msg.memoriesUsedCount > 0 && (
                    <span
                      title={`تم استخدام ${msg.memoriesUsedCount} عنصر من ذاكرتك الشخصية المعزولة`}
                      className="inline-flex items-center gap-1 text-[10px] text-violet-300 bg-violet-500/10 border border-violet-400/25 px-2 py-0.5 rounded-md shrink-0 tabular-nums"
                    >
                      <Brain className="w-3 h-3" />
                      <span>ذاكرة: {msg.memoriesUsedCount}</span>
                    </span>
                  )}
                {msg.role === 'assistant' && typeof msg.qualityPassed === 'boolean' && (
                  <span
                    title={
                      msg.qualityPassed
                        ? `اجتازت مراجعة الجودة (${msg.qualityScore ?? 100}%)`
                        : `ملاحظة مراجعة الجودة (${msg.qualityScore ?? 0}%)`
                    }
                    className={`text-[10px] px-2 py-0.5 rounded-md border shrink-0 tabular-nums ${
                      msg.qualityPassed
                        ? 'text-emerald-300 bg-emerald-500/10 border-emerald-400/25'
                        : 'text-amber-300 bg-amber-500/10 border-amber-400/25'
                    }`}
                  >
                    {msg.qualityPassed ? `جودة ${msg.qualityScore ?? 100}%` : 'مراجعة جودة'}
                  </span>
                )}
                {msg.role === 'assistant' && msg.modelUsed && (
                  <span
                    title={msg.actualModelId ? `Model: ${msg.actualModelId}` : undefined}
                    className="font-mono text-[10px] text-sky-300/85 bg-white/[0.04] border border-white/10 px-2 py-0.5 rounded-md truncate max-w-[155px] sm:max-w-none"
                    dir="ltr"
                  >
                    {getBrandedModeLabel(msg.modelUsed)}
                  </span>
                )}
              </div>
            </div>

            {/* User Uploaded Image Thumbnail */}
            {msg.role === 'user' && msg.imageDataUrl && (
              <div className="mb-2.5">
                <img
                  src={msg.imageDataUrl}
                  alt={msg.attachmentName || 'صورة مرفقة'}
                  className="max-h-52 rounded-xl border border-sky-400/25 object-contain bg-[#04060D]"
                />
              </div>
            )}

            {/* Message Text Content */}
            {msg.role === 'user' ? (
              <p className="text-sm sm:text-[15px] leading-7 whitespace-pre-wrap">{msg.content}</p>
            ) : msg.content || msg.imageDataUrl ? (
              <div className="space-y-3.5">
                {msg.imageDataUrl && (
                  <div className="rounded-xl overflow-hidden border border-violet-400/30 bg-[#050812] p-2 space-y-2.5">
                    <div className="relative group">
                      <img
                        src={msg.imageDataUrl}
                        alt={msg.imagePrompt || 'صورة مولّدة بواسطة دبّرها AI'}
                        className="w-full max-h-[460px] object-contain rounded-lg bg-[#04060C] cursor-zoom-in"
                        onClick={() => setLightboxImage(msg.imageDataUrl || null)}
                      />
                      <button
                        type="button"
                        onClick={() => setLightboxImage(msg.imageDataUrl || null)}
                        aria-label="تكبير الصورة"
                        className="absolute top-2.5 left-2.5 p-2 rounded-lg bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 px-1">
                      <button
                        type="button"
                        onClick={() => triggerImageDownload(msg.imageDataUrl!, 'dabberha-ai')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg neon-btn-primary text-xs font-semibold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>تنزيل الصورة الأصلية</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          editGeneratedImageInChat(msg.imageDataUrl!, msg.imagePrompt)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg neon-btn-glass text-xs text-violet-200 hover:text-white"
                      >
                        <Wand2 className="w-3.5 h-3.5 text-violet-300" />
                        <span>تعديل هذه الصورة</span>
                      </button>
                      {msg.imagePrompt && !streaming && (
                        <button
                          type="button"
                          onClick={() => void generateImageInChat(msg.imagePrompt!)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-sky-400/15 text-xs text-slate-200"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>توليد نسخة أخرى</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {msg.content && (
                  <div>
                    <MarkdownRenderer content={msg.content} />
                    {isActivelyStreaming && (
                      <span className="daberha-stream-caret" aria-hidden="true" />
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2.5 text-xs text-sky-200 py-2">
                <BrandLogo size={18} showWordmark={false} processing />
                <span>
                  {streamPhase === 'imaging'
                    ? 'DABERHA AI يصمّم صورتك الحقيقية الآن...'
                    : streamPhase === 'thinking'
                      ? 'DABERHA AI يفكّر ويجهّز أدق إجابة...'
                      : 'DABERHA AI يكتب الإجابة الآن...'}
                </span>
              </div>
            )}

            {/* Assistant Actions: Copy, Regenerate, Share, Rate */}
            {msg.role === 'assistant' && (msg.content || msg.imageDataUrl) && !streaming && (
              <div className="mt-3.5 pt-2.5 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    data-sound-custom="true"
                    data-smart-copy="answer"
                    onClick={() => void copyMessage(msg.id, msg.content)}
                    aria-label="نسخ الإجابة بالتنسيق"
                    title="نسخ الإجابة مع الحفاظ على التنسيق والجداول"
                    className={`daberha-action-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium ${
                      copiedId === msg.id
                        ? 'daberha-copy-success-ring bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                        : 'bg-white/[0.04] border-white/[0.08] hover:bg-sky-400/15 hover:border-sky-400/35 hover:text-sky-200'
                    }`}
                  >
                    {copiedId === msg.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400 daberha-icon-pop" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedId === msg.id ? t('chat.copied') : t('chat.copy')}</span>
                  </button>

                  {isLastAssistant && !msg.imageDataUrl && (
                    <button
                      type="button"
                      onClick={regenerateLast}
                      aria-label={t('chat.regenerate')}
                      className="daberha-action-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] hover:bg-violet-500/20 hover:border-violet-400/35 hover:text-violet-200"
                    >
                      <RefreshCw className="w-3.5 h-3.5 daberha-icon-retry" />
                      <span>{t('chat.regenerate')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-sound-custom="true"
                    onClick={() => void shareMessage(msg)}
                    aria-label={t('chat.share')}
                    title={t('chat.share')}
                    className={`daberha-action-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium ${
                      sharedId === msg.id
                        ? 'daberha-copy-success-ring bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                        : 'bg-white/[0.04] border-white/[0.08] hover:bg-sky-400/15 hover:border-sky-400/35 hover:text-sky-200'
                    }`}
                  >
                    {sharedId === msg.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400 daberha-icon-pop" />
                    ) : (
                      <Share2 className="w-3.5 h-3.5" />
                    )}
                    <span>{sharedId === msg.id ? t('chat.copied') : t('chat.share')}</span>
                  </button>
                </div>

                {/* Response Quality Rating (Thumbs Up / Down) */}
                <div className="flex items-center gap-1.5" role="group" aria-label="تقييم الإجابة">
                  <button
                    type="button"
                    onClick={() => void rateMessage(msg, 'up')}
                    aria-label="إجابة مفيدة"
                    aria-pressed={msg.rating === 'up'}
                    title="إجابة مفيدة"
                    className={`daberha-action-btn p-1.5 rounded-lg border ${
                      msg.rating === 'up'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45 shadow-[0_0_14px_-4px_rgba(16,185,129,0.5)]'
                        : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-emerald-300 hover:border-emerald-400/35 hover:bg-emerald-500/10'
                    }`}
                  >
                    <ThumbsUp
                      className={`w-3.5 h-3.5 ${
                        msg.rating === 'up' ? 'fill-current daberha-icon-pop' : ''
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => void rateMessage(msg, 'down')}
                    aria-label="إجابة تحتاج تحسيناً"
                    aria-pressed={msg.rating === 'down'}
                    title="تحتاج تحسيناً"
                    className={`daberha-action-btn p-1.5 rounded-lg border ${
                      msg.rating === 'down'
                        ? 'bg-rose-500/20 text-rose-300 border-rose-400/45 shadow-[0_0_14px_-4px_rgba(244,63,94,0.45)]'
                        : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-rose-300 hover:border-rose-400/35 hover:bg-rose-500/10'
                    }`}
                  >
                    <ThumbsDown
                      className={`w-3.5 h-3.5 ${
                        msg.rating === 'down' ? 'fill-current daberha-icon-pop' : ''
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setReportModalTarget({
                        providerKey: msg.modelUsed || null,
                        modelId: msg.actualModelId || msg.modelUsed || null,
                      })
                    }
                    aria-label="الإبلاغ عن خطأ أو تحيز في هذه الإجابة"
                    title="الإبلاغ عن خطأ أو تحيز"
                    className="daberha-action-btn p-1.5 rounded-lg border bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-amber-300 hover:border-amber-400/35 hover:bg-amber-500/10"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      );
    });

  return (
    <div className="relative flex flex-col flex-1 min-w-0">
      {/* Shared hidden file input used by both Home Inline Composer & Dedicated Chat Page Composer */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,application/pdf,text/plain,application/json,text/csv"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Unified Slide-Over History Drawer (Portaled to body so AppSidebar never intercepts clicks) */}
      {historyDrawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            dir={dir}
            className="fixed inset-0 z-[70] flex"
            role="dialog"
            aria-modal="true"
            aria-label={t('chat.allChats')}
          >
            <div
              className="fixed inset-0 bg-[#020617]/75 backdrop-blur-sm"
              onClick={() => setHistoryDrawerOpen(false)}
            />
            <div className="relative z-10 w-80 max-w-[88vw] h-full bg-[#060E22] border-e border-sky-400/20 p-4 shadow-2xl daberha-drawer-enter">
              {sidebarContent}
            </div>
          </div>,
          document.body
        )}

      {viewMode === 'home-inline' ? (
        /* ================================================================
           PERMANENT HOME VIEW ("/"): NEVER SWAPS OR UNMOUNTS ON SEND!
           Messages stream IN-PLACE directly beneath the fixed hero composer.
           ================================================================ */
        <main
          data-testid="daberha-chat-hero"
          className="ambient-hero-glow relative overflow-x-clip flex-1"
        >
          {/* Subtle Cosmic Arc Background Accent (CSS/SVG only — TV-safe) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[440px] overflow-hidden opacity-75"
          >
            <div
              className="absolute -top-44 left-1/2 -translate-x-1/2 w-[900px] h-[500px] rounded-full"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(14,165,233,0.22) 0%, rgba(37,99,235,0.12) 42%, rgba(5,10,24,0) 72%)',
              }}
            />
            <svg
              viewBox="0 0 1200 320"
              fill="none"
              className="w-full h-full opacity-25"
              preserveAspectRatio="none"
            >
              <path
                d="M-80 280C220 90 540 40 1280 220"
                stroke="url(#daberha-arc-grad)"
                strokeWidth="1.5"
              />
              <path
                d="M-40 310C300 140 720 80 1260 270"
                stroke="url(#daberha-arc-grad)"
                strokeWidth="1"
                strokeOpacity="0.6"
              />
              <defs>
                <linearGradient id="daberha-arc-grad" x1="0" y1="0" x2="1200" y2="0">
                  <stop offset="0%" stopColor="#38BDF8" stopOpacity="0" />
                  <stop offset="50%" stopColor="#38BDF8" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#6366F1" stopOpacity="0" />
                </linearGradient>
              </defs>
            </svg>
          </div>

          {homeTopBanner}

          <div className="relative z-10 max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-14 space-y-10 sm:space-y-12">
            <section className="flex flex-col items-center text-center pt-1 sm:pt-3">
              {/* Compact History Quick-Trigger when saved chats exist */}
              {conversations.length > 0 && (
                <div className="mb-3 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => setHistoryDrawerOpen(true)}
                    data-testid="hero-history-trigger"
                    className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#09152E]/85 border border-sky-400/20 hover:border-sky-400/50 text-xs font-medium text-sky-200 hover:text-white transition-all cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-sky-400" />
                    <span>{t('chat.allChats')}</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-sky-500/20 text-[10px] font-mono text-sky-300 tabular-nums">
                      {conversations.length}
                    </span>
                  </button>
                </div>
              )}

              {/* Personalized Welcome Line */}
              <p className="text-xs sm:text-sm font-semibold text-sky-300/90 mb-3 tracking-wide">
                {heroGreeting}
              </p>

              {/* Original BrandLogo — Preserved 100% Untouched with Exact Proportions */}
              <div className="mb-2 flex items-center justify-center max-w-full">
                <BrandLogo size={54} showWordmark animated processing={streaming} />
              </div>

              {/* Main Tagline */}
              <h1 className="font-display text-2xl sm:text-3xl lg:text-[34px] font-extrabold text-white mt-2 tracking-tight max-w-2xl leading-snug">
                {redesignCopy.home.tagline}
              </h1>
              <div
                aria-hidden="true"
                className="w-40 h-[2px] mt-3 rounded-full bg-gradient-to-r from-transparent via-sky-400 to-transparent opacity-80"
              />

              {/* Central Luminous Inline Chat Composer — Unified max-w-4xl with Conversation & Always-Visible Engine Selector */}
              <div className="w-full max-w-4xl mt-5 sm:mt-6">
                {/* Always-Visible AI Engine Selector & Controls Bar on Main Interface */}
                <div
                  data-testid="home-engine-selector-bar"
                  className="mb-2.5 px-2.5 sm:px-3 py-1.5 rounded-2xl border border-sky-400/20 bg-[#071124]/85 backdrop-blur-xl flex flex-wrap items-center justify-center sm:justify-between gap-1.5 text-start"
                >
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setHistoryDrawerOpen(true)}
                      data-testid="home-inline-history-toggle"
                      aria-label={t('chat.allChats')}
                      title={t('chat.allChats')}
                      className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-[#09152E] border border-sky-400/20 hover:border-sky-400/50 text-xs font-medium text-slate-200 hover:text-sky-200 transition-colors cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span className="hidden sm:inline">{t('chat.allChats')}</span>
                      {conversations.length > 0 && (
                        <span className="text-[10px] font-mono text-sky-300 tabular-nums">
                          ({conversations.length})
                        </span>
                      )}
                    </button>

                    {isChatActive && (
                      <button
                        type="button"
                        onClick={startNewChat}
                        data-testid="home-inline-new-btn"
                        className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-xs font-semibold text-sky-100 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                        <span className="hidden sm:inline">{t('chat.newConversation')}</span>
                      </button>
                    )}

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
                      canRetry={Boolean(lastPrompt || messages.some((m) => m.role === 'user'))}
                      onStop={stopGeneration}
                      onRetry={regenerateLast}
                      onStatusLoaded={handleSelectorStatusLoaded}
                    />

                    <select
                      aria-label={t('chat.responseLanguage')}
                      value={dialect}
                      onChange={(e) => setDialect(e.target.value)}
                      className="px-2 py-1.5 rounded-xl bg-[#09152E] border border-sky-400/20 text-xs font-medium text-white focus:outline-none focus:border-sky-400 max-w-[165px] sm:max-w-none"
                    >
                      {DIALECTS.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.id === 'auto' ? t('chat.autoDetectLabel') : d.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => setSelectorOpen(true)}
                      title={t('lang.preservingChatHint')}
                      className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 border border-sky-400/30 text-xs text-sky-100 transition-colors cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                      <span className="max-w-[84px] truncate">{activeEntry.nativeName}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 text-xs">
                    {activeConversation && (
                      <button
                        type="button"
                        disabled={pinningId === activeConversation.id}
                        onClick={() =>
                          void togglePinConversation(
                            activeConversation.id,
                            Boolean(activeConversation.isPinned)
                          )
                        }
                        className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border transition-all cursor-pointer ${
                          activeConversation.isPinned
                            ? 'bg-violet-500/20 border-violet-400/40 text-violet-200'
                            : 'bg-white/[0.04] border-white/10 text-slate-300 hover:border-violet-400/40'
                        }`}
                      >
                        <Bookmark
                          className={`w-3.5 h-3.5 ${activeConversation.isPinned ? 'fill-current' : ''}`}
                        />
                        <span className="hidden sm:inline">
                          {activeConversation.isPinned ? 'محفوظة' : 'حفظ'}
                        </span>
                      </button>
                    )}

                    <div className="hidden xl:flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-[#09152E]/90 border border-sky-400/18">
                      {isConnected ? (
                        <>
                          <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="font-mono text-[11px] text-sky-300 max-w-[110px] truncate" dir="ltr">
                            {displayedModel}
                          </span>
                        </>
                      ) : (
                        <>
                          <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="text-amber-300">غير متصل</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Optional Image Mode Strip above Hero Composer */}
                {composerMode === 'image' && (
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-violet-500/15 border border-violet-400/35 text-xs text-violet-100 text-start">
                    <div className="flex items-center gap-2">
                      <Wand2 className="w-4 h-4 text-violet-300 shrink-0" />
                      <span className="font-semibold">
                        {attachment?.mimeType.startsWith('image/')
                          ? 'وضع تعديل الصورة المرفقة عبر DABERHA AI Vision'
                          : 'وضع توليد الصور الحقيقية داخل محادثة DABERHA AI'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {SUPPORTED_IMAGE_ASPECT_RATIOS.map((ratio) => (
                        <button
                          key={ratio}
                          type="button"
                          onClick={() => setImageAspectRatio(ratio)}
                          className={`px-2 py-0.5 rounded font-mono text-[11px] border transition-colors cursor-pointer ${
                            imageAspectRatio === ratio
                              ? 'bg-violet-500/35 border-violet-300 text-white'
                              : 'bg-[#050A18] border-white/15 text-slate-300 hover:text-white'
                          }`}
                        >
                          {ratio}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setComposerMode('chat')}
                        className="ms-1 text-slate-300 hover:text-white text-[11px] underline cursor-pointer"
                      >
                        عودة للنص
                      </button>
                    </div>
                  </div>
                )}

                <form
                  data-testid="home-composer-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void sendMessage();
                  }}
                  className="daberha-hero-composer rounded-full p-2 sm:p-2.5 flex items-center gap-1.5 sm:gap-2 transition-all"
                >
                  <span
                    aria-hidden="true"
                    className="hidden sm:flex w-10 h-10 rounded-full bg-sky-500/12 border border-sky-400/25 items-center justify-center text-sky-300 shrink-0"
                  >
                    <Sparkles className="w-4 h-4" />
                  </span>

                  <label htmlFor="daberha-hero-chat-input" className="sr-only">
                    {redesignCopy.home.composerPlaceholder}
                  </label>
                  <input
                    id="daberha-hero-chat-input"
                    data-testid="hero-chat-input"
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder={
                      composerMode === 'image'
                        ? t('chat.imagePlaceholder')
                        : redesignCopy.home.composerPlaceholder
                    }
                    className="flex-1 min-w-0 bg-transparent px-3 sm:px-3.5 py-2.5 text-sm sm:text-base text-white placeholder:text-slate-400 focus:outline-none"
                  />

                  {/* Attachment Button */}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label={redesignCopy.home.attachFile}
                    title={redesignCopy.home.attachFile}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-slate-300 hover:text-sky-300 hover:bg-sky-400/12 transition-colors shrink-0 cursor-pointer"
                  >
                    <Paperclip className="w-[18px] h-[18px]" />
                  </button>

                  {/* Image Generation Toggle */}
                  <button
                    type="button"
                    onClick={() => setComposerMode((m) => (m === 'image' ? 'chat' : 'image'))}
                    aria-pressed={composerMode === 'image'}
                    aria-label="توليد صورة داخل المحادثة"
                    title="توليد أو تعديل صورة حقيقية"
                    className={`hidden sm:flex w-10 h-10 rounded-full items-center justify-center transition-colors shrink-0 cursor-pointer ${
                      composerMode === 'image'
                        ? 'bg-violet-500/25 text-violet-200 border border-violet-400/50'
                        : 'text-slate-300 hover:text-violet-300 hover:bg-violet-400/12'
                    }`}
                  >
                    <ImageIcon className="w-[18px] h-[18px]" />
                  </button>

                  {/* Voice Input Button */}
                  <button
                    type="button"
                    onClick={toggleVoiceDictation}
                    aria-pressed={voiceActive}
                    aria-label={voiceActive ? redesignCopy.home.voiceListening : redesignCopy.home.voiceInput}
                    title={voiceActive ? redesignCopy.home.voiceListening : redesignCopy.home.voiceInput}
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                      voiceActive
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-400/50 animate-pulse'
                        : 'text-slate-300 hover:text-sky-300 hover:bg-sky-400/12'
                    }`}
                  >
                    {voiceActive ? (
                      <MicOff className="w-[18px] h-[18px]" />
                    ) : (
                      <Mic className="w-[18px] h-[18px]" />
                    )}
                  </button>

                  {/* Glowing Cyan Circular Send / Stop Button */}
                  {streaming ? (
                    <button
                      type="button"
                      data-testid="hero-chat-stop"
                      onClick={stopGeneration}
                      aria-label={t('chat.stop')}
                      title={t('chat.stop')}
                      className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 cursor-pointer bg-rose-500/25 border border-rose-400/55 text-rose-100 hover:bg-rose-500/35"
                    >
                      <Square className="w-[18px] h-[18px]" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      data-testid="hero-chat-send"
                      disabled={!input.trim() && !attachment}
                      aria-label={redesignCopy.home.sendPrompt}
                      title={redesignCopy.home.sendPrompt}
                      className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-45 ${
                        composerMode === 'image'
                          ? 'bg-gradient-to-l from-violet-500 to-fuchsia-500 text-white shadow-[0_8px_24px_-8px_rgba(139,92,246,0.65)]'
                          : 'neon-btn-primary'
                      }`}
                    >
                      {composerMode === 'image' ? (
                        <Wand2 className="w-[18px] h-[18px]" />
                      ) : (
                        <Send className="w-[18px] h-[18px] dir-flip" />
                      )}
                    </button>
                  )}
                </form>

                {/* Attached File Chip */}
                {attachment && (
                  <div className="mt-2.5 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-sky-500/12 border border-sky-400/30 text-xs text-sky-200">
                    <Paperclip className="w-3.5 h-3.5" />
                    <span className="max-w-[240px] truncate">
                      {interpolateCopy(redesignCopy.home.attachedFileLabel, { name: attachment.name })}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachment(null)}
                      aria-label={redesignCopy.home.removeAttachment}
                      className="text-slate-300 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* In-Place Messages Thread Directly Attached to the Fixed Home Composer */}
                {isChatActive && (
                  <section
                    data-testid="home-inline-messages"
                    className="mt-3 w-full rounded-3xl border border-sky-400/20 bg-[#060E22]/85 backdrop-blur-xl shadow-[0_18px_50px_-24px_rgba(2,6,23,0.9)] overflow-hidden text-start"
                  >
                    {/* Live Processing Strip while streaming */}
                    {streaming && (
                      <div
                        aria-live="polite"
                        className="px-4 py-2 border-b border-sky-400/20 bg-gradient-to-l from-sky-500/15 via-indigo-500/10 to-violet-500/15 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2 text-sky-100 min-w-0">
                          {streamPhase === 'imaging' ? (
                            <Wand2 className="w-4 h-4 text-violet-300 animate-pulse shrink-0" />
                          ) : (
                            <BrandLogo size={18} showWordmark={false} processing />
                          )}
                          <span className="font-medium truncate">
                            {streamPhase === 'imaging'
                              ? 'DABERHA AI يصمّم صورتك الحقيقية الآن...'
                              : streamPhase === 'thinking'
                                ? 'DABERHA AI يفكّر ويحلّل طلبك بعمق...'
                                : 'DABERHA AI يكتب الإجابة الآن...'}
                          </span>
                        </div>
                        <span className="text-slate-300 font-mono text-[11px] tabular-nums">
                          {elapsedSec}s
                        </span>
                      </div>
                    )}

                    {/* Scrollable In-Place Messages List */}
                    <div
                      ref={messagesViewportRef}
                      data-testid="chat-messages-viewport"
                      className="max-h-[480px] overflow-y-auto px-3 sm:px-5 py-4 sm:py-5 space-y-4"
                    >
                      {loadingHistory ? (
                        <div className="flex items-center justify-center py-12 text-slate-300 gap-2 text-sm">
                          <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                          <span>جارٍ تحميل محادثة DABERHA AI...</span>
                        </div>
                      ) : (
                        renderMessageBubbles()
                      )}
                      <div ref={endRef} />
                    </div>
                  </section>
                )}

                {/* Compact Plan / Auth / Quota Status Strip */}
                <div
                  data-testid="hero-plan-status-strip"
                  className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs"
                >
                  {!user ? (
                    <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-sky-500/10 border border-sky-400/25 text-sky-100">
                      <span>{AUTH_REQUIRED_AI_MESSAGE_AR}</span>
                      <button
                        type="button"
                        onClick={() => requestAuthModalForAi({ mode: 'login' })}
                        className="px-2.5 py-1 rounded-lg bg-sky-400 text-slate-950 font-bold text-[11px] hover:bg-sky-300 transition-colors cursor-pointer"
                      >
                        {t('nav.login')}
                      </button>
                      <button
                        type="button"
                        onClick={() => requestAuthModalForAi({ mode: 'register' })}
                        className="px-2.5 py-1 rounded-lg bg-white/10 text-white font-semibold text-[11px] hover:bg-white/15 transition-colors cursor-pointer"
                      >
                        {t('nav.register')}
                      </button>
                    </div>
                  ) : isSubscriptionExpired ? (
                    <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/12 border border-amber-400/35 text-amber-100">
                      <span>{expiredNoticeAr || SUBSCRIPTION_EXPIRED_MESSAGE_AR}</span>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate({ page: 'pricing' })}
                          className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold text-[11px] hover:bg-amber-300 transition-colors cursor-pointer"
                        >
                          تجديد الاشتراك
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="inline-flex flex-wrap items-center justify-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-[#09152E]/85 border border-sky-400/20 text-slate-200">
                      <span className="font-bold text-sky-300">
                        {quota?.planNameAr || `باقة ${(user.planTier || 'free').toUpperCase()}`}
                      </span>
                      {quota && (
                        <span className="text-slate-300 tabular-nums">
                          المتبقي اليوم: <strong className="text-white">{quota.remainingToday}</strong> / {quota.dailyLimit}
                        </span>
                      )}
                      {subscription?.expiresAt && (user.planTier || 'free').toLowerCase() !== 'free' && (
                        <span className="text-slate-400 tabular-nums">
                          ينتهي: {new Date(subscription.expiresAt).toLocaleDateString('ar-IQ')}
                        </span>
                      )}
                      {(user.planTier || 'free').toLowerCase() === 'free' && onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate({ page: 'pricing' })}
                          className="px-2.5 py-0.5 rounded-lg bg-sky-500/20 border border-sky-400/35 text-sky-200 hover:bg-sky-500/30 font-semibold text-[11px] transition-colors cursor-pointer"
                        >
                          ترقية الاشتراك
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {error && (
                  <div className="mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-400/35 text-rose-100 text-xs flex items-center justify-between gap-2 text-start">
                    <span className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                      <span>{error}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setError(null)}
                      aria-label={t('common.close')}
                      className="p-1 text-rose-200 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* 5 Prompt Suggestion Chips — Stream In-Place! */}
                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                  {redesignCopy.home.suggestions.map((chip) => {
                    const Icon = HERO_SUGGESTION_ICONS[chip.id] || Sparkles;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => void sendMessage(chip.prompt, false, 'chat')}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#09152E]/85 border border-sky-400/20 hover:border-sky-300/55 hover:bg-[#0D1E42] text-xs font-medium text-slate-200 hover:text-white transition-all cursor-pointer"
                      >
                        <Icon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span>{chip.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Below Hero: Full Home Dashboard on "/" */}
            {homeDashboardBelow}
          </div>
        </main>
      ) : (
        /* ================================================================
           PERMANENT DEDICATED CHAT PAGE ("/tools/chat"):
           Always uses this single messages UI for empty, active, new & old chats.
           ================================================================ */
        <main
          data-testid="daberha-active-chat"
          className="flex flex-col flex-1 h-[calc(100vh-3.5rem)] max-h-[calc(100vh-3.5rem)] overflow-hidden bg-transparent"
        >
          {/* Compact Unified Chat Toolbar */}
          <div
            data-testid="chat-top-toolbar"
            className="shrink-0 z-20 px-3 sm:px-5 py-2 border-b border-sky-400/15 bg-[#060E22]/92 backdrop-blur-xl flex flex-wrap items-center justify-between gap-1.5"
          >
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {/* History Drawer Trigger (Desktop + Mobile) */}
              <button
                type="button"
                onClick={() => setHistoryDrawerOpen(true)}
                data-testid="chat-history-toggle"
                aria-label={t('chat.allChats')}
                title={t('chat.allChats')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#09152E] border border-sky-400/20 hover:border-sky-400/50 text-xs font-medium text-slate-200 hover:text-sky-200 transition-colors cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="hidden sm:inline">{t('chat.allChats')}</span>
                {conversations.length > 0 && (
                  <span className="text-[10px] font-mono text-sky-300 tabular-nums">
                    ({conversations.length})
                  </span>
                )}
              </button>

              {/* New Chat / Return to Welcome */}
              <button
                type="button"
                onClick={startNewChat}
                data-testid="chat-new-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-xs font-semibold text-sky-100 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span className="hidden sm:inline">{t('chat.newConversation')}</span>
              </button>

              {/* Multi-Engine Intelligence Selector */}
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
                canRetry={Boolean(lastPrompt || messages.some((m) => m.role === 'user'))}
                onStop={stopGeneration}
                onRetry={regenerateLast}
                onStatusLoaded={handleSelectorStatusLoaded}
              />

              {/* Dialect / Response Language Selector */}
              <select
                id="chat-dialect"
                aria-label={t('chat.responseLanguage')}
                value={dialect}
                onChange={(e) => setDialect(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl bg-[#09152E] border border-sky-400/20 text-xs font-medium text-white focus:outline-none focus:border-sky-400"
              >
                {DIALECTS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id === 'auto' ? t('chat.autoDetectLabel') : d.label}
                  </option>
                ))}
              </select>

              {/* Quick Global Language Switcher (preserves conversation without reload) */}
              <button
                type="button"
                onClick={() => setSelectorOpen(true)}
                title={t('lang.preservingChatHint')}
                data-testid="chat-global-lang-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 border border-sky-400/30 text-xs text-sky-100 transition-colors cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span className="max-w-[96px] truncate">{activeEntry.nativeName}</span>
                <span className="text-[10px] font-mono text-sky-300/85 uppercase">
                  {aiLanguageMode === 'auto' ? 'AUTO' : activeEntry.iso6393}
                </span>
              </button>

              {lastDetectedLang && (
                <span
                  data-testid="chat-detected-lang-badge"
                  className="hidden xl:inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-[11px] font-medium text-emerald-200"
                >
                  {t('chat.detectedBadge', { lang: lastDetectedLang })}
                </span>
              )}

              {/* Reasoning Depth Selector (Desktop) */}
              <div
                className="hidden lg:inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-[#071124] border border-sky-400/15"
                role="group"
                aria-label={t('chat.settings')}
              >
                {REASONING_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    title={m.hint}
                    onClick={() => handleReasoningModeChange(m.id)}
                    className={`px-2 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-all cursor-pointer ${
                      reasoningMode === m.id
                        ? 'bg-sky-500/20 text-sky-100 border border-sky-400/40'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {m.id === 'deep' ? (
                      <Brain className="w-3 h-3 text-violet-300" />
                    ) : m.id === 'fast' ? (
                      <Zap className="w-3 h-3 text-sky-300" />
                    ) : (
                      <Sparkles className="w-3 h-3 text-sky-300" />
                    )}
                    <span>
                      {m.id === 'fast'
                        ? t('chat.reasoningFast')
                        : m.id === 'deep'
                          ? t('chat.reasoningDeep')
                          : t('chat.reasoningBalanced')}
                    </span>
                  </button>
                ))}
              </div>
            </div>

          <div className="flex items-center gap-2 text-xs">
            {activeConversation && (
              <button
                type="button"
                disabled={pinningId === activeConversation.id}
                onClick={() =>
                  void togglePinConversation(activeConversation.id, Boolean(activeConversation.isPinned))
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border transition-all ${
                  activeConversation.isPinned
                    ? 'bg-violet-500/20 border-violet-400/40 text-violet-200'
                    : 'bg-white/[0.04] border-white/10 text-slate-300 hover:border-violet-400/40'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${activeConversation.isPinned ? 'fill-current' : ''}`} />
                <span className="hidden sm:inline">
                  {activeConversation.isPinned ? 'محفوظة' : 'حفظ'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowSettingsDrawer((v) => !v)}
              aria-label={t('chat.settings')}
              title={t('chat.settings')}
              className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                showSettingsDrawer
                  ? 'bg-sky-500/20 border-sky-400/45 text-sky-200'
                  : 'bg-[#09152E] border-sky-400/20 text-slate-300 hover:text-sky-200'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#09152E]/90 border border-sky-400/18">
              {isConnected ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-emerald-300 font-medium hidden sm:inline">متصل</span>
                  <span className="font-mono text-[11px] text-sky-300 max-w-[120px] truncate" dir="ltr">
                    {displayedModel}
                  </span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="text-amber-300">غير متصل</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Inline Quick Settings Panel (when toggled from Sidebar) */}
        {showSettingsDrawer && (
          <div className="px-4 sm:px-5 py-3 border-b border-violet-400/20 bg-[#080D1C]/95 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold text-violet-200">إعدادات المحادثة السريعة:</span>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">عمق التفكير:</span>
                {REASONING_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleReasoningModeChange(m.id)}
                    className={`px-2 py-1 rounded-md border ${
                      reasoningMode === m.id
                        ? 'bg-sky-500/25 border-sky-400/50 text-white'
                        : 'border-white/10 text-slate-400'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              {(selectedEngine === 'daberha-ultra' || selectedMode === 'ultra') && (
                <div className="flex flex-wrap items-center gap-2.5 border-r border-white/10 pr-3">
                  <label className="inline-flex items-center gap-1.5 text-slate-300">
                    <span className="text-slate-400">Temperature:</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={1.5}
                      value={temperature}
                      onChange={(e) => setTemperature(Math.min(1.5, Math.max(0, Number(e.target.value) || 0)))}
                      className="w-14 px-1.5 py-0.5 rounded bg-[#050812] border border-white/15 text-white font-mono text-[11px]"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-300">
                    <span className="text-slate-400">Top P:</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.05}
                      max={1}
                      value={topP}
                      onChange={(e) => setTopP(Math.min(1, Math.max(0.05, Number(e.target.value) || 0.95)))}
                      className="w-14 px-1.5 py-0.5 rounded bg-[#050812] border border-white/15 text-white font-mono text-[11px]"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-300">
                    <span className="text-slate-400">Max Tokens:</span>
                    <input
                      type="number"
                      step={256}
                      min={128}
                      max={16384}
                      value={maxTokens}
                      onChange={(e) => setMaxTokens(Math.min(16384, Math.max(128, Number(e.target.value) || 4096)))}
                      className="w-16 px-1.5 py-0.5 rounded bg-[#050812] border border-white/15 text-white font-mono text-[11px]"
                    />
                  </label>
                </div>
              )}
              <span className="text-slate-400">
                توليد الصور المباشر:{' '}
                <strong className={aiStatus?.directImageRenderReady ? 'text-emerald-300' : 'text-amber-300'}>
                  {aiStatus?.directImageRenderReady
                    ? `مفعّل (${getBrandedModeLabel(aiStatus.imageModel)})`
                    : 'يتم التحقق عند الطلب'}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowSettingsDrawer(false)}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* DABERHA ULTRA Dedicated Engine Card (visible inside Chat when Ultra mode or DABERHA ULTRA is selected) */}
        {(selectedEngine === 'daberha-ultra' || selectedMode === 'ultra') && (
          <div className="px-3.5 sm:px-5 py-3 border-b border-sky-400/15 bg-[#060A16]/85 shrink-0">
            <DaberhaUltraCard
              compact
              status={nvidiaStatus}
              selected={selectedEngine === 'daberha-ultra'}
              disabled={streaming}
              adminDisabled={nvidiaAdminDisabled}
              streaming={streaming}
              streamPhase={streamPhase}
              error={selectedEngine === 'daberha-ultra' ? error : null}
              canRetry={Boolean(lastPrompt || messages.some((m) => m.role === 'user'))}
              refreshing={refreshingUltra}
              onSelect={() => {
                setSelectedEngine('daberha-ultra');
                setSelectedMode('ultra');
              }}
              onStop={stopGeneration}
              onRetry={regenerateLast}
              onRefreshStatus={() => void refreshNvidiaStatus()}
            />
          </div>
        )}

        {/* Live DABERHA AI Processing Status Strip */}
        {streaming && (
          <div
            aria-live="polite"
            className="px-4 sm:px-5 py-2.5 border-b border-sky-400/20 bg-gradient-to-l from-sky-500/15 via-indigo-500/10 to-violet-500/15 flex items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-center gap-2.5 text-sky-100 min-w-0">
              {streamPhase === 'imaging' ? (
                <Wand2 className="w-4 h-4 text-violet-300 animate-pulse shrink-0" />
              ) : (
                <BrandLogo size={18} showWordmark={false} processing />
              )}
              <span className="font-medium truncate">
                {streamPhase === 'imaging'
                  ? 'DABERHA AI يصمّم صورتك الحقيقية الآن...'
                  : streamPhase === 'thinking'
                    ? 'DABERHA AI يفكّر ويحلّل طلبك بعمق...'
                    : 'DABERHA AI يكتب الإجابة الآن...'}
              </span>
              <span className="hidden sm:inline-block w-16 h-1 rounded-full bg-gradient-to-l from-sky-400 to-violet-400 neon-thinking-bar shrink-0" />
            </div>
            <div className="flex items-center gap-2 text-slate-300 font-mono text-[11px] tabular-nums">
              <span dir="ltr">
                {streamPhase === 'imaging'
                  ? getBrandedModeLabel(aiStatus?.imageModel || 'free-ai-image')
                  : displayedModel}
              </span>
              <span>·</span>
              <span>{elapsedSec}s</span>
            </div>
          </div>
        )}

        {/* Messages Viewport — Anchored Directly Above Composer (No Empty Void) */}
        <div
          ref={messagesViewportRef}
          data-testid="chat-messages-viewport"
          className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 pt-3 sm:pt-4 pb-2"
        >
          <div className="max-w-4xl mx-auto w-full min-h-full flex flex-col">
            <div data-testid="chat-messages-stack" className="mt-auto space-y-4 sm:space-y-5">
              {loadingHistory ? (
                <div className="flex items-center justify-center py-12 text-slate-300 gap-2 text-sm">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                  <span>جارٍ تحميل محادثة DABERHA AI...</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="py-3 sm:py-4 text-center max-w-2xl mx-auto space-y-5">
                  <div className="mx-auto flex items-center justify-center">
                    <BrandLogo size={52} showWordmark={false} />
                  </div>
                  <div className="space-y-2">
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold neon-text-gradient">
                      {t('chat.welcomeTitle')}
                    </h2>
                    <p className="text-sm text-slate-300/85 leading-7 max-w-xl mx-auto">
                      {t('chat.welcomeSubtitle')}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-start">
                    {QUICK_PROMPTS.map((item) => (
                      <button
                        key={item.text}
                        type="button"
                        onClick={() => {
                          if (item.mode === 'image') {
                            setComposerMode('image');
                          }
                          void sendMessage(item.text, false, item.mode);
                        }}
                        className="p-4 rounded-xl glass-card neon-card-hover text-right space-y-2 group cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span
                            className={`font-semibold ${
                              item.mode === 'image' ? 'text-violet-300' : 'text-sky-300'
                            }`}
                          >
                            {item.tag}
                          </span>
                          {item.mode === 'image' ? (
                            <ImageIcon className="w-3.5 h-3.5 text-violet-400" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                          )}
                        </div>
                        <p className="text-xs sm:text-sm text-slate-200 group-hover:text-white leading-6">
                          {item.text}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                renderMessageBubbles()
              )}
              <div ref={endRef} />
            </div>
          </div>
        </div>

        {/* Error Alert with One-Click Retry */}
        {error && (
          <div className="max-w-4xl w-full mx-auto px-3 sm:px-6 mb-3">
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-400/35 text-rose-100 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </span>
              <div className="flex items-center gap-2">
                {lastPrompt && !streaming && (
                  <button
                    type="button"
                    onClick={() => void sendMessage(lastPrompt, composerMode === 'chat', composerMode)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-medium text-rose-100 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>إعادة المحاولة</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="إغلاق التنبيه"
                  className="p-1 text-rose-200 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Unified Luminous Composer — Same max-w-4xl Column & Level as Conversation Area */}
        <div
          data-testid="chat-bottom-composer"
          className="shrink-0 z-20 px-3 sm:px-6 pt-2 pb-3 sm:pb-6 lg:pb-8 bg-transparent"
        >
          <div
            data-testid="chat-bottom-composer-card"
            className="max-w-4xl mx-auto w-full rounded-2xl border border-sky-400/20 bg-[#060E22]/85 backdrop-blur-xl p-2.5 sm:p-3.5 shadow-[0_14px_40px_-20px_rgba(2,6,23,0.9)] space-y-2 sm:space-y-2.5"
          >
          {/* Compact Account / Plan Quota Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#09152E]/80 border border-sky-400/15 text-[11px] text-slate-300">
            {!user ? (
              <>
                <span className="text-sky-200 font-medium">{AUTH_REQUIRED_AI_MESSAGE_AR}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => requestAuthModalForAi({ mode: 'login' })}
                    className="px-2.5 py-1 rounded-lg bg-sky-400 text-slate-950 font-bold hover:bg-sky-300 transition-colors cursor-pointer"
                  >
                    {t('nav.login')}
                  </button>
                  <button
                    type="button"
                    onClick={() => requestAuthModalForAi({ mode: 'register' })}
                    className="px-2.5 py-1 rounded-lg bg-white/10 text-white font-semibold hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    {t('nav.register')}
                  </button>
                </div>
              </>
            ) : isSubscriptionExpired ? (
              <>
                <span className="text-amber-200 font-medium">
                  {expiredNoticeAr || SUBSCRIPTION_EXPIRED_MESSAGE_AR}
                </span>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'pricing' })}
                    className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold hover:bg-amber-300 transition-colors cursor-pointer"
                  >
                    تجديد الاشتراك
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-bold text-sky-300">
                    {quota?.planNameAr || `باقة ${(user.planTier || 'free').toUpperCase()}`}
                  </span>
                  {quota && (
                    <span className="tabular-nums">
                      المتبقي اليوم: <strong className="text-white">{quota.remainingToday}</strong> / {quota.dailyLimit}
                    </span>
                  )}
                  {subscription?.expiresAt && (user.planTier || 'free').toLowerCase() !== 'free' && (
                    <span className="text-slate-400 tabular-nums">
                      تاريخ الانتهاء: {new Date(subscription.expiresAt).toLocaleDateString('ar-IQ')}
                    </span>
                  )}
                </div>
                {(user.planTier || 'free').toLowerCase() === 'free' && onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'pricing' })}
                    className="px-2.5 py-0.5 rounded-lg bg-sky-500/20 border border-sky-400/35 text-sky-200 hover:bg-sky-500/30 font-semibold transition-colors cursor-pointer"
                  >
                    ترقية الاشتراك
                  </button>
                )}
              </>
            )}
          </div>

          {/* Active Image Generation Mode Strip */}
          {composerMode === 'image' && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-violet-500/15 border border-violet-400/35 text-xs text-violet-100">
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-violet-300 shrink-0" />
                <span className="font-semibold">
                  {attachment?.mimeType.startsWith('image/')
                    ? 'وضع تعديل الصورة المرفقة عبر DABERHA AI Vision'
                    : 'وضع توليد الصور الحقيقية داخل محادثة DABERHA AI'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {SUPPORTED_IMAGE_ASPECT_RATIOS.map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => setImageAspectRatio(ratio)}
                    className={`px-2 py-0.5 rounded font-mono text-[11px] border transition-colors ${
                      imageAspectRatio === ratio
                        ? 'bg-violet-500/35 border-violet-300 text-white'
                        : 'bg-[#050812] border-white/15 text-slate-300 hover:text-white'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setComposerMode('chat')}
                  className="mr-1 text-slate-300 hover:text-white text-[11px] underline"
                >
                  عودة للنص
                </button>
              </div>
            </div>
          )}

          {/* Attachment Preview Chip */}
          {attachment && (
            <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-sky-400/10 border border-sky-400/30 text-xs text-sky-200">
              <div className="flex items-center gap-2.5 min-w-0">
                {attachment.mimeType.startsWith('image/') ? (
                  <img
                    src={attachment.base64}
                    alt={attachment.name}
                    className="w-10 h-10 rounded-lg object-cover border border-sky-400/30 shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-lg bg-sky-500/20 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-sky-300" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-white font-medium truncate">{attachment.name}</div>
                  <div className="text-[11px] text-sky-300/80">
                    {attachment.mimeType.startsWith('image/')
                      ? composerMode === 'image'
                        ? 'صورة مرجعية جاهزة للتعديل'
                        : 'صورة جاهزة للتحليل أو استخراج النص OCR'
                      : 'ملف جاهز للتحليل والتلخيص عبر DABERHA AI'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                aria-label="إزالة الملف المرفق"
                className="p-1 text-sky-300 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void sendMessage();
            }}
            className="flex items-end gap-1.5 sm:gap-2"
          >
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="إرفاق صورة أو ملف PDF"
              title="إرفاق صورة أو ملف PDF/نص (حتى 5 ميجابايت)"
              className="daberha-composer-btn p-2.5 sm:p-3 rounded-xl neon-btn-glass text-slate-200 hover:text-sky-300 shrink-0 flex items-center justify-center"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setComposerMode((m) => (m === 'image' ? 'chat' : 'image'))}
              aria-label="توليد صورة داخل المحادثة"
              title="توليد أو تعديل صورة حقيقية داخل المحادثة"
              className={`daberha-composer-btn daberha-pressable p-2.5 sm:p-3 rounded-xl border shrink-0 flex items-center justify-center ${
                composerMode === 'image'
                  ? 'bg-violet-500/30 border-violet-400/70 text-violet-100 shadow-[0_0_16px_-4px_rgba(139,92,246,0.65)]'
                  : 'neon-btn-glass text-slate-200 hover:text-violet-300'
              }`}
            >
              <ImageIcon className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleVoiceDictation}
              aria-pressed={voiceActive}
              aria-label={voiceActive ? redesignCopy.chatUi.voiceStop : redesignCopy.chatUi.voiceStart}
              title={voiceActive ? redesignCopy.chatUi.voiceStop : redesignCopy.chatUi.voiceStart}
              className={`daberha-composer-btn daberha-pressable p-2.5 sm:p-3 rounded-xl border shrink-0 flex items-center justify-center ${
                voiceActive
                  ? 'bg-rose-500/25 border-rose-400/60 text-rose-200 animate-pulse'
                  : 'neon-btn-glass text-slate-200 hover:text-sky-300'
              }`}
            >
              {voiceActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <div className="daberha-composer-glow flex-1 min-w-0 rounded-2xl bg-[#050A18] border border-sky-400/22">
              <textarea
                ref={textareaRef}
                data-testid="chat-composer-input"
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  composerMode === 'image'
                    ? t('chat.imagePlaceholder')
                    : t('chat.inputPlaceholder')
                }
                className="w-full min-h-[44px] px-3 sm:px-3.5 py-2.5 sm:py-3 bg-transparent text-sm leading-5 sm:leading-6 text-white placeholder:text-slate-400 placeholder:text-xs sm:placeholder:text-sm focus:outline-none resize-none max-h-40"
              />
            </div>

            {streaming ? (
              <button
                type="button"
                data-testid="chat-composer-stop"
                onClick={stopGeneration}
                aria-label={t('chat.stop')}
                className="daberha-composer-btn daberha-pressable px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-xl bg-rose-500/20 border border-rose-400/50 text-rose-100 hover:bg-rose-500/30 text-sm font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Square className="w-4 h-4" />
                <span className="hidden sm:inline">{t('chat.stop')}</span>
              </button>
            ) : (
              <button
                type="submit"
                data-testid="chat-composer-send"
                disabled={!input.trim() && !attachment}
                aria-label={composerMode === 'image' ? t('chat.modeImage') : t('chat.send')}
                className={`daberha-composer-btn px-3.5 sm:px-5 py-2.5 sm:py-3 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-40 ${
                  composerMode === 'image'
                    ? 'daberha-pressable bg-gradient-to-l from-violet-500 to-fuchsia-500 text-white shadow-[0_8px_24px_-8px_rgba(139,92,246,0.65)] hover:brightness-110'
                    : 'neon-btn-primary'
                }`}
              >
                {composerMode === 'image' ? (
                  <Wand2 className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">
                  {composerMode === 'image' ? t('chat.modeImage') : t('chat.send')}
                </span>
              </button>
            )}
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 px-1">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="truncate">
                مخرجات ذكاء اصطناعي — راجع النتائج قبل القرارات الحساسة · لا تُدخل كلمات مرور أو مفاتيح سرية
              </span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setReportModalTarget({ providerKey: null, modelId: null })}
                className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 underline underline-offset-2 whitespace-nowrap shrink-0"
              >
                <Flag className="w-3 h-3" />
                <span>إبلاغ عن خطأ أو تحيز</span>
              </button>
            </div>
            <span className="font-mono tabular-nums shrink-0">{input.length} / 12000</span>
          </div>
          </div>
        </div>
        </main>
      )}

      {/* Fullscreen Image Preview Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
          role="dialog"
          aria-modal="true"
          aria-label="معاينة الصورة بالحجم الكامل"
        >
          <div className="relative max-w-5xl max-h-[90vh] flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <img
              src={lightboxImage}
              alt="معاينة كاملة"
              className="max-h-[80vh] max-w-full rounded-2xl border border-sky-400/30 shadow-2xl object-contain"
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => triggerImageDownload(lightboxImage, 'dabberha-ai-full')}
                className="px-4 py-2 rounded-xl neon-btn-primary text-xs font-semibold inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>تنزيل بالجودة الأصلية</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="px-4 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 inline-flex items-center gap-1.5"
              >
                <X className="w-4 h-4" />
                <span>إغلاق</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Subtle Smart Copy Visual Confirmation Toast */}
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
      {/* AI Governance Issue, Harm & Bias Report Modal */}
      <AiIssueReportModal
        isOpen={Boolean(reportModalTarget)}
        onClose={() => setReportModalTarget(null)}
        providerKey={reportModalTarget?.providerKey}
        modelId={reportModalTarget?.modelId}
        toolSlug="ai-chat"
      />
    </div>
  );
}
