/**
 * DABERHA AI – International Certifications Backend Service
 *
 * - Seeds the official RAIUC certificate idempotently using the exact untouched original PDF.
 * - Enforces automatic expiry calculation on every read (never returns 'valid' past expiryDate).
 * - Never exposes raw pdfBase64 or private/hidden records to unauthenticated callers.
 * - Stores admin-uploaded PDFs untouched (byte-for-byte with SHA-256 verification) in PostgreSQL
 *   so stateless Cloud Run containers preserve original files reliably with strict access control.
 */

import fs from 'fs';
import path from 'path';
import { asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { internationalCertifications } from '../db/schema.ts';
import {
  buildCertificateSlug,
  buildSafePdfDownloadFilename,
  computeEffectiveCertificateStatus,
  resolveSafeCertificatePath,
  SEEDED_RAIUC_ASSET_RELATIVE_PATH,
  SEEDED_RAIUC_CERTIFICATE,
  validateUploadedPdfBuffer,
  validateVerificationUrl,
  type EffectiveCertificateStatus,
  type StoredCertificateStatus,
} from '../utils/certificationsLogic.ts';
import { appendGovernanceAuditLog } from './aiGovernanceService.ts';

const BUNDLED_CERT_ASSETS_DIR = path.resolve(process.cwd(), 'public', 'assets', 'aistudio');

export interface PublicCertificationItem {
  id: number;
  slug: string;
  organizationName: string;
  departmentName: string | null;
  certificateName: string;
  certificateNameAr: string | null;
  issuingOrganization: string;
  issuingOrgKey: string;
  certificateNumber: string;
  issueDate: string;
  expiryDate: string | null;
  storedStatus: StoredCertificateStatus;
  effectiveStatus: EffectiveCertificateStatus;
  isExpired: boolean;
  daysRemaining: number | null;
  verificationUrl: string | null;
  descriptionAr: string;
  descriptionEn: string;
  disclaimerAr: string | null;
  disclaimerEn: string | null;
  isVisible: boolean;
  showOnAboutPage: boolean;
  displayOrder: number;
  hasPdf: boolean;
  pdfOriginalFilename: string | null;
  pdfSizeBytes: number | null;
  pdfSha256: string | null;
  pdfViewUrl: string | null;
  pdfDownloadUrl: string | null;
  updatedAt: string;
}

type CertRow = typeof internationalCertifications.$inferSelect;

function serializeCertificate(row: CertRow, now = new Date()): PublicCertificationItem {
  const { effectiveStatus, isExpired, daysRemaining } = computeEffectiveCertificateStatus({
    storedStatus: row.status,
    expiryDate: row.expiryDate,
    now,
  });

  const hasPdf =
    (row.pdfStorageMode === 'db_stored' && Boolean(row.pdfBase64)) ||
    (row.pdfStorageMode === 'bundled_asset' && Boolean(row.pdfAssetPath));

  return {
    id: row.id,
    slug: row.slug,
    organizationName: row.organizationName,
    departmentName: row.departmentName,
    certificateName: row.certificateName,
    certificateNameAr: row.certificateNameAr,
    issuingOrganization: row.issuingOrganization,
    issuingOrgKey: row.issuingOrgKey,
    certificateNumber: row.certificateNumber,
    issueDate: row.issueDate,
    expiryDate: row.expiryDate,
    storedStatus: (row.status as StoredCertificateStatus) || 'valid',
    effectiveStatus,
    isExpired,
    daysRemaining,
    verificationUrl: row.verificationUrl,
    descriptionAr: row.descriptionAr,
    descriptionEn: row.descriptionEn,
    disclaimerAr: row.disclaimerAr,
    disclaimerEn: row.disclaimerEn,
    isVisible: row.isVisible,
    showOnAboutPage: row.showOnAboutPage,
    displayOrder: row.displayOrder,
    hasPdf,
    pdfOriginalFilename: row.pdfOriginalFilename,
    pdfSizeBytes: row.pdfSizeBytes,
    pdfSha256: row.pdfSha256,
    pdfViewUrl: hasPdf ? `/api/certifications/${row.id}/pdf` : null,
    pdfDownloadUrl: hasPdf ? `/api/certifications/${row.id}/pdf?download=1` : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

let seedPromise: Promise<void> | null = null;

/**
 * Idempotently seeds the official DABERHA AI RAIUC Certificate using the exact
 * untouched attached PDF file (verified via SHA-256).
 */
export async function ensureCertificationsSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      try {
        const existing = await db
          .select({ id: internationalCertifications.id })
          .from(internationalCertifications)
          .where(
            eq(
              internationalCertifications.certificateNumber,
              SEEDED_RAIUC_CERTIFICATE.certificateNumber
            )
          )
          .limit(1);

        if (existing.length > 0) return;

        // Inspect original attached PDF file untouched
        let pdfStorageMode: 'bundled_asset' | 'none' = 'none';
        let pdfAssetPath: string | null = null;
        let pdfSizeBytes: number | null = null;
        let pdfSha256: string | null = null;

        const safePath = resolveSafeCertificatePath(
          BUNDLED_CERT_ASSETS_DIR,
          SEEDED_RAIUC_ASSET_RELATIVE_PATH
        );
        if (safePath && fs.existsSync(safePath)) {
          const rawBuf = fs.readFileSync(safePath);
          const check = validateUploadedPdfBuffer({
            buffer: rawBuf,
            filename: SEEDED_RAIUC_CERTIFICATE.pdfOriginalFilename,
            mimeType: 'application/pdf',
          });
          if (check.valid) {
            pdfStorageMode = 'bundled_asset';
            pdfAssetPath = SEEDED_RAIUC_ASSET_RELATIVE_PATH;
            pdfSizeBytes = check.sizeBytes ?? rawBuf.length;
            pdfSha256 = check.sha256 ?? null;
          }
        }

        await db
          .insert(internationalCertifications)
          .values({
            slug: SEEDED_RAIUC_CERTIFICATE.slug,
            organizationName: SEEDED_RAIUC_CERTIFICATE.organizationName,
            departmentName: SEEDED_RAIUC_CERTIFICATE.departmentName,
            certificateName: SEEDED_RAIUC_CERTIFICATE.certificateName,
            certificateNameAr: SEEDED_RAIUC_CERTIFICATE.certificateNameAr,
            issuingOrganization: SEEDED_RAIUC_CERTIFICATE.issuingOrganization,
            issuingOrgKey: SEEDED_RAIUC_CERTIFICATE.issuingOrgKey,
            certificateNumber: SEEDED_RAIUC_CERTIFICATE.certificateNumber,
            issueDate: SEEDED_RAIUC_CERTIFICATE.issueDate,
            expiryDate: SEEDED_RAIUC_CERTIFICATE.expiryDate,
            status: SEEDED_RAIUC_CERTIFICATE.status,
            verificationUrl: SEEDED_RAIUC_CERTIFICATE.verificationUrl,
            descriptionAr: SEEDED_RAIUC_CERTIFICATE.descriptionAr,
            descriptionEn: SEEDED_RAIUC_CERTIFICATE.descriptionEn,
            disclaimerAr: SEEDED_RAIUC_CERTIFICATE.disclaimerAr,
            disclaimerEn: SEEDED_RAIUC_CERTIFICATE.disclaimerEn,
            isVisible: true,
            showOnAboutPage: true,
            displayOrder: 1,
            pdfStorageMode,
            pdfAssetPath,
            pdfOriginalFilename: SEEDED_RAIUC_CERTIFICATE.pdfOriginalFilename,
            pdfMimeType: 'application/pdf',
            pdfSizeBytes,
            pdfSha256,
            createdByEmail: 'system-seed',
            updatedByEmail: 'system-seed',
          })
          .onConflictDoNothing();
      } catch (err) {
        seedPromise = null;
        console.error('Certifications seed warning:', err);
      }
    })();
  }
  return seedPromise;
}

