import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  XCircle,
} from 'lucide-react';
import { useI18n } from '../../context/I18nContext';
import { getCertificationsUiCopy } from '../../utils/certificationsI18n';
import { RaiucLogoBadge } from './RaiucLogoBadge';
import type { CertificationItem } from './types';

interface CertificateCardProps {
  certificate: CertificationItem;
  onViewPdf: (certificate: CertificationItem) => void;
  compact?: boolean;
}

function formatCertificateDate(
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

export function CertificateCard({
  certificate,
  onViewPdf,
  compact = false,
}: CertificateCardProps) {
  const { dictionaryCode, formatDate } = useI18n();
  const copy = getCertificationsUiCopy(dictionaryCode);
  const isArabic = dictionaryCode === 'ar';

  const statusMeta =
    certificate.effectiveStatus === 'valid'
      ? {
          label: copy.statusValid,
          textClass: 'text-emerald-400',
          Icon: CheckCircle2,
        }
      : certificate.effectiveStatus === 'expired'
      ? {
          label: copy.statusExpired,
          textClass: 'text-amber-300',
          Icon: AlertTriangle,
        }
      : {
          label: copy.statusRevoked,
          textClass: 'text-rose-400',
          Icon: XCircle,
        };

  const StatusIcon = statusMeta.Icon;
  const localizedTitle =
    isArabic && certificate.certificateNameAr
      ? certificate.certificateNameAr
      : certificate.certificateName;
  const secondaryTitle =
    isArabic && certificate.certificateNameAr ? certificate.certificateName : null;
  const description = isArabic ? certificate.descriptionAr : certificate.descriptionEn;
  const disclaimer = isArabic ? certificate.disclaimerAr : certificate.disclaimerEn;

  return (
    <article className="rounded-2xl bg-[#0d1424] border border-white/10 hover:border-sky-400/30 transition-colors duration-200 overflow-hidden">
      {/* Top Institutional Header */}
      <div className="p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
            <RaiucLogoBadge issuingOrgKey={certificate.issuingOrgKey} size={compact ? 'sm' : 'md'} />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                <span className="font-semibold text-sky-300">{certificate.organizationName}</span>
                {certificate.departmentName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{certificate.departmentName}</span>
                  </>
                )}
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-bold text-white leading-snug">
                {localizedTitle}
              </h3>
              {secondaryTitle && (
                <p className="text-xs font-medium text-slate-400" dir="ltr">
                  {secondaryTitle}
                </p>
              )}
            </div>
          </div>

          {/* Explicit Status Text + Icon (Zero Pill Clutter, Accessible Non-Hue-Only State) */}
          <div className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 ${statusMeta.textClass}`}>
            <StatusIcon className="w-4 h-4 shrink-0" />
            <span>{statusMeta.label}</span>
          </div>
        </div>

        {/* Clear Commitment Description */}
        <p className="text-sm text-slate-300 leading-7 max-w-3xl">{description}</p>

        {/* Structured Accession Metadata Grid (Hairline Dividers, Tabular Figures) */}
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-y-4 gap-x-6 pt-5 border-t border-white/10 text-xs">
          <div className="space-y-1">
            <dt className="text-slate-400">{copy.issuingOrgLabel}</dt>
            <dd className="font-medium text-slate-100 leading-snug">
              {certificate.issuingOrganization}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-slate-400">{copy.certificateNumberLabel}</dt>
            <dd className="font-mono tabular-nums font-semibold text-white" dir="ltr">
              {certificate.certificateNumber}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-slate-400">{copy.issueDateLabel}</dt>
            <dd className="font-medium tabular-nums text-slate-100">
              {formatCertificateDate(certificate.issueDate, formatDate)}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-slate-400">{copy.expiryDateLabel}</dt>
            <dd
              className={`font-medium tabular-nums ${
                certificate.effectiveStatus === 'expired' ? 'text-amber-300' : 'text-slate-100'
              }`}
            >
              {formatCertificateDate(certificate.expiryDate, formatDate)}
            </dd>
          </div>
        </dl>

        {/* Transparent Non-ISO / Scope Notice */}
        {disclaimer && (
          <p className="text-xs text-slate-400 leading-6 pt-4 border-t border-white/[0.07]">
            {disclaimer}
          </p>
        )}

        {/* Official Verification URL Visible Clearly */}
        {certificate.verificationUrl && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
            <span>{copy.officialVerificationLinkLabel}:</span>
            <a
              href={certificate.verificationUrl}
              target="_blank"
              rel="noopener noreferrer"
              dir="ltr"
              className="font-mono text-sky-300 hover:text-sky-200 underline underline-offset-4 break-all"
            >
              {certificate.verificationUrl}
            </a>
          </div>
        )}
      </div>

      {/* Action Footer */}
      <div className="px-6 sm:px-7 py-4 border-t border-white/10 bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!certificate.hasPdf}
            onClick={() => onViewPdf(certificate)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Eye className="w-4 h-4 shrink-0" />
            <span>{copy.btnViewCertificate}</span>
          </button>

          {certificate.hasPdf && certificate.pdfDownloadUrl ? (
            <a
              href={certificate.pdfDownloadUrl}
              download={certificate.pdfOriginalFilename || `${certificate.certificateNumber}.pdf`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{copy.btnDownloadPdf}</span>
            </a>
          ) : null}

          {certificate.verificationUrl ? (
            <a
              href={certificate.verificationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4 text-sky-400 shrink-0" />
              <span>{copy.btnVerifyCertificate}</span>
            </a>
          ) : null}
        </div>

        {certificate.pdfSizeBytes ? (
          <div className="text-[11px] font-mono tabular-nums text-slate-500" dir="ltr">
            PDF · {Math.max(1, Math.round(certificate.pdfSizeBytes / 1024))} KB
          </div>
        ) : null}
      </div>
    </article>
  );
}
