/**
 * DABERHA AI – International Certifications Express Routes
 *
 * Mounted at /api/certifications:
 * - Public read-only listing: GET /api/certifications (?aboutOnly=1)
 * - Protected original PDF streaming: GET /api/certifications/:id/pdf (?download=1)
 *   (Hidden certificates are blocked for non-admin callers with HTTP 404)
 * - Strictly Admin-Only RBAC endpoints (/api/certifications/admin/*): requireAuth + requireAdmin
 */

import { Router } from 'express';
import { z } from 'zod';
import { isValidIsoDateString } from '../../utils/certificationsLogic.ts';
import { optionalAuth, requireAdmin, requireAuth, type AuthRequest } from '../authMiddleware.ts';
import {
  createCertificationRecord,
  deleteCertificationRecord,
  getCertificatePdfDocument,
  listAdminCertifications,
  listPublicCertifications,
  updateCertificationMetadata,
  uploadCertificationPdf,
} from '../certificationsService.ts';

export const certificationsRouter = Router();

// ============================================================================
// 1. PUBLIC ENDPOINTS (Read-only, visible certificates only)
// ============================================================================

certificationsRouter.get('/', async (req, res) => {
  try {
    const aboutOnly = req.query.aboutOnly === '1' || req.query.aboutOnly === 'true';
    const items = await listPublicCertifications({ aboutOnly });
    res.setHeader('Cache-Control', 'no-cache');
    return res.json({ certifications: items });
  } catch (err) {
    console.error('List public certifications error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل سجل الشهادات حالياً.' });
  }
});

// Serves the exact unmodified original PDF file (inline preview or attachment download)
certificationsRouter.get('/:id/pdf', optionalAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'معرف الشهادة غير صالح.' });
  }

  try {
    const isAdmin = req.dbUser?.role === 'admin' && req.dbUser.isActive;
    const result = await getCertificatePdfDocument({ id, isAdmin });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.errorAr });
    }

    const isDownload = req.query.download === '1' || req.query.download === 'true';
    const dispositionType = isDownload ? 'attachment' : 'inline';

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `${dispositionType}; filename="${result.filename}"`);
    res.setHeader('Content-Length', String(result.buffer.length));
    if (result.sha256) {
      res.setHeader('X-Certificate-SHA256', result.sha256);
    }
    res.setHeader(
      'Cache-Control',
      result.isHidden ? 'no-store, private' : 'private, max-age=300'
    );

    return res.status(200).send(result.buffer);
  } catch (err) {
    console.error('Serve certificate PDF error:', err);
    return res.status(500).json({ error: 'تعذّر عرض ملف PDF الخاص بالشهادة.' });
  }
});

// ============================================================================
// 2. STRICTLY ADMIN-ONLY MANAGEMENT API (/api/certifications/admin/*)
// ============================================================================

const adminCertRouter = Router();
adminCertRouter.use(requireAuth, requireAdmin);

const isoDateField = z
  .string()
  .trim()
  .refine((v) => isValidIsoDateString(v), 'التاريخ يجب أن يكون بصيغة YYYY-MM-DD صحيحة.');

const optionalIsoDateField = z
  .string()
  .trim()
  .nullable()
  .optional()
  .refine(
    (v) => v === undefined || v === null || v === '' || isValidIsoDateString(v),
    'تاريخ الانتهاء يجب أن يكون بصيغة YYYY-MM-DD صحيحة.'
  );

const pdfUploadPayloadSchema = z.object({
  filename: z.string().trim().min(5).max(180),
  mimeType: z.string().trim().max(80).optional().nullable(),
  dataBase64: z.string().min(120).max(15_000_000),
});

