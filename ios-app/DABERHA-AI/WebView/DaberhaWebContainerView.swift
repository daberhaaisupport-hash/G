import SwiftUI
import UIKit

@MainActor
public final class DaberhaWebSessionStore: ObservableObject {
    @Published public var loadingProgress: Double = 0
    @Published public var isLoading: Bool = true
    @Published public var hasCompletedInitialLoad: Bool = false
    @Published public var loadErrorMessage: String?

    public let notificationBridge = NotificationBridge(primaryHost: AppConfig.primaryHost)
    public weak var controller: DaberhaWebViewController?
    private var queuedDeepLink: URL?

    public init() {}

    public func attach(controller: DaberhaWebViewController) {
        self.controller = controller
        controller.onLoadingProgressChanged = { [weak self] progress, loading in
            self?.loadingProgress = progress
            self?.isLoading = loading
        }
        controller.onInitialLoadCompleted = { [weak self] in
            self?.hasCompletedInitialLoad = true
        }
        controller.onErrorChanged = { [weak self] message in
            self?.loadErrorMessage = message
        }
        if let pending = queuedDeepLink {
            queuedDeepLink = nil
            controller.handleIncomingDeepLink(pending)
        }
    }

    public func retry() {
        loadErrorMessage = nil
        controller?.retryCurrentOrHome()
    }

    public func loadHome() {
        loadErrorMessage = nil
        controller?.loadHome()
    }

    public func handleDeepLink(_ url: URL) {
        if let controller {
            controller.handleIncomingDeepLink(url)
        } else {
            queuedDeepLink = url
        }
    }

    public func handleDidEnterBackground() {
        controller?.handleSceneDidEnterBackground()
    }
}

public struct DaberhaWebContainerView: UIViewControllerRepresentable {
    @ObservedObject var store: DaberhaWebSessionStore

    public init(store: DaberhaWebSessionStore) {
        self.store = store
    }

    public func makeUIViewController(context: Context) -> DaberhaWebViewController {
        let controller = DaberhaWebViewController(notificationBridge: store.notificationBridge)
        store.attach(controller: controller)
        return controller
    }

    public func updateUIViewController(_ uiViewController: DaberhaWebViewController, context: Context) {
        // State is driven directly via DaberhaWebSessionStore callbacks
    }
}
