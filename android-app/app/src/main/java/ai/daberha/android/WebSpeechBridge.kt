package ai.daberha.android

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject

/**
 * Origin-gated Android Native SpeechRecognizer <-> W3C Web Speech API bridge for DABERHA AI.
 *
 * Why this exists:
 * - Android System WebView does not expose `window.SpeechRecognition` / `window.webkitSpeechRecognition`
 *   on most devices, whereas Chrome does.
 * - DABERHA AI's chat microphone and Voice AI panel use `SpeechRecognition` / `webkitSpeechRecognition`
 *   to transcribe speech directly into the chat input box.
 *
 * Security & Lifecycle Guarantees:
 * - Injected ONLY on trusted DABERHA AI HTTPS origins (`WebViewPermissionPolicy.shouldInjectSpeechShim`).
 * - Every `@JavascriptInterface` call validates `WebViewPermissionPolicy.isTrustedMediaOrigin` on the
 *   UI thread against the live `WebView.url` before touching Android `SpeechRecognizer`.
 * - Always requires live Android Runtime `RECORD_AUDIO` permission before starting recognition.
 * - Never leaks `SpeechRecognizer` or holds the microphone open across navigation, pause, or destroy.
 * - All transcripts delivered to JS are strictly JSON-escaped via `JSONObject.quote(...)`.
 */
