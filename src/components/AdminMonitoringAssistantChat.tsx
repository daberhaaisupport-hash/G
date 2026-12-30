import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Bot,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { requireJsonResponse } from '../utils/safeJson';
import {
  getAgentStatusLabelAr,
  MONITORING_ASSISTANT_NAME,
  MONITORING_ASSISTANT_QUICK_QUESTIONS,
  type MonitoringAssistantChatMessage,
} from '../utils/monitoringAssistantLogic';
import { getSupportPriorityLabelAr, getSupportStatusLabelAr } from '../utils/supportLogic';

interface LiveMonitoringSummary {
  agentStatus: string;
  intervalMinutes: number;
  isRunning: boolean;
  lastRunCode: string | null;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  checksPassed: number;
  checksTotal: number;
  checksFailed: number;
  totalRuns: number;
  totalErrorsDetected: number;
  totalTicketsCreated: number;
  totalSuggestionsCreated: number;
  totalDuplicatesPrevented: number;
  totalTicketsReopened: number;
  recentServerErrorsCount: number;
  topOpenIssueTitle: string | null;
  topOpenIssueTicketCode: string | null;
  recentMonitoringTickets: Array<{
    id: number;
    ticketCode: string;
    subject: string;
    status: string;
    priority: string;
  }>;
}

interface AdminMonitoringAssistantChatProps {
  onOpenTicket: (ticketId: number) => void;
}

