import SwiftUI

@main
public struct DaberhaAIApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var webStore = DaberhaWebSessionStore()

    public init() {}

    public var body: some Scene {
        WindowGroup {
            ContentView(webStore: webStore)
                .onAppear {
                    appDelegate.notificationBridge = webStore.notificationBridge
                }
                .onOpenURL { url in
                    webStore.handleDeepLink(url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    if let url = activity.webpageURL {
                        webStore.handleDeepLink(url)
                    }
                }
                .onChange(of: scenePhase) { phase in
                    if phase == .background {
                        webStore.handleDidEnterBackground()
                    }
                }
        }
    }
}