const createCertSchema = z.object({
  organizationName: z.string().trim().min(2).max(160).default('DABERHA AI'),
  departmentName: z.string().trim().max(160).optional().nullable(),
  certificateName: z.string().trim().min(3).max(200),
  certificateNameAr: z.string().trim().max(200).optional().nullable(),
  issuingOrganization: z.string().trim().min(2).max(200),
  issuingOrgKey: z.enum(['raiuc', 'custom']).optional().default('custom'),
  certificateNumber: z.string().trim().min(3).max(120),
  issueDate: isoDateField,
  expiryDate: optionalIsoDateField,
  status: z.enum(['valid', 'expired', 'revoked']).default('valid'),
  verificationUrl: z.string().trim().max(500).optional().nullable(),
  descriptionAr: z.string().trim().min(10).max(2000),
  descriptionEn: z.string().trim().min(10).max(2000),
  disclaimerAr: z.string().trim().max(1000).optional().nullable(),
  disclaimerEn: z.string().trim().max(1000).optional().nullable(),
  isVisible: z.boolean().optional().default(true),
  showOnAboutPage: z.boolean().optional().default(true),
  displayOrder: z.number().int().min(0).max(9999).optional().default(10),
  pdfUpload: pdfUploadPayloadSchema.optional().nullable(),
});

const updateCertSchema = createCertSchema.omit({ pdfUpload: true }).partial();

adminCertRouter.get('/list', async (_req: AuthRequest, res) => {
  try {
    const items = await listAdminCertifications();
    return res.json({ certifications: items });
  } catch (err) {
    console.error('Admin list certifications error:', err);
    return res.status(500).json({ error: 'تعذّر تحميل الشهادات في لوحة الإدارة.' });
  }
});

adminCertRouter.post('/', async (req: AuthRequest, res) => {
  const parsed = createCertSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'بيانات الشهادة غير صالحة.',
    });
  }

  try {
    const created = await createCertificationRecord({
      ...parsed.data,
      expiryDate: parsed.data.expiryDate || null,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
    });
    return res.status(201).json({ ok: true, certification: created });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'تعذّر إنشاء الشهادة.';
    const isDuplicate = msg.toLowerCase().includes('unique') || msg.toLowerCase().includes('duplicate');
    return res.status(400).json({
      error: isDuplicate ? 'رقم الشهادة مستخدم مسبقاً في السجل.' : msg,
    });
  }
});

adminCertRouter.patch('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'معرف الشهادة غير صالح.' });
  }

  const parsed = updateCertSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'بيانات التعديل غير صالحة.',
    });
  }

  try {
    const patchData = {
      ...parsed.data,
      ...(parsed.data.expiryDate === '' ? { expiryDate: null } : {}),
    };
    const updated = await updateCertificationMetadata({
      id,
      patch: patchData,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
    });
    if (!updated) {
      return res.status(404).json({ error: 'الشهادة غير موجودة.' });
    }
    return res.json({ ok: true, certification: updated });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'تعذّر تحديث بيانات الشهادة.',
    });
  }
});

adminCertRouter.post('/:id/pdf', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'معرف الشهادة غير صالح.' });
  }

  const parsed = pdfUploadPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'بيانات ملف PDF المرفوع غير مكتملة أو غير صالحة.',
    });
  }

  try {
    const updated = await uploadCertificationPdf({
      id,
      filename: parsed.data.filename,
      mimeType: parsed.data.mimeType,
      dataBase64: parsed.data.dataBase64,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
    });
    if (!updated) {
      return res.status(404).json({ error: 'الشهادة غير موجودة.' });
    }
    return res.json({ ok: true, certification: updated });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'تعذّر رفع ملف PDF.',
    });
  }
});

adminCertRouter.delete('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'معرف الشهادة غير صالح.' });
  }

  try {
    const deleted = await deleteCertificationRecord({
      id,
      actorUserId: req.dbUser!.id,
      actorEmail: req.dbUser!.email,
    });
    if (!deleted) {
      return res.status(404).json({ error: 'الشهادة غير موجودة.' });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('Delete certification error:', err);
    return res.status(500).json({ error: 'تعذّر حذف الشهادة.' });
  }
});

certificationsRouter.use('/admin', adminCertRouter);
