import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileUp,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseJsonResponse } from '../utils/safeJson';
import { CertificatePreviewModal } from './certifications/CertificatePreviewModal';
import type { CertificationItem } from './certifications/types';

interface CertFormState {
  organizationName: string;
  departmentName: string;
  certificateName: string;
  certificateNameAr: string;
  issuingOrganization: string;
  issuingOrgKey: 'raiuc' | 'custom';
  certificateNumber: string;
  issueDate: string;
  expiryDate: string;
  status: 'valid' | 'expired' | 'revoked';
  verificationUrl: string;
  descriptionAr: string;
  descriptionEn: string;
  disclaimerAr: string;
  disclaimerEn: string;
  isVisible: boolean;
  showOnAboutPage: boolean;
  displayOrder: number;
}

const EMPTY_FORM: CertFormState = {
  organizationName: 'DABERHA AI',
  departmentName: 'AI and Automation Department',
  certificateName: '',
  certificateNameAr: '',
  issuingOrganization: '',
  issuingOrgKey: 'custom',
  certificateNumber: '',
  issueDate: new Date().toISOString().slice(0, 10),
  expiryDate: '',
  status: 'valid',
  verificationUrl: '',
  descriptionAr: '',
  descriptionEn: '',
  disclaimerAr: '',
  disclaimerEn: '',
  isVisible: true,
  showOnAboutPage: true,
  displayOrder: 10,
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('تعذّر قراءة ملف PDF المختار.'));
    reader.readAsDataURL(file);
  });
}

