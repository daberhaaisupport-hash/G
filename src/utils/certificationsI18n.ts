import type { FullUiLanguageCode } from '../i18n/types';

export interface CertificationsUiCopy {
  navLabel: string;
  pageKicker: string;
  pageTitle: string;
  pageSubtitle: string;
  aboutSectionTitle: string;
  aboutSectionSubtitle: string;
  viewAllCertifications: string;
  organizationLabel: string;
  departmentLabel: string;
  issuingOrgLabel: string;
  certificateNumberLabel: string;
  issueDateLabel: string;
  expiryDateLabel: string;
  statusLabel: string;
  statusValid: string;
  statusExpired: string;
  statusRevoked: string;
  btnViewCertificate: string;
  btnDownloadPdf: string;
  btnVerifyCertificate: string;
  btnClosePreview: string;
  btnOpenPdfNewTab: string;
  previewTitle: string;
  previewFallbackNote: string;
  originalPdfNotice: string;
  sha256Label: string;
  transparencyTitle: string;
  transparencyBody: string;
  loadingText: string;
  emptyText: string;
  errorText: string;
  noPdfAttached: string;
  officialVerificationLinkLabel: string;
  aboutHeading: string;
  aboutSubtitle: string;
}

const AR_COPY: CertificationsUiCopy = {
  navLabel: 'الشهادات الدولية',
  pageKicker: 'الشفافية والالتزام المؤسسي',
  pageTitle: 'الشهادات والالتزامات الدولية',
  pageSubtitle:
    'سجل رسمي وشفاف للشهادات والالتزامات المعتمدة لمنصة DABERHA AI، مع إتاحة معاينة وتنزيل ملفات PDF الأصلية والتحقق المباشر عبر الجهات المُصدرة.',
  aboutSectionTitle: 'الشهادات والالتزامات الدولية المعتمدة',
  aboutSectionSubtitle:
    'توثّق DABERHA AI التزامها المؤسسي بالاستخدام المسؤول للذكاء الاصطناعي بشفافية كاملة مع روابط تحقق رسمية ومستندات أصلية.',
  viewAllCertifications: 'عرض صفحة الشهادات الكاملة',
  organizationLabel: 'المؤسسة',
  departmentLabel: 'القسم',
  issuingOrgLabel: 'الجهة المُصدرة',
  certificateNumberLabel: 'رقم الشهادة',
  issueDateLabel: 'تاريخ الإصدار',
  expiryDateLabel: 'تاريخ الانتهاء',
  statusLabel: 'الحالة',
  statusValid: 'سارية المفعول',
  statusExpired: 'منتهية الصلاحية',
  statusRevoked: 'ملغاة',
  btnViewCertificate: 'عرض الشهادة',
  btnDownloadPdf: 'تنزيل PDF الأصلي',
  btnVerifyCertificate: 'التحقق من الشهادة',
  btnClosePreview: 'إغلاق',
  btnOpenPdfNewTab: 'فتح PDF في نافذة جديدة',
  previewTitle: 'معاينة وثيقة الشهادة الأصلية (PDF)',
  previewFallbackNote:
    'في حال لم يعرض المتصفح ملف PDF مضمّناً على جهازك، يمكنك فتح الملف الأصلي أو تنزيله مباشرة بالأسفل.',
  originalPdfNotice:
    'يُعرض هذا الملف بصيغته الأصلية الكاملة دون أي تعديل على رقم الشهادة أو التوقيع أو رمز QR.',
  sha256Label: 'بصمة التحقق (SHA-256)',
  transparencyTitle: 'مبدأ الدقة والشفافية في عرض الشهادات',
  transparencyBody:
    'تلتزم DABERHA AI بوصف كل شهادة بدقة تامة وفق نطاقها الحقيقي فقط. شهادة RAIUC هي شهادة التزام بالالتزامات العشرة للذكاء الاصطناعي المسؤول (إعلان التزام رسمي)، وليست شهادة ISO ولا اعتماداً حكومياً ولا تدقيقاً مستقلاً. كما يتوقف النظام تلقائياً عن عرض أي شهادة بوصفها سارية فور تجاوز تاريخ انتهائها.',
  loadingText: 'جارٍ تحميل سجل الشهادات...',
  emptyText: 'لا توجد شهادات منشورة للعرض العام حالياً.',
  errorText: 'تعذّر تحميل بيانات الشهادات حالياً. يرجى المحاولة مجدداً.',
  noPdfAttached: 'ملف PDF غير مرفق لهذه الشهادة حالياً.',
  officialVerificationLinkLabel: 'رابط التحقق الرسمي',
  aboutHeading: 'من نحن – منصة DABERHA AI (دبّرها AI)',
  aboutSubtitle: 'الشهادات المعتمدة والشفافية المؤسسية',
};

