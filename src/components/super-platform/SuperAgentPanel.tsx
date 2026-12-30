import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  MULTI_AGENT_ROSTER,
  SUPER_AGENT_MODES,
  type MultiAgentRoleId,
  type SuperAgentModeId,
} from '../../utils/superPlatformLogic';
import { parseJsonResponse } from '../../utils/safeJson';

interface AgentStepRecord {
  waveIndex: number;
  agentId: MultiAgentRoleId;
  agentNameAr: string;
  agentNameEn: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  output: string;
  engineUsed?: string;
  modelUsed?: string;
  durationMs: number;
  retries: number;
  error?: string;
}

interface QualityReviewSummary {
  passed: boolean;
  confidenceLabelAr: string;
  checkedAtIso: string;
  summaryAr: string;
  verifiedSourcesCount: number;
  failedStepsCount: number;
}

interface ResearchSource {
  title: string;
  url: string;
  snippet?: string;
  origin: string;
}

interface SavedRunItem {
  id: number;
  mode: SuperAgentModeId;
  status: string;
  goal: string;
  language: 'ar' | 'en';
  totalDurationMs: number;
  steps: AgentStepRecord[];
  sources: ResearchSource[];
  qualityReview: QualityReviewSummary | null;
  finalOutput: string | null;
  errorMessage: string | null;
  updatedAt: string;
}

interface SuperAgentPanelProps {
  uiLang: 'ar' | 'en';
  onOpenAuth: (mode: 'login' | 'register') => void;
}

