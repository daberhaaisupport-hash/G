/**
 * DABERHA Quick Login — Multilingual Copy Pack (RTL & LTR)
 * Covers Arabic, English, French, German, Spanish, Turkish, Russian, Persian, Urdu, Kurdish,
 * Chinese, Japanese, Korean, and safe English fallback for all other locales.
 */

export interface QuickLoginCopy {
  brandName: string;
  loginOptionButton: string;
  loginOptionHint: string;
  panelTitle: string;
  panelSubtitle: string;
  backToStandardLogin: string;
  refreshCodeNow: string;
  verifyCodeLabel: string;
  verifyCodeHint: string;
  secondsRemaining: (sec: number) => string;
  singleUseBadge: string;
  stepsTitle: string;
  step1: string;
  step2: string;
  step3: string;
  statusLoading: string;
  statusWaitingScan: string;
  statusScanned: string;
  statusSuccess: string;
  statusExpired: string;
  statusRejected: string;
  statusFailed: string;
  statusRateLimited: string;
  // Menu & Settings entry
  menuScanQr: string;
  settingsCardTitle: string;
  settingsCardDesc: string;
  settingsOpenScanner: string;
  // Scanner View
  scannerTitle: string;
  scannerSubtitle: string;
  scannerOpenCamera: string;
  scannerStopCamera: string;
  scannerSwitchHint: string;
  scannerActiveHint: string;
  scannerNeedSignInTitle: string;
  scannerNeedSignInDesc: string;
  scannerSignInBtn: string;
  scannerCameraUnavailableTitle: string;
  scannerCameraDeniedDesc: string;
  scannerCameraNotFoundDesc: string;
  scannerCameraInsecureDesc: string;
  scannerFallbackStepsTitle: string;
  scannerFallbackStep1: string;
  scannerFallbackStep2: string;
  scannerManualTitle: string;
  scannerManualPlaceholder: string;
  scannerManualSubmit: string;
  scannerInvalidCode: string;
  scannerUntrustedOrigin: string;
  // Approval View
  approveTitle: string;
  approveSubtitle: string;
  approveNeedSignInTitle: string;
  approveNeedSignInDesc: string;
  approveSignInFirstBtn: string;
  approveDeviceLabel: string;
  approveOsBrowserLabel: string;
  approveNetworkLabel: string;
  approveAccountLabel: string;
  approveVerifyMatchLabel: string;
  approveVerifyMatchHint: string;
  approveWarning: string;
  approveConfirmBtn: string;
  approveRejectBtn: string;
  approveProcessing: string;
  approveSuccessTitle: string;
  approveSuccessDesc: string;
  approveRejectedTitle: string;
  approveRejectedDesc: string;
  approveExpiredTitle: string;
  approveExpiredDesc: string;
  approveAlreadyUsedTitle: string;
  approveAlreadyUsedDesc: string;
  approveInvalidTitle: string;
  approveInvalidDesc: string;
  returnHome: string;
  scanAnotherDevice: string;
  deviceCategories: {
    android_tv: string;
    mobile: string;
    tablet: string;
    desktop: string;
  };
}

