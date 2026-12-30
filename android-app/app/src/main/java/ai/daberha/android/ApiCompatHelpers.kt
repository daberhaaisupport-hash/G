package ai.daberha.android

import android.annotation.TargetApi
import android.os.Build
import android.view.View
import android.view.Window
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.WebSettings

/**
 * Isolated API 30+ (Android 11+) window helpers.
 * Kept in a separate class so ART on Android 8-10 (API 26-29) never loads
 * WindowInsetsController or WindowInsets.Type while verifying MainActivity.
 */
@TargetApi(Build.VERSION_CODES.R)
internal object Api30WindowHelper {
    fun configureSystemBars(window: Window) {
        try {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.setSystemBarsAppearance(
                0,
                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            )
        } catch (_: Throwable) {
            // Fallback to theme colors if OEM ROM rejects insetsController styling
        }
    }

    fun applyKeyboardAndSystemBarInsets(rootView: View, contentView: View) {
        try {
            rootView.setOnApplyWindowInsetsListener { _, insets ->
                val systemBars = insets.getInsets(WindowInsets.Type.systemBars())
                val ime = insets.getInsets(WindowInsets.Type.ime())
                val bottomPadding = maxOf(systemBars.bottom, ime.bottom)
                contentView.setPadding(
                    systemBars.left,
                    systemBars.top,
                    systemBars.right,
                    bottomPadding
                )
                insets
            }
        } catch (_: Throwable) {
            // Standard adjustResize handles keyboard padding on fallback
        }
    }
}

/**
 * Isolated API 33+ (Android 13+) WebView helper.
 * Kept in a separate class so ART on Android 8-12 (API 26-32) never resolves
 * API 33 WebSettings methods while verifying MainActivity.
 */
@TargetApi(Build.VERSION_CODES.TIRAMISU)
internal object Api33WebViewHelper {
    fun disableAlgorithmicDarkening(settings: WebSettings) {
        try {
            settings.isAlgorithmicDarkeningAllowed = false
        } catch (_: Throwable) {
            // Ignore on custom WebView providers
        }
    }
}
