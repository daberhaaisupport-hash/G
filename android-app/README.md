# DABERHA AI ANDROID (v1.0.3)

تطبيق Android رسمي مكتوب بـ **Kotlin** و**Android WebView** يعرض منصة **DABERHA AI** الحية (`https://daberha-ai.ai.studio/`) مع وصول التحديثات تلقائياً فور نشرها، مع نظام مصادقة آمن للعودة من المتصفح الخارجي دون شاشة بيضاء.

## المواصفات التقنية
- **اسم التطبيق:** DABERHA AI
- **Package ID (Release):** `ai.daberha.android`
- **Package ID (Debug):** `ai.daberha.android.debug`
- **الإصدار الحالي (التطوير):** `1.0.3` (`versionCode = 4`)
- **الموقع الأساسي الافتراضي:** `https://daberha-ai.ai.studio/` (قابل للتخصيص وقت البناء عبر `-PDABERHA_APP_URL`)
- **الحد الأدنى لنظام Android:** Android 8.0 (`minSdk = 26`)
- **الإصدار المستهدف:** Android 15 (`targetSdk = 35` / `compileSdk = 35`)

## متطلبات البناء محلياً (أدوات مطلوبة على جهاز التطوير)
- **JDK 17** (`java`, `javac`, `keytool`)
- **Gradle 8.9+** (أو Android Studio Ladybug / Meerkat)
- **Android SDK Platform 35** + **Build-Tools 35.0.0** + **Platform-Tools (`adb`)**

## 1. بناء نسخة تطويرية (Debug APK) للاختبار على جهاز Android
```bash
cd android-app
# للبناء ضد الموقع الرسمي:
gradle testDebugUnitTest assembleDebug

# أو للبناء ضد رابط تطويري محدد (اختياري):
gradle -PDABERHA_APP_URL="https://YOUR-DEV-URL/" testDebugUnitTest assembleDebug
```
سيتم إنتاج الملف في المسار:
`android-app/app/build/outputs/apk/debug/app-debug.apk`

## 2. بناء نسخة موقّعة (Release APK v1.0.3)
احتفظ بملف التوقيع (`*.jks`) خارج المستودع (محمي في `.gitignore`)، ولا تستخدم أي شهادة أو بصمة وهمية:

```bash
export ANDROID_KEYSTORE_PATH="/secure/path/daberha-release.jks"
export ANDROID_KEYSTORE_PASSWORD="YOUR_STRONG_PASSWORD"
export ANDROID_KEY_ALIAS="daberha-release"
export ANDROID_KEY_PASSWORD="YOUR_STRONG_PASSWORD"

cd android-app
gradle testReleaseUnitTest assembleRelease
```
سيتم إنتاج الملف في المسار:
`android-app/app/build/outputs/apk/release/app-release.apk`

## 3. استخراج بصمة SHA-256 الحقيقية لتفعيل Android App Links
```bash
keytool -list -v -keystore /secure/path/daberha-release.jks -alias daberha-release | grep "SHA256:"
```
انسخ قيمة `SHA256` الحقيقية وضعها في متغير البيئة على الخادم:
- `ANDROID_APP_PACKAGE_NAME=ai.daberha.android`
- `ANDROID_APP_SHA256_FINGERPRINT=<REAL_SHA256_FINGERPRINT>`

تحقق من صحة ملف الربط بعد ضبط المتغير:
```bash
curl -s https://daberha-ai.ai.studio/.well-known/assetlinks.json
```
وعلى جهاز Android المتصل عبر `adb`:
```bash
adb install -r android-app/app/build/outputs/apk/release/app-release.apk
adb shell pm get-app-links ai.daberha.android
```

## 4. الأمان واستقرار WebView
- فرض HTTPS فقط (`usesCleartextTraffic="false"` و`network_security_config.xml`).
- رفض شهادات SSL غير الموثوقة دائماً (`handler.cancel()`).
- عدم إضافة أي `@JavascriptInterface`.
- معالجة أخطاء HTTP (`onReceivedHttpError`) وتعطل عارض WebView (`onRenderProcessGone`) ومهلة التحميل (14 ثانية) وفحص الصفحة الفارغة (`about:blank`) واستعادة الشاشة عند الضغط على زر الرجوع.
- دعم روابط العودة `intent://` و`daberha://auth/callback` وVerified App Link `/auth/mobile-complete` لكل من النسخة الرسمية والتطويرية مع حفظ `returnTo`.
