import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  History,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseJsonResponse } from '../utils/safeJson';
import type {
  ExportedIssue,
  InaccessibleSourceRecord,
  InspectedSourceRecord,
  IssueExportSummary,
  IssueSeverity,
} from '../utils/issueExporterLogic';

interface SavedReportMeta {
  id: string;
  fileName: string;
  latestFileName: string;
  generatedAtIso: string;
  sizeBytes: number;
  sha256: string;
  scanEnvironment: string;
  summary: IssueExportSummary;
}

interface ExportJobState {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  progressPercent: number;
  currentStepIndex: number;
  totalSteps: number;
  currentSourceAr: string;
  currentSourceEn: string;
  startedAtIso: string;
  completedAtIso: string | null;
  sources: InspectedSourceRecord[];
  inaccessibleSources: InaccessibleSourceRecord[];
  summary: IssueExportSummary | null;
  topIssuesPreview: ExportedIssue[];
  reportMeta: SavedReportMeta | null;
  errorMessage: string | null;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ar-IQ', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

const SEVERITY_TEXT_CLASS: Record<IssueSeverity, string> = {
  Critical: 'text-rose-400 font-semibold',
  High: 'text-orange-300 font-semibold',
  Medium: 'text-amber-300 font-medium',
  Low: 'text-sky-300',
  Warning: 'text-slate-300',
};

export function AdminIssuesExporterSection() {
  const { apiFetch } = useAuth();

  const [job, setJob] = useState<ExportJobState | null>(null);
  const [savedReports, setSavedReports] = useState<SavedReportMeta[]>([]);
  const [latestExists, setLatestExists] = useState(false);
  const [finalFixReportExists, setFinalFixReportExists] = useState(false);
  const [loadingReports, setLoadingReports] = useState(true);
  const [starting, setStarting] = useState(false);
  const [downloadingFile, setDownloadingFile] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeSubView, setActiveSubView] = useState<'summary' | 'sources' | 'archive'>('summary');

