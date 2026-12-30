import React, { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Loader2, RefreshCw, Search, ShieldAlert, Square, Wrench } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { HARDWARE_CATEGORIES, HARDWARE_DEVICE_DATABASE } from '../../data/platformData';
import { useAbortableTask } from '../../hooks/useAbortableTask';
import { searchHardwareDevices } from '../../utils/platformLogic';
import { requireJsonResponse } from '../../utils/safeJson';

interface DiagnosisReport {
  probableDiagnosis: string;
  severityLevel: string;
  possibleCauses: string[];
  solutionSteps: string[];
  requiredTools: string[];
  safetyWarnings: string[];
  alternativeSolutions: string[];
  whenToVisitTechnician?: string;
}

export function HardwareDiagnosticsView() {
  const { apiFetch, refreshProfile } = useAuth();
  const { busy, elapsedSec, error, setError, stop, run } = useAbortableTask(38_000);
  const [category, setCategory] = useState('أجهزة الراوتر');
  const [deviceName, setDeviceName] = useState('');
  const [problemDescription, setProblemDescription] = useState('');
  const [dbSearch, setDbSearch] = useState('');
  const [dbCategory, setDbCategory] = useState('الكل');

  const [report, setReport] = useState<DiagnosisReport | null>(null);

  const matchedDevices = useMemo(
    () => searchHardwareDevices(HARDWARE_DEVICE_DATABASE, dbCategory, dbSearch),
    [dbCategory, dbSearch]
  );

  const executeDiagnose = async () => {
    if (!deviceName.trim() || problemDescription.trim().length < 5) {
      setError('يرجى كتابة اسم وموديل الجهاز ووصف واضح للمشكلة.');
      return;
    }
    await run(
      async (signal) => {
        const res = await apiFetch('/api/ai/hardware', {
          method: 'POST',
          signal,
          body: JSON.stringify({
            category,
            deviceName: deviceName.trim(),
            problemDescription: problemDescription.trim(),
          }),
        });
        return requireJsonResponse<{ diagnosis: DiagnosisReport }>(res, 'تعذّر تشخيص الجهاز.');
      },
      {
        onSuccess: (data) => {
          setReport(data.diagnosis);
          void refreshProfile();
        },
      }
    );
  };

  const handleDiagnose = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeDiagnose();
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Diagnosis Form */}
        <form
          onSubmit={handleDiagnose}
          className="lg:col-span-5 rounded-2xl bg-[#0D1018] border border-white/10 p-5 space-y-4 h-fit"
        >
          <div>
            <label htmlFor="hw-cat" className="block text-xs font-medium text-slate-300 mb-1.5">
              فئة الجهاز
            </label>
            <select
              id="hw-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-400"
            >
              {HARDWARE_CATEGORIES.filter((c) => c !== 'الكل').map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="hw-device" className="block text-xs font-medium text-slate-300 mb-1.5">
              اسم وموديل الجهاز
            </label>
            <input
              id="hw-device"
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              placeholder="مثال: TP-Link Archer AX55 أو Gree Inverter 2 Ton"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label htmlFor="hw-problem" className="block text-xs font-medium text-slate-300 mb-1.5">
              وصف العطل أو الأعراض
            </label>
            <textarea
              id="hw-problem"
              rows={4}
              value={problemDescription}
              onChange={(e) => setProblemDescription(e.target.value)}
              placeholder="مثال: المصباح البرتقالي يضيء باستمرار ولا يوجد إنترنت رغم اتصال الواي فاي..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#07090F] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
              {!busy && deviceName.trim() && problemDescription.trim().length >= 5 && (
                <button
                  type="button"
                  onClick={() => void executeDiagnose()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 text-[11px]"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>إعادة المحاولة</span>
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 py-2.5 px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
              <span>{busy ? `جارٍ التشخيص... (${elapsedSec}ث)` : 'تشخيص المشكلة وإيجاد الحل'}</span>
            </button>
            {busy && (
              <button
                type="button"
                onClick={stop}
                className="py-2.5 px-3.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100 text-sm inline-flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>إيقاف</span>
              </button>
            )}
          </div>
        </form>

        {/* 6-Part Diagnostic Result */}
        <div className="lg:col-span-7 rounded-2xl bg-[#0D1018] border border-white/10 p-5 sm:p-6">
          {report ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                <h2 className="font-display text-xl font-bold text-white">تقرير التشخيص التقني</h2>
                <span className="text-xs font-medium text-sky-400">
                  درجة الخطورة: {report.severityLevel}
                </span>
              </div>

              {/* 1. Probable Diagnosis */}
              <div className="rounded-xl bg-[#07090F] border border-white/10 p-4">
                <h3 className="text-xs font-semibold text-sky-400 mb-1.5">1. التشخيص المحتمل</h3>
                <p className="text-sm text-slate-200 leading-7">{report.probableDiagnosis}</p>
              </div>

              {/* 5. Safety Warnings highlighted clearly */}
              {report.safetyWarnings?.length > 0 && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                    <ShieldAlert className="w-4 h-4" />
                    <span>5. تحذيرات السلامة المهمة</span>
                  </div>
                  <ul className="list-disc pr-5 space-y-1 text-xs sm:text-sm text-amber-100/90">
                    {report.safetyWarnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 2. Possible Causes */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 mb-2">2. الأسباب المحتملة للمشكلة</h3>
                <ul className="list-disc pr-5 space-y-1.5 text-sm text-slate-300">
                  {report.possibleCauses?.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>

              {/* 3. Solution Steps */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 mb-2">3. خطوات الحل العملية</h3>
                <ol className="list-decimal pr-5 space-y-2 text-sm text-slate-200">
                  {report.solutionSteps?.map((step, i) => (
                    <li key={i} className="leading-7">{step}</li>
                  ))}
                </ol>
              </div>

              {/* 4. Required Tools & 6. Alternatives */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.08]">
                <div>
                  <h3 className="text-xs font-semibold text-slate-400 mb-2">4. الأدوات المطلوبة</h3>
                  <ul className="space-y-1.5 text-sm text-slate-300">
                    {report.requiredTools?.map((tool, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span>{tool}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-slate-400 mb-2">6. حلول بديلة</h3>
                  <ul className="list-disc pr-5 space-y-1.5 text-sm text-slate-300">
                    {report.alternativeSolutions?.map((alt, i) => (
                      <li key={i}>{alt}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {report.whenToVisitTechnician && (
                <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-slate-300 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-white">متى تراجع فني صيانة؟</strong> {report.whenToVisitTechnician}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl overflow-hidden border border-white/10 h-52 bg-[#07090F]">
                <img
                  src="/src/assets/images/hardware_lab_visual_1795802350627.jpg"
                  alt="مختبر التشخيص التقني للأجهزة"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <h2 className="font-display text-lg font-bold text-white">تشخيص دقيق وخطوات صيانة آمنة</h2>
              <p className="text-sm text-slate-400 leading-7">
                اكتب نوع جهازك والمشكلة التي تواجهها، أو اختر موديلاً من قاعدة بيانات الأجهزة بالأسفل لتعبئة بياناته مباشرة والحصول على تقرير متكامل من 6 أقسام.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Curated Hardware Specs Database */}
      <section className="rounded-2xl bg-[#0D1018] border border-white/10 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white">قاعدة بيانات الأجهزة والموديلات الشائعة</h2>
            <p className="text-xs text-slate-400 mt-0.5">اضغط على أي موديل أو عطل شائع لتعبئة نموذج التشخيص تلقائياً.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={dbSearch}
                onChange={(e) => setDbSearch(e.target.value)}
                placeholder="ابحث عن موديل..."
                className="pr-9 pl-3 py-1.5 rounded-lg bg-[#07090F] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
            </div>
            <select
              aria-label="تصفية قاعدة بيانات الأجهزة"
              value={dbCategory}
              onChange={(e) => setDbCategory(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[#07090F] border border-white/10 text-xs text-white"
            >
              {HARDWARE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {matchedDevices.map((dev) => (
            <div key={dev.id} className="rounded-xl bg-[#07090F] border border-white/[0.08] p-4 flex flex-col justify-between space-y-3">
              <div>
                <div className="text-xs text-sky-400 mb-1">{dev.category} · {dev.brand}</div>
                <h3 className="font-display text-base font-bold text-white">{dev.model}</h3>
                <p className="text-xs text-slate-400 mt-1.5 leading-6">{dev.specsAr}</p>
              </div>
              <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                <div className="text-[11px] text-slate-500">أعطال شائعة (اضغط للتشخيص):</div>
                {dev.commonIssuesAr.map((issue) => (
                  <button
                    key={issue}
                    type="button"
                    onClick={() => {
                      setCategory(dev.category);
                      setDeviceName(`${dev.brand} ${dev.model}`);
                      setProblemDescription(issue);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="block w-full text-right text-xs text-slate-300 hover:text-sky-300 truncate"
                  >
                    • {issue}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