export function AdminCertificationsTab() {
  const { apiFetch } = useAuth();
  const [items, setItems] = useState<CertificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | 'form' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<CertFormState>(EMPTY_FORM);
  const [createPdfFile, setCreatePdfFile] = useState<File | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [previewCert, setPreviewCert] = useState<CertificationItem | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/certifications/admin/list');
      const parsed = await parseJsonResponse<{ certifications?: CertificationItem[] }>(
        res,
        'تعذّر تحميل سجل الشهادات في لوحة الإدارة.'
      );
      if (!parsed.ok || !parsed.data) {
        setError(parsed.errorAr || 'تعذّر تحميل سجل الشهادات.');
      } else {
        setItems(parsed.data.certifications || []);
        setError(null);
      }
    } catch {
      setError('حدث خطأ أثناء الاتصال بخدمة الشهادات.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const openCreateForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setCreatePdfFile(null);
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const openEditForm = (cert: CertificationItem) => {
    setEditingId(cert.id);
    setForm({
      organizationName: cert.organizationName,
      departmentName: cert.departmentName || '',
      certificateName: cert.certificateName,
      certificateNameAr: cert.certificateNameAr || '',
      issuingOrganization: cert.issuingOrganization,
      issuingOrgKey: cert.issuingOrgKey === 'raiuc' ? 'raiuc' : 'custom',
      certificateNumber: cert.certificateNumber,
      issueDate: cert.issueDate,
      expiryDate: cert.expiryDate || '',
      status: cert.storedStatus,
      verificationUrl: cert.verificationUrl || '',
      descriptionAr: cert.descriptionAr,
      descriptionEn: cert.descriptionEn,
      disclaimerAr: cert.disclaimerAr || '',
      disclaimerEn: cert.disclaimerEn || '',
      isVisible: cert.isVisible,
      showOnAboutPage: cert.showOnAboutPage,
      displayOrder: cert.displayOrder,
    });
    setCreatePdfFile(null);
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const validateClientPdf = (file: File): string | null => {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      return 'يجب اختيار ملف بصيغة PDF فقط (.pdf).';
    }
    if (file.type && file.type !== 'application/pdf' && file.type !== 'application/x-pdf') {
      return 'نوع الملف غير مدعوم؛ يرجى اختيار ملف application/pdf أصلي.';
    }
    if (file.size < 100 || file.size > 10 * 1024 * 1024) {
      return 'حجم ملف PDF يجب أن يكون بين 100 بايت و10 ميجابايت.';
    }
    return null;
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('form');
    setError(null);
    setNotice(null);

    try {
      let pdfUpload: { filename: string; mimeType: string; dataBase64: string } | undefined;
      if (!editingId && createPdfFile) {
        const pdfErr = validateClientPdf(createPdfFile);
        if (pdfErr) {
          setError(pdfErr);
          setBusyId(null);
          return;
        }
        const dataBase64 = await fileToBase64(createPdfFile);
        pdfUpload = {
          filename: createPdfFile.name,
          mimeType: createPdfFile.type || 'application/pdf',
          dataBase64,
        };
      }

      const payload = {
        organizationName: form.organizationName.trim(),
        departmentName: form.departmentName.trim() || null,
        certificateName: form.certificateName.trim(),
        certificateNameAr: form.certificateNameAr.trim() || null,
        issuingOrganization: form.issuingOrganization.trim(),
        issuingOrgKey: form.issuingOrgKey,
        certificateNumber: form.certificateNumber.trim(),
        issueDate: form.issueDate.trim(),
        expiryDate: form.expiryDate.trim() || null,
        status: form.status,
        verificationUrl: form.verificationUrl.trim() || null,
        descriptionAr: form.descriptionAr.trim(),
        descriptionEn: form.descriptionEn.trim(),
        disclaimerAr: form.disclaimerAr.trim() || null,
        disclaimerEn: form.disclaimerEn.trim() || null,
        isVisible: form.isVisible,
        showOnAboutPage: form.showOnAboutPage,
        displayOrder: Number(form.displayOrder) || 1,
        ...(pdfUpload ? { pdfUpload } : {}),
      };

      const url = editingId
        ? `/api/certifications/admin/${editingId}`
        : '/api/certifications/admin';
      const method = editingId ? 'PATCH' : 'POST';

      const res = await apiFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const parsed = await parseJsonResponse<{ ok?: boolean; error?: string }>(
        res,
        'تعذّر حفظ بيانات الشهادة.'
      );

      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر حفظ بيانات الشهادة.');
      } else {
        setNotice(
          editingId
            ? 'تم تحديث بيانات الشهادة بنجاح وتوثيق التغيير في سجل التدقيق.'
            : 'تمت إضافة الشهادة الجديدة إلى سجل الشهادات الدولية بنجاح.'
        );
        setShowForm(false);
        setEditingId(null);
        setCreatePdfFile(null);
        await loadList();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء حفظ الشهادة.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleField = async (
    cert: CertificationItem,
    field: 'isVisible' | 'showOnAboutPage'
  ) => {
    setBusyId(cert.id);
    setError(null);
    setNotice(null);
    try {
      const nextVal = !cert[field];
      const res = await apiFetch(`/api/certifications/admin/${cert.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: nextVal }),
      });
      const parsed = await parseJsonResponse<{ ok?: boolean }>(res, 'تعذّر تحديث حالة العرض.');
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر تحديث حالة العرض.');
      } else {
        setNotice(
          field === 'isVisible'
            ? nextVal
              ? `تم إظهار الشهادة (${cert.certificateNumber}) للعرض العام.`
              : `تم إخفاء الشهادة (${cert.certificateNumber}) وحجب ملفها PDF عن الزوار.`
            : nextVal
            ? `تم تفعيل عرض الشهادة (${cert.certificateNumber}) في صفحة من نحن.`
            : `تم إزالة الشهادة (${cert.certificateNumber}) من صفحة من نحن.`
        );
        await loadList();
      }
    } catch {
      setError('خطأ في الاتصال أثناء تحديث حالة العرض.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReplacePdf = async (cert: CertificationItem, file: File | null) => {
    if (!file) return;
    const pdfErr = validateClientPdf(file);
    if (pdfErr) {
      setError(pdfErr);
      return;
    }

    setBusyId(cert.id);
    setError(null);
    setNotice(null);

    try {
      const dataBase64 = await fileToBase64(file);
      const res = await apiFetch(`/api/certifications/admin/${cert.id}/pdf`, {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'application/pdf',
          dataBase64,
        }),
      });
      const parsed = await parseJsonResponse<{ ok?: boolean; certification?: CertificationItem }>(
        res,
        'تعذّر رفع ملف PDF الأصلي.'
      );
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر رفع ملف PDF.');
      } else {
        setNotice(
          `تم حفظ ملف PDF الأصلي للشهادة (${cert.certificateNumber}) دون أي تعديل على المحتوى أو التوقيع أو رمز QR.`
        );
        await loadList();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء رفع ملف PDF.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (cert: CertificationItem) => {
    setBusyId(cert.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/certifications/admin/${cert.id}`, {
        method: 'DELETE',
      });
      const parsed = await parseJsonResponse<{ ok?: boolean }>(res, 'تعذّر حذف الشهادة.');
      if (!parsed.ok) {
        setError(parsed.errorAr || 'تعذّر حذف الشهادة.');
      } else {
        setNotice(`تم حذف الشهادة (${cert.certificateNumber}) نهائياً بعد تأكيد المشرف.`);
        setConfirmDeleteId(null);
        await loadList();
      }
    } catch {
      setError('خطأ في الاتصال أثناء حذف الشهادة.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30">
            <Award className="w-5 h-5 text-emerald-300" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              إدارة الشهادات الدولية (International Certifications Manager)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              إضافة وتعديل الشهادات، رفع ملفات PDF الأصلية دون تعديل، التحكم بالإظهار والإخفاء، وتحديث ملفات التجديد بضوابط مشرف محمية على الخادم.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadList()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة شهادة جديدة</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback */}
      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Create / Edit Metadata Form */}
      {showForm && (
        <form
          onSubmit={handleSaveForm}
          className="rounded-xl bg-[#0d1424] border border-sky-500/35 p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="font-semibold text-sm text-white">
              {editingId ? 'تعديل البيانات الوصفية للشهادة' : 'إضافة شهادة دولية جديدة'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
              className="text-slate-400 hover:text-white"
            >
              إغلاق
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-300">اسم المؤسسة (Organization)</span>
              <input
                type="text"
                required
                value={form.organizationName}
                onChange={(e) => setForm((f) => ({ ...f, organizationName: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">القسم (Department)</span>
              <input
                type="text"
                value={form.departmentName}
                onChange={(e) => setForm((f) => ({ ...f, departmentName: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">رقم الشهادة (Certificate Number)</span>
              <input
                type="text"
                required
                dir="ltr"
                value={form.certificateNumber}
                onChange={(e) => setForm((f) => ({ ...f, certificateNumber: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-300">اسم الشهادة بالإنجليزية</span>
              <input
                type="text"
                required
                dir="ltr"
                value={form.certificateName}
                onChange={(e) => setForm((f) => ({ ...f, certificateName: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">اسم الشهادة بالعربية</span>
              <input
                type="text"
                value={form.certificateNameAr}
                onChange={(e) => setForm((f) => ({ ...f, certificateNameAr: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">الجهة المُصدرة (Issuing Organization)</span>
              <input
                type="text"
                required
                value={form.issuingOrganization}
                onChange={(e) => setForm((f) => ({ ...f, issuingOrganization: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-300">تاريخ الإصدار (YYYY-MM-DD)</span>
              <input
                type="date"
                required
                value={form.issueDate}
                onChange={(e) => setForm((f) => ({ ...f, issueDate: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">تاريخ الانتهاء (YYYY-MM-DD)</span>
              <input
                type="date"
                value={form.expiryDate}
                onChange={(e) => setForm((f) => ({ ...f, expiryDate: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">الحالة المسجّلة</span>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm((f) => ({ ...f, status: e.target.value as CertFormState['status'] }))
                }
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              >
                <option value="valid">سارية (Valid — تُحدَّث تلقائياً لـ Expired بعد الانتهاء)</option>
                <option value="expired">منتهية (Expired)</option>
                <option value="revoked">ملغاة (Revoked)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">شعار الجهة</span>
              <select
                value={form.issuingOrgKey}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    issuingOrgKey: e.target.value as 'raiuc' | 'custom',
                  }))
                }
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              >
                <option value="raiuc">شعار RAIUC</option>
                <option value="custom">شعار مؤسسي عام</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="block space-y-1 md:col-span-2">
              <span className="text-slate-300">رابط التحقق الرسمي (HTTPS فقط)</span>
              <input
                type="url"
                dir="ltr"
                placeholder="https://www.raiuc.org/certificate/..."
                value={form.verificationUrl}
                onChange={(e) => setForm((f) => ({ ...f, verificationUrl: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">ترتيب العرض</span>
              <input
                type="number"
                min={0}
                max={9999}
                value={form.displayOrder}
                onChange={(e) => setForm((f) => ({ ...f, displayOrder: Number(e.target.value) }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white font-mono tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-300">الوصف الدقيق بالعربية</span>
              <textarea
                rows={3}
                required
                minLength={10}
                value={form.descriptionAr}
                onChange={(e) => setForm((f) => ({ ...f, descriptionAr: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white leading-relaxed"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">Accurate English Description</span>
              <textarea
                rows={3}
                required
                minLength={10}
                dir="ltr"
                value={form.descriptionEn}
                onChange={(e) => setForm((f) => ({ ...f, descriptionEn: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white leading-relaxed"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-slate-300">إيضاح الشفافية بالعربية (اختياري)</span>
              <textarea
                rows={2}
                value={form.disclaimerAr}
                onChange={(e) => setForm((f) => ({ ...f, disclaimerAr: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-300">Transparency Notice (English, optional)</span>
              <textarea
                rows={2}
                dir="ltr"
                value={form.disclaimerEn}
                onChange={(e) => setForm((f) => ({ ...f, disclaimerEn: e.target.value }))}
                className="w-full rounded-lg bg-[#090e1a] border border-white/15 px-3 py-2 text-white"
              />
            </label>
          </div>

          {!editingId && (
            <label className="block space-y-1.5 border-t border-white/10 pt-3">
              <span className="text-slate-200 font-medium inline-flex items-center gap-1.5">
                <FileUp className="w-4 h-4 text-emerald-400" />
                <span>ملف الشهادة الأصلي (PDF فقط، حد أقصى 10 ميجابايت — يُحفظ دون أي تعديل)</span>
              </span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => setCreatePdfFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-300 file:me-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-white/10 file:text-white hover:file:bg-white/15"
              />
            </label>
          )}

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isVisible}
                onChange={(e) => setForm((f) => ({ ...f, isVisible: e.target.checked }))}
              />
              <span>إظهار الشهادة للزوار في صفحة الشهادات الدولية</span>
            </label>
            <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={form.showOnAboutPage}
                onChange={(e) => setForm((f) => ({ ...f, showOnAboutPage: e.target.checked }))}
              />
              <span>عرضها أيضاً في صفحة من نحن (About Us)</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
              className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={busyId === 'form'}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold disabled:opacity-50"
            >
              {busyId === 'form' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{editingId ? 'حفظ التعديلات' : 'حفظ وإضافة الشهادة'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Certifications Table */}
      <div className="rounded-xl bg-[#0d1424] border border-white/10 overflow-hidden">
        {loading && items.length === 0 ? (
          <div className="py-14 flex items-center justify-center gap-2 text-sm text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
            <span>جارٍ تحميل الشهادات...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            لا توجد شهادات مسجلة بعد. استخدم زر «إضافة شهادة جديدة» للبدء.
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {items.map((cert) => {
              const isBusy = busyId === cert.id;
              return (
                <div key={cert.id} className="p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-white text-sm">
                          {cert.certificateNameAr || cert.certificateName}
                        </span>
                        <span className="text-slate-500" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono tabular-nums text-sky-300" dir="ltr">
                          {cert.certificateNumber}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400">
                        {cert.organizationName}
                        {cert.departmentName ? ` · ${cert.departmentName}` : ''} ·{' '}
                        {cert.issuingOrganization}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-400 pt-1">
                        <span>Issue: {cert.issueDate}</span>
                        <span>·</span>
                        <span>Expiry: {cert.expiryDate || 'None'}</span>
                        <span>·</span>
                        <span
                          className={
                            cert.effectiveStatus === 'valid'
                              ? 'text-emerald-400 font-semibold'
                              : cert.effectiveStatus === 'expired'
                              ? 'text-amber-300 font-semibold'
                              : 'text-rose-400 font-semibold'
                          }
                        >
                          Effective: {cert.effectiveStatus.toUpperCase()}
                        </span>
                        <span>·</span>
                        <span className={cert.isVisible ? 'text-emerald-300' : 'text-slate-500'}>
                          {cert.isVisible ? 'ظاهرة للجمهور' : 'مخفية (للمشرف فقط)'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEditForm(cert)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>تعديل</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleField(cert, 'isVisible')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                      >
                        {cert.isVisible ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5 text-amber-300" />
                            <span>إخفاء</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5 text-emerald-400" />
                            <span>إظهار</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleField(cert, 'showOnAboutPage')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                      >
                        <span>{cert.showOnAboutPage ? 'إزالة من من نحن' : 'عرض في من نحن'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(cert.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف</span>
                      </button>
                    </div>
                  </div>

                  {/* PDF Management & Renewal Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/[0.07] text-xs">
                    <div className="flex flex-wrap items-center gap-3 text-slate-300">
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      {cert.hasPdf ? (
                        <span className="font-mono text-[11px]" dir="ltr">
                          {cert.pdfOriginalFilename || 'certificate.pdf'} ·{' '}
                          {cert.pdfSizeBytes ? `${Math.round(cert.pdfSizeBytes / 1024)} KB` : ''}
                          {cert.pdfSha256 ? ` · SHA256:${cert.pdfSha256.slice(0, 12)}…` : ''}
                        </span>
                      ) : (
                        <span className="text-amber-300">لا يوجد ملف PDF مرفوع بعد</span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {cert.hasPdf && (
                        <>
                          <button
                            type="button"
                            onClick={() => setPreviewCert(cert)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                          >
                            <Eye className="w-3.5 h-3.5 text-sky-400" />
                            <span>معاينة PDF</span>
                          </button>
                          {cert.pdfDownloadUrl && (
                            <a
                              href={cert.pdfDownloadUrl}
                              download={cert.pdfOriginalFilename || `${cert.certificateNumber}.pdf`}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                            >
                              <Download className="w-3.5 h-3.5 text-emerald-400" />
                              <span>تنزيل</span>
                            </a>
                          )}
                        </>
                      )}

                      {cert.verificationUrl && (
                        <a
                          href={cert.verificationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
                          <span>رابط التحقق</span>
                        </a>
                      )}

                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-emerald-200 cursor-pointer">
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        <span>{cert.hasPdf ? 'تحديث / تجديد PDF' : 'رفع PDF الأصلي'}</span>
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          disabled={isBusy}
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            e.currentTarget.value = '';
                            void handleReplacePdf(cert, f);
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  {/* Inline Delete Confirmation (no window.confirm) */}
                  {confirmDeleteId === cert.id && (
                    <div className="rounded-lg bg-rose-500/10 border border-rose-500/35 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <span className="text-rose-200">
                        تأكيد حذف الشهادة <strong>{cert.certificateNumber}</strong> وملفها المرفق نهائياً؟ لا يمكن التراجع عن هذا الإجراء.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200"
                        >
                          إلغاء
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(cert)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-slate-950 font-semibold"
                        >
                          {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>نعم، حذف الشهادة</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <CertificatePreviewModal certificate={previewCert} onClose={() => setPreviewCert(null)} />
    </div>
  );
}