function formatBaghdadTime(iso: string | null | undefined): string {
  if (!iso) return 'لم تُنفَّذ بعد';
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AdminMonitoringAssistantChat({ onOpenTicket }: AdminMonitoringAssistantChatProps) {
  const { user, apiFetch } = useAuth();
  const [summary, setSummary] = useState<LiveMonitoringSummary | null>(null);
  const [messages, setMessages] = useState<MonitoringAssistantChatMessage[]>([]);
  const [loadingContext, setLoadingContext] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sendLockRef = useRef(false);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  const loadContext = useCallback(async () => {
    setLoadingContext(true);
    setError(null);
    try {
      const res = await apiFetch('/api/monitoring/admin/assistant/context');
      const data = await requireJsonResponse<{
        summary: LiveMonitoringSummary;
        history: MonitoringAssistantChatMessage[];
      }>(res, 'تعذّر تحميل بيانات مساعد المراقبة الذكي.');
      setSummary(data.summary);
      setMessages(Array.isArray(data.history) ? data.history : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات المراقبة.');
    } finally {
      setLoadingContext(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  useEffect(() => {
    scrollToBottom();
  }, [messages.length, sending, scrollToBottom]);

  const sendQuestion = useCallback(
    async (rawQuestion: string) => {
      const question = rawQuestion.trim();
      if (!question || sendLockRef.current) return;

      sendLockRef.current = true;
      setSending(true);
      setError(null);
      setInput('');

      const optimisticMsg: MonitoringAssistantChatMessage = {
        id: `temp_${Date.now()}`,
        role: 'admin',
        content: question,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticMsg]);

      try {
        const res = await apiFetch('/api/monitoring/admin/assistant/chat', {
          method: 'POST',
          body: JSON.stringify({ message: question }),
        });
        const data = await requireJsonResponse<{
          history: MonitoringAssistantChatMessage[];
          summary: LiveMonitoringSummary;
        }>(res, 'تعذّر الحصول على رد من مساعد المراقبة الذكي.');

        setMessages(Array.isArray(data.history) ? data.history : []);
        if (data.summary) {
          setSummary(data.summary);
        }
      } catch (err: unknown) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticMsg.id));
        setInput(question);
        setError(err instanceof Error ? err.message : 'تعذّر التواصل مع مساعد المراقبة الذكي.');
      } finally {
        setSending(false);
        sendLockRef.current = false;
      }
    },
    [apiFetch]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  const handleClearHistory = async () => {
    if (clearing || sending) return;
    setClearing(true);
    setError(null);
    try {
      const res = await apiFetch('/api/monitoring/admin/assistant/history', {
        method: 'DELETE',
      });
      await requireJsonResponse<{ ok: boolean }>(res, 'تعذّر مسح سجل المحادثة.');
      setMessages([]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذّر بدء محادثة جديدة.');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Live Data Bar */}
      <div className="rounded-2xl glass-panel p-5 space-y-4 border border-cyan-400/25">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-500/25 to-emerald-500/20 border border-cyan-400/40 flex items-center justify-center shrink-0">
              <Bot className="w-6 h-6 text-cyan-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-white">
                  {MONITORING_ASSISTANT_NAME}
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-cyan-500/15 border border-cyan-400/35 text-[10px] font-semibold text-cyan-300">
                  للمشرفين فقط · مرتبط ببيانات المراقبة الفعلية
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                تحدث مباشرة مع وكيل المراقبة الذكي DABERHA AI للاستفسار عن آخر الفحوصات، الأخطاء المكتشفة، التذاكر المنشأة، منع التكرار، وحالة الموقع.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadContext()}
              disabled={loadingContext}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-cyan-300 ${loadingContext ? 'animate-spin' : ''}`} />
              <span>تحديث البيانات</span>
            </button>
            <button
              type="button"
              onClick={() => void handleClearHistory()}
              disabled={clearing || sending || messages.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 disabled:opacity-40"
            >
              {clearing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              <span>محادثة جديدة</span>
            </button>
          </div>
        </div>

        {/* Live Monitoring Snapshot Strip */}
        {summary && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-white/10">
            <div className="p-3 rounded-xl bg-[#070B16]/80 border border-white/10 space-y-1">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-cyan-400" />
                <span>حالة الوكيل وآخر فحص</span>
              </div>
              <div className="text-xs font-bold text-white">
                {getAgentStatusLabelAr(summary.agentStatus)}
              </div>
              <div className="text-[11px] text-slate-400">
                {summary.lastRunCode ? (
                  <>
                    <span className="font-mono text-cyan-300" dir="ltr">
                      {summary.lastRunCode}
                    </span>{' '}
                    · نجح {summary.checksPassed}/{summary.checksTotal}
                  </>
                ) : (
                  'لم تُسجَّل دورة بعد'
                )}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#070B16]/80 border border-white/10 space-y-1">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Ticket className="w-3.5 h-3.5 text-sky-400" />
                <span>تذاكر الدعم المنشأة</span>
              </div>
              <div className="font-display text-xl font-bold text-sky-300 tabular-nums">
                {summary.totalTicketsCreated}
              </div>
              <div className="text-[11px] text-slate-400">
                اقتراحات: {summary.totalSuggestionsCreated} · إعادة فتح: {summary.totalTicketsReopened}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#070B16]/80 border border-white/10 space-y-1">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                <span>الأخطاء المرصودة</span>
              </div>
              <div className="font-display text-xl font-bold text-amber-300 tabular-nums">
                {summary.totalErrorsDetected}
              </div>
              <div className="text-[11px] text-slate-400">
                أخطاء خادم (آخر ساعة): {summary.recentServerErrorsCount}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#070B16]/80 border border-white/10 space-y-1">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>التكرارات التي تم منعها</span>
              </div>
              <div className="font-display text-xl font-bold text-emerald-300 tabular-nums">
                {summary.totalDuplicatesPrevented}
              </div>
              <div className="text-[11px] text-slate-400">
                إجمالي الدورات: {summary.totalRuns} (كل {summary.intervalMinutes} د)
              </div>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} aria-label="إغلاق التنبيه">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Split: Live Chat (8 cols) + Real Monitoring Context Sidebar (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-8 rounded-2xl glass-panel overflow-hidden flex flex-col h-[640px]">
          <div className="px-5 py-3.5 border-b border-white/10 bg-[#070B16]/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span>محادثة مباشرة مع {MONITORING_ASSISTANT_NAME}</span>
            </div>
            <span className="text-[11px] text-slate-400">
              {summary?.lastRunAt ? `آخر تحديث فحص: ${formatBaghdadTime(summary.lastRunAt)}` : 'جاهز للاستفسار'}
            </span>
          </div>

          <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-4">
            {loadingContext ? (
              <div className="h-full flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                <span>جارٍ تحميل سجل المراقبة والمحادثة...</span>
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-4 py-6">
                <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/35 flex items-center justify-center">
                  <Bot className="w-7 h-7 text-cyan-300" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-display text-base font-bold text-white">
                    مرحباً {user?.displayName || 'مشرف المنصة'}، أنا {MONITORING_ASSISTANT_NAME}
                  </h3>
                  <p className="text-xs text-slate-300/85 leading-6">
                    اسألني بأي صيغة عربية طبيعية عن آخر فحوصات الموقع، الأخطاء المكتشفة، التذاكر التي أنشأتها وحالتها، سبب منع تكرار أي تذكرة، أو الاقتراحات التقنية — جميع إجاباتي مبنية حصراً على سجلات المراقبة الفعلية.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {MONITORING_ASSISTANT_QUICK_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={sending}
                      onClick={() => void sendQuestion(q)}
                      className="px-3 py-1.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-400/30 text-xs text-cyan-100 transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg) => {
                  const isAssistant = msg.role === 'assistant';
                  return (
                    <div
                      key={msg.id}
                      data-monitoring-role={msg.role}
                      className={`flex ${isAssistant ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl p-4 space-y-2 border ${
                          isAssistant
                            ? 'bg-gradient-to-br from-cyan-500/15 to-emerald-500/10 border-cyan-400/35 text-slate-100'
                            : 'bg-[#0A1022] border-white/15 text-slate-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 text-[11px]">
                          <div className="flex items-center gap-1.5 font-semibold">
                            {isAssistant ? (
                              <>
                                <Bot className="w-3.5 h-3.5 text-cyan-300" />
                                <span className="text-cyan-300">{MONITORING_ASSISTANT_NAME}</span>
                              </>
                            ) : (
                              <span className="text-violet-300">
                                المشرف ({user?.displayName || 'الإدارة'})
                              </span>
                            )}
                          </div>
                          <span className="text-slate-400">{formatBaghdadTime(msg.createdAt)}</span>
                        </div>

                        <p className="text-sm leading-7 whitespace-pre-wrap break-words">
                          {msg.content}
                        </p>
                      </div>
                    </div>
                  );
                })}

                {sending && (
                  <div className="flex justify-end">
                    <div className="max-w-[80%] rounded-2xl px-4 py-3 border bg-cyan-500/10 border-cyan-400/30 text-cyan-200 text-xs flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300 shrink-0" />
                      <span>{MONITORING_ASSISTANT_NAME} يراجع سجلات الفحوصات الحقيقية ويكتب الرد...</span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-4 border-t border-white/10 bg-[#070B16]/85 space-y-2.5"
          >
            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (input.trim() && !sending) {
                      void sendQuestion(input);
                    }
                  }
                }}
                placeholder="اسأل مساعد المراقبة الذكي... مثال: شنو سويت بآخر فحص؟ أو ليش ما أنشأت تذكرة للمشكلة المكررة؟"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#050812] border border-white/15 text-sm text-white focus:outline-none focus:border-cyan-400 resize-none"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="px-4 py-2.5 rounded-xl neon-btn-primary text-xs font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
              >
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>إرسال</span>
              </button>
            </div>
          </form>
        </section>

        <aside className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl glass-panel p-4 space-y-3 border border-white/10">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span>أسئلة سريعة للمراقبة</span>
            </h3>
            <div className="flex flex-col gap-1.5">
              {MONITORING_ASSISTANT_QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendQuestion(q)}
                  className="text-right px-3 py-2 rounded-xl bg-[#070B16]/80 hover:bg-cyan-500/15 border border-white/10 hover:border-cyan-400/35 text-xs text-slate-200 transition-colors disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl glass-panel p-4 space-y-3 border border-white/10">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Ticket className="w-4 h-4 text-sky-400" />
                <span>تذاكر أنشأها وكيل المراقبة</span>
              </h3>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {summary?.recentMonitoringTickets.length ?? 0}
              </span>
            </div>

            {!summary || summary.recentMonitoringTickets.length === 0 ? (
              <div className="p-3 rounded-xl bg-[#070B16]/70 border border-white/10 text-xs text-slate-400 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>لا توجد تذاكر مراقبة تلقائية مسجّلة حتى الآن.</span>
              </div>
            ) : (
              <div className="space-y-2 max-h-[260px] overflow-y-auto pl-0.5">
                {summary.recentMonitoringTickets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onOpenTicket(t.id)}
                    className="w-full text-right p-3 rounded-xl bg-[#070B16]/80 hover:bg-sky-500/10 border border-white/10 hover:border-sky-400/35 transition-colors space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-sky-300" dir="ltr">
                        {t.ticketCode}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                        <span>{getSupportStatusLabelAr(t.status)}</span>
                        <ExternalLink className="w-3 h-3 text-sky-400" />
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-white line-clamp-2">{t.subject}</div>
                    <div className="text-[10px] text-slate-400">
                      الأولوية: {getSupportPriorityLabelAr(t.priority)}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
