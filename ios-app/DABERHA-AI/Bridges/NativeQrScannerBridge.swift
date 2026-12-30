import AVFoundation
import Foundation
import UIKit
import WebKit

/// Origin-gated Native Apple `AVFoundation` (`AVCaptureSession` + `AVCaptureMetadataOutput`)
/// QR Code Scanner Bridge for DABERHA AI iOS.
///
/// Features & Security Guarantees:
/// - Validates `UrlSecurityPolicy.isTrustedMediaOrigin` on EVERY message from JS before touching camera hardware.
/// - Requests iOS Camera permission via `MediaPermissionCoordinator` with Arabic/English Settings recovery.
/// - Native hardware QR scanning with continuous autofocus, tap-to-focus, and flashlight (torch) toggle.
/// - Strictly validates EVERY scanned QR payload via `UrlSecurityPolicy.parseQrScanPayload` so foreign origins,
///   unsafe URI schemes, or malformed codes are rejected immediately with inline feedback.
/// - Cleanly releases `AVCaptureSession` and turns off torch on scan completion, dismissal, or app backgrounding.
@MainActor
public final class NativeQrScannerBridge: NSObject, WKScriptMessageHandler {
    public static let handlerName = "daberhaIosQrScanner"

    private weak var webView: WKWebView?
    private weak var presenter: UIViewController?
    private weak var activeScannerVC: NativeQrScannerViewController?
    private let permissionCoordinator: MediaPermissionCoordinator
    private let primaryHost: String
    private var activeRequestId: Int?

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

    /// Injected at document start on the main frame for trusted HTTPS origins only.
    public static var userScriptSource: String {
        """
        (function() {
          if (window.__daberhaIosQrInstalled) return;
          if (!window.webkit || !window.webkit.messageHandlers || !window.webkit.messageHandlers.\(handlerName)) return;
          if (window.location.protocol !== 'https:') return;
          window.__daberhaIosQrInstalled = true;

          var nextReqId = 1;
          var pending = Object.create(null);

          window.__daberhaIosQrDispatch = function(payload) {
            if (!payload || typeof payload.requestId !== 'number') return;
            var resolver = pending[payload.requestId];
            if (!resolver) return;
            delete pending[payload.requestId];
            try { resolver(payload); } catch (_) {}
          };

          window.DaberhaIosQr = {
            isAvailable: true,
            openScanner: function() {
              return new Promise(function(resolve) {
                var id = nextReqId++;
                pending[id] = resolve;
                try {
                  window.webkit.messageHandlers.\(handlerName).postMessage({
                    action: 'openScanner',
                    requestId: id
                  });
                } catch (_) {
                  delete pending[id];
                  resolve({ status: 'unavailable' });
                }
              });
            }
          };
        })();
        """
    }

    public func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == Self.handlerName else { return }

        let frameURL = message.frameInfo.request.url ?? webView?.url
        guard UrlSecurityPolicy.isTrustedMediaOrigin(frameURL, primaryHost: primaryHost) else {
            return
        }

        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String,
              let requestId = body["requestId"] as? Int else {
            return
        }

        if action == "openScanner" {
            Task { @MainActor [weak self] in
                await self?.presentScanner(requestId: requestId)
            }
        }
    }

    public func dismissActiveScannerIfNeeded() {
        guard let scanner = activeScannerVC else { return }
        let closingRequestId = activeRequestId
        activeRequestId = nil
        activeScannerVC = nil
        scanner.stopSessionAndTorch()
        scanner.dismiss(animated: true)
        if let closingRequestId {
            dispatchToJS(["requestId": closingRequestId, "status": "cancelled"])
        }
    }

    private func presentScanner(requestId: Int) async {
        // Cancel any lingering request first
        if let prevId = activeRequestId {
            dispatchToJS(["requestId": prevId, "status": "cancelled"])
        }
        activeScannerVC?.stopSessionAndTorch()
        activeScannerVC?.dismiss(animated: false)
        activeScannerVC = nil
        activeRequestId = nil

        guard let presenter else {
            dispatchToJS(["requestId": requestId, "status": "unavailable"])
            return
        }

        let granted = await permissionCoordinator.ensureCameraPermission(from: presenter)
        guard granted else {
            dispatchToJS(["requestId": requestId, "status": "denied"])
            return
        }

        guard AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) != nil
            || AVCaptureDevice.default(for: .video) != nil else {
            dispatchToJS(["requestId": requestId, "status": "unavailable"])
            return
        }

        activeRequestId = requestId
        let scannerVC = NativeQrScannerViewController(primaryHost: primaryHost)
        scannerVC.modalPresentationStyle = .fullScreen
        scannerVC.onResult = { [weak self] result in
            Task { @MainActor [weak self] in
                guard let self else { return }
                let reqId = self.activeRequestId ?? requestId
                self.activeRequestId = nil
                self.activeScannerVC = nil
                switch result {
                case .scanned(let rawValue, let target):
                    var payload: [String: Any] = [
                        "requestId": reqId,
                        "status": "scanned",
                        "rawValue": rawValue
                    ]
                    switch target {
                    case .challenge(let id):
                        payload["challengeId"] = id
                    case .manualCode(let formatted):
                        payload["manualCode"] = formatted
                    }
                    self.dispatchToJS(payload)
                case .cancelled:
                    self.dispatchToJS(["requestId": reqId, "status": "cancelled"])
                case .unavailable:
                    self.dispatchToJS(["requestId": reqId, "status": "unavailable"])
                }
            }
        }

        activeScannerVC = scannerVC
        presenter.present(scannerVC, animated: true)
    }

    private func dispatchToJS(_ payload: [String: Any]) {
        guard let webView,
              let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        let script = "window.__daberhaIosQrDispatch && window.__daberhaIosQrDispatch(\(json));"
        webView.evaluateJavaScript(script, completionHandler: nil)
    }
}