export async function listPublicCertifications(options?: {
  aboutOnly?: boolean;
}): Promise<PublicCertificationItem[]> {
  await ensureCertificationsSeeded();
  const rows = await db
    .select({
      id: internationalCertifications.id,
      slug: internationalCertifications.slug,
      organizationName: internationalCertifications.organizationName,
      departmentName: internationalCertifications.departmentName,
      certificateName: internationalCertifications.certificateName,
      certificateNameAr: internationalCertifications.certificateNameAr,
      issuingOrganization: internationalCertifications.issuingOrganization,
      issuingOrgKey: internationalCertifications.issuingOrgKey,
      certificateNumber: internationalCertifications.certificateNumber,
      issueDate: internationalCertifications.issueDate,
      expiryDate: internationalCertifications.expiryDate,
      status: internationalCertifications.status,
      verificationUrl: internationalCertifications.verificationUrl,
      descriptionAr: internationalCertifications.descriptionAr,
      descriptionEn: internationalCertifications.descriptionEn,
      disclaimerAr: internationalCertifications.disclaimerAr,
      disclaimerEn: internationalCertifications.disclaimerEn,
      isVisible: internationalCertifications.isVisible,
      showOnAboutPage: internationalCertifications.showOnAboutPage,
      displayOrder: internationalCertifications.displayOrder,
      pdfStorageMode: internationalCertifications.pdfStorageMode,
      pdfAssetPath: internationalCertifications.pdfAssetPath,
      pdfOriginalFilename: internationalCertifications.pdfOriginalFilename,
      pdfMimeType: internationalCertifications.pdfMimeType,
      pdfSizeBytes: internationalCertifications.pdfSizeBytes,
      pdfSha256: internationalCertifications.pdfSha256,
      createdByEmail: internationalCertifications.createdByEmail,
      updatedByEmail: internationalCertifications.updatedByEmail,
      createdAt: internationalCertifications.createdAt,
      updatedAt: internationalCertifications.updatedAt,
    })
    .from(internationalCertifications)
    .where(eq(internationalCertifications.isVisible, true))
    .orderBy(asc(internationalCertifications.displayOrder), desc(internationalCertifications.createdAt));

  const filtered = options?.aboutOnly ? rows.filter((r) => r.showOnAboutPage) : rows;
  return filtered.map((r) =>
    serializeCertificate({ ...r, pdfBase64: r.pdfStorageMode === 'db_stored' ? 'present' : null })
  );
}

