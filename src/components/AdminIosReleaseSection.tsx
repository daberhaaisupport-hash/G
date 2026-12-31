import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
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
import type {
  IosSigningMode,
  PublicIosReleasePayload,
  StoredIosReleaseManifest,
} from '../utils/iosReleaseLogic';

export function AdminIosReleaseSection() {
  const { apiFetch } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedIpaFile, setSelectedIpaFile] = useState<File | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [copiedSha, setCopiedSha] = useState(false);

  const [publicStatus, setPublicStatus] = useState<PublicIosReleasePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [externalUrl, setExternalUrl] = useState('');
  const [releasePageUrl, setReleasePageUrl] = useState('');
  const [signingMode, setSigningMode] = useState<IosSigningMode>('unsigned_ksign');
  const [version, setVersion] = useState('1.0.1');
  const [buildNumber, setBuildNumber] = useState('2');
  const [sha256, setSha256] = useState('');
  const [fileSizeBytes, setFileSizeBytes] = useState('');
  const [minIosVersion, setMinIosVersion] = useState('iOS 15.0+');
  const [enabled, setEnabled] = useState(true);

  const hydrate = useCallback((manifest: StoredIosReleaseManifest | null) => {
    if (!manifest) return;
    if (manifest.externalUrl) setExternalUrl(manifest.externalUrl);
    if (manifest.releasePageUrl) setReleasePageUrl(manifest.releasePageUrl);
    if (manifest.signingMode === 'signed' || manifest.signingMode === 'unsigned_ksign') {
      setSigningMode(manifest.signingMode);
    }
    if (manifest.version) setVersion(manifest.version);
    if (manifest.buildNumber) setBuildNumber(String(manifest.buildNumber));
    if (manifest.sha256) setSha256(manifest.sha256);
    if (manifest.fileSizeBytes > 0) setFileSizeBytes(String(manifest.fileSizeBytes));
    if (manifest.minIosVersion) setMinIosVersion(manifest.minIosVersion);
    setEnabled(manifest.enabled);
  }, []);

  const loadIosRelease = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/ios-release');
      const parsed = await parseJsonResponse<{
        manifest?: StoredIosReleaseManifest | null;
        publicStatus?: PublicIosReleasePayload | null;
        error?: string;
      }>(res, 'تعذّر جلب حالة إصدار تطبيق iOS.');
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر جلب حالة إصدار تطبيق iOS.');
        return;
      }
      setPublicStatus(parsed.data.publicStatus || null);
      hydrate(parsed.data.manifest || null);
    } catch {
      setError('تعذّر الاتصال بالخادم لجلب إعدادات تطبيق iOS.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, hydrate]);

  useEffect(() => {
    void loadIosRelease();
  }, [loadIosRelease]);

  const handleUploadIpa = async () => {
    if (!selectedIpaFile) {
      setError('يرجى اختيار ملف DABERHA-AI.ipa أولاً.');
      return;
    }
    setError(null);
    setNotice(null);
    setUploading(true);
    try {
      const arrayBuf = await selectedIpaFile.arrayBuffer();
      const res = await apiFetch('/api/admin/ios-release/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-IPA-Version': version.trim() || '1.0.1',
          'X-IPA-Build': String(Number(buildNumber) || 2),
          'X-IPA-Filename': encodeURIComponent(selectedIpaFile.name || 'DABERHA-AI.ipa'),
          'X-IPA-Min-Ios': encodeURIComponent(minIosVersion.trim() || 'iOS 15.0+'),
          'X-IPA-Signing-Mode': signingMode,
          ...(releasePageUrl.trim() ? { 'X-IPA-Release-Url': releasePageUrl.trim() } : {}),
        },
        body: arrayBuf,
      });
      const parsed = await parseJsonResponse<{
        ok?: boolean;
        message?: string;
        publicStatus?: PublicIosReleasePayload;
        error?: string;
      }>(res, 'تعذّر رفع ملف IPA إلى تخزين الموقع.');
      if (!parsed.ok || !parsed.data?.ok) {
        setError(parsed.errorAr || parsed.data?.error || 'تعذّر التحقق من ملف IPA المرفوع.');
        return;
      }
      setPublicStatus(parsed.data.publicStatus || null);
      setSelectedIpaFile(null);
      setNotice(
        parsed.data.message ||
          'تم رفع DABERHA-AI.ipa إلى تخزين الموقع وحساب SHA-256 وتفعيل التنزيل بنجاح.'
      );
    } catch {
      setError('تعذّر الاتصال بالخادم أثناء رفع ملف IPA.');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const sizeNum = Number(fileSizeBytes.trim());
      const res = await apiFetch('/api/admin/ios-release', {
        method: 'PUT',
        body: JSON.stringify({
          externalUrl: externalUrl.trim(),
          releasePageUrl: releasePageUrl.trim() || null,
          signingMode,
          fileName: 'DABERHA-AI.ipa',
          version: version.trim() || '1.0.1',
          buildNumber: Number(buildNumber) || 2,
          sha256: sha256.trim().toLowerCase(),
          minIosVersion: minIosVersion.trim() || 'iOS 15.0+',
          ...(Number.isFinite(sizeNum) && sizeNum > 0 ? { fileSizeBytes: Math.floor(sizeNum) } : {}),
          enabled,
        }),
      });
      const parsed = await parseJsonResponse<{
        ok?: boolean;
        message?: string;
        publicStatus?: PublicIosReleasePayload;
        error?: string;
      }>(res, 'تعذّر حفظ رابط ملف IPA.');
      if (!parsed.ok || !parsed.data?.ok) {
        setError(parsed.errorAr || parsed.data?.error || 'تعذّر التحقق من رابط ملف IPA.');
        return;
      }
      setPublicStatus(parsed.data.publicStatus || null);
      setNotice(parsed.data.message || 'تم تفعيل رابط تنزيل iOS IPA بنجاح.');
    } catch {
      setError('تعذّر الاتصال بالخادم لحفظ إصدار iOS.');
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setError(null);
    setNotice(null);
    setDeleting(true);
    try {
      const res = await apiFetch('/api/admin/ios-release', { method: 'DELETE' });
      const parsed = await parseJsonResponse<{
        ok?: boolean;
        message?: string;
        publicStatus?: PublicIosReleasePayload;
        error?: string;
      }>(res, 'تعذّر إيقاف إصدار iOS.');
      if (!parsed.ok || !parsed.data?.ok) {
        setError(parsed.errorAr || parsed.data?.error || 'تعذّر إيقاف إصدار iOS.');
        return;
      }
      setPublicStatus(parsed.data.publicStatus || null);
      setExternalUrl('');
      setReleasePageUrl('');
      setSha256('');
      setFileSizeBytes('');
      setConfirmClear(false);
      setNotice(parsed.data.message || 'تم إيقاف إصدار iOS بنجاح.');
    } catch {
      setError('تعذّر الاتصال بالخادم.');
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
    <div className="rounded-2xl glass-panel p-5 sm:p-6 space-y-5 border border-indigo-400/20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/15 border border-indigo-400/30 shrink-0">
            <Smartphone className="w-5 h-5 text-indigo-300" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white">
              إدارة إصدار تطبيق iOS (DABERHA-AI.ipa)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              ربط رابط التنزيل العام المباشر الناتج من GitHub Actions (macOS 15) مع التحقق الفوري من الخادم دون المساس بإصدار Android APK.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadIosRelease()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl neon-btn-glass text-xs text-slate-200 hover:text-white shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-400/30 p-3.5 flex items-start gap-2.5 text-xs text-rose-200">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3.5 flex items-start gap-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Live Status Banner */}
      <div className="rounded-xl bg-[#070A14]/70 border border-white/10 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <ShieldCheck
              className={`w-4 h-4 ${publicStatus?.available ? 'text-emerald-400' : 'text-indigo-300'}`}
            />
            <span className={publicStatus?.available ? 'text-emerald-300' : 'text-indigo-200'}>
              {publicStatus?.available
                ? `متاح على /download · v${publicStatus.version} (Build ${publicStatus.buildNumber}) · ${publicStatus.fileSizeFormatted}`
                : 'بانتظار ربط رابط DABERHA-AI.ipa الموقّع من GitHub Release'}
            </span>
          </div>
          {publicStatus?.downloadUrl && (
            <a
              href={publicStatus.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-indigo-300 hover:text-indigo-200"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>اختبار الرابط</span>
            </a>
          )}
        </div>

        {publicStatus?.sha256 && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <code dir="ltr" className="text-[11px] font-mono text-indigo-200 break-all">
              SHA-256: {publicStatus.sha256}
            </code>
            <button
              type="button"
              onClick={() => void handleCopySha()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-slate-200 shrink-0"
            >
              {copiedSha ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copiedSha ? 'تم' : 'نسخ'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Direct Website Storage Upload for DABERHA-AI.ipa */}
      <div className="rounded-xl bg-indigo-500/[0.06] border border-indigo-400/25 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-indigo-100">
              رفع ملف DABERHA-AI.ipa مباشرة إلى تخزين الموقع (Server Storage)
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              يتحقق الخادم من سلامة ZIP ومجلد Payload/*.app/Info.plist ويحسب الحجم وSHA-256 تلقائياً ويفعّل التنزيل المباشر عبر /api/public/ios-release/file.
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <input
            type="file"
            accept=".ipa,application/octet-stream"
            onChange={(e) => setSelectedIpaFile(e.target.files?.[0] || null)}
            className="flex-1 text-xs text-slate-200 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:bg-indigo-500/20 file:text-indigo-200 hover:file:bg-indigo-500/30"
          />
          <button
            type="button"
            disabled={uploading || !selectedIpaFile}
            onClick={() => void handleUploadIpa()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold disabled:opacity-50 shrink-0"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            <span>{uploading ? 'جارٍ الرفع والفحص...' : 'رفع DABERHA-AI.ipa للموقع'}</span>
          </button>
        </div>
      </div>

      {/* Form */}
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div className="space-y-1.5 md:col-span-2">
            <label className="block text-xs text-slate-300">حالة التوقيع (Signing Mode)</label>
            <select
              value={signingMode}
              onChange={(e) => setSigningMode(e.target.value as IosSigningMode)}
              className="w-full rounded-xl bg-[#070A14] border border-white/15 px-3.5 py-2.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
            >
              <option value="unsigned_ksign">
                Unsigned IPA — غير موقّع (يحتاج توقيعاً لاحقاً عبر KSign، لا يُثبّت مباشرة من Safari)
              </option>
              <option value="signed">
                Signed IPA — موقّع بشهادة Apple Distribution
              </option>
            </select>
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="block text-xs text-slate-300">
              أو ربط رابط تنزيل IPA المباشر (GitHub Release Direct Asset URL — HTTPS)
            </label>
            <input
              type="url"
              required
              dir="ltr"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              placeholder={
                signingMode === 'unsigned_ksign'
                  ? 'https://github.com/OWNER/REPO/releases/download/ios-v1.0.1-b2-unsigned/DABERHA-AI.ipa'
                  : 'https://github.com/OWNER/REPO/releases/download/ios-v1.0.1-b2/DABERHA-AI.ipa'
              }
              className="w-full rounded-xl bg-[#070A14] border border-white/15 px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="block text-xs text-slate-300">
              رابط صفحة GitHub Release (اختياري)
            </label>
            <input
              type="url"
              dir="ltr"
              value={releasePageUrl}
              onChange={(e) => setReleasePageUrl(e.target.value)}
              placeholder={
                signingMode === 'unsigned_ksign'
                  ? 'https://github.com/OWNER/REPO/releases/tag/ios-v1.0.1-b2-unsigned'
                  : 'https://github.com/OWNER/REPO/releases/tag/ios-v1.0.1-b2'
              }
              className="w-full rounded-xl bg-[#070A14] border border-white/15 px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-300">الإصدار (Version)</label>
            <input
              type="text"
              required
              dir="ltr"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="1.0.1"
              className="w-full rounded-xl bg-[#070A14] border border-white/15 px-3.5 py-2.5 text-xs font-mono text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-300">رقم البناء (Build)</label>
            <input
              type="number"
              required
              min={1}
              dir="ltr"
              value={buildNumber}
              onChange={(e) => setBuildNumber(e.target.value)}
              placeholder="2"
              className="w-full rounded-xl bg-[#070A14] border border-white/15 px-3.5 py-2.5 text-xs font-mono text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="block text-xs text-slate-300">بصمة SHA-256 الحقيقية (64 خانة)</label>
            <input
              type="text"
              required
              dir="ltr"
              value={sha256}
              onChange={(e) => setSha256(e.target.value)}
              placeholder="64-character SHA-256 from GitHub Actions SHA256SUMS.txt"
              className="w-full rounded-xl bg-[#070A14] border border-white/15 px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-300">الحد الأدنى لنظام iOS</label>
            <input
              type="text"
              dir="ltr"
              value={minIosVersion}
              onChange={(e) => setMinIosVersion(e.target.value)}
              placeholder="iOS 15.0+"
              className="w-full rounded-xl bg-[#070A14] border border-white/15 px-3.5 py-2.5 text-xs font-mono text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-300">
              الحجم بالبايت (اختياري — يُقرأ تلقائياً من الخادم)
            </label>
            <input
              type="number"
              dir="ltr"
              value={fileSizeBytes}
              onChange={(e) => setFileSizeBytes(e.target.value)}
              placeholder="Auto-detected from HTTPS Content-Length"
              className="w-full rounded-xl bg-[#070A14] border border-white/15 px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="rounded border-white/20 bg-[#070A14] text-indigo-500"
          />
          <span>تفعيل زر تنزيل iOS في صفحة /download فور نجاح التحقق الحي</span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-sky-500 hover:from-indigo-400 hover:to-sky-400 text-white text-xs font-bold disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
            <span>التحقق الحي وحفظ إصدار iOS</span>
          </button>

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/25 text-rose-200 text-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>إيقاف رابط iOS</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleClear()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold"
              >
                {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>تأكيد الإيقاف</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-2 rounded-xl bg-white/5 text-slate-300 text-xs"
              >
                إلغاء
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