const EN_COPY: CertificationsUiCopy = {
  navLabel: 'Certifications',
  pageKicker: 'Institutional Trust & Transparency',
  pageTitle: 'International Certifications',
  pageSubtitle:
    'Official registry of verified commitments and certifications held by DABERHA AI, with unmodified original PDF previews, downloads, and direct issuer verification.',
  aboutSectionTitle: 'Verified Certifications & Commitments',
  aboutSectionSubtitle:
    'DABERHA AI publishes its official responsible AI commitments with unmodified original PDF documentation and direct issuer verification links.',
  viewAllCertifications: 'View International Certifications',
  organizationLabel: 'Organization',
  departmentLabel: 'Department',
  issuingOrgLabel: 'Issuing Organization',
  certificateNumberLabel: 'Certificate Number',
  issueDateLabel: 'Issue Date',
  expiryDateLabel: 'Expiry Date',
  statusLabel: 'Status',
  statusValid: 'Valid',
  statusExpired: 'Expired',
  statusRevoked: 'Revoked',
  btnViewCertificate: 'View Certificate',
  btnDownloadPdf: 'Download PDF',
  btnVerifyCertificate: 'Verify Certificate',
  btnClosePreview: 'Close',
  btnOpenPdfNewTab: 'Open PDF in New Tab',
  previewTitle: 'Original Certificate Document Preview (PDF)',
  previewFallbackNote:
    'If your mobile browser does not render embedded PDFs inline, use the buttons below to open or download the original PDF directly.',
  originalPdfNotice:
    'Served directly from the unmodified original PDF without altering the certificate number, signature, or QR code.',
  sha256Label: 'Integrity Checksum (SHA-256)',
  transparencyTitle: 'Accuracy & Transparency Commitment',
  transparencyBody:
    'DABERHA AI describes every certificate strictly within its real scope. The Responsible AI Use Certificate (RAIUC) records our formal declaration of commitment to the 10 Responsible AI Commitments—it is not an ISO certification, independent audit, government accreditation, or product endorsement. Any certificate past its expiry date is automatically marked Expired.',
  loadingText: 'Loading certifications registry...',
  emptyText: 'No public certifications are currently published.',
  errorText: 'Unable to load certifications right now. Please try again.',
  noPdfAttached: 'No PDF document is attached to this certificate yet.',
  officialVerificationLinkLabel: 'Official Verification URL',
  aboutHeading: 'About DABERHA AI',
  aboutSubtitle: 'Verified Certifications & Institutional Transparency',
};

