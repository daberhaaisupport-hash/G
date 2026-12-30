import AVFoundation
import Foundation
import Speech
import UIKit

/// Coordinates iOS runtime permissions for Camera, Microphone, and Speech Recognition
/// with clear bilingual Arabic/English alerts and direct "Open Settings" recovery on denial.
@MainActor
public final class MediaPermissionCoordinator {
    public init() {}

    public func ensureCameraPermission(from presenter: UIViewController?) async -> Bool {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            return true
        case .notDetermined:
            let granted = await AVCaptureDevice.requestAccess(for: .video)
            if !granted {
                presentSettingsAlert(
                    from: presenter,
                    title: LocalizationStrings.cameraDeniedTitle,
                    message: LocalizationStrings.cameraDeniedMessage
                )
            }
            return granted
        case .denied, .restricted:
            presentSettingsAlert(
                from: presenter,
                title: LocalizationStrings.cameraDeniedTitle,
                message: LocalizationStrings.cameraDeniedMessage
            )
            return false
        @unknown default:
            return false
        }
    }

    public func ensureMicrophonePermission(from presenter: UIViewController?) async -> Bool {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized:
            return true
        case .notDetermined:
            let granted = await AVCaptureDevice.requestAccess(for: .audio)
            if !granted {
                presentSettingsAlert(
                    from: presenter,
                    title: LocalizationStrings.microphoneDeniedTitle,
                    message: LocalizationStrings.microphoneDeniedMessage
                )
            }
            return granted
        case .denied, .restricted:
            presentSettingsAlert(
                from: presenter,
                title: LocalizationStrings.microphoneDeniedTitle,
                message: LocalizationStrings.microphoneDeniedMessage
            )
            return false
        @unknown default:
            return false
        }
    }

    public func ensureSpeechAndMicrophonePermission(from presenter: UIViewController?) async -> Bool {
        let micGranted = await ensureMicrophonePermission(from: presenter)
        guard micGranted else { return false }

        let speechStatus = SFSpeechRecognizer.authorizationStatus()
        switch speechStatus {
        case .authorized:
            return true
        case .notDetermined:
            let speechGranted = await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { status in
                    continuation.resume(returning: status == .authorized)
                }
            }
            if !speechGranted {
                presentSettingsAlert(
                    from: presenter,
                    title: LocalizationStrings.microphoneDeniedTitle,
                    message: LocalizationStrings.microphoneDeniedMessage
                )
            }
            return speechGranted
        case .denied, .restricted:
            presentSettingsAlert(
                from: presenter,
                title: LocalizationStrings.microphoneDeniedTitle,
                message: LocalizationStrings.microphoneDeniedMessage
            )
            return false
        @unknown default:
            return false
        }
    }

    private func presentSettingsAlert(
        from presenter: UIViewController?,
        title: String,
        message: String
    ) {
        guard let presenter else { return }
        if presenter.presentedViewController is UIAlertController { return }

        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: LocalizationStrings.cancelButton, style: .cancel))
        alert.addAction(UIAlertAction(title: LocalizationStrings.openSettingsButton, style: .default) { _ in
            guard let settingsURL = URL(string: UIApplication.openSettingsURLString) else { return }
            if UIApplication.shared.canOpenURL(settingsURL) {
                UIApplication.shared.open(settingsURL)
            }
        })
        presenter.present(alert, animated: true)
    }
}