export function SuperAgentPanel({ uiLang, onOpenAuth }: SuperAgentPanelProps) {
  const { user, apiFetch, getAuthToken } = useAuth();
  const [mode, setMode] = useState<SuperAgentModeId>('smart');
  const [selectedAgents, setSelectedAgents] = useState<MultiAgentRoleId[]>([
    'planning',
    'data',
    'review',
  ]);
  const [goal, setGoal] = useState('');
  const [running, setRunning] = useState(false);
  const [statusLog, setStatusLog] = useState<string[]>([]);
  const [steps, setSteps] = useState<AgentStepRecord[]>([]);
  const [sources, setSources] = useState<ResearchSource[]>([]);
  const [qualityReview, setQualityReview] = useState<QualityReviewSummary | null>(null);
  const [finalOutput, setFinalOutput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeRunId, setActiveRunId] = useState<number | null>(null);
  const [savedRuns, setSavedRuns] = useState<SavedRunItem[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const isEn = uiLang === 'en';

  const loadSavedRuns = useCallback(async () => {
    if (!user) {
      setSavedRuns([]);
      return;
    }
    setLoadingRuns(true);
    try {
      const res = await apiFetch('/api/super/agent/runs');
      const parsed = await parseJsonResponse<{ runs: SavedRunItem[] }>(res, 'تعذّر تحميل المهام.');
      if (parsed.ok && parsed.data) {
        setSavedRuns(parsed.data.runs || []);
      }
    } finally {
      setLoadingRuns(false);
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void loadSavedRuns();
  }, [loadSavedRuns]);

  const handleModeSelect = (nextMode: SuperAgentModeId) => {
    setMode(nextMode);
    const spec = SUPER_AGENT_MODES.find((m) => m.id === nextMode);
    if (spec) {
      setSelectedAgents([...spec.defaultAgents]);
    }
  };

  const toggleAgent = (id: MultiAgentRoleId) => {
    setSelectedAgents((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((a) => a !== id)
          : prev
        : [...prev, id]
    );
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
  };

  const handleExecute = async () => {
    if (!goal.trim() || running) return;
    setRunning(true);
    setErrorMsg(null);
    setStatusLog([isEn ? 'Building execution plan...' : 'جارٍ تحليل الهدف وبناء خطة التنفيذ...']);
    setSteps([]);
    setSources([]);
    setQualityReview(null);
    setFinalOutput('');
    setActiveRunId(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const token = await getAuthToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch('/api/super/agent/run-stream', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        signal: controller.signal,
        body: JSON.stringify({
          goal: goal.trim(),
          mode,
          requestedAgents: selectedAgents,
          language: uiLang,
        }),
      });

      if (!res.ok || !res.body) {
        const errParsed = await parseJsonResponse(res, 'تعذّر بدء تنفيذ الوكيل الذكي.');
        setErrorMsg(errParsed.errorAr || 'تعذّر بدء تنفيذ الوكيل الذكي.');
        setRunning(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;

          try {
            const evt = JSON.parse(payload) as {
              type: string;
              runId?: number;
              message?: string;
              agentId?: MultiAgentRoleId;
              agentNameAr?: string;
              step?: AgentStepRecord;
              result?: {
                runId: number | null;
                steps: AgentStepRecord[];
                sources: ResearchSource[];
                qualityReview: QualityReviewSummary;
                finalOutput: string;
                errorMessage?: string | null;
              };
            };

            if (evt.runId) setActiveRunId(evt.runId);
            if (evt.type === 'plan_ready' && evt.message) {
              setStatusLog((prev) => [...prev, evt.message!]);
            } else if (evt.type === 'wave_start' && evt.message) {
              setStatusLog((prev) => [...prev, evt.message!]);
            } else if (evt.type === 'agent_start' && evt.agentNameAr) {
              setStatusLog((prev) => [...prev, `تشغيل ${evt.agentNameAr}...`]);
            } else if ((evt.type === 'agent_done' || evt.type === 'agent_error') && evt.step) {
              const incoming = evt.step;
              setSteps((prev) => {
                const idx = prev.findIndex((s) => s.agentId === incoming.agentId);
                if (idx >= 0) {
                  const next = [...prev];
                  next[idx] = incoming;
                  return next;
                }
                return [...prev, incoming];
              });
            } else if (evt.type === 'complete' && evt.result) {
              setSteps(evt.result.steps || []);
              setSources(evt.result.sources || []);
              setQualityReview(evt.result.qualityReview || null);
              setFinalOutput(evt.result.finalOutput || '');
              if (evt.result.errorMessage) setErrorMsg(evt.result.errorMessage);
            } else if (evt.type === 'error' && evt.message) {
              setErrorMsg(evt.message);
            }
          } catch {
            // ignore malformed SSE keepalive
          }
        }
      }

      if (user) {
        void loadSavedRuns();
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg('تعذّر الاتصال بخادم الوكيل الذكي حالياً.');
      } else {
        setStatusLog((prev) => [...prev, 'تم إيقاف المهمة بناءً على طلبك — يمكنك استكمالها من سجل المهام.']);
        if (user) void loadSavedRuns();
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  const handleResumeRun = async (runId: number) => {
    if (running) return;
    setRunning(true);
    setErrorMsg(null);
    setStatusLog([isEn ? 'Resuming saved mission...' : 'جارٍ استكمال المهمة المحفوظة...']);
    try {
      const res = await apiFetch(`/api/super/agent/runs/${runId}/resume`, {
        method: 'POST',
      });
      const parsed = await parseJsonResponse<{
        runId: number | null;
        goal: string;
        steps: AgentStepRecord[];
        sources: ResearchSource[];
        qualityReview: QualityReviewSummary;
        finalOutput: string;
        errorMessage?: string | null;
      }>(res, 'تعذّر استكمال المهمة.');
      if (!parsed.ok || !parsed.data) {
        setErrorMsg(parsed.errorAr || 'تعذّر استكمال المهمة.');
        return;
      }
      setActiveRunId(parsed.data.runId);
      setGoal(parsed.data.goal);
      setSteps(parsed.data.steps || []);
      setSources(parsed.data.sources || []);
      setQualityReview(parsed.data.qualityReview || null);
      setFinalOutput(parsed.data.finalOutput || '');
      if (parsed.data.errorMessage) setErrorMsg(parsed.data.errorMessage);
      void loadSavedRuns();
    } finally {
      setRunning(false);
    }
  };

  const handleDeleteRun = async (runId: number) => {
    const res = await apiFetch(`/api/super/agent/runs/${runId}`, { method: 'DELETE' });
    if (res.ok) {
      setSavedRuns((prev) => prev.filter((r) => r.id !== runId));
      if (activeRunId === runId) setActiveRunId(null);
    }
  };

  const handleOpenSavedRun = (run: SavedRunItem) => {
    setActiveRunId(run.id);
    setGoal(run.goal);
    setMode(run.mode);
    setSteps(run.steps || []);
    setSources(run.sources || []);
    setQualityReview(run.qualityReview);
    setFinalOutput(run.finalOutput || '');
    setErrorMsg(run.errorMessage);
  };

  const handleCopy = async () => {
    if (!finalOutput) return;
    await navigator.clipboard.writeText(finalOutput);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadMd = () => {
    if (!finalOutput) return;
    const blob = new Blob([finalOutput], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daberha-super-agent-${activeRunId || Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Main Execution Column */}
      <div className="xl:col-span-8 space-y-5">
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Bot className="w-5 h-5 text-cyan-400" />
                <span>{isEn ? 'DABERHA Super Agent & Multi-Agent Team' : 'الوكيل الذكي الرئيسي وفريق الوكلاء المتخصصين'}</span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {isEn
                  ? 'Automatic planning, parallel specialist waves, live research, quality review, and resumable state.'
                  : 'تخطيط تلقائي، تنفيذ موازٍ للوكلاء بدون تكرار، بحث حي، مراجعة جودة قبل التسليم، وحفظ حالة المهمة للاستكمال.'}
              </p>
            </div>
          </div>

          {/* 5 Execution Modes */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">
              {isEn ? 'Execution Mode' : 'وضع التنفيذ (5 أوضاع)'}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {SUPER_AGENT_MODES.map((m) => {
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleModeSelect(m.id)}
                    className={`text-start p-3 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-cyan-500/10 border-cyan-400/60 text-white'
                        : 'bg-[#070C18] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold leading-snug">
                      {isEn ? m.nameEn : m.nameAr.split(' (')[0]}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                      {isEn ? m.descriptionEn : m.descriptionAr}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 8 Specialized Agents Selector */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-slate-300">
                {isEn ? 'Active Specialist Agents (Parallel Waves)' : 'فريق الوكلاء المشاركين (8 وكلاء متخصصين)'}
              </label>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {selectedAgents.length} / {MULTI_AGENT_ROSTER.length}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {MULTI_AGENT_ROSTER.map((agent) => {
                const checked = selectedAgents.includes(agent.id);
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => toggleAgent(agent.id)}
                    className={`text-start px-2.5 py-2 rounded-lg border text-[11px] leading-snug transition-colors cursor-pointer ${
                      checked
                        ? 'bg-slate-800/90 border-cyan-400/50 text-white'
                        : 'bg-[#070C18] border-slate-800/80 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="font-semibold flex items-center justify-between gap-1.5">
                      <span>{isEn ? agent.nameEn : agent.nameAr}</span>
                      <span className="text-[10px] text-cyan-400/80 tabular-nums shrink-0">W{agent.wave}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Goal Input */}
          <div>
            <label htmlFor="super-agent-goal" className="block text-xs font-semibold text-slate-300 mb-2">
              {isEn ? 'Mission Goal or Complex Task' : 'الهدف أو المهمة المعقّدة'}
            </label>
            <textarea
              id="super-agent-goal"
              rows={4}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder={
                isEn
                  ? 'Describe your goal clearly (e.g., Build a launch plan, technical architecture, and security checklist for an Arabic SaaS product)...'
                  : 'مثال: صمّم خطة إطلاق تقنية وتسويقية متكاملة لمتجر إلكتروني عراقي مع البنية البرمجية وفحص الأمان ومؤشرات الأداء...'
              }
              className="w-full rounded-lg bg-[#070C18] border border-slate-800 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
            />
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-3">
            {!running ? (
              <button
                type="button"
                onClick={handleExecute}
                disabled={goal.trim().length < 3}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>{isEn ? 'Run Super Agent' : 'تشغيل الوكيل الذكي'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-500/90 hover:bg-rose-500 text-white font-bold text-sm transition-colors cursor-pointer"
              >
                <Square className="w-4 h-4" />
                <span>{isEn ? 'Pause / Stop' : 'إيقاف مؤقت (حفظ للاستكمال)'}</span>
              </button>
            )}

            {running && (
              <span className="inline-flex items-center gap-2 text-xs text-cyan-300">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{statusLog[statusLog.length - 1] || 'جارٍ التنفيذ...'}</span>
              </span>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Live Progress Waves & Steps */}
        {steps.length > 0 && (
          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span>{isEn ? 'Multi-Agent Execution Trace' : 'سير تنفيذ الوكلاء والمراحل'}</span>
            </h3>
            <div className="space-y-2.5">
              {steps.map((step) => (
                <details
                  key={step.agentId}
                  className="rounded-lg border border-slate-800 bg-[#070C18] overflow-hidden"
                >
                  <summary className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 cursor-pointer text-xs text-slate-200">
                    <div className="flex items-center gap-2">
                      {step.status === 'completed' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                      <span className="font-bold">
                        {isEn ? step.agentNameEn : step.agentNameAr}
                      </span>
                      <span className="text-slate-500">· Wave {step.waveIndex + 1}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-slate-400 tabular-nums">
                      {step.engineUsed && <span>{step.engineUsed}</span>}
                      <span>{(step.durationMs / 1000).toFixed(1)}s</span>
                    </div>
                  </summary>
                  <div className="px-4 pb-4 pt-2 border-t border-slate-800/80 text-xs text-slate-300 whitespace-pre-wrap leading-7">
                    {step.error ? `خطأ: ${step.error}` : step.output}
                  </div>
                </details>
              ))}
            </div>
          </div>
        )}

        {/* Quality Review + Final Deliverable */}
        {finalOutput && (
          <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className={`w-5 h-5 ${
                    qualityReview?.passed ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                />
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {isEn ? 'Final Verified Deliverable' : 'النتيجة النهائية المُدقَّقة'}
                  </h3>
                  {qualityReview && (
                    <p className="text-[11px] text-slate-400">{qualityReview.summaryAr}</p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-200 hover:border-slate-600 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copied ? (isEn ? 'Copied' : 'تم النسخ') : isEn ? 'Copy' : 'نسخ'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadMd}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-200 hover:border-slate-600 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Export MD' : 'تصدير Markdown'}</span>
                </button>
              </div>
            </div>

            <div className="text-sm text-slate-200 whitespace-pre-wrap leading-8">
              {finalOutput}
            </div>

            {sources.length > 0 && (
              <div className="pt-4 border-t border-slate-800 space-y-2">
                <h4 className="text-xs font-bold text-slate-300">
                  {isEn ? 'Verified Live Sources' : `المصادر الموثقة (${sources.length})`}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {sources.map((src, i) => (
                    <a
                      key={`${src.url}-${i}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#070C18] border border-slate-800 hover:border-cyan-400/50 text-xs text-cyan-300 truncate"
                    >
                      <span className="truncate">{src.title || src.url}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Saved Resumable Runs Sidebar */}
      <aside className="xl:col-span-4 space-y-4">
        <div className="rounded-xl bg-[#0B1120] border border-slate-800/90 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">
              {isEn ? 'Saved & Resumable Missions' : 'سجل المهام المحفوظة (قابل للاستكمال)'}
            </h3>
            {user && (
              <button
                type="button"
                onClick={() => void loadSavedRuns()}
                className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                {isEn ? 'Refresh' : 'تحديث'}
              </button>
            )}
          </div>

          {!user ? (
            <div className="rounded-lg bg-[#070C18] border border-slate-800 p-4 text-xs text-slate-400 space-y-3">
              <p>
                {isEn
                  ? 'Sign in to automatically persist Super Agent runs, resume paused tasks, and inject Smart Memory.'
                  : 'سجّل الدخول لحفظ مهام الوكيل الذكي تلقائياً واستكمالها لاحقاً وربطها بالذاكرة الذكية.'}
              </p>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {isEn ? 'Sign In' : 'تسجيل الدخول'}
              </button>
            </div>
          ) : loadingRuns ? (
            <div className="py-8 flex justify-center text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : savedRuns.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              {isEn ? 'No saved runs yet.' : 'لا توجد مهام محفوظة بعد.'}
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[600px] overflow-y-auto pe-1">
              {savedRuns.map((run) => (
                <div
                  key={run.id}
                  className={`rounded-lg border p-3 space-y-2 transition-colors ${
                    activeRunId === run.id
                      ? 'bg-slate-900 border-cyan-500/50'
                      : 'bg-[#070C18] border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleOpenSavedRun(run)}
                    className="w-full text-start cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-slate-100 line-clamp-2">
                      {run.goal}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                      <span>{run.mode} · {run.status}</span>
                      <span>{(run.totalDurationMs / 1000).toFixed(1)}s</span>
                    </div>
                  </button>
                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-800/70">
                    <button
                      type="button"
                      onClick={() => void handleResumeRun(run.id)}
                      disabled={running}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-cyan-300 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{isEn ? 'Resume' : 'استكمال'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRun(run.id)}
                      aria-label="حذف المهمة"
                      className="p-1 rounded text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