public enum NativeQrScanOutcome {
    case scanned(rawValue: String, target: QrDeepLinkTarget)
    case cancelled
    case unavailable
}

/// Native full-screen `AVFoundation` QR scanner with continuous autofocus, tap-to-focus,
/// flashlight (torch) toggle, and DABERHA AI security payload validation.
@MainActor
public final class NativeQrScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    public var onResult: ((NativeQrScanOutcome) -> Void)?

    private let primaryHost: String
    private let captureSession = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "ai.daberha.ios.qr.session")
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var captureDevice: AVCaptureDevice?
    private var isTorchOn = false
    private var hasDeliveredOutcome = false
    private var lastInvalidFeedbackAt = Date.distantPast

    private let statusBannerLabel = UILabel()
    private let torchButton = UIButton(type: .system)
    private let closeButton = UIButton(type: .system)
    private let focusIndicator = UIView()

    public init(primaryHost: String) {
        self.primaryHost = primaryHost
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    public override var preferredStatusBarStyle: UIStatusBarStyle {
        .lightContent
    }

    public override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.027, green: 0.043, blue: 0.086, alpha: 1.0)
        setupCameraSession()
        setupOverlayUI()

        let tap = UITapGestureRecognizer(target: self, action: #selector(handleTapToFocus(_:)))
        view.addGestureRecognizer(tap)
    }

    public override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        previewLayer?.frame = view.bounds
        updateVideoOrientation()
    }

    public override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        stopSessionAndTorch()
    }

    public func stopSessionAndTorch() {
        setTorch(enabled: false)
        let session = captureSession
        sessionQueue.async {
            if session.isRunning {
                session.stopRunning()
            }
        }
    }

    private func setupCameraSession() {
        guard let videoDevice = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
            ?? AVCaptureDevice.default(for: .video) else {
            deliverOutcome(.unavailable)
            return
        }
        captureDevice = videoDevice
        configureAutoFocus(for: videoDevice)

        do {
            let input = try AVCaptureDeviceInput(device: videoDevice)
            captureSession.beginConfiguration()
            if captureSession.canSetSessionPreset(.high) {
                captureSession.sessionPreset = .high
            }
            if captureSession.canAddInput(input) {
                captureSession.addInput(input)
            } else {
                captureSession.commitConfiguration()
                deliverOutcome(.unavailable)
                return
            }

            let metadataOutput = AVCaptureMetadataOutput()
            if captureSession.canAddOutput(metadataOutput) {
                captureSession.addOutput(metadataOutput)
                metadataOutput.setMetadataObjectsDelegate(self, queue: DispatchQueue.main)
                if metadataOutput.availableMetadataObjectTypes.contains(.qr) {
                    metadataOutput.metadataObjectTypes = [.qr]
                }
            } else {
                captureSession.commitConfiguration()
                deliverOutcome(.unavailable)
                return
            }
            captureSession.commitConfiguration()

            let layer = AVCaptureVideoPreviewLayer(session: captureSession)
            layer.videoGravity = .resizeAspectFill
            layer.frame = view.bounds
            view.layer.insertSublayer(layer, at: 0)
            previewLayer = layer
            updateVideoOrientation()

            let session = captureSession
            sessionQueue.async {
                session.startRunning()
            }
        } catch {
            deliverOutcome(.unavailable)
        }
    }

    private func configureAutoFocus(for device: AVCaptureDevice) {
        do {
            try device.lockForConfiguration()
            if device.isFocusModeSupported(.continuousAutoFocus) {
                device.focusMode = .continuousAutoFocus
            }
            if device.isExposureModeSupported(.continuousAutoExposure) {
                device.exposureMode = .continuousAutoExposure
            }
            if device.isAutoFocusRangeRestrictionSupported {
                device.autoFocusRangeRestriction = .near
            }
            device.unlockForConfiguration()
        } catch {
            // Keep default camera configuration if hardware lock fails
        }
    }

    private func setupOverlayUI() {
        let topBar = UIView()
        topBar.translatesAutoresizingMaskIntoConstraints = false
        topBar.backgroundColor = UIColor(red: 0.027, green: 0.043, blue: 0.086, alpha: 0.82)
        view.addSubview(topBar)

        let titleLabel = UILabel()
        titleLabel.translatesAutoresizingMaskIntoConstraints = false
        titleLabel.text = LocalizationStrings.qrScannerTitle
        titleLabel.textColor = .white
        titleLabel.font = UIFont.systemFont(ofSize: 17, weight: .bold)
        titleLabel.textAlignment = .center
        topBar.addSubview(titleLabel)

        closeButton.translatesAutoresizingMaskIntoConstraints = false
        closeButton.setImage(UIImage(systemName: "xmark.circle.fill"), for: .normal)
        closeButton.tintColor = .white
        closeButton.accessibilityLabel = LocalizationStrings.cancelButton
        closeButton.addTarget(self, action: #selector(handleClose), for: .touchUpInside)
        topBar.addSubview(closeButton)

        torchButton.translatesAutoresizingMaskIntoConstraints = false
        torchButton.setImage(UIImage(systemName: "flashlight.off.fill"), for: .normal)
        torchButton.tintColor = UIColor(red: 0.220, green: 0.741, blue: 0.973, alpha: 1.0)
        torchButton.accessibilityLabel = LocalizationStrings.qrScannerTorchOff
        torchButton.isHidden = !(captureDevice?.hasTorch ?? false)
        torchButton.addTarget(self, action: #selector(handleToggleTorch), for: .touchUpInside)
        topBar.addSubview(torchButton)

        // Centered QR targeting frame
        let frameBox = UIView()
        frameBox.translatesAutoresizingMaskIntoConstraints = false
        frameBox.isUserInteractionEnabled = false
        frameBox.layer.cornerRadius = 20
        frameBox.layer.borderWidth = 2.5
        frameBox.layer.borderColor = UIColor(red: 0.220, green: 0.741, blue: 0.973, alpha: 0.95).cgColor
        frameBox.backgroundColor = .clear
        view.addSubview(frameBox)

        // Tap-to-focus indicator
        focusIndicator.frame = CGRect(x: 0, y: 0, width: 68, height: 68)
        focusIndicator.layer.cornerRadius = 12
        focusIndicator.layer.borderWidth = 2
        focusIndicator.layer.borderColor = UIColor(red: 0.220, green: 0.741, blue: 0.973, alpha: 0.9).cgColor
        focusIndicator.alpha = 0
        focusIndicator.isUserInteractionEnabled = false
        view.addSubview(focusIndicator)

        // Bottom hint & validation feedback banner
        statusBannerLabel.translatesAutoresizingMaskIntoConstraints = false
        statusBannerLabel.text = LocalizationStrings.qrScannerHint
        statusBannerLabel.textColor = .white
        statusBannerLabel.font = UIFont.systemFont(ofSize: 13, weight: .semibold)
        statusBannerLabel.numberOfLines = 0
        statusBannerLabel.textAlignment = .center
        statusBannerLabel.backgroundColor = UIColor(red: 0.027, green: 0.043, blue: 0.086, alpha: 0.85)
        statusBannerLabel.layer.cornerRadius = 14
        statusBannerLabel.layer.masksToBounds = true
        statusBannerLabel.layer.borderWidth = 1
        statusBannerLabel.layer.borderColor = UIColor(red: 0.220, green: 0.741, blue: 0.973, alpha: 0.35).cgColor
        view.addSubview(statusBannerLabel)

        NSLayoutConstraint.activate([
            topBar.topAnchor.constraint(equalTo: view.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),

            closeButton.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 10),
            closeButton.leadingAnchor.constraint(equalTo: topBar.leadingAnchor, constant: 16),
            closeButton.widthAnchor.constraint(equalToConstant: 44),
            closeButton.heightAnchor.constraint(equalToConstant: 44),
            closeButton.bottomAnchor.constraint(equalTo: topBar.bottomAnchor, constant: -10),

            torchButton.centerYAnchor.constraint(equalTo: closeButton.centerYAnchor),
            torchButton.trailingAnchor.constraint(equalTo: topBar.trailingAnchor, constant: -16),
            torchButton.widthAnchor.constraint(equalToConstant: 44),
            torchButton.heightAnchor.constraint(equalToConstant: 44),

            titleLabel.centerYAnchor.constraint(equalTo: closeButton.centerYAnchor),
            titleLabel.leadingAnchor.constraint(equalTo: closeButton.trailingAnchor, constant: 8),
            titleLabel.trailingAnchor.constraint(equalTo: torchButton.leadingAnchor, constant: -8),

            frameBox.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            frameBox.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            frameBox.widthAnchor.constraint(equalToConstant: 252),
            frameBox.heightAnchor.constraint(equalToConstant: 252),

            statusBannerLabel.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20),
            statusBannerLabel.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20),
            statusBannerLabel.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -24),
            statusBannerLabel.heightAnchor.constraint(greaterThanOrEqualToConstant: 52)
        ])
    }

    private func updateVideoOrientation() {
        guard let connection = previewLayer?.connection, connection.isVideoOrientationSupported else { return }
        let interfaceOrientation = view.window?.windowScene?.interfaceOrientation ?? .portrait
        switch interfaceOrientation {
        case .landscapeLeft:
            connection.videoOrientation = .landscapeLeft
        case .landscapeRight:
            connection.videoOrientation = .landscapeRight
        case .portraitUpsideDown:
            connection.videoOrientation = .portraitUpsideDown
        default:
            connection.videoOrientation = .portrait
        }
    }

    @objc private func handleClose() {
        deliverOutcome(.cancelled)
    }

    @objc private func handleToggleTorch() {
        setTorch(enabled: !isTorchOn)
    }

    private func setTorch(enabled: Bool) {
        guard let device = captureDevice, device.hasTorch else { return }
        do {
            try device.lockForConfiguration()
            device.torchMode = enabled ? .on : .off
            device.unlockForConfiguration()
            isTorchOn = enabled
            torchButton.setImage(
                UIImage(systemName: enabled ? "flashlight.on.fill" : "flashlight.off.fill"),
                for: .normal
            )
            torchButton.accessibilityLabel = enabled
                ? LocalizationStrings.qrScannerTorchOn
                : LocalizationStrings.qrScannerTorchOff
        } catch {
            // Ignore hardware torch lock failure
        }
    }

    @objc private func handleTapToFocus(_ gesture: UITapGestureRecognizer) {
        guard let device = captureDevice, let previewLayer else { return }
        let point = gesture.location(in: view)
        let devicePoint = previewLayer.captureDevicePointConverted(fromLayerPoint: point)

        do {
            try device.lockForConfiguration()
            if device.isFocusPointOfInterestSupported {
                device.focusPointOfInterest = devicePoint
                if device.isFocusModeSupported(.continuousAutoFocus) {
                    device.focusMode = .continuousAutoFocus
                } else if device.isFocusModeSupported(.autoFocus) {
                    device.focusMode = .autoFocus
                }
            }
            if device.isExposurePointOfInterestSupported {
                device.exposurePointOfInterest = devicePoint
                if device.isExposureModeSupported(.continuousAutoExposure) {
                    device.exposureMode = .continuousAutoExposure
                }
            }
            device.unlockForConfiguration()

            focusIndicator.center = point
            focusIndicator.transform = CGAffineTransform(scaleX: 1.25, y: 1.25)
            focusIndicator.alpha = 1
            UIView.animate(withDuration: 0.22, animations: {
                self.focusIndicator.transform = .identity
            }) { _ in
                UIView.animate(withDuration: 0.25, delay: 0.45) {
                    self.focusIndicator.alpha = 0
                }
            }
        } catch {
            // Ignore transient focus lock error
        }
    }

    nonisolated public func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        let rawStrings = metadataObjects
            .compactMap { ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }
            .filter { !$0.isEmpty }
        guard !rawStrings.isEmpty else { return }

        Task { @MainActor [weak self] in
            self?.handleScannedValues(rawStrings)
        }
    }

    private func handleScannedValues(_ values: [String]) {
        guard !hasDeliveredOutcome else { return }

        for raw in values {
            if let target = UrlSecurityPolicy.parseQrScanPayload(raw, primaryHost: primaryHost) {
                let generator = UINotificationFeedbackGenerator()
                generator.notificationOccurred(.success)
                deliverOutcome(.scanned(rawValue: raw, target: target))
                return
            }
        }

        // Throttled warning for non-DABERHA or unsafe QR codes (never navigates to foreign URLs!)
        let now = Date()
        if now.timeIntervalSince(lastInvalidFeedbackAt) >= 1.5 {
            lastInvalidFeedbackAt = now
            let generator = UINotificationFeedbackGenerator()
            generator.notificationOccurred(.warning)
            statusBannerLabel.text = LocalizationStrings.qrScannerInvalidCode
            statusBannerLabel.layer.borderColor = UIColor.systemRed.withAlphaComponent(0.75).cgColor
        }
    }

    private func deliverOutcome(_ outcome: NativeQrScanOutcome) {
        guard !hasDeliveredOutcome else { return }
        hasDeliveredOutcome = true
        stopSessionAndTorch()
        let callback = onResult
        dismiss(animated: true) {
            callback?(outcome)
        }
    }
}
