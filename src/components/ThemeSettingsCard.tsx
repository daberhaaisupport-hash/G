import { useEffect } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Moon,
  Palette,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useBrandExperience } from '../context/BrandExperienceContext';
import { useTheme } from '../context/ThemeContext';
import type { AppThemeId } from '../utils/themeCampaignLogic';

interface ThemeSettingsCardProps {
  compact?: boolean;
}

export function ThemeSettingsCard({ compact = false }: ThemeSettingsCardProps) {
  const {
    savedTheme,
    activeTheme,
    previewingTheme,
    campaign,
    savingTheme,
    themeError,
    selectTheme,
    setPreviewTheme,
  } = useTheme();

  const { soundEnabled, setSoundEnabled, playSound } = useBrandExperience();

  // Clear live preview automatically if the settings view unmounts
  useEffect(() => {
    return () => {
      setPreviewTheme(null);
    };
  }, [setPreviewTheme]);

  const isGtaSaved = savedTheme === 'gta-vi' && campaign.active;
  const isGtaPreviewing = previewingTheme === 'gta-vi';

  const handleChoose = async (next: AppThemeId) => {
    const res = await selectTheme(next);
    if (res.ok) {
      playSound('success');
    } else {
      playSound('alert');
    }
  };

  return (
    <section
      aria-labelledby="gta-theme-settings-heading"
      className={`rounded-2xl glass-panel ${compact ? 'p-5' : 'p-6'} space-y-5`}
    >
      {/* Header & Authoritative Baghdad Expiry Banner */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5 text-sky-400 shrink-0" />
            <h2
              id="gta-theme-settings-heading"
              className="font-display text-lg font-extrabold text-white tracking-tight"
            >
              GTA VI SPECIAL EDITION
            </h2>
          </div>
          <p className="text-xs text-slate-400 leading-6">
            تحديث بصري مؤقت للموقع بالكامل بأجواء ألوان النيون والغروب (Vice City) مع حرية العودة إلى التصميم الأصلي في أي وقت.
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] font-semibold tabular-nums px-3 py-1.5 rounded-lg bg-[#070C18] border border-slate-800 text-slate-200">
          <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          {campaign.active ? (
            <span>
              متبقٍ: {campaign.remainingDays}ي {campaign.remainingHours}س · حتى 10/12/2026 (بغداد)
            </span>
          ) : (
            <span className="text-amber-300">انتهت فترة التحديث المؤقت</span>
          )}
        </div>
      </div>

      {/* Built-in Pure CSS GTA VI Visual Preview Card */}
      <div
        className="rounded-xl p-4 border relative overflow-hidden"
        style={{
          background:
            'radial-gradient(68% 90% at 88% 12%, rgba(255,46,151,0.34), transparent 72%), radial-gradient(60% 80% at 14% 86%, rgba(0,229,255,0.24), transparent 70%), radial-gradient(50% 60% at 50% 100%, rgba(255,123,58,0.24), transparent 72%), #0c041a',
          borderColor: 'rgba(255, 46, 151, 0.42)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div
              className="text-xs font-extrabold tracking-wide"
              style={{
                background: 'linear-gradient(110deg, #00e5ff 0%, #ff4fa8 50%, #ff9e5e 100%)',
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
                color: 'transparent',
              }}
            >
              معاينة الهوية اللونية — VICE SUNSET NEON
            </div>
            <div className="text-sm font-bold" style={{ color: '#fff7ff' }}>
              DABERHA AI — GTA VI SPECIAL EDITION
            </div>
            <div className="flex items-center gap-2 pt-1">
              {[
                { color: '#ff2e97', label: 'وردي نيون' },
                { color: '#a855f7', label: 'بنفسجي' },
                { color: '#00e5ff', label: 'تركوازي' },
                { color: '#ff7b3a', label: 'غروب' },
                { color: '#090414', label: 'ليلي داكن' },
              ].map((sw) => (
                <span
                  key={sw.label}
                  title={sw.label}
                  className="w-5 h-5 rounded-full border border-white/25 inline-block"
                  style={{ backgroundColor: sw.color }}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {campaign.active && !isGtaSaved && (
              <button
                type="button"
                onClick={() => setPreviewTheme(isGtaPreviewing ? null : 'gta-vi')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer"
                style={{
                  backgroundColor: isGtaPreviewing ? 'rgba(0, 229, 255, 0.18)' : 'rgba(18, 7, 36, 0.85)',
                  borderColor: isGtaPreviewing ? '#00e5ff' : 'rgba(255, 46, 151, 0.45)',
                  color: '#fff7ff',
                }}
              >
                {isGtaPreviewing ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{isGtaPreviewing ? 'إنهاء المعاينة' : 'معاينة حية قبل التفعيل'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={!campaign.active || savingTheme}
              onClick={() => void handleChoose(isGtaSaved ? 'default' : 'gta-vi')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-extrabold transition-all disabled:opacity-45 cursor-pointer"
              style={{
                background: isGtaSaved
                  ? 'rgba(15, 23, 42, 0.92)'
                  : 'linear-gradient(135deg, #ff2e97 0%, #c026d3 55%, #ff7b3a 100%)',
                color: '#ffffff',
                border: isGtaSaved ? '1px solid rgba(255,255,255,0.22)' : 'none',
                boxShadow: isGtaSaved ? 'none' : '0 8px 24px -8px rgba(255,46,151,0.75)',
              }}
            >
              {savingTheme ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {!campaign.active
                  ? 'انتهت المدة'
                  : isGtaSaved
                    ? 'إيقاف GTA VI والعودة للأصلي'
                    : 'تفعيل ثيم GTA VI الآن'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* 3 Clear Theme Mode Cards (GTA VI + Original Dark + Original Light) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Option 1: GTA VI Special Edition */}
        <button
          type="button"
          disabled={!campaign.active || savingTheme}
          onClick={() => void handleChoose('gta-vi')}
          className={`text-start rounded-xl p-3.5 border transition-all disabled:opacity-45 cursor-pointer ${
            savedTheme === 'gta-vi' && campaign.active
              ? 'bg-sky-500/15 border-sky-400/70 text-white'
              : 'bg-[#070C18] border-slate-800 text-slate-300 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5 text-sky-400" />
              <span>GTA VI Neon</span>
            </span>
            {savedTheme === 'gta-vi' && campaign.active && (
              <Check className="w-4 h-4 text-sky-400 shrink-0" />
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            {campaign.active ? 'النسخة المؤقتة الخاصة بألوان Vice City' : 'غير متاح بعد 10/12/2026'}
          </p>
        </button>

        {/* Option 2: Original Dark */}
        <button
          type="button"
          disabled={savingTheme}
          onClick={() => void handleChoose('default')}
          className={`text-start rounded-xl p-3.5 border transition-all cursor-pointer ${
            savedTheme === 'default'
              ? 'bg-sky-500/15 border-sky-400/70 text-white'
              : 'bg-[#070C18] border-slate-800 text-slate-300 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold">
              <Moon className="w-3.5 h-3.5 text-sky-400" />
              <span>التصميم الأصلي (داكن)</span>
            </span>
            {savedTheme === 'default' && <Check className="w-4 h-4 text-sky-400 shrink-0" />}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">الهوية الأصلية الكاملة لمنصة DABERHA AI</p>
        </button>

        {/* Option 3: Original Light */}
        <button
          type="button"
          disabled={savingTheme}
          onClick={() => void handleChoose('light')}
          className={`text-start rounded-xl p-3.5 border transition-all cursor-pointer ${
            savedTheme === 'light'
              ? 'bg-sky-500/15 border-sky-400/70 text-white'
              : 'bg-[#070C18] border-slate-800 text-slate-300 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold">
              <Sun className="w-3.5 h-3.5 text-amber-400" />
              <span>التصميم الأصلي (فاتح)</span>
            </span>
            {savedTheme === 'light' && <Check className="w-4 h-4 text-sky-400 shrink-0" />}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">وضع نهاري مريح للقراءة عند إيقاف GTA VI</p>
        </button>
      </div>

      {/* Live Preview Indicator */}
      {isGtaPreviewing && (
        <div className="rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-3.5 py-2.5 text-xs text-slate-100 flex flex-wrap items-center justify-between gap-2">
          <span>أنت الآن في وضع المعاينة الحية لثيم GTA VI (لم يتم الحفظ بعد).</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleChoose('gta-vi')}
              className="px-3 py-1 rounded-md neon-btn-primary text-xs font-bold cursor-pointer"
            >
              اعتماد وتفعيل
            </button>
            <button
              type="button"
              onClick={() => setPreviewTheme(null)}
              className="px-3 py-1 rounded-md border border-slate-700 text-xs text-slate-300 cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* Optional Sound Design Preference (OFF by default) */}
      <div className="pt-3 border-t border-slate-800/70 space-y-2.5">
        <div className="text-xs font-bold text-slate-200">المؤثرات الصوتية الاختيارية</div>
        <div className="rounded-xl border border-slate-800 bg-[#070C18] px-3.5 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <span>المؤثرات الصوتية الخفيفة</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              أصوات تفاعل ونجاح وتنبيه هادئة (مغلقة افتراضياً)
            </p>
          </div>
          <button
            type="button"
            role="switch"
            data-sound-custom="true"
            aria-checked={soundEnabled}
            aria-label="تفعيل أو إيقاف المؤثرات الصوتية"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors shrink-0 cursor-pointer ${
              soundEnabled
                ? 'bg-sky-500/20 border-sky-400/55 text-sky-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            {soundEnabled ? 'مفعّلة' : 'مغلقة'}
          </button>
        </div>
      </div>

      {/* Status Footer */}
      <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
        <span>
          المظهر المفعّل حالياً:{' '}
          <strong className="text-slate-200">
            {activeTheme === 'gta-vi'
              ? 'GTA VI SPECIAL EDITION'
              : activeTheme === 'light'
                ? 'التصميم الأصلي (فاتح)'
                : 'التصميم الأصلي (داكن)'}
          </strong>
        </span>
        <span>{campaign.statusLabelAr}</span>
      </div>

      {themeError && (
        <div className="daberha-alert rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{themeError}</span>
        </div>
      )}
    </section>
  );
}

interface ThemeSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ThemeSettingsModal({ open, onClose }: ThemeSettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#030712]/75 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="إعدادات المظهر — DABERHA AI"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق إعدادات المظهر"
          className="absolute top-4 left-4 z-10 p-1.5 rounded-xl bg-[#09152E]/95 border border-sky-400/25 text-slate-300 hover:text-sky-200 hover:border-sky-400/50 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        <ThemeSettingsCard compact />
      </div>
    </div>
  );
}