const AR_COPY: QuickLoginCopy = {
  brandName: 'DABERHA Quick Login',
  loginOptionButton: 'تسجيل الدخول عبر QR Code',
  loginOptionHint: 'بديل سريع وآمن للتلفزيون والكمبيوتر والموبايل',
  panelTitle: 'تسجيل الدخول السريع عبر QR',
  panelSubtitle: 'امسح الرمز بهاتف مسجّل مسبقاً في حسابك على DABERHA AI للموافقة الفورية.',
  backToStandardLogin: 'العودة لتسجيل الدخول بـ Google أو البريد',
  refreshCodeNow: 'تحديث الرمز الآن',
  verifyCodeLabel: 'رمز المطابقة البصري',
  verifyCodeHint: 'تأكد من تطابق هذا الرقم على شاشة هاتفك قبل الضغط على تأكيد.',
  secondsRemaining: (sec) => `صالح لمدة ${sec} ثانية`,
  singleUseBadge: 'استخدام واحد · مشفّر ومؤقت',
  stepsTitle: 'كيف تسجّل الدخول في 3 خطوات:',
  step1: 'افتح موقع DABERHA AI على هاتفك المسجّل مسبقاً واختر «مسح QR لتسجيل دخول جهاز».',
  step2: 'وجّه كاميرا الهاتف نحو رمز QR الظاهر على هذه الشاشة (أو استخدم كاميرا الهاتف مباشرة).',
  step3: 'تحقق من بيانات الجهاز ثم اضغط «تأكيد تسجيل الدخول» لمنح الجلسة فوراً.',
  statusLoading: 'جارٍ إنشاء رمز QR آمن وفريد...',
  statusWaitingScan: 'بانتظار مسح رمز QR من هاتفك الموثوق...',
  statusScanned: 'تم مسح الرمز! بانتظار موافقتك الصريحة على شاشة الهاتف...',
  statusSuccess: 'تمت الموافقة وتسجيل الدخول بنجاح! جارٍ فتح حسابك...',
  statusExpired: 'انتهت صلاحية الرمز (60 ثانية). جارٍ توليد رمز جديد تلقائياً...',
  statusRejected: 'تم رفض طلب تسجيل الدخول من الهاتف. يمكنك توليد رمز جديد إذا رغبت.',
  statusFailed: 'تعذّر إكمال تسجيل الدخول عبر QR. يمكنك تحديث الرمز أو استخدام البريد/Google.',
  statusRateLimited: 'تم تجاوز حد المحاولات مؤقتاً. انتظر قليلاً ثم أعد المحاولة.',
  menuScanQr: 'مسح QR لتسجيل دخول جهاز',
  settingsCardTitle: 'DABERHA Quick Login (مسح QR)',
  settingsCardDesc: 'استخدم كاميرا هذا الهاتف لتسجيل الدخول بأمان على Android TV أو أي جهاز آخر دون كتابة كلمة المرور.',
  settingsOpenScanner: 'فتح ماسح QR بالكاميرا',
  scannerTitle: 'مسح رمز QR لتسجيل دخول جهاز آخر',
  scannerSubtitle: 'وجّه الكاميرا نحو رمز DABERHA Quick Login الظاهر على شاشة التلفزيون أو الكمبيوتر.',
  scannerOpenCamera: 'فتح الكاميرا ومسح الرمز',
  scannerStopCamera: 'إيقاف الكاميرا',
  scannerSwitchHint: 'نستخدم الكاميرا الخلفية لقراءة رمز QR محلياً على جهازك دون رفع أي صور.',
  scannerActiveHint: 'ضع رمز QR داخل الإطار ليتم التعرف عليه تلقائياً...',
  scannerNeedSignInTitle: 'سجّل دخولك على هذا الهاتف أولاً',
  scannerNeedSignInDesc: 'لأسباب أمنية، لا يمكن الموافقة على دخول أجهزة أخرى إلا من جهاز موثوق مسجّل مسبقاً في حسابك.',
  scannerSignInBtn: 'تسجيل الدخول الآن',
  scannerCameraUnavailableTitle: 'تعذّر فتح الكاميرا',
  scannerCameraDeniedDesc: 'تم رفض إذن الكاميرا في المتصفح. لن يؤثر ذلك على طرق الدخول الأخرى ويمكنك تفعيل الإذن من إعدادات المتصفح.',
  scannerCameraNotFoundDesc: 'لم يتم العثور على كاميرا متاحة على هذا الجهاز.',
  scannerCameraInsecureDesc: 'يتطلب فتح الكاميرا اتصالاً آمناً عبر HTTPS.',
  scannerFallbackStepsTitle: 'بدائل سريعة دون تعطيل حسابك:',
  scannerFallbackStep1: 'فعّل إذن الكاميرا من أيقونة القفل في شريط العنوان ثم أعد المحاولة.',
  scannerFallbackStep2: 'أو امسح رمز QR بكاميرا هاتفك الأصلية وسيفتح رابط التأكيد مباشرة هنا، أو الصق الرابط أدناه.',
  scannerManualTitle: 'أو أدخل الرمز الرقمي (مثل 580-562) أو الصق رابط QR يدوياً',
  scannerManualPlaceholder: 'مثال: 580-562 أو الصق رابط QR هنا...',
  scannerManualSubmit: 'متابعة للتأكيد',
  scannerInvalidCode: 'الرمز أو الرابط غير صالح لتسجيل الدخول السريع في DABERHA AI.',
  scannerUntrustedOrigin: 'تم رفض الرمز لأنه لا ينتمي إلى نطاق DABERHA AI الرسمي.',
  approveTitle: 'تأكيد تسجيل الدخول على جهاز آخر',
  approveSubtitle: 'راجع تفاصيل الجهاز الذي يطلب الدخول إلى حسابك قبل الموافقة.',
  approveNeedSignInTitle: 'سجّل دخولك على هذا الهاتف الموثوق أولاً',
  approveNeedSignInDesc: 'بعد تسجيل دخولك هنا، ستظهر تفاصيل الجهاز المطلوب لتأكيده صراحةً بضغطة زر.',
  approveSignInFirstBtn: 'تسجيل الدخول على هذا الهاتف',
  approveDeviceLabel: 'نوع الجهاز',
  approveOsBrowserLabel: 'النظام والمتصفح',
  approveNetworkLabel: 'الشبكة التقريبية',
  approveAccountLabel: 'سيتم الدخول إلى الحساب',
  approveVerifyMatchLabel: 'تحقق من تطابق الرمز البصري',
  approveVerifyMatchHint: 'لا توافق إلا إذا كان هذا الرقم نفسه يظهر الآن على شاشة التلفزيون أو الجهاز الآخر.',
  approveWarning: 'بالضغط على «تأكيد»، ستُمنح جلسة دخول جديدة ومستقلة للجهاز الموضح أعلاه على حسابك.',
  approveConfirmBtn: 'تأكيد تسجيل الدخول',
  approveRejectBtn: 'رفض الطلب',
  approveProcessing: 'جارٍ التحقق وتنفيذ قرارك بأمان...',
  approveSuccessTitle: 'تمت الموافقة بنجاح!',
  approveSuccessDesc: 'سيتم فتح حسابك على الجهاز الآخر خلال لحظات تلقائياً.',
  approveRejectedTitle: 'تم رفض الطلب',
  approveRejectedDesc: 'تم إلغاء محاولة الدخول ولم يتم منح أي صلاحية للجهاز الآخر.',
  approveExpiredTitle: 'انتهت صلاحية رمز QR',
  approveExpiredDesc: 'صلاحية الرمز هي 60 ثانية فقط لأمانك. امسح الرمز الجديد الظاهر على الشاشة الأخرى.',
  approveAlreadyUsedTitle: 'تم استخدام هذا الرمز مسبقاً',
  approveAlreadyUsedDesc: 'كل رمز QR يُستخدم مرة واحدة فقط ولا يمكن إعادة استخدامه.',
  approveInvalidTitle: 'رمز QR غير صالح',
  approveInvalidDesc: 'لم يتم العثور على طلب تسجيل دخول نشط بهذا الرمز.',
  returnHome: 'العودة للرئيسية',
  scanAnotherDevice: 'مسح جهاز آخر',
  deviceCategories: {
    android_tv: 'جهاز Android TV / تلفزيون ذكي',
    mobile: 'هاتف محمول',
    tablet: 'جهاز لوحي (Tablet)',
    desktop: 'كمبيوتر (Desktop)',
  },
};