export async function listAdminCertifications(): Promise<PublicCertificationItem[]> {
  await ensureCertificationsSeeded();
  const rows = await db
    .select({
      id: internationalCertifications.id,
      slug: internationalCertifications.slug,
      organizationName: internationalCertifications.organizationName,
      departmentName: internationalCertifications.departmentName,
      certificateName: internationalCertifications.certificateName,
      certificateNameAr: internationalCertifications.certificateNameAr,
      issuingOrganization: internationalCertifications.issuingOrganization,
      issuingOrgKey: internationalCertifications.issuingOrgKey,
      certificateNumber: internationalCertifications.certificateNumber,
      issueDate: internationalCertifications.issueDate,
      expiryDate: internationalCertifications.expiryDate,
      status: internationalCertifications.status,
      verificationUrl: internationalCertifications.verificationUrl,
      descriptionAr: internationalCertifications.descriptionAr,
      descriptionEn: internationalCertifications.descriptionEn,
      disclaimerAr: internationalCertifications.disclaimerAr,
      disclaimerEn: internationalCertifications.disclaimerEn,
      isVisible: internationalCertifications.isVisible,
      showOnAboutPage: internationalCertifications.showOnAboutPage,
      displayOrder: internationalCertifications.displayOrder,
      pdfStorageMode: internationalCertifications.pdfStorageMode,
      pdfAssetPath: internationalCertifications.pdfAssetPath,
      pdfOriginalFilename: internationalCertifications.pdfOriginalFilename,
      pdfMimeType: internationalCertifications.pdfMimeType,
      pdfSizeBytes: internationalCertifications.pdfSizeBytes,
      pdfSha256: internationalCertifications.pdfSha256,
      createdByEmail: internationalCertifications.createdByEmail,
      updatedByEmail: internationalCertifications.updatedByEmail,
      createdAt: internationalCertifications.createdAt,
      updatedAt: internationalCertifications.updatedAt,
    })
    .from(internationalCertifications)
    .orderBy(asc(internationalCertifications.displayOrder), desc(internationalCertifications.createdAt));

  return rows.map((r) =>
    serializeCertificate({ ...r, pdfBase64: r.pdfStorageMode === 'db_stored' ? 'present' : null })
  );
}

