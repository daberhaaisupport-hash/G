import SwiftUI

/// Root adaptive iPhone & iPad container view for DABERHA AI iOS.
public struct ContentView: View {
    @ObservedObject var webStore: DaberhaWebSessionStore
    @StateObject private var networkMonitor = NetworkMonitor()

    public init(webStore: DaberhaWebSessionStore) {
        self.webStore = webStore
    }

    public var body: some View {
        ZStack(alignment: .top) {
            Color("LaunchBackground")
                .ignoresSafeArea()

            // Primary Live DABERHA AI Web Experience
            DaberhaWebContainerView(store: webStore)
                .ignoresSafeArea(edges: .bottom)

            // Subtle top loading progress line in calm sky-blue
            if webStore.isLoading && webStore.loadingProgress > 0 && webStore.loadingProgress < 0.99 {
                GeometryReader { geo in
                    Rectangle()
                        .fill(Color("AccentColor"))
                        .frame(width: max(24, geo.size.width * webStore.loadingProgress), height: 2.5)
                        .animation(.easeOut(duration: 0.18), value: webStore.loadingProgress)
                }
                .frame(height: 2.5)
                .allowsHitTesting(false)
            }

            // Live non-blocking offline banner when connection drops mid-session
            if !networkMonitor.isConnected && webStore.loadErrorMessage == nil && webStore.hasCompletedInitialLoad {
                HStack(spacing: 8) {
                    Image(systemName: "wifi.slash")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(Color("AccentColor"))
                    Text(LocalizationStrings.offlineBannerText)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(.white)
                        .lineLimit(2)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .frame(maxWidth: 520)
                .background(Color(red: 0.055, green: 0.098, blue: 0.200).opacity(0.96))
                .overlay(
                    RoundedRectangle(cornerRadius: 12)
                        .stroke(Color("AccentColor").opacity(0.35), lineWidth: 1)
                )
                .cornerRadius(12)
                .padding(.top, 8)
                .padding(.horizontal, 16)
                .transition(.move(edge: .top).combined(with: .opacity))
            }

            // Branded splash overlay during cold boot (seamless continuation of LaunchScreen.storyboard)
            if !webStore.hasCompletedInitialLoad && webStore.loadErrorMessage == nil {
                ZStack {
                    Color("LaunchBackground").ignoresSafeArea()
                    VStack(spacing: 18) {
                        Image("LaunchLogo")
                            .resizable()
                            .scaledToFit()
                            .frame(width: 108, height: 108)
                        Text(LocalizationStrings.appName)
                            .font(.system(size: 25, weight: .bold))
                            .foregroundColor(.white)
                        ProgressView()
                            .progressViewStyle(CircularProgressViewStyle(tint: Color("AccentColor")))
                            .scaleEffect(1.1)
                            .padding(.top, 4)
                        Text(LocalizationStrings.loadingSubtitle)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundColor(Color.white.opacity(0.72))
                    }
                    .padding(24)
                }
                .transition(.opacity)
            }

            // Full-screen branded offline/connection recovery (NEVER a white screen!)
            if let err = webStore.loadErrorMessage {
                OfflineRecoveryView(
                    isOffline: !networkMonitor.isConnected,
                    technicalReason: err,
                    onRetry: { webStore.retry() },
                    onReloadHome: { webStore.loadHome() }
                )
                .transition(.opacity)
            }
        }
        .preferredColorScheme(.dark)
        .environment(\.layoutDirection, LocalizationStrings.layoutDirection)
        .onChange(of: networkMonitor.isConnected) { connected in
            // Automatically recover when internet returns after an offline error screen
            if connected && webStore.loadErrorMessage != nil {
                webStore.retry()
            }
        }
    }
}
