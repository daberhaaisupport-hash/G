-keepclassmembers class ai.daberha.android.MainActivity { *; }
-keep class ai.daberha.android.Api30WindowHelper { *; }
-keep class ai.daberha.android.Api33WebViewHelper { *; }
-keep class ai.daberha.android.MobileAuthCallbackResult { *; }
-keep class ai.daberha.android.MobileAuthCallbackResult$* { *; }
-keep class ai.daberha.android.WebSpeechBridge { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-dontwarn androidx.webkit.**