/**
 * Resolves the exact unmodified original PDF bytes for a certificate.
 * Enforces visibility access control: hidden certificates are ONLY served to verified Admins.
 */
export async function getCertificatePdfDocument(params: {
  id: number;
  isAdmin: boolean;
}): Promise<
  | { ok: true; buffer: Buffer; filename: string; sha256: string | null; isHidden: boolean }
  | { ok: false; status: number; errorAr: string }
> {
  await ensureCertificationsSeeded();

  const rows = await db
    .select()
    .from(internationalCertifications)
    .where(eq(internationalCertifications.id, params.id))
    .limit(1);

  if (rows.length === 0) {
    return { ok: false, status: 404, errorAr: 'الشهادة المطلوبة غير موجودة.' };
  }

  const cert = rows[0];
  if (!cert.isVisible && !params.isAdmin) {
    // Do not reveal hidden/private admin certificates to unauthorized callers
    return { ok: false, status: 404, errorAr: 'الشهادة المطلوبة غير متاحة للعرض العام.' };
  }

  const downloadFilename = buildSafePdfDownloadFilename(
    cert.pdfOriginalFilename,
    cert.certificateNumber
  );

  if (cert.pdfStorageMode === 'db_stored' && cert.pdfBase64) {
    const buffer = Buffer.from(cert.pdfBase64, 'base64');
    return {
      ok: true,
      buffer,
      filename: downloadFilename,
      sha256: cert.pdfSha256,
      isHidden: !cert.isVisible,
    };
  }

  if (cert.pdfStorageMode === 'bundled_asset' && cert.pdfAssetPath) {
    const safePath = resolveSafeCertificatePath(BUNDLED_CERT_ASSETS_DIR, cert.pdfAssetPath);
    if (!safePath || !fs.existsSync(safePath)) {
      return { ok: false, status: 404, errorAr: 'ملف PDF الأصلي غير متوفر حالياً.' };
    }
    const buffer = fs.readFileSync(safePath);
    return {
      ok: true,
      buffer,
      filename: downloadFilename,
      sha256: cert.pdfSha256,
      isHidden: !cert.isVisible,
    };
  }

  return { ok: false, status: 404, errorAr: 'لا يوجد ملف PDF مرفق لهذه الشهادة بعد.' };
}

