import React, { useEffect, useState, type MouseEvent } from 'react';
import { AlertCircle, Award, Loader2, ShieldCheck } from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import { getCertificationsUiCopy } from '../utils/certificationsI18n';
import { parseJsonResponse } from '../utils/safeJson';
import { isSpaPrimaryClick } from '../utils/seoMetaLogic';
import { CertificateCard } from './certifications/CertificateCard';
import { CertificatePreviewModal } from './certifications/CertificatePreviewModal';
import type { CertificationItem } from './certifications/types';
import type { AppRoute } from './Navbar';

interface CertificationsPageViewProps {
  onNavigate: (next: AppRoute) => void;
}

export function CertificationsPageView({ onNavigate }: CertificationsPageViewProps) {
  const { dictionaryCode, t } = useI18n();
  const copy = getCertificationsUiCopy(dictionaryCode);

  const [certifications, setCertifications] = useState<CertificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewCert, setPreviewCert] = useState<CertificationItem | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/certifications');
        const parsed = await parseJsonResponse<{ certifications?: CertificationItem[] }>(
          res,
          copy.errorText
        );
        if (!active) return;
        if (!parsed.ok || !parsed.data) {
          setError(parsed.errorAr || copy.errorText);
        } else {
          setCertifications(parsed.data.certifications || []);
        }
      } catch {
        if (active) setError(copy.errorText);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [copy.errorText]);

  const handleLink = (e: MouseEvent<HTMLAnchorElement>, target: AppRoute) => {
    if (isSpaPrimaryClick(e)) {
      e.preventDefault();
      onNavigate(target);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      {/* Institutional Cross-Navigation */}
      <nav
        aria-label={copy.pageTitle}
        className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-4"
      >
        <a
          href="/about"
          onClick={(e) => handleLink(e, { page: 'about' })}
          className="px-4 py-2 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-white/[0.05] border border-transparent transition-colors"
        >
          {t('footer.about')}
        </a>
        <a
          href="/certifications"
          onClick={(e) => handleLink(e, { page: 'certifications' })}
          aria-current="page"
          className="px-4 py-2 rounded-xl text-sm font-medium bg-sky-500/20 text-sky-200 border border-sky-400/40"
        >
          {copy.navLabel}
        </a>
        <a
          href="/privacy"
          onClick={(e) => handleLink(e, { page: 'privacy' })}
          className="px-4 py-2 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-white/[0.05] border border-transparent transition-colors"
        >
          {t('footer.privacy')}
        </a>
        <a
          href="/terms"
          onClick={(e) => handleLink(e, { page: 'terms' })}
          className="px-4 py-2 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-white/[0.05] border border-transparent transition-colors"
        >
          {t('footer.terms')}
        </a>
        <a
          href="/contact"
          onClick={(e) => handleLink(e, { page: 'contact' })}
          className="px-4 py-2 rounded-xl text-sm font-medium text-slate-300 hover:text-white hover:bg-white/[0.05] border border-transparent transition-colors"
        >
          {t('footer.contact')}
        </a>
      </nav>

      {/* Editorial Institutional Hero */}
      <header className="space-y-4 max-w-3xl">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-400">
          <Award className="w-4 h-4" />
          <span>{copy.pageKicker}</span>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight [text-wrap:balance]">
          {copy.pageTitle}
        </h1>
        <p className="text-base text-slate-300 leading-8">{copy.pageSubtitle}</p>
      </header>

      {/* Certificates Registry List */}
      <section aria-label={copy.pageTitle} className="space-y-6">
        {loading ? (
          <div className="rounded-2xl bg-[#0d1424] border border-white/10 py-14 flex items-center justify-center gap-2.5 text-sm text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
            <span>{copy.loadingText}</span>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-5 flex items-center gap-3 text-sm text-rose-200"
          >
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        ) : certifications.length === 0 ? (
          <div className="rounded-2xl bg-[#0d1424] border border-white/10 p-10 text-center text-sm text-slate-400">
            {copy.emptyText}
          </div>
        ) : (
          <div className="space-y-6">
            {certifications.map((cert) => (
              <CertificateCard key={cert.id} certificate={cert} onViewPdf={setPreviewCert} />
            ))}
          </div>
        )}
      </section>

      {/* Explicit Institutional Accuracy & Scope Statement */}
      <section className="rounded-2xl bg-[#0d1424] border border-white/10 p-6 sm:p-7 space-y-3">
        <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>{copy.transparencyTitle}</span>
        </h2>
        <p className="text-sm text-slate-300 leading-7 max-w-4xl">{copy.transparencyBody}</p>
      </section>

      <CertificatePreviewModal certificate={previewCert} onClose={() => setPreviewCert(null)} />
    </main>
  );
}
