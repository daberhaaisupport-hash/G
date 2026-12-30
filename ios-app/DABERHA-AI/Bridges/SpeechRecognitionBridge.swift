import AVFoundation
import Foundation
import Speech
import UIKit
import WebKit

/// Origin-gated Apple `SFSpeechRecognizer` + `AVAudioEngine` <-> W3C `SpeechRecognition` /
/// `webkitSpeechRecognition` bridge for DABERHA AI iOS `WKWebView`.
///
/// Security & Lifecycle Guarantees:
/// - Validates `UrlSecurityPolicy.isTrustedMediaOrigin` on EVERY message from JS before touching audio hardware.
/// - Requires live iOS Microphone + Speech Recognition permissions.
/// - Serializes all transcript payloads via `JSONSerialization` (never raw string interpolation into JS).
/// - Cleanly releases `AVAudioEngine` and `AVAudioSession` on stop, abort, navigation, or app backgrounding.
@MainActor
public final class SpeechRecognitionBridge: NSObject, WKScriptMessageHandler {
    public static let handlerName = "daberhaIosSpeech"

    private weak var webView: WKWebView?
    private weak var presenter: UIViewController?
    private let permissionCoordinator: MediaPermissionCoordinator
    private let primaryHost: String

    private let audioEngine = AVAudioEngine()
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var speechRecognizer: SFSpeechRecognizer?
    private var activeSessionId: Int?
    private var hasInstalledTap = false

    public init(
        permissionCoordinator: MediaPermissionCoordinator,
        primaryHost: String
    ) {
        self.permissionCoordinator = permissionCoordinator
        self.primaryHost = primaryHost
        super.init()
    }

    public func attach(webView: WKWebView, presenter: UIViewController) {
        self.webView = webView
        self.presenter = presenter
    }