class WebSpeechBridge(
    private val activity: Activity,
    private val primaryHostProvider: () -> String,
    private val webViewProvider: () -> WebView?,
    private val hasAudioPermission: () -> Boolean,
    private val requestAudioPermission: () -> Unit,
    private val launchFallbackSpeechIntent: (Intent) -> Boolean,
    private val speechPromptHintProvider: () -> String
) {

    private data class PendingSpeechSession(
        val sessionId: Int,
        val lang: String,
        val interimResults: Boolean,
        val maxAlternatives: Int
    )

    private val mainHandler = Handler(Looper.getMainLooper())
    private var speechRecognizer: SpeechRecognizer? = null
    private var activeSession: PendingSpeechSession? = null
    private var pendingPermissionSession: PendingSpeechSession? = null
    private var fallbackActivitySessionId: Int? = null
    private var destroyed = false

    @JavascriptInterface
    fun start(sessionId: Int, rawLang: String?, interimResults: Boolean, maxAlternatives: Int) {
        mainHandler.post {
            if (destroyed || activity.isFinishing || activity.isDestroyed) return@post
            val currentUrl = webViewProvider()?.url
            if (!WebViewPermissionPolicy.shouldInjectSpeechShim(currentUrl, primaryHostProvider())) {
                dispatchErrorAndEnd(sessionId, "not-allowed")
                return@post
            }

            val safeLang = WebViewPermissionPolicy.normalizeSpeechLanguage(rawLang)
            val safeMax = maxAlternatives.coerceIn(1, 5)
            val session = PendingSpeechSession(
                sessionId = sessionId,
                lang = safeLang,
                interimResults = interimResults,
                maxAlternatives = safeMax
            )

            // Stop any prior active recognition cleanly before starting a new one
            cancelActiveRecognitionInternal(notifyEnd = true)

            if (hasAudioPermission()) {
                pendingPermissionSession = null
                beginRecognitionInternal(session)
            } else {
                val superseded = pendingPermissionSession
                pendingPermissionSession = session
                if (superseded != null && superseded.sessionId != session.sessionId) {
                    dispatchErrorAndEnd(superseded.sessionId, "aborted")
                }
                requestAudioPermission()
            }
        }
    }

    @JavascriptInterface
    fun stop(sessionId: Int) {
        mainHandler.post {
            if (destroyed) return@post
            val currentUrl = webViewProvider()?.url
            if (!WebViewPermissionPolicy.shouldInjectSpeechShim(currentUrl, primaryHostProvider())) {
                return@post
            }
            if (pendingPermissionSession?.sessionId == sessionId) {
                pendingPermissionSession = null
                dispatchEnd(sessionId)
                return@post
            }
            if (activeSession?.sessionId == sessionId) {
                try {
                    speechRecognizer?.stopListening()
                } catch (_: Throwable) {
                    cancelActiveRecognitionInternal(notifyEnd = true)
                }
            }
        }
    }

    @JavascriptInterface
    fun abort(sessionId: Int) {
        mainHandler.post {
            if (destroyed) return@post
            val currentUrl = webViewProvider()?.url
            if (!WebViewPermissionPolicy.shouldInjectSpeechShim(currentUrl, primaryHostProvider())) {
                return@post
            }
            if (pendingPermissionSession?.sessionId == sessionId) {
                pendingPermissionSession = null
                dispatchErrorAndEnd(sessionId, "aborted")
                return@post
            }
            if (activeSession?.sessionId == sessionId) {
                cancelActiveRecognitionInternal(notifyEnd = true)
            }
        }
    }

    fun isAwaitingFallbackActivity(): Boolean = fallbackActivitySessionId != null

    fun hasPendingPermissionSession(): Boolean = pendingPermissionSession != null

    fun onAudioPermissionResult(granted: Boolean) {
        val pending = pendingPermissionSession
        pendingPermissionSession = null
        if (pending == null || destroyed || activity.isFinishing || activity.isDestroyed) {
            return
        }

        val currentUrl = webViewProvider()?.url
        if (!granted || !hasAudioPermission() ||
            !WebViewPermissionPolicy.shouldInjectSpeechShim(currentUrl, primaryHostProvider())
        ) {
            dispatchErrorAndEnd(pending.sessionId, "not-allowed")
            return
        }

        beginRecognitionInternal(pending)
    }

    fun onFallbackActivityResult(resultCode: Int, data: Intent?) {
        val sessionId = fallbackActivitySessionId ?: return
        fallbackActivitySessionId = null
        if (destroyed) return

        if (resultCode == Activity.RESULT_OK && data != null) {
            val matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
            val cleaned = matches?.mapNotNull { it?.trim()?.takeIf { s -> s.isNotEmpty() } }.orEmpty()
            if (cleaned.isNotEmpty()) {
                dispatchResults(sessionId, cleaned, isFinal = true)
                dispatchEnd(sessionId)
            } else {
                dispatchErrorAndEnd(sessionId, "no-speech")
            }
        } else {
            dispatchErrorAndEnd(sessionId, "aborted")
        }
    }

    fun injectShimIfTrusted(webView: WebView, pageUrl: String?) {
        if (destroyed || activity.isFinishing || activity.isDestroyed) return
        if (!WebViewPermissionPolicy.shouldInjectSpeechShim(pageUrl, primaryHostProvider())) {
            return
        }
        try {
            webView.evaluateJavascript(SPEECH_SHIM_JS, null)
        } catch (_: Throwable) {
            // Ignore if WebView was detached mid-injection
        }
    }

    fun onPageNavigating() {
        pendingPermissionSession = null
        fallbackActivitySessionId = null
        cancelActiveRecognitionInternal(notifyEnd = false)
    }

    fun onHostPause() {
        if (fallbackActivitySessionId != null) return
        cancelActiveRecognitionInternal(notifyEnd = true)
    }

    fun destroy() {
        destroyed = true
        pendingPermissionSession = null
        fallbackActivitySessionId = null
        cancelActiveRecognitionInternal(notifyEnd = false)
    }

    private fun beginRecognitionInternal(session: PendingSpeechSession) {
        if (destroyed || activity.isFinishing || activity.isDestroyed) {
            dispatchErrorAndEnd(session.sessionId, "aborted")
            return
        }

        val recognizerIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, session.lang)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, session.lang)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, session.interimResults)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, session.maxAlternatives)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, activity.packageName)
            putExtra(RecognizerIntent.EXTRA_PROMPT, speechPromptHintProvider())
        }

        if (SpeechRecognizer.isRecognitionAvailable(activity)) {
            try {
                releaseRecognizerInstance()
                val recognizer = SpeechRecognizer.createSpeechRecognizer(activity)
                speechRecognizer = recognizer
                activeSession = session
                recognizer.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        if (activeSession?.sessionId == session.sessionId) {
                            dispatchStart(session.sessionId)
                        }
                    }

                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}

                    override fun onError(error: Int) {
                        if (activeSession?.sessionId != session.sessionId) return
                        activeSession = null
                        releaseRecognizerInstance()
                        val mapped = WebViewPermissionPolicy.mapSpeechRecognizerErrorToWebSpeechError(error)
                        dispatchErrorAndEnd(session.sessionId, mapped)
                    }

                    override fun onResults(results: Bundle?) {
                        if (activeSession?.sessionId != session.sessionId) return
                        activeSession = null
                        releaseRecognizerInstance()
                        val matches = results
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.mapNotNull { it?.trim()?.takeIf { s -> s.isNotEmpty() } }
                            .orEmpty()
                        if (matches.isNotEmpty()) {
                            dispatchResults(session.sessionId, matches, isFinal = true)
                            dispatchEnd(session.sessionId)
                        } else {
                            dispatchErrorAndEnd(session.sessionId, "no-speech")
                        }
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        if (!session.interimResults || activeSession?.sessionId != session.sessionId) return
                        val matches = partialResults
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.mapNotNull { it?.trim()?.takeIf { s -> s.isNotEmpty() } }
                            .orEmpty()
                        if (matches.isNotEmpty()) {
                            dispatchResults(session.sessionId, matches, isFinal = false)
                        }
                    }

                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
                recognizer.startListening(recognizerIntent)
                return
            } catch (_: Throwable) {
                activeSession = null
                releaseRecognizerInstance()
            }
        }

        // Fallback: if device has a RecognizerIntent Activity (e.g., Google Voice Typing) without background service
        fallbackActivitySessionId = session.sessionId
        val launched = launchFallbackSpeechIntent(recognizerIntent)
        if (launched) {
            dispatchStart(session.sessionId)
        } else {
            fallbackActivitySessionId = null
            dispatchErrorAndEnd(session.sessionId, "service-not-allowed")
        }
    }

    private fun cancelActiveRecognitionInternal(notifyEnd: Boolean) {
        val current = activeSession
        activeSession = null
        releaseRecognizerInstance()
        if (notifyEnd && current != null && !destroyed) {
            dispatchEnd(current.sessionId)
        }
    }

    private fun releaseRecognizerInstance() {
        val existing = speechRecognizer
        speechRecognizer = null
        if (existing != null) {
            try {
                existing.cancel()
            } catch (_: Throwable) {
                // Ignore cancel errors during teardown
            }
            try {
                existing.destroy()
            } catch (_: Throwable) {
                // Ignore destroy errors during teardown
            }
        }
    }

    private fun dispatchStart(sessionId: Int) {
        evaluateCallback("window.__daberhaSpeechDispatch && window.__daberhaSpeechDispatch($sessionId, 'start', null);")
    }

    private fun dispatchResults(sessionId: Int, transcripts: List<String>, isFinal: Boolean) {
        val arr = JSONArray()
        for (text in transcripts) {
            arr.put(text)
        }
        val payload = JSONObject().apply {
            put("transcripts", arr)
            put("isFinal", isFinal)
        }
        evaluateCallback(
            "window.__daberhaSpeechDispatch && window.__daberhaSpeechDispatch($sessionId, 'result', ${payload});"
        )
    }

    private fun dispatchErrorAndEnd(sessionId: Int, errorCode: String) {
        val quoted = JSONObject.quote(errorCode)
        evaluateCallback(
            "window.__daberhaSpeechDispatch && window.__daberhaSpeechDispatch($sessionId, 'error', { error: $quoted });"
        )
        dispatchEnd(sessionId)
    }

    private fun dispatchEnd(sessionId: Int) {
        evaluateCallback("window.__daberhaSpeechDispatch && window.__daberhaSpeechDispatch($sessionId, 'end', null);")
    }

    private fun evaluateCallback(script: String) {
        if (destroyed || activity.isFinishing || activity.isDestroyed) return
        val wv = webViewProvider() ?: return
        if (!WebViewPermissionPolicy.shouldInjectSpeechShim(wv.url, primaryHostProvider())) return
        try {
            wv.evaluateJavascript(script, null)
        } catch (_: Throwable) {
            // Ignore if WebView was detached
        }
    }

    companion object {
        const val JS_BRIDGE_NAME = "__daberhaNativeSpeech"

        /**
         * Lightweight W3C-compatible SpeechRecognition / webkitSpeechRecognition polyfill injected
         * ONLY on trusted HTTPS DABERHA AI pages when WebView lacks native Web Speech API support.
         */
        internal val SPEECH_SHIM_JS = """
            (function() {
              try {
                if (window.location.protocol !== 'https:') return;
                if (window.SpeechRecognition || window.webkitSpeechRecognition) return;
                if (window.__DABERHA_SPEECH_SHIM_INSTALLED__) return;
                if (!window.$JS_BRIDGE_NAME) return;
                window.__DABERHA_SPEECH_SHIM_INSTALLED__ = true;

                var nextId = 1;
                var sessions = Object.create(null);

                function emit(inst, type, eventObj) {
                  try {
                    var handler = inst['on' + type];
                    if (typeof handler === 'function') handler.call(inst, eventObj);
                  } catch (e) {}
                  try {
                    var list = inst._listeners && inst._listeners[type];
                    if (list && list.length) {
                      for (var i = 0; i < list.length; i++) {
                        try { list[i].call(inst, eventObj); } catch (e) {}
                      }
                    }
                  } catch (e) {}
                }

                window.__daberhaSpeechDispatch = function(id, type, payload) {
                  var inst = sessions[id];
                  if (!inst) return;
                  if (type === 'start') {
                    emit(inst, 'start', { type: 'start' });
                  } else if (type === 'result' && payload && Array.isArray(payload.transcripts) && payload.transcripts.length) {
                    var alternatives = [];
                    for (var i = 0; i < payload.transcripts.length; i++) {
                      alternatives.push({ transcript: String(payload.transcripts[i] || ''), confidence: i === 0 ? 0.95 : 0.7 });
                    }
                    alternatives.isFinal = !!payload.isFinal;
                    var results = [alternatives];
                    emit(inst, 'result', { type: 'result', resultIndex: 0, results: results });
                  } else if (type === 'error') {
                    var errCode = (payload && payload.error) ? String(payload.error) : 'audio-capture';
                    emit(inst, 'error', { type: 'error', error: errCode, message: errCode });
                  } else if (type === 'end') {
                    delete sessions[id];
                    inst._activeId = null;
                    emit(inst, 'end', { type: 'end' });
                  }
                };

                function DaberhaSpeechRecognition() {
                  this.lang = (document.documentElement && document.documentElement.lang) || 'ar-SA';
                  this.continuous = false;
                  this.interimResults = false;
                  this.maxAlternatives = 1;
                  this.onstart = null;
                  this.onresult = null;
                  this.onerror = null;
                  this.onend = null;
                  this._activeId = null;
                  this._listeners = Object.create(null);
                }

                DaberhaSpeechRecognition.prototype.addEventListener = function(type, fn) {
                  if (typeof fn !== 'function') return;
                  if (!this._listeners[type]) this._listeners[type] = [];
                  if (this._listeners[type].indexOf(fn) === -1) this._listeners[type].push(fn);
                };

                DaberhaSpeechRecognition.prototype.removeEventListener = function(type, fn) {
                  var list = this._listeners[type];
                  if (!list) return;
                  var idx = list.indexOf(fn);
                  if (idx !== -1) list.splice(idx, 1);
                };

                DaberhaSpeechRecognition.prototype.start = function() {
                  if (this._activeId !== null) return;
                  var id = nextId++;
                  this._activeId = id;
                  sessions[id] = this;
                  try {
                    window.$JS_BRIDGE_NAME.start(
                      id,
                      String(this.lang || 'ar-SA'),
                      !!this.interimResults,
                      Number(this.maxAlternatives) || 1
                    );
                  } catch (e) {
                    delete sessions[id];
                    this._activeId = null;
                    emit(this, 'error', { type: 'error', error: 'audio-capture', message: 'bridge_error' });
                    emit(this, 'end', { type: 'end' });
                  }
                };

                DaberhaSpeechRecognition.prototype.stop = function() {
                  var id = this._activeId;
                  if (id === null) return;
                  try { window.$JS_BRIDGE_NAME.stop(id); } catch (e) {}
                };

                DaberhaSpeechRecognition.prototype.abort = function() {
                  var id = this._activeId;
                  if (id === null) return;
                  try { window.$JS_BRIDGE_NAME.abort(id); } catch (e) {}
                };

                window.SpeechRecognition = DaberhaSpeechRecognition;
                window.webkitSpeechRecognition = DaberhaSpeechRecognition;
              } catch (e) {}
            })();
        """.trimIndent()
    }
}