const PARTIAL_LOCALE_OVERRIDES: Partial<Record<FullUiLanguageCode, Partial<CertificationsUiCopy>>> = {
  fr: {
    navLabel: 'Certifications',
    pageKicker: 'Transparence institutionnelle',
    pageTitle: 'Certifications Internationales',
    aboutSectionTitle: 'Certifications et engagements vérifiés',
    viewAllCertifications: 'Voir toutes les certifications',
    statusValid: 'Valide',
    statusExpired: 'Expiré',
    statusRevoked: 'Révoqué',
    btnViewCertificate: 'Voir le certificat',
    btnDownloadPdf: 'Télécharger le PDF',
    btnVerifyCertificate: 'Vérifier le certificat',
    btnClosePreview: 'Fermer',
  },
  es: {
    navLabel: 'Certificaciones',
    pageKicker: 'Transparencia institucional',
    pageTitle: 'Certificaciones Internacionales',
    aboutSectionTitle: 'Certificaciones y compromisos verificados',
    viewAllCertifications: 'Ver certificaciones internacionales',
    statusValid: 'Válido',
    statusExpired: 'Vencido',
    statusRevoked: 'Revocado',
    btnViewCertificate: 'Ver certificado',
    btnDownloadPdf: 'Descargar PDF',
    btnVerifyCertificate: 'Verificar certificado',
    btnClosePreview: 'Cerrar',
  },
  de: {
    navLabel: 'Zertifizierungen',
    pageKicker: 'Institutionelle Transparenz',
    pageTitle: 'Internationale Zertifizierungen',
    aboutSectionTitle: 'Verifizierte Zertifizierungen & Verpflichtungen',
    viewAllCertifications: 'Alle Zertifizierungen anzeigen',
    statusValid: 'Gültig',
    statusExpired: 'Abgelaufen',
    statusRevoked: 'Widerrufen',
    btnViewCertificate: 'Zertifikat ansehen',
    btnDownloadPdf: 'PDF herunterladen',
    btnVerifyCertificate: 'Zertifikat prüfen',
    btnClosePreview: 'Schließen',
  },
  tr: {
    navLabel: 'Sertifikalar',
    pageKicker: 'Kurumsal Şeffaflık',
    pageTitle: 'Uluslararası Sertifikalar',
    aboutSectionTitle: 'Doğrulanmış Sertifikalar ve Taahhütler',
    viewAllCertifications: 'Tüm Sertifikaları Görüntüle',
    statusValid: 'Geçerli',
    statusExpired: 'Süresi Dolmuş',
    statusRevoked: 'İptal Edildi',
    btnViewCertificate: 'Sertifikayı Görüntüle',
    btnDownloadPdf: 'PDF İndir',
    btnVerifyCertificate: 'Sertifikayı Doğrula',
    btnClosePreview: 'Kapat',
  },
  fa: {
    navLabel: 'گواهینامه‌ها',
    pageKicker: 'شفافیت سازمانی',
    pageTitle: 'گواهینامه‌های بین‌المللی',
    aboutSectionTitle: 'گواهینامه‌ها و تعهدات رسمی',
    viewAllCertifications: 'مشاهده همه گواهینامه‌ها',
    statusValid: 'معتبر',
    statusExpired: 'منقضی شده',
    statusRevoked: 'لغو شده',
    btnViewCertificate: 'مشاهده گواهینامه',
    btnDownloadPdf: 'دانلود PDF اصلی',
    btnVerifyCertificate: 'تأیید رسمی گواهینامه',
    btnClosePreview: 'بستن',
  },
  ur: {
    navLabel: 'سرٹیفکیٹس',
    pageKicker: 'ادارہ جاتی شفافیت',
    pageTitle: 'بین الاقوامی سرٹیفکیٹس',
    aboutSectionTitle: 'تصدیق شدہ سرٹیفکیٹس اور عہد نامے',
    viewAllCertifications: 'تمام سرٹیفکیٹس دیکھیں',
    statusValid: 'قابلِ قبول / مؤثر',
    statusExpired: 'میعاد ختم',
    statusRevoked: 'منسوخ',
    btnViewCertificate: 'سرٹیفکیٹ دیکھیں',
    btnDownloadPdf: 'اصل PDF ڈاؤن لوڈ کریں',
    btnVerifyCertificate: 'سرٹیفکیٹ کی تصدیق کریں',
    btnClosePreview: 'بند کریں',
  },
  ckb: {
    navLabel: 'بڕوانامە نێودەوڵەتییەکان',
    pageKicker: 'شەفافیەتی دامەزراوەیی',
    pageTitle: 'بڕوانامە نێودەوڵەتییەکان',
    aboutSectionTitle: 'بڕوانامە و پابەندییە پشتڕاستکراوەکان',
    viewAllCertifications: 'بینینی هەموو بڕوانامەکان',
    statusValid: 'کارایە',
    statusExpired: 'بەسەرچووە',
    statusRevoked: 'هەڵوەشاوەتەوە',
    btnViewCertificate: 'بینینی بڕوانامە',
    btnDownloadPdf: 'داگرتنی PDF',
    btnVerifyCertificate: 'پشتڕاستکردنەوەی بڕوانامە',
    btnClosePreview: 'داخستن',
  },
  ru: {
    navLabel: 'Сертификаты',
    pageTitle: 'Международные сертификаты',
    statusValid: 'Действителен',
    statusExpired: 'Истёк',
    statusRevoked: 'Отозван',
    btnViewCertificate: 'Просмотреть сертификат',
    btnDownloadPdf: 'Скачать PDF',
    btnVerifyCertificate: 'Проверить сертификат',
    btnClosePreview: 'Закрыть',
  },
  'zh-Hans': {
    navLabel: '国际认证',
    pageTitle: '国际认证与承诺',
    statusValid: '有效',
    statusExpired: '已过期',
    statusRevoked: '已撤销',
    btnViewCertificate: '查看证书',
    btnDownloadPdf: '下载原版 PDF',
    btnVerifyCertificate: '官方验证证书',
    btnClosePreview: '关闭',
  },
  ja: {
    navLabel: '国際認証',
    pageTitle: '国際認証・コミットメント',
    statusValid: '有効',
    statusExpired: '期限切れ',
    statusRevoked: '失効',
    btnViewCertificate: '証明書を表示',
    btnDownloadPdf: 'PDFをダウンロード',
    btnVerifyCertificate: '証明書を検証',
    btnClosePreview: '閉じる',
  },
  ko: {
    navLabel: '국제 인증',
    pageTitle: '국제 인증 및 서약',
    statusValid: '유효함',
    statusExpired: '만료됨',
    statusRevoked: '취소됨',
    btnViewCertificate: '인증서 보기',
    btnDownloadPdf: '원본 PDF 다운로드',
    btnVerifyCertificate: '인증서 검증',
    btnClosePreview: '닫기',
  },
};

export function getCertificationsUiCopy(dictionaryCode: FullUiLanguageCode): CertificationsUiCopy {
  if (dictionaryCode === 'ar') return AR_COPY;
  if (dictionaryCode === 'en') return EN_COPY;
  const override = PARTIAL_LOCALE_OVERRIDES[dictionaryCode];
  if (!override) return EN_COPY;
  return { ...EN_COPY, ...override };
}