    /// JavaScript shim injected at document start. Self-activates ONLY on trusted HTTPS origins
    /// and preserves native W3C `SpeechRecognition` semantics for DABERHA AI's chat microphone.
    public static var userScriptSource: String {
        """
        (function() {
          if (window.__daberhaIosSpeechInstalled) return;
          if (!window.webkit || !window.webkit.messageHandlers || !window.webkit.messageHandlers.\(handlerName)) return;
          if (window.location.protocol !== 'https:') return;
          window.__daberhaIosSpeechInstalled = true;

          var nextId = 1;
          var sessions = Object.create(null);

          function emitEvent(rec, eventName, evt) {
            var direct = rec['on' + eventName];
            if (typeof direct === 'function') {
              try { direct.call(rec, evt); } catch (_) {}
            }
            var listeners = rec._listeners && rec._listeners[eventName];
            if (Array.isArray(listeners)) {
              for (var i = 0; i < listeners.length; i++) {
                try { listeners[i].call(rec, evt); } catch (_) {}
              }
            }
          }

          window.__daberhaIosSpeechDispatch = function(payload) {
            if (!payload || typeof payload.sessionId !== 'number') return;
            var rec = sessions[payload.sessionId];
            if (!rec) return;

            switch (payload.type) {
              case 'start':
                rec._started = true;
                emitEvent(rec, 'start', { type: 'start' });
                break;
              case 'result': {
                var text = typeof payload.transcript === 'string' ? payload.transcript : '';
                var isFinal = Boolean(payload.isFinal);
                if (!rec.interimResults && !isFinal) return;
                var alt = { transcript: text, confidence: typeof payload.confidence === 'number' ? payload.confidence : 0.92 };
                var resItem = [alt];
                resItem.isFinal = isFinal;
                var resultsList = [resItem];
                var evt = { type: 'result', resultIndex: 0, results: resultsList };
                emitEvent(rec, 'result', evt);
                break;
              }
              case 'error': {
                var errEvt = { type: 'error', error: payload.error || 'audio-capture', message: payload.message || '' };
                emitEvent(rec, 'error', errEvt);
                break;
              }
              case 'end':
                rec._started = false;
                delete sessions[payload.sessionId];
                emitEvent(rec, 'end', { type: 'end' });
                break;
            }
          };

          function DaberhaIosSpeechRecognition() {
            this.lang = (document.documentElement && document.documentElement.lang) || navigator.language || 'ar-SA';
            this.continuous = false;
            this.interimResults = true;
            this.maxAlternatives = 1;
            this.onstart = null;
            this.onresult = null;
            this.onerror = null;
            this.onend = null;
            this._listeners = Object.create(null);
            this._sessionId = null;
            this._started = false;
          }

          DaberhaIosSpeechRecognition.prototype.addEventListener = function(type, listener) {
            if (typeof type !== 'string' || typeof listener !== 'function') return;
            if (!this._listeners[type]) this._listeners[type] = [];
            if (this._listeners[type].indexOf(listener) === -1) this._listeners[type].push(listener);
          };

          DaberhaIosSpeechRecognition.prototype.removeEventListener = function(type, listener) {
            var arr = this._listeners[type];
            if (!Array.isArray(arr)) return;
            var idx = arr.indexOf(listener);
            if (idx !== -1) arr.splice(idx, 1);
          };

          DaberhaIosSpeechRecognition.prototype.start = function() {
            if (this._started) return;
            var id = nextId++;
            this._sessionId = id;
            sessions[id] = this;
            window.webkit.messageHandlers.\(handlerName).postMessage({
              action: 'start',
              sessionId: id,
              lang: String(this.lang || 'ar-SA'),
              interimResults: Boolean(this.interimResults),
              continuous: Boolean(this.continuous)
            });
          };

          DaberhaIosSpeechRecognition.prototype.stop = function() {
            if (this._sessionId === null) return;
            window.webkit.messageHandlers.\(handlerName).postMessage({
              action: 'stop',
              sessionId: this._sessionId
            });
          };

          DaberhaIosSpeechRecognition.prototype.abort = function() {
            if (this._sessionId === null) return;
            window.webkit.messageHandlers.\(handlerName).postMessage({
              action: 'abort',
              sessionId: this._sessionId
            });
          };

          window.SpeechRecognition = DaberhaIosSpeechRecognition;
          window.webkitSpeechRecognition = DaberhaIosSpeechRecognition;
        })();
        """
    }

    public func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == Self.handlerName else { return }

        // Strictly verify active origin before ever touching microphone or speech hardware
        let frameURL = message.frameInfo.request.url ?? webView?.url
        guard UrlSecurityPolicy.isTrustedMediaOrigin(frameURL, primaryHost: primaryHost) else {
            return
        }

        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String,
              let sessionId = body["sessionId"] as? Int else {
            return
        }

