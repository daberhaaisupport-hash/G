import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Loader2, Sparkles } from 'lucide-react';
import { requireJsonResponse } from '../../utils/safeJson';
import { base64ToBlob, triggerBlobDownload, type PmSharedProps } from './types';

const DOC_TYPES = [
  { id: 'official_letter', labelAr: 'كتاب رسمي' },
  { id: 'report', labelAr: 'تقرير احترافي' },
  { id: 'table', labelAr: 'جدول بيانات منظم' },
  { id: 'invoice', labelAr: 'فاتورة / عرض سعر' },
  { id: 'presentation', labelAr: 'عرض تقديمي' },
  { id: 'cv', labelAr: 'سيرة ذاتية CV' },
  { id: 'study_plan', labelAr: 'خطة دراسية' },
  { id: 'admin_file', labelAr: 'ملف إداري' },
  { id: 'text_to_doc', labelAr: 'تحويل نص إلى ملف منسّق' },
] as const;

const DOC_FORMATS = [
  { id: 'docx', label: 'DOCX (Word)' },
  { id: 'pdf', label: 'PDF' },
  { id: 'xlsx', label: 'XLSX (Excel)' },
  { id: 'pptx', label: 'PPTX (PowerPoint)' },
  { id: 'csv', label: 'CSV' },
  { id: 'txt', label: 'TXT' },
] as const;

interface StructuredDoc {
  title: string;
  subtitle?: string;
  language?: 'ar' | 'en';
  sections: Array<{ heading: string; paragraphs: string[]; bullets?: string[] }>;
  table?: { title?: string; headers: string[]; rows: string[][] };
  slides?: Array<{ title: string; bullets: string[] }>;
}

export function DocumentFactoryTab({
  apiFetch,
  activeProject,
  provider,
  selectedModel,
  starterPrompt,
  onRefreshActiveProject,
}: PmSharedProps) {
  const [docType, setDocType] = useState<(typeof DOC_TYPES)[number]['id']>('report');
  const [format, setFormat] = useState<(typeof DOC_FORMATS)[number]['id']>('docx');
  const [prompt, setPrompt] = useState(starterPrompt || '');
  const [loading, setLoading] = useState(false);
  const [downloadingFmt, setDownloadingFmt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [generated, setGenerated] = useState<{
    document: StructuredDoc;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    base64Content: string;
  } | null>(null);

  useEffect(() => {
    if (starterPrompt && !prompt) setPrompt(starterPrompt);
  }, [starterPrompt, prompt]);

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/pm/documents/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          docType,
          format,
          prompt: prompt.trim(),
          returnBinary: false,
          projectId: activeProject?.id,
          provider,
          model: selectedModel || undefined,
        }),
      });
      const data = await requireJsonResponse<{
        document: StructuredDoc;
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        base64Content: string;
      }>(res, 'تعذّر توليد المستند.');
      setGenerated(data);
      if (activeProject) void onRefreshActiveProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر توليد الملف حالياً.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportAnyFormat = async (targetFormat: (typeof DOC_FORMATS)[number]['id']) => {
    if (!generated) return;
    setDownloadingFmt(targetFormat);
    setError(null);
    try {
      if (targetFormat === format && generated.base64Content) {
        const blob = base64ToBlob(generated.base64Content, generated.mimeType);
        triggerBlobDownload(blob, generated.fileName);
        return;
      }
      const res = await apiFetch('/api/pm/documents/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: targetFormat, document: generated.document }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'تعذّر تنزيل الملف بهذه الصيغة.');
      }
      const blob = await res.blob();
      const disp = res.headers.get('content-disposition') || '';
      const match = /filename="([^"]+)"/.exec(disp);
      triggerBlobDownload(blob, match?.[1] || `daberha-document.${targetFormat}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تنزيل الملف.');
    } finally {
      setDownloadingFmt(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-cyan-500/20 bg-[#0B1020]/90 p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <FileSpreadsheet className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="font-display text-lg font-bold text-white">DOCUMENT FACTORY — مصنع المستندات الحقيقية</h2>
            <p className="text-xs text-slate-400">
              توليد وتنزيل ملفات حقيقية قابلة للفتح والتحرير بصيغ DOCX وPDF وXLSX وPPTX وCSV وTXT بعد التحقق من سلامتها.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {DOC_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setDocType(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                docType === t.id
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              {t.labelAr}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400">الصيغة الأساسية:</span>
          {DOC_FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFormat(f.id)}
              className={`px-3 py-1 rounded-lg text-xs font-mono font-semibold border cursor-pointer ${
                format === f.id
                  ? 'border-violet-400 bg-violet-500/25 text-white'
                  : 'border-white/10 bg-slate-950 text-slate-300 hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="اكتب موضوع المستند أو البيانات أو الصق النص الخام لتحويله إلى ملف رسمي منسق..."
          className="w-full rounded-xl bg-slate-950/80 border border-white/15 px-4 py-3 text-sm text-white placeholder:text-slate-500"
        />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={loading || !prompt.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{loading ? 'جاري تجهيز الملف...' : 'إنشاء وتجهيز المستند'}</span>
          </button>
        </div>

        {error && <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</div>}
      </div>

      {generated && (
        <div className="rounded-2xl border border-emerald-400/25 bg-[#0B1020]/90 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <FileText className="w-5 h-5 text-emerald-400" />
              <div>
                <h3 className="font-bold text-base text-white">{generated.document.title}</h3>
                <p className="text-xs text-slate-400">
                  الملف جاهز ({generated.fileName} · {(generated.sizeBytes / 1024).toFixed(1)} KB) — يمكنك تنزيله بأي من الصيغ الست فوراً:
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {DOC_FORMATS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => void handleExportAnyFormat(f.id)}
                disabled={downloadingFmt === f.id}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 text-xs font-semibold cursor-pointer"
              >
                {downloadingFmt === f.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>تنزيل {f.label}</span>
              </button>
            ))}
          </div>

          {/* Preview of Generated Document */}
          <div className="rounded-xl border border-white/10 bg-slate-950/75 p-4 space-y-4">
            {generated.document.subtitle && <p className="text-xs text-cyan-300">{generated.document.subtitle}</p>}
            {generated.document.sections.map((s, idx) => (
              <div key={idx} className="space-y-1.5">
                <h4 className="font-semibold text-sm text-white">{s.heading}</h4>
                {s.paragraphs.map((p, pIdx) => (
                  <p key={pIdx} className="text-xs text-slate-300 leading-relaxed">
                    {p}
                  </p>
                ))}
                {(s.bullets || []).length > 0 && (
                  <ul className="list-disc pr-4 text-xs text-slate-300 space-y-1">
                    {s.bullets!.map((b, bIdx) => (
                      <li key={bIdx}>{b}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}

            {generated.document.table && generated.document.table.headers.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-white/10">
                <table className="w-full text-xs text-right">
                  <thead className="bg-cyan-500/15 text-cyan-200">
                    <tr>
                      {generated.document.table.headers.map((h, i) => (
                        <th key={i} className="px-3 py-2 font-semibold">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10 text-slate-200">
                    {generated.document.table.rows.map((r, rIdx) => (
                      <tr key={rIdx}>
                        {r.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