const EN_COPY: QuickLoginCopy = {
  brandName: 'DABERHA Quick Login',
  loginOptionButton: 'Sign in with QR Code',
  loginOptionHint: 'Fast backup sign-in for Android TV, Desktop & Mobile',
  panelTitle: 'Quick Login with QR Code',
  panelSubtitle: 'Scan this code with a phone already signed in to your DABERHA AI account to approve access.',
  backToStandardLogin: 'Back to Google or Email Sign-In',
  refreshCodeNow: 'Refresh Code Now',
  verifyCodeLabel: 'Verification Code',
  verifyCodeHint: 'Verify this exact code appears on your phone before tapping Confirm.',
  secondsRemaining: (sec) => `Valid for ${sec}s`,
  singleUseBadge: 'Single-use · Encrypted · 60s expiry',
  stepsTitle: 'Sign in with 3 quick steps:',
  step1: 'Open DABERHA AI on your already signed-in phone and select "Scan QR to Sign In a Device".',
  step2: 'Point your phone camera at this QR code (or scan directly with your native phone camera).',
  step3: 'Review the device details and tap "Confirm Sign-In" to authorize this device.',
  statusLoading: 'Generating a secure single-use QR code...',
  statusWaitingScan: 'Waiting for QR scan from your trusted phone...',
  statusScanned: 'QR scanned! Waiting for your explicit approval on your phone...',
  statusSuccess: 'Approved! Signing you in now...',
  statusExpired: 'QR code expired (60s). Automatically generating a fresh code...',
  statusRejected: 'Sign-in request was declined on your phone. Generate a new code to try again.',
  statusFailed: 'Unable to complete QR sign-in. Refresh the code or use Google / Email.',
  statusRateLimited: 'Too many attempts. Please wait a moment and try again.',
  menuScanQr: 'Scan QR to Sign In Device',
  settingsCardTitle: 'DABERHA Quick Login (Scan QR)',
  settingsCardDesc: 'Use this phone camera to securely sign in on Android TV or another device without typing your password.',
  settingsOpenScanner: 'Open QR Camera Scanner',
  scannerTitle: 'Scan QR Code to Sign In Another Device',
  scannerSubtitle: 'Point your camera at the DABERHA Quick Login QR code displayed on your TV or computer.',
  scannerOpenCamera: 'Open Camera & Scan QR',
  scannerStopCamera: 'Stop Camera',
  scannerSwitchHint: 'QR detection runs locally in your browser — no camera video is ever uploaded.',
  scannerActiveHint: 'Align the QR code inside the frame to detect it automatically...',
  scannerNeedSignInTitle: 'Sign in on this phone first',
  scannerNeedSignInDesc: 'For your security, only a trusted device already signed in to your account can approve another device.',
  scannerSignInBtn: 'Sign In Now',
  scannerCameraUnavailableTitle: 'Camera Unavailable',
  scannerCameraDeniedDesc: 'Camera permission was denied. Other login methods remain unaffected, and you can re-enable camera access in browser settings.',
  scannerCameraNotFoundDesc: 'No camera was detected on this device.',
  scannerCameraInsecureDesc: 'Camera scanning requires a secure HTTPS connection.',
  scannerFallbackStepsTitle: 'Quick alternatives:',
  scannerFallbackStep1: 'Allow camera access from the browser address bar lock icon and retry.',
  scannerFallbackStep2: 'Or scan the QR code with your phone native camera app, or paste the DABERHA Quick Login link below.',
  scannerManualTitle: 'Or enter the 6-digit code (e.g. 580-562) or paste QR link',
  scannerManualPlaceholder: 'e.g. 580-562 or paste QR link here...',
  scannerManualSubmit: 'Continue to Confirmation',
  scannerInvalidCode: 'This QR code or link is not a valid DABERHA Quick Login request.',
  scannerUntrustedOrigin: 'Rejected because this link does not belong to the official DABERHA AI origin.',
  approveTitle: 'Confirm Sign-In on Another Device',
  approveSubtitle: 'Review the requesting device details carefully before approving access.',
  approveNeedSignInTitle: 'Sign in on this trusted phone first',
  approveNeedSignInDesc: 'Once signed in here, you can review the requesting device and explicitly approve or decline.',
  approveSignInFirstBtn: 'Sign In on This Phone',
  approveDeviceLabel: 'Device Type',
  approveOsBrowserLabel: 'System & Browser',
  approveNetworkLabel: 'Approximate Network',
  approveAccountLabel: 'Account to Sign In',
  approveVerifyMatchLabel: 'Match Verification Code',
  approveVerifyMatchHint: 'Only confirm if this exact code matches the screen of the device you are signing in.',
  approveWarning: 'Tapping Confirm grants a new independent session on your account to the device above.',
  approveConfirmBtn: 'Confirm Sign-In',
  approveRejectBtn: 'Decline Request',
  approveProcessing: 'Verifying and applying your decision securely...',
  approveSuccessTitle: 'Sign-In Approved!',
  approveSuccessDesc: 'Your other device will open your DABERHA AI account automatically in a moment.',
  approveRejectedTitle: 'Request Declined',
  approveRejectedDesc: 'The sign-in attempt was canceled and no access was granted.',
  approveExpiredTitle: 'QR Code Expired',
  approveExpiredDesc: 'Codes expire after 60 seconds for your safety. Scan the refreshed QR code on the other screen.',
  approveAlreadyUsedTitle: 'Code Already Used',
  approveAlreadyUsedDesc: 'Every QR code is strictly single-use and cannot be replayed.',
  approveInvalidTitle: 'Invalid QR Code',
  approveInvalidDesc: 'No active sign-in request was found for this code.',
  returnHome: 'Back to Home',
  scanAnotherDevice: 'Scan Another Device',
  deviceCategories: {
    android_tv: 'Android TV / Smart TV',
    mobile: 'Mobile Phone',
    tablet: 'Tablet',
    desktop: 'Desktop Computer',
  },
};