export async function createCertificationRecord(params: {
  organizationName: string;
  departmentName?: string | null;
  certificateName: string;
  certificateNameAr?: string | null;
  issuingOrganization: string;
  issuingOrgKey?: string;
  certificateNumber: string;
  issueDate: string;
  expiryDate?: string | null;
  status: StoredCertificateStatus;
  verificationUrl?: string | null;
  descriptionAr: string;
  descriptionEn: string;
  disclaimerAr?: string | null;
  disclaimerEn?: string | null;
  isVisible: boolean;
  showOnAboutPage: boolean;
  displayOrder: number;
  pdfUpload?: { filename: string; mimeType?: string | null; dataBase64: string } | null;
  actorUserId: number;
  actorEmail: string;
}): Promise<PublicCertificationItem> {
  const urlCheck = validateVerificationUrl(params.verificationUrl);
  if (!urlCheck.valid) {
    throw new Error(urlCheck.errorAr || 'رابط التحقق غير صالح.');
  }

  let pdfFields: Partial<typeof internationalCertifications.$inferInsert> = {
    pdfStorageMode: 'none',
  };

  if (params.pdfUpload && params.pdfUpload.dataBase64) {
    const cleanedBase64 = params.pdfUpload.dataBase64.replace(/^data:application\/pdf;base64,/i, '').trim();
    const rawBuf = Buffer.from(cleanedBase64, 'base64');
    const check = validateUploadedPdfBuffer({
      buffer: rawBuf,
      filename: params.pdfUpload.filename,
      mimeType: params.pdfUpload.mimeType,
    });
    if (!check.valid) {
      throw new Error(check.errorAr || 'ملف PDF غير صالح.');
    }
    pdfFields = {
      pdfStorageMode: 'db_stored',
      pdfAssetPath: null,
      pdfOriginalFilename: buildSafePdfDownloadFilename(
        params.pdfUpload.filename,
        params.certificateNumber
      ),
      pdfMimeType: 'application/pdf',
      pdfSizeBytes: check.sizeBytes ?? rawBuf.length,
      pdfSha256: check.sha256 ?? null,
      pdfBase64: rawBuf.toString('base64'),
    };
  }

  const slug = `${buildCertificateSlug(params.certificateNumber, params.certificateName)}-${Date.now().toString(36).slice(-4)}`;

  const [created] = await db
    .insert(internationalCertifications)
    .values({
      slug,
      organizationName: params.organizationName.trim(),
      departmentName: params.departmentName?.trim() || null,
      certificateName: params.certificateName.trim(),
      certificateNameAr: params.certificateNameAr?.trim() || null,
      issuingOrganization: params.issuingOrganization.trim(),
      issuingOrgKey: params.issuingOrgKey?.trim() || 'custom',
      certificateNumber: params.certificateNumber.trim(),
      issueDate: params.issueDate.trim(),
      expiryDate: params.expiryDate?.trim() || null,
      status: params.status,
      verificationUrl: urlCheck.normalizedUrl,
      descriptionAr: params.descriptionAr.trim(),
      descriptionEn: params.descriptionEn.trim(),
      disclaimerAr: params.disclaimerAr?.trim() || null,
      disclaimerEn: params.disclaimerEn?.trim() || null,
      isVisible: params.isVisible,
      showOnAboutPage: params.showOnAboutPage,
      displayOrder: params.displayOrder,
      ...pdfFields,
      createdByEmail: params.actorEmail,
      updatedByEmail: params.actorEmail,
    })
    .returning();

  await appendGovernanceAuditLog({
    eventCategory: 'policy_change',
    action: 'CERTIFICATION_CREATED',
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    toolPurpose: 'international_certifications',
    metadata: {
      certificateId: created.id,
      certificateNumber: created.certificateNumber,
      hasPdf: created.pdfStorageMode !== 'none',
      isVisible: created.isVisible,
    },
  });

  return serializeCertificate(created);
}