        switch action {
        case "start":
            let rawLang = body["lang"] as? String
            let interim = (body["interimResults"] as? Bool) ?? true
            let localeId = UrlSecurityPolicy.normalizeSpeechLocaleIdentifier(rawLang)
            Task { @MainActor [weak self] in
                await self?.startSession(sessionId: sessionId, localeIdentifier: localeId, interimResults: interim)
            }
        case "stop":
            if activeSessionId == sessionId {
                stopAudioCaptureOnly()
            }
        case "abort":
            if activeSessionId == sessionId {
                cancelActiveSession(notifyEnd: true)
            }
        default:
            break
        }
    }

    public func cancelActiveSession(notifyEnd: Bool) {
        let closingId = activeSessionId
        activeSessionId = nil

        recognitionTask?.cancel()
        recognitionTask = nil

        recognitionRequest?.endAudio()
        recognitionRequest = nil

        if audioEngine.isRunning {
            audioEngine.stop()
        }
        if hasInstalledTap {
            audioEngine.inputNode.removeTap(onBus: 0)
            hasInstalledTap = false
        }

        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)

        if notifyEnd, let closingId {
            dispatchToJS(["type": "end", "sessionId": closingId])
        }
    }

    private func stopAudioCaptureOnly() {
        recognitionRequest?.endAudio()
        if audioEngine.isRunning {
            audioEngine.stop()
        }
        if hasInstalledTap {
            audioEngine.inputNode.removeTap(onBus: 0)
            hasInstalledTap = false
        }
    }

    private func startSession(
        sessionId: Int,
        localeIdentifier: String,
        interimResults: Bool
    ) async {
        cancelActiveSession(notifyEnd: true)

        let granted = await permissionCoordinator.ensureSpeechAndMicrophonePermission(from: presenter)
        guard granted else {
            dispatchToJS(["type": "error", "sessionId": sessionId, "error": "not-allowed"])
            dispatchToJS(["type": "end", "sessionId": sessionId])
            return
        }

        let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeIdentifier))
            ?? SFSpeechRecognizer(locale: Locale(identifier: "ar-SA"))
            ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US"))

        guard let recognizer, recognizer.isAvailable else {
            dispatchToJS(["type": "error", "sessionId": sessionId, "error": "service-not-allowed"])
            dispatchToJS(["type": "end", "sessionId": sessionId])
            return
        }

        self.speechRecognizer = recognizer
        self.activeSessionId = sessionId

        do {
            let audioSession = AVAudioSession.sharedInstance()
            try audioSession.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .defaultToSpeaker, .allowBluetooth])
            try audioSession.setActive(true, options: .notifyOthersOnDeactivation)

            let request = SFSpeechAudioBufferRecognitionRequest()
            request.shouldReportPartialResults = interimResults
            self.recognitionRequest = request

            let inputNode = audioEngine.inputNode
            let recordingFormat = inputNode.outputFormat(forBus: 0)
            guard recordingFormat.sampleRate > 0, recordingFormat.channelCount > 0 else {
                dispatchToJS(["type": "error", "sessionId": sessionId, "error": "audio-capture"])
                cancelActiveSession(notifyEnd: true)
                return
            }
            inputNode.removeTap(onBus: 0)
            inputNode.installTap(onBus: 0, bufferSize: 1024, format: recordingFormat) { [weak request] buffer, _ in
                request?.append(buffer)
            }
            hasInstalledTap = true

            audioEngine.prepare()
            try audioEngine.start()

            dispatchToJS(["type": "start", "sessionId": sessionId])

            recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
                Task { @MainActor [weak self] in
                    guard let self, self.activeSessionId == sessionId else { return }

                    if let result {
                        if interimResults || result.isFinal {
                            let transcript = result.bestTranscription.formattedString
                            self.dispatchToJS([
                                "type": "result",
                                "sessionId": sessionId,
                                "transcript": transcript,
                                "isFinal": result.isFinal,
                                "confidence": 0.94
                            ])
                        }
                        if result.isFinal {
                            self.cancelActiveSession(notifyEnd: true)
                            return
                        }
                    }

                    if let error {
                        let nsError = error as NSError
                        // Ignore benign cancellation codes triggered after stop/abort
                        if nsError.code != 216 && nsError.code != 301 {
                            self.dispatchToJS([
                                "type": "error",
                                "sessionId": sessionId,
                                "error": "no-speech",
                                "message": nsError.localizedDescription
                            ])
                        }
                        self.cancelActiveSession(notifyEnd: true)
                    }
                }
            }
        } catch {
            dispatchToJS([
                "type": "error",
                "sessionId": sessionId,
                "error": "audio-capture",
                "message": error.localizedDescription
            ])
            cancelActiveSession(notifyEnd: true)
        }
    }

    private func dispatchToJS(_ payload: [String: Any]) {
        guard let webView,
              let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        let script = "window.__daberhaIosSpeechDispatch && window.__daberhaIosSpeechDispatch(\(json));"
        webView.evaluateJavaScript(script, completionHandler: nil)
    }
}
