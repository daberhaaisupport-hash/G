import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, ExternalLink, FileText, ShieldCheck, X } from 'lucide-react';
import { useI18n } from '../../context/I18nContext';
import { getCertificationsUiCopy } from '../../utils/certificationsI18n';
import { RaiucLogoBadge } from './RaiucLogoBadge';
import type { CertificationItem } from './types';

interface CertificatePreviewModalProps {
  certificate: CertificationItem | null;
  onClose: () => void;
}

function detectInlinePdfViewerSupport(): boolean {
  if (typeof navigator === 'undefined') return true;
  if (typeof navigator.pdfViewerEnabled === 'boolean') {
    return navigator.pdfViewerEnabled;
  }
  return true;
}

function formatIsoDate(
  isoDate: string | null | undefined,
  formatDate: (d: Date | string | number, opts?: Intl.DateTimeFormatOptions) => string
): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return formatDate(dt, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function CertificatePreviewModal({
  certificate,
  onClose,
}: CertificatePreviewModalProps) {
  const { dictionaryCode, dir, formatDate } = useI18n();
  const copy = getCertificationsUiCopy(dictionaryCode);
  const [forceEmbed, setForceEmbed] = useState(false);

  useEffect(() => {
    setForceEmbed(false);
  }, [certificate?.id]);

  useEffect(() => {
    if (!certificate) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [certificate, onClose]);

  if (!certificate || typeof document === 'undefined') return null;

  const isArabic = dictionaryCode === 'ar';
  const displayName =
    isArabic && certificate.certificateNameAr
      ? `${certificate.certificateNameAr} (${certificate.certificateName})`
      : certificate.certificateName;
  const canInlinePdf = forceEmbed || detectInlinePdfViewerSupport();
  const formattedIssue = formatIsoDate(certificate.issueDate, formatDate);
  const formattedExpiry = formatIsoDate(certificate.expiryDate, formatDate);

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="certificate-preview-modal-title"
      dir={dir}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl bg-[#0d1424] border border-white/15 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/10 bg-[#0b1120]">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs text-emerald-400 font-medium">
              <FileText className="w-4 h-4 shrink-0" />
              <span>{copy.previewTitle}</span>
            </div>
            <h2
              id="certificate-preview-modal-title"
              className="font-display text-base sm:text-lg font-bold text-white truncate"
            >
              {displayName}
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
              <span>{certificate.organizationName}</span>
              {certificate.departmentName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{certificate.departmentName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-200" dir="ltr">
                {certificate.certificateNumber}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={copy.btnClosePreview}
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Embedded Original PDF Viewport or Accessible Document Preview Fallback */}
        <div className="flex-1 min-h-[340px] sm:min-h-[500px] bg-[#070b14] relative flex flex-col overflow-y-auto">
          {certificate.hasPdf && certificate.pdfViewUrl ? (
            canInlinePdf ? (
              <iframe
                src={`${certificate.pdfViewUrl}#view=FitH`}
                title={`${certificate.certificateName} - ${certificate.certificateNumber}`}
                className="w-full flex-1 min-h-[360px] sm:min-h-[500px] border-0 bg-white"
              />
            ) : (
              <div
                className="flex-1 flex items-center justify-center p-5 sm:p-8"
                data-testid="certificate-pdf-fallback-card"
              >
                <div className="w-full max-w-2xl rounded-2xl bg-white text-slate-900 border-2 border-emerald-700/80 shadow-xl p-6 sm:p-8 space-y-6 text-center">
                  <div className="flex justify-center">
                    <div className="inline-flex items-center gap-3 px-4 py-2 rounded-xl bg-slate-900 text-white">
                      <RaiucLogoBadge issuingOrgKey={certificate.issuingOrgKey} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold tracking-[0.18em] uppercase text-emerald-700">
                      {certificate.issuingOrganization}
                    </p>
                    <h3 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
                      {certificate.certificateName}
                    </h3>
                    <p className="text-lg font-bold text-emerald-700 pt-1">
                      {certificate.organizationName}
                    </p>
                    {certificate.departmentName && (
                      <p className="text-sm text-slate-600">[{certificate.departmentName}]</p>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-y border-slate-200 py-4 text-xs">
                    <div>
                      <div className="text-slate-500 uppercase tracking-wider text-[10px]">
                        {copy.issueDateLabel}
                      </div>
                      <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                        {formattedIssue}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 uppercase tracking-wider text-[10px]">
                        {copy.expiryDateLabel}
                      </div>
                      <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                        {formattedExpiry}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 uppercase tracking-wider text-[10px]">
                        {copy.certificateNumberLabel}
                      </div>
                      <div
                        className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums"
                        dir="ltr"
                      >
                        {certificate.certificateNumber}
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {copy.previewFallbackNote}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <a
                      href={certificate.pdfViewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
                    >
                      <FileText className="w-4 h-4" />
                      <span>{copy.btnOpenPdfNewTab}</span>
                    </a>
                    {certificate.pdfDownloadUrl && (
                      <a
                        href={certificate.pdfDownloadUrl}
                        download={
                          certificate.pdfOriginalFilename || `${certificate.certificateNumber}.pdf`
                        }
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                      >
                        <Download className="w-4 h-4" />
                        <span>{copy.btnDownloadPdf}</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setForceEmbed(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-medium transition-colors"
                    >
                      <span>{isArabic ? 'تفعيل المعاينة المضمنة' : 'Load Inline Viewer'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-400">
              {copy.noPdfAttached}
            </div>
          )}
        </div>

        {/* Footer Actions & Authenticity Integrity Bar */}
        <div className="px-5 py-4 border-t border-white/10 bg-[#0b1120] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{copy.originalPdfNotice}</span>
            </span>
            {certificate.pdfSha256 && (
              <span className="font-mono tabular-nums text-[11px] text-slate-400" dir="ltr">
                {copy.sha256Label}: {certificate.pdfSha256.slice(0, 16)}…
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            {certificate.verificationUrl && (
              <a
                href={certificate.verificationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
                <span>{copy.btnVerifyCertificate}</span>
              </a>
            )}
            {certificate.hasPdf && certificate.pdfViewUrl && (
              <a
                href={certificate.pdfViewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-slate-300" />
                <span>{copy.btnOpenPdfNewTab}</span>
              </a>
            )}
            {certificate.hasPdf && certificate.pdfDownloadUrl && (
              <a
                href={certificate.pdfDownloadUrl}
                download={certificate.pdfOriginalFilename || `${certificate.certificateNumber}.pdf`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{copy.btnDownloadPdf}</span>
              </a>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