export async function updateCertificationMetadata(params: {
  id: number;
  patch: Partial<{
    organizationName: string;
    departmentName: string | null;
    certificateName: string;
    certificateNameAr: string | null;
    issuingOrganization: string;
    issuingOrgKey: string;
    certificateNumber: string;
    issueDate: string;
    expiryDate: string | null;
    status: StoredCertificateStatus;
    verificationUrl: string | null;
    descriptionAr: string;
    descriptionEn: string;
    disclaimerAr: string | null;
    disclaimerEn: string | null;
    isVisible: boolean;
    showOnAboutPage: boolean;
    displayOrder: number;
  }>;
  actorUserId: number;
  actorEmail: string;
}): Promise<PublicCertificationItem | null> {
  if (params.patch.verificationUrl !== undefined) {
    const urlCheck = validateVerificationUrl(params.patch.verificationUrl);
    if (!urlCheck.valid) {
      throw new Error(urlCheck.errorAr || 'رابط التحقق غير صالح.');
    }
    params.patch.verificationUrl = urlCheck.normalizedUrl;
  }

  const [updated] = await db
    .update(internationalCertifications)
    .set({
      ...params.patch,
      updatedByEmail: params.actorEmail,
      updatedAt: new Date(),
    })
    .where(eq(internationalCertifications.id, params.id))
    .returning();

  if (!updated) return null;

  await appendGovernanceAuditLog({
    eventCategory: 'policy_change',
    action: 'CERTIFICATION_UPDATED',
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    toolPurpose: 'international_certifications',
    metadata: {
      certificateId: updated.id,
      certificateNumber: updated.certificateNumber,
      isVisible: updated.isVisible,
      status: updated.status,
    },
  });

  return serializeCertificate(updated);
}

/**
 * Replaces or attaches an untouched original PDF file (used for new uploads and certificate renewals).
 */
export async function uploadCertificationPdf(params: {
  id: number;
  filename: string;
  mimeType?: string | null;
  dataBase64: string;
  actorUserId: number;
  actorEmail: string;
}): Promise<PublicCertificationItem | null> {
  const existingRows = await db
    .select({
      id: internationalCertifications.id,
      certificateNumber: internationalCertifications.certificateNumber,
    })
    .from(internationalCertifications)
    .where(eq(internationalCertifications.id, params.id))
    .limit(1);

  if (existingRows.length === 0) return null;

  const cleanedBase64 = params.dataBase64.replace(/^data:application\/pdf;base64,/i, '').trim();
  const rawBuf = Buffer.from(cleanedBase64, 'base64');
  const check = validateUploadedPdfBuffer({
    buffer: rawBuf,
    filename: params.filename,
    mimeType: params.mimeType,
  });

  if (!check.valid) {
    throw new Error(check.errorAr || 'ملف PDF المرفوع غير صالح.');
  }

  const safeFilename = buildSafePdfDownloadFilename(
    params.filename,
    existingRows[0].certificateNumber
  );

  const [updated] = await db
    .update(internationalCertifications)
    .set({
      pdfStorageMode: 'db_stored',
      pdfAssetPath: null,
      pdfOriginalFilename: safeFilename,
      pdfMimeType: 'application/pdf',
      pdfSizeBytes: check.sizeBytes ?? rawBuf.length,
      pdfSha256: check.sha256 ?? null,
      pdfBase64: rawBuf.toString('base64'),
      updatedByEmail: params.actorEmail,
      updatedAt: new Date(),
    })
    .where(eq(internationalCertifications.id, params.id))
    .returning();

  if (!updated) return null;

  await appendGovernanceAuditLog({
    eventCategory: 'policy_change',
    action: 'CERTIFICATION_PDF_UPLOADED',
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    toolPurpose: 'international_certifications',
    metadata: {
      certificateId: updated.id,
      certificateNumber: updated.certificateNumber,
      pdfSizeBytes: updated.pdfSizeBytes,
      pdfSha256: updated.pdfSha256,
    },
  });

  return serializeCertificate(updated);
}

export async function deleteCertificationRecord(params: {
  id: number;
  actorUserId: number;
  actorEmail: string;
}): Promise<boolean> {
  const [deleted] = await db
    .delete(internationalCertifications)
    .where(eq(internationalCertifications.id, params.id))
    .returning({
      id: internationalCertifications.id,
      certificateNumber: internationalCertifications.certificateNumber,
    });

  if (!deleted) return false;

  await appendGovernanceAuditLog({
    eventCategory: 'policy_change',
    action: 'CERTIFICATION_DELETED',
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    toolPurpose: 'international_certifications',
    metadata: {
      certificateId: deleted.id,
      certificateNumber: deleted.certificateNumber,
    },
  });

  return true;
}