const EXTRA_OVERRIDES: Record<string, Partial<QuickLoginCopy>> = {
  fr: {
    loginOptionButton: 'Connexion par QR Code',
    loginOptionHint: 'Alternative rapide pour Android TV, PC et mobile',
    panelTitle: 'Connexion rapide par QR',
    backToStandardLogin: 'Retour à Google ou e-mail',
    refreshCodeNow: 'Actualiser le code',
    secondsRemaining: (sec) => `Valide pendant ${sec}s`,
    statusWaitingScan: 'En attente du scan QR depuis votre téléphone...',
    statusScanned: 'Code scanné — en attente de confirmation sur le téléphone...',
    statusSuccess: 'Connexion approuvée ! Ouverture de votre compte...',
    statusExpired: 'Code expiré (60s). Génération automatique d’un nouveau code...',
    menuScanQr: 'Scanner un QR de connexion',
    approveTitle: 'Confirmer la connexion sur un autre appareil',
    approveConfirmBtn: 'Confirmer la connexion',
    approveRejectBtn: 'Refuser',
  },
  de: {
    loginOptionButton: 'Mit QR-Code anmelden',
    loginOptionHint: 'Schnelle Alternative für Android TV, PC & Mobilgerät',
    panelTitle: 'Schnellanmeldung per QR-Code',
    backToStandardLogin: 'Zurück zu Google oder E-Mail',
    refreshCodeNow: 'Code jetzt erneuern',
    secondsRemaining: (sec) => `Gültig für ${sec}s`,
    statusWaitingScan: 'Warte auf QR-Scan von Ihrem Smartphone...',
    statusScanned: 'QR gescannt — warte auf Bestätigung auf dem Smartphone...',
    statusSuccess: 'Anmeldung bestätigt! Konto wird geöffnet...',
    statusExpired: 'Code abgelaufen (60s). Neuer Code wird automatisch erstellt...',
    menuScanQr: 'QR-Code zum Anmelden scannen',
    approveTitle: 'Anmeldung auf anderem Gerät bestätigen',
    approveConfirmBtn: 'Anmeldung bestätigen',
    approveRejectBtn: 'Ablehnen',
  },
  es: {
    loginOptionButton: 'Iniciar sesión con Código QR',
    loginOptionHint: 'Acceso alternativo seguro para Android TV, PC y móvil',
    panelTitle: 'Inicio rápido con QR',
    backToStandardLogin: 'Volver a Google o correo',
    refreshCodeNow: 'Actualizar código',
    secondsRemaining: (sec) => `Válido por ${sec}s`,
    statusWaitingScan: 'Esperando escaneo desde tu teléfono...',
    statusScanned: 'QR escaneado — esperando tu confirmación en el teléfono...',
    statusSuccess: '¡Aprobado! Iniciando sesión...',
    statusExpired: 'Código expirado (60s). Generando uno nuevo automáticamente...',
    menuScanQr: 'Escanear QR para iniciar sesión',
    approveTitle: 'Confirmar inicio de sesión en otro dispositivo',
    approveConfirmBtn: 'Confirmar inicio de sesión',
    approveRejectBtn: 'Rechazar',
  },
  tr: {
    loginOptionButton: 'QR Kod ile Giriş Yap',
    loginOptionHint: 'Android TV, bilgisayar ve mobil için güvenli yedek giriş',
    panelTitle: 'QR Kod ile Hızlı Giriş',
    backToStandardLogin: 'Google veya E-posta girişine dön',
    refreshCodeNow: 'Kodu Yenile',
    secondsRemaining: (sec) => `${sec} sn geçerli`,
    statusWaitingScan: 'Telefonunuzdan QR kodun taranması bekleniyor...',
    statusScanned: 'QR tarandı — telefonunuzdan onay bekleniyor...',
    statusSuccess: 'Onaylandı! Hesabınız açılıyor...',
    statusExpired: 'Kodun süresi doldu (60 sn). Otomatik yenileniyor...',
    menuScanQr: 'Cihaz Girişi için QR Tara',
    approveTitle: 'Başka Cihazda Girişi Onayla',
    approveConfirmBtn: 'Girişi Onayla',
    approveRejectBtn: 'Reddet',
  },
  ru: {
    loginOptionButton: 'Войти по QR-коду',
    loginOptionHint: 'Быстрый резервный вход для Android TV, ПК и смартфона',
    panelTitle: 'Быстрый вход по QR-коду',
    backToStandardLogin: 'Назад к Google или Email',
    refreshCodeNow: 'Обновить код',
    secondsRemaining: (sec) => `Действует ${sec} сек`,
    statusWaitingScan: 'Ожидание сканирования QR-кода с телефона...',
    statusScanned: 'Код отсканирован — ожидается подтверждение на телефоне...',
    statusSuccess: 'Вход подтверждён! Открываем аккаунт...',
    statusExpired: 'Срок кода истёк (60 сек). Создаём новый код...',
    menuScanQr: 'Сканировать QR для входа',
    approveTitle: 'Подтвердить вход на другом устройстве',
    approveConfirmBtn: 'Подтвердить вход',
    approveRejectBtn: 'Отклонить',
  },
  fa: {
    loginOptionButton: 'ورود با کد QR',
    loginOptionHint: 'روش سریع و امن برای Android TV، کامپیوتر و موبایل',
    panelTitle: 'ورود سریع با کد QR',
    backToStandardLogin: 'بازگشت به ورود با Google یا ایمیل',
    refreshCodeNow: 'تازه‌سازی کد',
    secondsRemaining: (sec) => `معتبر تا ${sec} ثانیه`,
    statusWaitingScan: 'در انتظار اسکن کد QR با گوشی شما...',
    statusScanned: 'کد اسکن شد — در انتظار تأیید روی گوشی...',
    statusSuccess: 'ورود تأیید شد! در حال باز کردن حساب...',
    statusExpired: 'اعتبار کد به پایان رسید (60 ثانیه). در حال تولید کد جدید...',
    menuScanQr: 'اسکن QR برای ورود دستگاه دیگر',
    approveTitle: 'تأیید ورود در دستگاه دیگر',
    approveConfirmBtn: 'تأیید ورود',
    approveRejectBtn: 'رد درخواست',
  },
  ur: {
    loginOptionButton: 'QR کوڈ کے ذریعے لاگ ان کریں',
    loginOptionHint: 'Android TV، کمپیوٹر اور موبائل کے لیے محفوظ متبادل لاگ ان',
    panelTitle: 'QR کوڈ سے فوری لاگ ان',
    backToStandardLogin: 'Google یا ای میل لاگ ان پر واپس جائیں',
    refreshCodeNow: 'نیا کوڈ بنائیں',
    secondsRemaining: (sec) => `${sec} سیکنڈ کے لیے کارآمد`,
    statusWaitingScan: 'آپ کے فون سے QR کوڈ اسکین ہونے کا انتظار ہے...',
    statusScanned: 'کوڈ اسکین ہو گیا — فون پر منظوری کا انتظار ہے...',
    statusSuccess: 'منظوری مل گئی! اکاؤنٹ کھل رہا ہے...',
    statusExpired: 'کوڈ کی مدت ختم (60 سیکنڈ) — نیا کوڈ خودکار بن رہا ہے...',
    menuScanQr: 'ڈیوائس لاگ ان کے لیے QR اسکین کریں',
    approveTitle: 'دوسری ڈیوائس پر لاگ ان کی تصدیق کریں',
    approveConfirmBtn: 'لاگ ان کی تصدیق کریں',
    approveRejectBtn: 'مسترد کریں',
  },
  ku: {
    loginOptionButton: 'چوونەژوورەوە بە QR Code',
    loginOptionHint: 'ڕێگای خێرا و پارێزراو بۆ Android TV و مۆبایل و کۆمپیوتەر',
    panelTitle: 'چوونەژوورەوەی خێرا بە QR',
    backToStandardLogin: 'گەڕانەوە بۆ Google یان ئیمەیڵ',
    refreshCodeNow: 'نوێکردنەوەی کۆد',
    secondsRemaining: (sec) => `گونجاوە بۆ ${sec} چرکە`,
    menuScanQr: 'سکانکردنی QR بۆ ئامێرێکی تر',
    approveTitle: 'دڵنیاکردنەوەی چوونەژوورەوە لە ئامێرێکی تر',
    approveConfirmBtn: 'دڵنیاکردنەوەی چوونەژوورەوە',
    approveRejectBtn: 'ڕەتکردنەوە',
  },
  zh: {
    loginOptionButton: '使用二维码登录',
    loginOptionHint: '适用于 Android TV、电脑和手机的安全备用登录',
    panelTitle: 'QR 二维码快速登录',
    backToStandardLogin: '返回 Google 或邮箱登录',
    refreshCodeNow: '立即刷新二维码',
    secondsRemaining: (sec) => `有效剩余 ${sec} 秒`,
    statusWaitingScan: '等待受信任手机扫描二维码...',
    statusScanned: '已扫描 — 请在手机上点击确认...',
    statusSuccess: '已授权登录！正在进入您的账户...',
    statusExpired: '二维码已过期（60秒），正在自动刷新...',
    menuScanQr: '扫码登录其他设备',
    approveTitle: '确认其他设备的登录请求',
    approveConfirmBtn: '确认登录',
    approveRejectBtn: '拒绝请求',
  },
  ja: {
    loginOptionButton: 'QRコードでログイン',
    loginOptionHint: 'Android TV・PC・スマホ向けの安全なバックアップログイン',
    panelTitle: 'QRコード クイックログイン',
    backToStandardLogin: 'Google またはメールログインに戻る',
    refreshCodeNow: 'コードを更新',
    secondsRemaining: (sec) => `残り ${sec} 秒`,
    menuScanQr: 'QRをスキャンしてログイン',
    approveTitle: '別デバイスからのログインを確認',
    approveConfirmBtn: 'ログインを承認',
    approveRejectBtn: '拒否する',
  },
  ko: {
    loginOptionButton: 'QR 코드로 로그인',
    loginOptionHint: 'Android TV, PC 및 모바일용 안전한 백업 로그인',
    panelTitle: 'QR 코드 빠른 로그인',
    backToStandardLogin: 'Google 또는 이메일 로그인으로 돌아가기',
    refreshCodeNow: '코드 새로고침',
    secondsRemaining: (sec) => `${sec}초 남음`,
    menuScanQr: '기기 로그인용 QR 스캔',
    approveTitle: '다른 기기의 로그인 승인',
    approveConfirmBtn: '로그인 승인',
    approveRejectBtn: '거부',
  },
};

export function getQuickLoginCopy(locale: string): QuickLoginCopy {
  const base = (locale || 'ar').toLowerCase().split(/[-_]/)[0];
  if (base === 'ar') return AR_COPY;
  if (base === 'en') return EN_COPY;
  const override = EXTRA_OVERRIDES[base];
  if (!override) return EN_COPY;
  const basePack = base === 'fa' || base === 'ur' || base === 'ku' ? AR_COPY : EN_COPY;
  return {
    ...basePack,
    ...override,
  };
}
