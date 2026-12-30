import SwiftUI

/// Branded dark obsidian & calm sky-blue offline/connection-error screen for iPhone and iPad.
/// Guarantees DABERHA AI iOS NEVER shows a blank white screen when offline or on network failure.
public struct OfflineRecoveryView: View {
    public let isOffline: Bool
    public let technicalReason: String?
    public let onRetry: () -> Void
    public let onReloadHome: () -> Void

    public init(
        isOffline: Bool,
        technicalReason: String?,
        onRetry: @escaping () -> Void,
        onReloadHome: @escaping () -> Void
    ) {
        self.isOffline = isOffline
        self.technicalReason = technicalReason
        self.onRetry = onRetry
        self.onReloadHome = onReloadHome
    }

    public var body: some View {
        ZStack {
            Color("LaunchBackground")
                .ignoresSafeArea()

            VStack(spacing: 24) {
                Image("LaunchLogo")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 76, height: 76)
                    .accessibilityHidden(true)

                ZStack {
                    Circle()
                        .fill(Color("AccentColor").opacity(0.14))
                        .frame(width: 64, height: 64)
                    Image(systemName: isOffline ? "wifi.slash" : "exclamationmark.triangle.fill")
                        .font(.system(size: 26, weight: .semibold))
                        .foregroundColor(Color("AccentColor"))
                }

                VStack(spacing: 10) {
                    Text(isOffline ? LocalizationStrings.offlineTitle : LocalizationStrings.connectionErrorTitle)
                        .font(.system(size: 22, weight: .bold))
                        .foregroundColor(.white)
                        .multilineTextAlignment(.center)

                    Text(isOffline ? LocalizationStrings.offlineSubtitle : LocalizationStrings.connectionErrorSubtitle)
                        .font(.system(size: 15, weight: .regular))
                        .foregroundColor(Color.white.opacity(0.76))
                        .multilineTextAlignment(.center)
                        .lineSpacing(4)
                }

                VStack(spacing: 12) {
                    Button(action: onRetry) {
                        HStack(spacing: 8) {
                            Image(systemName: "arrow.clockwise")
                            Text(LocalizationStrings.retryButton)
                                .fontWeight(.bold)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 14)
                        .background(Color("AccentColor"))
                        .foregroundColor(Color(red: 0.027, green: 0.043, blue: 0.086))
                        .cornerRadius(14)
                    }

                    Button(action: onReloadHome) {
                        Text(LocalizationStrings.reloadHomeButton)
                            .font(.system(size: 15, weight: .semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 13)
                            .background(Color.white.opacity(0.08))
                            .foregroundColor(.white)
                            .overlay(
                                RoundedRectangle(cornerRadius: 14)
                                    .stroke(Color("AccentColor").opacity(0.32), lineWidth: 1)
                            )
                            .cornerRadius(14)
                    }
                }
                .padding(.top, 6)
            }
            .padding(28)
            .frame(maxWidth: 440)
            .background(
                RoundedRectangle(cornerRadius: 24)
                    .fill(Color(red: 0.055, green: 0.098, blue: 0.200).opacity(0.92))
                    .overlay(
                        RoundedRectangle(cornerRadius: 24)
                            .stroke(Color("AccentColor").opacity(0.24), lineWidth: 1)
                    )
            )
            .padding(.horizontal, 20)
        }
        .environment(\.layoutDirection, LocalizationStrings.layoutDirection)
    }
}
