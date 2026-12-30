import { useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Gauge,
  Info,
  Loader2,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import {
  DABERHA_ULTRA_DESCRIPTION_AR,
  DABERHA_ULTRA_ENGINE_NAME,
  NVIDIA_NEMOTRON_ULTRA_MODEL,
  type NvidiaQuotaPolicyState,
} from '../utils/nvidiaUltraLogic';

export interface NvidiaUltraStatusPayload {
  configured: boolean;
  connected: boolean;
  keyValid: boolean;
  modelAvailable: boolean;
  modelId: string;
  baseUrl: string;
  quotaState: NvidiaQuotaPolicyState;
  remainingRequests: number | null;
  remainingTokens: number | null;
  quotaExhaustedUntilIso: string | null;
  billingRequired: boolean;
  avgLatencyMs: number | null;
  lastTtftMs: number | null;
  lastDurationMs: number | null;
  statusLabelAr: string;
  quotaNoteAr: string;
  errorAr: string | null;
  checkedAtIso: string;
}

export interface DaberhaUltraCardProps {
  status: NvidiaUltraStatusPayload | null;
  selected: boolean;
  disabled?: boolean;
  adminDisabled?: boolean;
  streaming?: boolean;
  streamPhase?: 'idle' | 'thinking' | 'generating' | 'imaging';
  error?: string | null;
  canRetry?: boolean;
  refreshing?: boolean;
  compact?: boolean;
  onSelect: () => void;
  onStop?: () => void;
  onRetry?: () => void;
  onRefreshStatus?: () => void;
}

export function DaberhaUltraCard({
  status,
  selected,
  disabled = false,
  adminDisabled = false,
  streaming = false,
  streamPhase = 'idle',
  error = null,
  canRetry = false,
  refreshing = false,
  compact = false,
  onSelect,
  onStop,
  onRetry,
  onRefreshStatus,
}: DaberhaUltraCardProps) {
  const { dir } = useI18n();
  const [detailsExpanded, setDetailsExpanded] = useState(true);

  const isConnected = Boolean(status?.connected && status?.modelAvailable && !status?.billingRequired && !adminDisabled);
  const modelAvailable = Boolean(status?.modelAvailable && !adminDisabled);
  const activeError =
    error ||
    (adminDisabled ? 'محرك DABERHA ULTRA متوقف حالياً من إعدادات الإدارة.' : status?.errorAr) ||
    null;

  const isProcessing = streaming && streamPhase === 'thinking';
  const isLiveStreaming = streaming && streamPhase === 'generating';
  const canSelectEngine = !disabled && isConnected;
  const showBody = !compact || detailsExpanded;

  const connectionTone = isConnected
    ? 'text-emerald-300 bg-emerald-500/12 border-emerald-400/30'
    : status?.quotaState === 'quota_exhausted' || status?.quotaState === 'billing_required'
      ? 'text-amber-300 bg-amber-500/12 border-amber-400/30'
      : 'text-rose-300 bg-rose-500/12 border-rose-400/30';

  const statusText = adminDisabled
    ? 'متوقف من الإدارة'
    : status?.statusLabelAr || 'جارٍ التحقق من الاتصال...';

  return (
    <div
      dir={dir}
      data-testid="daberha-ultra-card"
      className={`rounded-2xl border transition-all ${
        selected
          ? 'bg-gradient-to-br from-[#0B142A] via-[#0E1328] to-[#130E2A] border-sky-400/65 shadow-[0_14px_38px_-18px_rgba(56,189,248,0.45)]'
          : 'bg-[#090F20]/95 border-white/12 hover:border-sky-400/40'
      } ${compact ? 'p-3 sm:p-3.5 space-y-2.5' : 'p-4 sm:p-5 space-y-3.5'}`}
    >
      {/* Header Row: Stacks cleanly on mobile (flex-col sm:flex-row) so title never squeezes */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
          <div
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              selected
                ? 'bg-gradient-to-br from-sky-500/25 to-violet-500/25 border-sky-400/50 text-sky-300'
                : isConnected
                  ? 'bg-sky-500/12 border-sky-400/30 text-sky-300'
                  : 'bg-white/[0.04] border-white/10 text-slate-400'
            }`}
          >
            <Cpu className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h3 className="font-display font-extrabold text-sm sm:text-base text-white tracking-tight" dir="ltr">
                {DABERHA_ULTRA_ENGINE_NAME}
              </h3>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-400/35 text-violet-200">
                وضع Ultra
              </span>
              {selected && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/45 text-sky-200">
                  <Check className="w-3 h-3" />
                  <span>المحرك النشط</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 leading-5 mt-1">
              {DABERHA_ULTRA_DESCRIPTION_AR}
            </p>
          </div>
        </div>

        {/* Connection Status + Refresh + Optional Collapse Toggle */}
        <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0">
          <span
            data-testid="daberha-ultra-connection-status"
            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg border ${connectionTone}`}
          >
            {isConnected ? (
              <Wifi className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{statusText}</span>
          </span>

          <div className="flex items-center gap-1">
            {onRefreshStatus && (
              <button
                type="button"
                onClick={onRefreshStatus}
                disabled={refreshing}
                aria-label="تحديث حالة محرك DABERHA ULTRA"
                title="فحص حالة الاتصال والحصة الآن"
                className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-300 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-sky-400' : ''}`} />
              </button>
            )}

            {compact && (
              <button
                type="button"
                onClick={() => setDetailsExpanded((v) => !v)}
                aria-expanded={detailsExpanded}
                aria-label={detailsExpanded ? 'طي تفاصيل بطاقة DABERHA ULTRA' : 'عرض تفاصيل بطاقة DABERHA ULTRA'}
                title={detailsExpanded ? 'طي التفاصيل' : 'عرض التفاصيل'}
                className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-300 transition-colors"
              >
                {detailsExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Live Processing & Direct Streaming Indicators (Always visible when active; never reveals internal thinking) */}
      {(isProcessing || isLiveStreaming) && (
        <div
          aria-live="polite"
          data-testid="daberha-ultra-live-indicator"
          className="rounded-xl px-3 py-2 border border-sky-400/30 bg-gradient-to-l from-sky-500/12 via-indigo-500/10 to-violet-500/12 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 text-sky-100 font-medium">
            {isProcessing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 text-violet-300 animate-spin shrink-0" />
                <span>جارٍ معالجة الطلب بعمق في DABERHA ULTRA...</span>
              </>
            ) : (
              <>
                <Radio className="w-3.5 h-3.5 text-emerald-300 animate-pulse shrink-0" />
                <span>التوليد المباشر (Streaming) نشط الآن...</span>
              </>
            )}
          </div>
          <span className="text-[10px] font-mono text-sky-300/90" dir="ltr">
            {isProcessing ? 'PROCESSING' : 'LIVE STREAMING'}
          </span>
        </div>
      )}

      {showBody && (
        <>
          {/* Model Availability & Technical Specs Strip (readable full model ID without clipping) */}
          <div className="flex flex-wrap items-stretch gap-2 text-[11px]">
            <div className="flex-1 min-w-[165px] rounded-xl bg-[#060B17]/90 border border-white/[0.08] px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-slate-400 flex items-center gap-1.5 shrink-0">
                {modelAvailable ? (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                )}
                <span>توفر النموذج</span>
              </span>
              <strong className={modelAvailable ? 'text-emerald-300' : 'text-amber-300'}>
                {modelAvailable ? 'متوفر ونشط' : 'غير متاح حالياً'}
              </strong>
            </div>

            <div className="flex-[1.5] min-w-[235px] rounded-xl bg-[#060B17]/90 border border-white/[0.08] px-3 py-2 flex items-center justify-between gap-2 min-w-0">
              <span className="text-slate-400 flex items-center gap-1.5 shrink-0">
                <Activity className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>النموذج</span>
              </span>
              <span
                className="font-mono text-[10px] sm:text-[11px] text-sky-200 truncate"
                dir="ltr"
                title={status?.modelId || NVIDIA_NEMOTRON_ULTRA_MODEL}
              >
                {status?.modelId || NVIDIA_NEMOTRON_ULTRA_MODEL}
              </span>
            </div>

            <div className="flex-1 min-w-[165px] rounded-xl bg-[#060B17]/90 border border-white/[0.08] px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-slate-400 flex items-center gap-1.5 shrink-0">
                <Gauge className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <span>الأداء</span>
              </span>
              <span className="font-mono text-slate-200 tabular-nums whitespace-nowrap" dir="ltr">
                {status?.lastTtftMs
                  ? `TTFT ${(status.lastTtftMs / 1000).toFixed(2)}s`
                  : status?.avgLatencyMs
                    ? `${(status.avgLatencyMs / 1000).toFixed(2)}s`
                    : 'Streaming · 128K'}
              </span>
            </div>
          </div>

          {/* Honest Quota / Cost Policy Notice (Never claims unlimited free) */}
          <div className="flex items-start gap-2 text-[11px] text-slate-400 leading-5">
            <Info className="w-3.5 h-3.5 text-sky-400/90 shrink-0 mt-0.5" />
            <span>
              {status?.quotaNoteAr ||
                'يعمل عبر واجهة NVIDIA الرسمية ضمن الحصة المتاحة فقط (ليس مجانياً بلا حدود)، ويتوقف تلقائياً عند نفاد الحصة دون خصم مالي أو تحويل لمدفوع.'}
            </span>
          </div>

          {/* Clear Error Display */}
          {activeError && (
            <div
              role="alert"
              data-testid="daberha-ultra-error"
              className="daberha-alert rounded-xl bg-rose-500/10 border border-rose-400/35 px-3 py-2 text-xs text-rose-100 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-5">{activeError}</span>
            </div>
          )}

          {/* Action Buttons Row: Select Engine · Stop Answer · Retry */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.07]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canSelectEngine || selected}
                onClick={onSelect}
                data-testid="select-daberha-ultra-btn"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-bold transition-all ${
                  selected
                    ? 'bg-sky-500/20 border border-sky-400/50 text-sky-200 cursor-default'
                    : canSelectEngine
                      ? 'neon-btn-primary'
                      : 'bg-white/[0.04] border border-white/10 text-slate-500 cursor-not-allowed'
                }`}
              >
                {selected ? <Check className="w-3.5 h-3.5" /> : <Cpu className="w-3.5 h-3.5" />}
                <span>{selected ? 'مُختار حالياً (DABERHA ULTRA)' : 'اختيار DABERHA ULTRA'}</span>
              </button>

              {onStop && (
                <button
                  type="button"
                  disabled={!streaming}
                  onClick={onStop}
                  data-testid="daberha-ultra-stop-btn"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    streaming
                      ? 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-400/50 text-rose-100'
                      : 'bg-white/[0.03] border-white/10 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>إيقاف الإجابة</span>
                </button>
              )}

              {(onRetry || onRefreshStatus) && (
                <button
                  type="button"
                  disabled={streaming || (!canRetry && !onRefreshStatus)}
                  onClick={() => {
                    if (canRetry && onRetry) onRetry();
                    else onRefreshStatus?.();
                  }}
                  data-testid="daberha-ultra-retry-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl text-xs font-semibold bg-white/[0.04] hover:bg-violet-500/20 border border-white/12 hover:border-violet-400/40 text-slate-200 transition-colors disabled:opacity-45"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>إعادة المحاولة</span>
                </button>
              )}
            </div>

            <span className="text-[10px] font-mono text-slate-400 hidden sm:inline" dir="ltr">
              NVIDIA Nemotron 3 Ultra 550B
            </span>
          </div>
        </>
      )}
    </div>
  );
}