  const pollTimerRef = useRef<number | null>(null);
  const autoDownloadedJobIdRef = useRef<string | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadSavedReports = useCallback(async () => {
    setLoadingReports(true);
    try {
      const res = await apiFetch('/api/admin/issues-exporter/reports');
      const parsed = await parseJsonResponse<{
        latestExists?: boolean;
        finalFixReportExists?: boolean;
        reports?: SavedReportMeta[];
      }>(res);
      if (parsed.ok && parsed.data) {
        setLatestExists(Boolean(parsed.data.latestExists));
        setFinalFixReportExists(Boolean(parsed.data.finalFixReportExists));
        setSavedReports(parsed.data.reports || []);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingReports(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadSavedReports();
    return () => stopPolling();
  }, [loadSavedReports, stopPolling]);

  const triggerTxtDownload = useCallback(
    async (fileName?: string, customEndpoint?: string) => {
      const targetName = fileName || 'DABERHA_AI_COMPLETE_ISSUES_REPORT.txt';
      const endpoint =
        customEndpoint ||
        (fileName
          ? `/api/admin/issues-exporter/download/${encodeURIComponent(fileName)}`
          : '/api/admin/issues-exporter/download');

      setDownloadingFile(targetName);
      setError(null);
      try {
        const res = await apiFetch(endpoint);
        if (!res.ok) {
          const parsed = await parseJsonResponse<{ error?: string }>(res, 'تعذّر تنزيل ملف التقرير.');
          setError(parsed.errorAr || 'تعذّر تنزيل ملف التقرير.');
          return false;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = targetName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        return true;
      } catch {
        setError('حدث خطأ أثناء تنزيل ملف TXT.');
        return false;
      } finally {
        setDownloadingFile(null);
      }
    },
    [apiFetch]
  );

  const startPollingJob = useCallback(
    (jobId: string) => {
      stopPolling();

      const pollOnce = async () => {
        try {
          const res = await apiFetch(`/api/admin/issues-exporter/jobs/${encodeURIComponent(jobId)}`);
          const parsed = await parseJsonResponse<{ ok?: boolean; job?: ExportJobState; error?: string }>(res);
          if (!parsed.ok || !parsed.data?.job) {
            return;
          }
          const nextJob = parsed.data.job;
          setJob(nextJob);

          if (nextJob.status === 'completed') {
            stopPolling();
            void loadSavedReports();
            if (autoDownloadedJobIdRef.current !== nextJob.jobId) {
              autoDownloadedJobIdRef.current = nextJob.jobId;
              const downloaded = await triggerTxtDownload();
              setNotice(
                downloaded
                  ? 'اكتمل فحص المصادر المتاحة وتم توليد وتنزيل الملف DABERHA_AI_COMPLETE_ISSUES_REPORT.txt بنجاح (مع الاحتفاظ بالتقارير السابقة).'
                  : 'اكتمل فحص المصادر وتم حفظ التقرير؛ يمكنك تنزيله مباشرة من الزر أدناه.'
              );
            }
          } else if (nextJob.status === 'failed') {
            stopPolling();
            setError(nextJob.errorMessage || 'تعذّر إكمال عملية التصدير.');
          }
        } catch {
          // Transient poll glitch — retry on next interval
        }
      };

      void pollOnce();
      pollTimerRef.current = window.setInterval(() => {
        void pollOnce();
      }, 450);
    },
    [apiFetch, loadSavedReports, stopPolling, triggerTxtDownload]
  );

  const handleStartExport = async () => {
    setStarting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/issues-exporter/start', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const parsed = await parseJsonResponse<{ ok?: boolean; job?: ExportJobState; error?: string }>(
        res,
        'تعذّر بدء عملية فحص وتصدير الأخطاء.'
      );
      if (!parsed.ok || !parsed.data?.job) {
        setError(parsed.errorAr || 'تعذّر بدء عملية فحص وتصدير الأخطاء.');
        return;
      }
      setJob(parsed.data.job);
      startPollingJob(parsed.data.job.jobId);
    } catch {
      setError('تعذّر الاتصال بالخادم لبدء فحص الأخطاء.');
    } finally {
      setStarting(false);
    }
  };

  const activeSummary: IssueExportSummary | null =
    job?.summary ?? (savedReports.length > 0 ? savedReports[0].summary : null);
  const isScanning = starting || job?.status === 'running';

  return (
    <section
      data-testid="admin-issues-exporter-section"
      className="space-y-6"
      aria-label="DABERHA AI Complete Error & Issue Exporter"
    >
      {/* Top Action Header */}
      <div className="rounded-2xl glass-panel p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>أداة إدارية حصرية</span>
              <span aria-hidden="true">·</span>
              <span>وضع القراءة فقط (Read-Only)</span>
              <span aria-hidden="true">·</span>
              <span>حجب تلقائي للأسرار وبيانات المستخدمين [REDACTED]</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white">
              DABERHA AI – Complete Error &amp; Issue Exporter
            </h2>
            <p className="text-sm text-slate-300/90 max-w-3xl leading-relaxed">
              فحص شامل لـ 17 مصدراً فعلياً داخل المشروع وقاعدة البيانات والملفات وسجلات الاختبارات، وتوليد ملف
              نصي واحد <span className="font-mono text-sky-300">DABERHA_AI_COMPLETE_ISSUES_REPORT.txt</span>{' '}
              قابل للتنزيل والمشاركة دون تعديل أي بيانات أو حذف التقارير السابقة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              data-testid="export-all-issues-txt-btn"
              disabled={isScanning}
              onClick={() => void handleStartExport()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl neon-btn-primary text-sm font-semibold whitespace-nowrap disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              {isScanning ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <FileText className="w-4 h-4 shrink-0" />
              )}
              <span>تصدير تقرير جميع الأخطاء TXT</span>
            </button>

            {latestExists && (
              <button
                type="button"
                data-testid="download-latest-issues-txt-btn"
                disabled={downloadingFile !== null}
                onClick={() => void triggerTxtDownload()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl neon-btn-glass text-xs font-semibold text-sky-200 hover:text-white whitespace-nowrap disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                {downloadingFile === 'DABERHA_AI_COMPLETE_ISSUES_REPORT.txt' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Download className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>تنزيل آخر تقرير محفوظ</span>
              </button>
            )}

            {finalFixReportExists && (
              <button
                type="button"
                data-testid="download-final-fix-report-txt-btn"
                disabled={downloadingFile !== null}
                onClick={() =>
                  void triggerTxtDownload(
                    'DABERHA_AI_FINAL_ERROR_FIX_REPORT.txt',
                    '/api/admin/issues-exporter/final-fix-report'
                  )
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 hover:text-white whitespace-nowrap disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                {downloadingFile === 'DABERHA_AI_FINAL_ERROR_FIX_REPORT.txt' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>تنزيل تقرير الإصلاح النهائي TXT</span>
              </button>
            )}
          </div>
        </div>

        {/* Live Scan Progress Bar */}
        {job && (
          <div
            data-testid="issues-exporter-progress"
            data-export-status={job.status}
            className="pt-4 border-t border-white/10 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-200 font-medium inline-flex items-center gap-2">
                {job.status === 'running' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                ) : job.status === 'completed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                )}
                <span>{job.currentSourceAr}</span>
              </span>
              <span className="font-mono tabular-nums text-sky-300 font-semibold" data-testid="issues-exporter-percent">
                {job.progressPercent}% ({job.currentStepIndex}/{job.totalSteps})
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  job.status === 'failed'
                    ? 'bg-rose-500'
                    : job.status === 'completed'
                      ? 'bg-emerald-400'
                      : 'bg-sky-400'
                }`}
                style={{ width: `${Math.max(2, Math.min(100, job.progressPercent))}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            role="status"
            data-testid="issues-exporter-success-notice"
            className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* Executive Summary Metrics Strip */}
      {activeSummary && (
        <div
          data-testid="issues-exporter-summary"
          className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3"
        >
          <div className="rounded-xl glass-panel p-4">
            <div className="text-[11px] text-slate-400">أخطاء مؤكدة</div>
            <div className="font-display text-2xl font-bold text-rose-300 mt-1 tabular-nums">
              {activeSummary.confirmedErrorsCount}
            </div>
          </div>
          <div className="rounded-xl glass-panel p-4">
            <div className="text-[11px] text-slate-400">تحذيرات وملاحظات</div>
            <div className="font-display text-2xl font-bold text-amber-300 mt-1 tabular-nums">
              {activeSummary.warningsCount}
            </div>
          </div>
          <div className="rounded-xl glass-panel p-4">
            <div className="text-[11px] text-slate-400">تعذر التحقق منها</div>
            <div className="font-display text-2xl font-bold text-slate-200 mt-1 tabular-nums">
              {activeSummary.unverifiedCount}
            </div>
          </div>
          <div className="rounded-xl glass-panel p-4">
            <div className="text-[11px] text-slate-400">Critical</div>
            <div className="font-display text-2xl font-bold text-rose-400 mt-1 tabular-nums">
              {activeSummary.bySeverity.Critical}
            </div>
          </div>
          <div className="rounded-xl glass-panel p-4">
            <div className="text-[11px] text-slate-400">High</div>
            <div className="font-display text-2xl font-bold text-orange-300 mt-1 tabular-nums">
              {activeSummary.bySeverity.High}
            </div>
          </div>
          <div className="rounded-xl glass-panel p-4">
            <div className="text-[11px] text-slate-400">Medium</div>
            <div className="font-display text-2xl font-bold text-amber-200 mt-1 tabular-nums">
              {activeSummary.bySeverity.Medium}
            </div>
          </div>
          <div className="rounded-xl glass-panel p-4">
            <div className="text-[11px] text-slate-400">Low / Warning</div>
            <div className="font-display text-2xl font-bold text-sky-300 mt-1 tabular-nums">
              {activeSummary.bySeverity.Low + activeSummary.bySeverity.Warning}
            </div>
          </div>
          <div className="rounded-xl glass-panel p-4">
            <div className="text-[11px] text-slate-400">المصادر المفحوصة</div>
            <div className="font-display text-2xl font-bold text-emerald-300 mt-1 tabular-nums">
              {activeSummary.sourcesCompleted}/{activeSummary.sourcesTotal}
            </div>
          </div>
        </div>
      )}

      {/* Segmented Sub-View Selector */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 pb-3">
        <button
          type="button"
          onClick={() => setActiveSubView('summary')}
          className={`px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
            activeSubView === 'summary' ? 'neon-btn-primary font-semibold' : 'neon-btn-glass text-slate-300 hover:text-white'
          }`}
        >
          ملخص النتائج والمشاكل المرصودة
        </button>
        <button
          type="button"
          onClick={() => setActiveSubView('sources')}
          className={`px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
            activeSubView === 'sources' ? 'neon-btn-primary font-semibold' : 'neon-btn-glass text-slate-300 hover:text-white'
          }`}
        >
          المصادر المفحوصة وغير المتاحة
        </button>
        <button
          type="button"
          onClick={() => setActiveSubView('archive')}
          className={`px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
            activeSubView === 'archive' ? 'neon-btn-primary font-semibold' : 'neon-btn-glass text-slate-300 hover:text-white'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>سجل التقارير المحفوظة ({savedReports.length})</span>
        </button>
      </div>

      {/* Sub-View 1: Top Findings Preview */}
      {activeSubView === 'summary' && (
        <div className="rounded-2xl glass-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-white">
              أبرز المشاكل والتحذيرات المرصودة في آخر فحص
            </h3>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>جميع القيم الحساسة مستبدلة بـ [REDACTED]</span>
            </div>
          </div>

          {!job && savedReports.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-slate-300">لم يتم تشغيل فحص تصدير الأخطاء بعد في هذه الجلسة.</p>
              <p className="text-xs text-slate-500">
                اضغط على زر «تصدير تقرير جميع الأخطاء TXT» بالأعلى لبدء الفحص الشامل وتنزيل الملف مباشرة.
              </p>
            </div>
          ) : job && job.topIssuesPreview.length === 0 && job.status === 'completed' ? (
            <p className="text-sm text-emerald-300 py-6">
              لم تُرصد أي أخطاء أو تحذيرات في المصادر المتاحة ضمن هذا الفحص.
            </p>
          ) : job && job.topIssuesPreview.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="pb-2.5 pl-3">#</th>
                    <th className="pb-2.5 pl-3">الخطورة</th>
                    <th className="pb-2.5 pl-3">النوع</th>
                    <th className="pb-2.5 pl-3">التصنيف</th>
                    <th className="pb-2.5 pl-3">العنوان</th>
                    <th className="pb-2.5 pl-3">الملف</th>
                    <th className="pb-2.5">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {job.topIssuesPreview.map((issue, idx) => (
                    <tr key={`${issue.fingerprint || issue.title}-${idx}`} className="text-slate-200 hover:bg-white/[0.02]">
                      <td className="py-2.5 pl-3 font-mono tabular-nums text-slate-400">
                        {issue.serialNumber ?? idx + 1}
                      </td>
                      <td className={`py-2.5 pl-3 whitespace-nowrap ${SEVERITY_TEXT_CLASS[issue.severity]}`}>
                        {issue.severity}
                      </td>
                      <td className="py-2.5 pl-3 whitespace-nowrap text-slate-300">
                        {issue.isConfirmedError ? 'خطأ مؤكد' : 'تحذير'}
                      </td>
                      <td className="py-2.5 pl-3 whitespace-nowrap text-slate-400">{issue.category}</td>
                      <td className="py-2.5 pl-3 max-w-md truncate" title={issue.title}>
                        {issue.title}
                      </td>
                      <td className="py-2.5 pl-3 font-mono text-[11px] text-sky-300/90 whitespace-nowrap" dir="ltr">
                        {issue.file}
                        {issue.line !== null ? `:${issue.line}` : ''}
                      </td>
                      <td className="py-2.5 whitespace-nowrap text-slate-300">{issue.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-4">
              يوجد {savedReports.length} تقرير محفوظ في الأرشيف. اضغط على «تصدير تقرير جميع الأخطاء TXT» لتوليد تقرير محدّث وعرض معاينة تفصيلية، أو نزّل آخر تقرير محفوظ مباشرة.
            </p>
          )}
        </div>
      )}

      {/* Sub-View 2: Inspected & Inaccessible Sources */}
      {activeSubView === 'sources' && (
        <div className="space-y-5">
          <div className="rounded-2xl glass-panel p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-white">المصادر التي تم فحصها فعلياً</h3>
            {!job || job.sources.length === 0 ? (
              <p className="text-xs text-slate-400">شغّل الفحص لعرض تفاصيل الـ 17 مصدراً.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="pb-2.5 pl-3">المصدر</th>
                      <th className="pb-2.5 pl-3">البيئة</th>
                      <th className="pb-2.5 pl-3">الحالة</th>
                      <th className="pb-2.5 pl-3">أخطاء</th>
                      <th className="pb-2.5 pl-3">تحذيرات</th>
                      <th className="pb-2.5 pl-3">المدة</th>
                      <th className="pb-2.5">ملاحظة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {job.sources.map((src) => (
                      <tr key={src.id} className="text-slate-200">
                        <td className="py-2.5 pl-3 font-medium whitespace-nowrap">{src.nameAr}</td>
                        <td className="py-2.5 pl-3 text-slate-400 whitespace-nowrap">{src.environment}</td>
                        <td className="py-2.5 pl-3 whitespace-nowrap">
                          {src.status === 'failed' ? (
                            <span className="text-rose-400">فشل جزئي</span>
                          ) : (
                            <span className="text-emerald-300">مكتمل</span>
                          )}
                        </td>
                        <td className="py-2.5 pl-3 font-mono tabular-nums text-rose-300">{src.errorsFound}</td>
                        <td className="py-2.5 pl-3 font-mono tabular-nums text-amber-300">{src.warningsFound}</td>
                        <td className="py-2.5 pl-3 font-mono tabular-nums text-slate-400">{src.durationMs}ms</td>
                        <td className="py-2.5 text-slate-300">{src.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {job && job.inaccessibleSources.length > 0 && (
            <div className="rounded-2xl glass-panel p-5 space-y-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <h3 className="font-display text-base font-bold text-white">
                  المصادر التي تعذر الوصول إليها من بيئة الفحص الحالية
                </h3>
              </div>
              <ul className="divide-y divide-white/[0.06] text-xs">
                {job.inaccessibleSources.map((src) => (
                  <li key={src.nameEn} className="py-2.5 flex flex-col gap-1">
                    <div className="text-slate-200 font-medium">
                      {src.nameAr}{' '}
                      <span className="text-slate-500 font-normal">({src.environment})</span>
                    </div>
                    <div className="text-slate-400">{src.reason}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Sub-View 3: Non-Destructive Saved Report Archive */}
      {activeSubView === 'archive' && (
        <div className="rounded-2xl glass-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-white">
                سجل التقارير المحفوظة (لا يتم حذف التقارير السابقة تلقائياً)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                كل عملية تصدير تحدّث الملف الرئيسي وتحفظ نسخة مؤرشفة مستقلة بالتاريخ والوقت.
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Lock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>تنزيل حصري للمسؤولين</span>
            </div>
          </div>

          {loadingReports ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
              <span>جارٍ تحميل سجل التقارير...</span>
            </div>
          ) : savedReports.length === 0 ? (
            <p className="text-xs text-slate-400 py-6">لا توجد تقارير مؤرشفة بعد.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs" data-testid="saved-reports-archive-table">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="pb-2.5 pl-3">اسم الملف المؤرشف</th>
                    <th className="pb-2.5 pl-3">التاريخ والوقت</th>
                    <th className="pb-2.5 pl-3">الحجم</th>
                    <th className="pb-2.5 pl-3">أخطاء / تحذيرات</th>
                    <th className="pb-2.5">تنزيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {savedReports.map((rep) => (
                    <tr key={rep.fileName} className="text-slate-200">
                      <td className="py-2.5 pl-3 font-mono text-[11px] text-sky-300" dir="ltr">
                        {rep.fileName}
                      </td>
                      <td className="py-2.5 pl-3 tabular-nums text-slate-300">
                        {formatDateTime(rep.generatedAtIso)}
                      </td>
                      <td className="py-2.5 pl-3 font-mono tabular-nums text-slate-400">
                        {formatBytes(rep.sizeBytes)}
                      </td>
                      <td className="py-2.5 pl-3 tabular-nums">
                        <span className="text-rose-300">{rep.summary.confirmedErrorsCount} خطأ</span>
                        <span className="text-slate-500 mx-1.5">·</span>
                        <span className="text-amber-300">{rep.summary.warningsCount} تحذير</span>
                      </td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          disabled={downloadingFile !== null}
                          onClick={() => void triggerTxtDownload(rep.fileName)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg neon-btn-glass text-[11px] text-sky-200 hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          <span>تنزيل TXT</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
