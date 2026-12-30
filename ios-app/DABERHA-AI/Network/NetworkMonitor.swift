import Combine
import Foundation
import Network

/// Live network reachability monitor using Apple's Network framework (`NWPathMonitor`).
public final class NetworkMonitor: ObservableObject {
    @Published public private(set) var isConnected: Bool = true
    @Published public private(set) var isExpensive: Bool = false

    private let monitor = NWPathMonitor()
    private let queue = DispatchQueue(label: "ai.daberha.ios.network-monitor", qos: .utility)

    public init() {
        monitor.pathUpdateHandler = { [weak self] path in
            let connected = path.status == .satisfied
            let expensive = path.isExpensive
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.isConnected = connected
                self.isExpensive = expensive
            }
        }
        monitor.start(queue: queue)
    }

    deinit {
        monitor.cancel()
    }
}
