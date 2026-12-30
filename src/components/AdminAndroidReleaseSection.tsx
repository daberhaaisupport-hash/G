import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseJsonResponse } from '../utils/safeJson';
import { copyCodeSnippet } from '../utils/smartCopyLogic';
import {
  ANDROID_APK_MAX_BYTES,
  formatApkFileSize,
  type PublicAndroidReleasePayload,
  type StoredAndroidReleaseManifest,
} from '../utils/androidReleaseLogic';

function encodeUtf8ToBase64(text: string): string {
  try {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  } catch {
    return '';
  }
}

export function AdminAndroidReleaseSection() {
  const { apiFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [copiedSha, setCopiedSha] = useState(false);

  const [mode, setMode] = useState<'external' | 'upload'>('external');
  const [publicStatus, setPublicStatus] = useState<PublicAndroidReleasePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // External HTTPS storage form (Recommended: Cloudflare R2 / GCS / S3 / GitHub Releases)
  const [externalUrl, setExternalUrl] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [sha256, setSha256] = useState('');
  const [minAndroidVersion, setMinAndroidVersion] = useState('Android 8.0+');
  const [changelogText, setChangelogText] = useState('');
  const [enabled, setEnabled] = useState(true);

  // Direct server storage upload form
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const hydrateFormFromManifest = useCallback((manifest: StoredAndroidReleaseManifest | null) => {
    if (!manifest) return;
    if (manifest.externalUrl) setExternalUrl(manifest.externalUrl);
    if (manifest.version) setVersion(manifest.version);
    if (manifest.sha256) setSha256(manifest.sha256);
    if (manifest.minAndroidVersion) setMinAndroidVersion(manifest.minAndroidVersion);
    if (Array.isArray(manifest.changelog)) setChangelogText(manifest.changelog.join('\n'));
    setEnabled(manifest.enabled);
    if (manifest.storageKind === 'server_storage') {
      setMode('upload');
    } else if (manifest.storageKind === 'external_https') {
      setMode('external');
    }
  }, []);

  const loadRelease = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/android-release');
      const parsed = await parseJsonResponse<{
        manifest?: StoredAndroidReleaseManifest | null;
        publicStatus?: PublicAndroidReleasePayload | null;
        error?: string;
      }>(res, 'تعذّر جلب حالة إصدار تطبيق Android.');
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر جلب حالة إصدار تطبيق Android.');
        return;
      }
      setPublicStatus(parsed.data.publicStatus || null);
      hydrateFormFromManifest(parsed.data.manifest || null);
    } catch {
      setError('تعذّر الاتصال بالخادم لجلب إعدادات تطبيق Android.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, hydrateFormFromManifest]);

  useEffect(() => {
    void loadRelease();
  }, [loadRelease]);

  const handleSaveExternal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const res = await apiFetch('/api/admin/android-release', {
        method: 'PUT',
        body: JSON.stringify({
          externalUrl: externalUrl.trim(),
          version: version.trim(),
          sha256: sha256.trim().toLowerCase(),
          minAndroidVersion: minAndroidVersion.trim() || 'Android 8.0+',
          changelog: changelogText,
          enabled,
        }),
      });
      const parsed = await parseJsonResponse<{
        manifest?: StoredAndroidReleaseManifest | null;
        publicStatus?: PublicAndroidReleasePayload | null;
        message?: string;
        error?: string;
      }>(res, 'تعذّر حفظ رابط ملف APK.');
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر حفظ رابط ملف APK.');
        return;
      }
      setPublicStatus(parsed.data.publicStatus || null);
      hydrateFormFromManifest(parsed.data.manifest || null);
      setNotice(parsed.data.message || 'تم حفظ والتحقق من إصدار تطبيق Android بنجاح.');
    } catch {
      setError('حدث خطأ أثناء الاتصال بالخادم للتحقق من رابط ملف APK.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadApk = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!selectedFile) {
      setError('يرجى اختيار ملف بصيغة ‎.apk‎ أولاً.');
      return;
    }
    if (!selectedFile.name.toLowerCase().endsWith('.apk')) {
      setError('يُسمح برفع ملفات ‎.apk‎ فقط.');
      return;
    }
    if (selectedFile.size > ANDROID_APK_MAX_BYTES) {
      setError('حجم الملف يتجاوز الحد الأقصى المسموح به (250 ميجابايت).');
      return;
    }

    setUploading(true);
    try {
      const res = await apiFetch('/api/admin/android-release/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/vnd.android.package-archive',
          'x-apk-version': version.trim(),
          'x-apk-filename': encodeURIComponent(selectedFile.name),
          'x-apk-min-android': encodeURIComponent(minAndroidVersion.trim() || 'Android 8.0+'),
          'x-apk-changelog-b64': encodeUtf8ToBase64(changelogText),
        },
        body: selectedFile,
      });
      const parsed = await parseJsonResponse<{
        manifest?: StoredAndroidReleaseManifest | null;
        publicStatus?: PublicAndroidReleasePayload | null;
        message?: string;
        error?: string;
      }>(res, 'تعذّر رفع ملف APK.');
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر رفع ملف APK.');
        return;
      }
      setPublicStatus(parsed.data.publicStatus || null);
      hydrateFormFromManifest(parsed.data.manifest || null);
      setSelectedFile(null);
      setNotice(parsed.data.message || 'تم رفع ملف APK وحساب SHA-256 الحقيقية بنجاح.');
    } catch {
      setError('حدث خطأ أثناء رفع ملف APK إلى الخادم.');
    } finally {
      setUploading(false);
    }
  };

  const handleClearRelease = async () => {
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/android-release', { method: 'DELETE' });
      const parsed = await parseJsonResponse<{
        publicStatus?: PublicAndroidReleasePayload | null;
        message?: string;
        error?: string;
      }>(res, 'تعذّر إيقاف الإصدار الحالي.');
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر إيقاف الإصدار الحالي.');
        return;
      }
      setPublicStatus(parsed.data.publicStatus || null);
      setConfirmClear(false);
      setNotice(parsed.data.message || 'تم إيقاف الإصدار وعادت الصفحة لحالة التجهيز.');
    } catch {
      setError('حدث خطأ أثناء إيقاف الإصدار.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopySha = async () => {
    if (!publicStatus?.sha256) return;
    const res = await copyCodeSnippet(publicStatus.sha256);
    if (res.ok) {
      setCopiedSha(true);
      window.setTimeout(() => setCopiedSha(false), 1800);
    }
  };

  return (
    <section className="rounded-2xl glass-panel p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/10">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 shrink-0">
            <Smartphone className="w-5 h-5 text-emerald-300" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-white">
              مركز تنزيل تطبيق Android (إدارة ملفات APK)
            </h2>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              تحديث رابط التنزيل المباشر وبيانات الإصدار وبصمة SHA-256 لصفحة <span dir="ltr" className="font-mono text-sky-300">/download</span> دون تعديل الكود. لا يُفعّل زر التنزيل للزوار إلا بعد التحقق الفعلي من وجود الملف.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/download"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-sky-300"
          >
            <span>معاينة /download</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadRelease()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>فحص الحالة الآن</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Current Live Public Status Summary */}
      <div className="rounded-xl bg-[#070A14]/75 border border-white/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <ShieldCheck className="w-4 h-4 text-sky-400" />
            <span>الحالة العلنية الحالية لصفحة التنزيل:</span>
          </div>
          {loading ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>جارٍ الفحص...</span>
            </span>
          ) : (
            <span
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                publicStatus?.available
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                  : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
              }`}
            >
              {publicStatus?.available
                ? `متاح للتنزيل المباشر · v${publicStatus.version}`
                : publicStatus?.statusMessageAr || 'التطبيق قيد التجهيز'}
            </span>
          )}
        </div>

        {publicStatus?.available && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
            <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-2.5">
              <div className="text-slate-400 text-[11px]">مصدر التخزين</div>
              <div className="text-slate-100 font-medium mt-0.5">
                {publicStatus.storageKind === 'external_https'
                  ? 'تخزين سحابي مباشر (HTTPS)'
                  : 'تخزين الخادم المعزول'}
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-2.5">
              <div className="text-slate-400 text-[11px]">الحجم والإصدار</div>
              <div className="text-slate-100 font-mono mt-0.5" dir="ltr">
                v{publicStatus.version} · {publicStatus.fileSizeFormatted || '—'}
              </div>
            </div>
            <div className="rounded-lg bg-white/[0.03] border border-white/[0.06] p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-slate-400 text-[11px]">SHA-256</div>
                <div className="text-sky-300 font-mono text-[11px] truncate" dir="ltr">
                  {publicStatus.sha256}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySha()}
                className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-slate-200 shrink-0"
                title="نسخ SHA-256"
              >
                {copiedSha ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        )}

        {publicStatus?.available && (
          <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-400">{publicStatus.integrityNoteAr}</p>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-400/25 text-rose-300 hover:bg-rose-500/20 text-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>إيقاف/إزالة الإصدار</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-rose-300">تأكيد الإيقاف والعودة لحالة التجهيز؟</span>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleClearRelease()}
                  className="px-3 py-1.5 rounded-lg bg-rose-500 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {deleting ? 'جارٍ الإيقاف...' : 'تأكيد الإيقاف'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-1.5 rounded-lg bg-white/10 text-slate-200 text-xs"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Publishing Method Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            setMode('external');
            setError(null);
            setNotice(null);
          }}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${
            mode === 'external'
              ? 'neon-btn-primary font-semibold'
              : 'neon-btn-glass text-slate-300 hover:text-white'
          }`}
        >
          <Cloud className="w-3.5 h-3.5" />
          <span>رابط تخزين سحابي مباشر (موصى به: R2 / GCS / S3 / GitHub Releases)</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('upload');
            setError(null);
            setNotice(null);
          }}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${
            mode === 'upload'
              ? 'neon-btn-primary font-semibold'
              : 'neon-btn-glass text-slate-300 hover:text-white'
          }`}
        >
          <HardDrive className="w-3.5 h-3.5" />
          <span>رفع ملف APK مباشرة إلى تخزين الخادم المعزول</span>
        </button>
      </div>

      {mode === 'external' ? (
        <form onSubmit={handleSaveExternal} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1.5">
                رابط التنزيل المباشر لملف APK (HTTPS فقط — يتحقق الخادم من توفره فعلياً)
              </label>
              <input
                type="url"
                dir="ltr"
                required
                placeholder="https://releases.example.com/daberha-ai-v1.0.0.apk"
                value={externalUrl}
                onChange={(e) => setExternalUrl(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14] border border-white/15 text-xs font-mono text-white placeholder:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">رقم الإصدار (مثل 1.0.0)</label>
              <input
                type="text"
                dir="ltr"
                required
                placeholder="1.0.0"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14] border border-white/15 text-xs font-mono text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">نظام التشغيل المطلوب</label>
              <input
                type="text"
                dir="ltr"
                placeholder="Android 8.0+"
                value={minAndroidVersion}
                onChange={(e) => setMinAndroidVersion(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14] border border-white/15 text-xs font-mono text-white"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1.5">
                قيمة بصمة SHA-256 الحقيقية للملف (64 خانة سداسية)
              </label>
              <input
                type="text"
                dir="ltr"
                required
                minLength={64}
                maxLength={64}
                placeholder="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
                value={sha256}
                onChange={(e) => setSha256(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14] border border-white/15 text-xs font-mono text-sky-300 placeholder:text-slate-500"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1.5">
                سجل التغييرات (سطر واحد لكل تحديث)
              </label>
              <textarea
                rows={4}
                placeholder={'إطلاق الإصدار الأول لتطبيق DABERHA AI على Android\nدعم المحادثة الفورية مع المحركات المتعددة\nتحسين الأداء على الهواتف المتوسطة'}
                value={changelogText}
                onChange={(e) => setChangelogText(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14] border border-white/15 text-xs text-white placeholder:text-slate-500 leading-6"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="rounded border-white/20 bg-[#070A14] text-sky-400"
            />
            <span>تفعيل زر التنزيل للزوار على صفحة /download فوراً بعد نجاح التحقق الحي من الملف</span>
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl neon-btn-primary text-xs font-semibold disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>{saving ? 'جارٍ التحقق من الرابط وحفظ الإصدار...' : 'التحقق من الملف وحفظ الإصدار'}</span>
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleUploadApk} className="space-y-4">
          <div className="rounded-xl bg-sky-500/[0.06] border border-sky-400/20 p-3.5 text-xs text-slate-300 leading-6">
            يُحفظ ملف APK المرفوع في مسار تخزين خادم معزول خارج مستودع المشروع (لا يتضخم Git)، ويقوم الخادم تلقائياً بالتحقق من بنية الحزمة ووجود <span dir="ltr" className="font-mono text-sky-300">AndroidManifest.xml</span> وحساب بصمة <span dir="ltr" className="font-mono text-sky-300">SHA-256</span> الحقيقية.
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1.5">
                اختر ملف APK الرسمي (بامتداد ‎.apk‎ وبحجم أقصى 250 MB)
              </label>
              <input
                type="file"
                accept=".apk,application/vnd.android.package-archive"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14] border border-white/15 text-xs text-slate-200 file:ml-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-sky-500/20 file:text-sky-200 file:text-xs file:font-medium"
              />
              {selectedFile && (
                <div className="mt-1.5 text-[11px] text-sky-300 font-mono" dir="ltr">
                  {selectedFile.name} · {formatApkFileSize(selectedFile.size) || `${selectedFile.size} B`}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">رقم الإصدار (مثل 1.0.0)</label>
              <input
                type="text"
                dir="ltr"
                required
                placeholder="1.0.0"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14] border border-white/15 text-xs font-mono text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">نظام التشغيل المطلوب</label>
              <input
                type="text"
                dir="ltr"
                placeholder="Android 8.0+"
                value={minAndroidVersion}
                onChange={(e) => setMinAndroidVersion(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14] border border-white/15 text-xs font-mono text-white"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-slate-300 mb-1.5">
                سجل التغييرات (سطر واحد لكل تحديث)
              </label>
              <textarea
                rows={4}
                placeholder={'إطلاق الإصدار الأول لتطبيق DABERHA AI على Android\nتحسين تجربة المحادثات والأدوات الذكية'}
                value={changelogText}
                onChange={(e) => setChangelogText(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#070A14] border border-white/15 text-xs text-white placeholder:text-slate-500 leading-6"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={uploading || !selectedFile}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl neon-btn-primary text-xs font-semibold disabled:opacity-50"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            <span>{uploading ? 'جارٍ فحص الملف وحساب SHA-256...' : 'رفع ملف APK وتفعيل الإصدار'}</span>
          </button>
        </form>
      )}
    </section>
  );
}
