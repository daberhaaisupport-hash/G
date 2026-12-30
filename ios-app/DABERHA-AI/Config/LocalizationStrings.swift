import Foundation
import SwiftUI

/// Native Arabic (RTL) & English (LTR) copy for system dialogs, offline screens, and permission alerts.
public enum LocalizationStrings {
    public static var isArabic: Bool {
        let preferred = Locale.preferredLanguages.first?.lowercased() ?? "ar"
        return preferred.hasPrefix("ar")
    }

    public static var layoutDirection: LayoutDirection {
        isArabic ? .rightToLeft : .leftToRight
    }

    public static var appName: String { "DABERHA AI" }

    public static var offlineBannerText: String {
        isArabic
            ? "لا يوجد اتصال بالإنترنت — سيتم التحديث تلقائياً فور عودة الشبكة"
            : "No internet connection — will reconnect automatically when back online"
    }

    public static var offlineTitle: String {
        isArabic ? "انقطع الاتصال بالإنترنت" : "You're Offline"
    }

    public static var offlineSubtitle: String {
        isArabic
            ? "تأكد من اتصالك بشبكة Wi-Fi أو بيانات الجوال ثم أعد المحاولة لمتابعة محادثاتك وحسابك في DABERHA AI."
            : "Check your Wi-Fi or cellular connection and try again to continue using DABERHA AI."
    }

    public static var connectionErrorTitle: String {
        isArabic ? "تعذّر تحميل DABERHA AI" : "Unable to Load DABERHA AI"
    }

    public static var connectionErrorSubtitle: String {
        isArabic
            ? "حدث خطأ مؤقت في الاتصال بالخادم. بياناتك وحسابك بأمان، يمكنك إعادة المحاولة الآن."
            : "A temporary connection error occurred. Your account and chats are safe — please try again."
    }

    public static var retryButton: String {
        isArabic ? "إعادة المحاولة" : "Try Again"
    }

    public static var reloadHomeButton: String {
        isArabic ? "العودة للرئيسية" : "Go Home"
    }

    public static var loadingSubtitle: String {
        isArabic ? "جارٍ تجهيز مساحة DABERHA AI..." : "Preparing your DABERHA AI workspace..."
    }

    public static var cameraDeniedTitle: String {
        isArabic ? "إذن الكاميرا مطلوب" : "Camera Permission Required"
    }

    public static var cameraDeniedMessage: String {
        isArabic
            ? "يرجى تفعيل إذن الكاميرا من إعدادات جهازك لمسح رموز QR والتقاط الصور داخل DABERHA AI."
            : "Please enable Camera access in Settings to scan QR codes and capture photos in DABERHA AI."
    }

    public static var microphoneDeniedTitle: String {
        isArabic ? "إذن الميكروفون والصوت مطلوب" : "Microphone & Speech Permission Required"
    }

    public static var microphoneDeniedMessage: String {
        isArabic
            ? "يرجى تفعيل إذن الميكروفون والتعرف على الكلام من إعدادات جهازك لاستخدام المحادثة الصوتية."
            : "Please enable Microphone and Speech Recognition in Settings to use voice conversations."
    }

    public static var openSettingsButton: String {
        isArabic ? "فتح الإعدادات" : "Open Settings"
    }

    public static var cancelButton: String {
        isArabic ? "إلغاء" : "Cancel"
    }

    public static var okButton: String {
        isArabic ? "حسناً" : "OK"
    }

    public static var downloadReadyTitle: String {
        isArabic ? "الملف جاهز للحفظ أو المشاركة" : "File Ready to Save or Share"
    }

    public static var downloadFailedMessage: String {
        isArabic
            ? "تعذّر تنزيل الملف حالياً. يرجى المحاولة مرة أخرى."
            : "Could not download the file right now. Please try again."
    }

    public static var qrScannerTitle: String {
        isArabic ? "مسح رمز QR لتسجيل الدخول" : "Scan QR Code to Sign In"
    }

    public static var qrScannerHint: String {
        isArabic
            ? "وجّه الكاميرا نحو رمز QR الظاهر على الجهاز الآخر · اضغط للتركيز"
            : "Point your camera at the QR code on the other device · Tap to focus"
    }

    public static var qrScannerInvalidCode: String {
        isArabic
            ? "هذا الرمز غير صالح أو لا ينتمي إلى DABERHA AI. امسح رمز تسجيل الدخول الرسمي فقط."
            : "This QR code is invalid or does not belong to DABERHA AI. Please scan an official login QR."
    }

    public static var qrScannerUnavailable: String {
        isArabic
            ? "الكاميرا غير متاحة على هذا الجهاز حالياً."
            : "Camera is currently unavailable on this device."
    }

    public static var qrScannerTorchOn: String {
        isArabic ? "إطفاء الفلاش" : "Flash Off"
    }

    public static var qrScannerTorchOff: String {
        isArabic ? "تشغيل الفلاش" : "Flash On"
    }
}
