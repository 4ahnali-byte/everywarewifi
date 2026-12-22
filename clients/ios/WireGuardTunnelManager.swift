import Foundation
import NetworkExtension

/// Mirrors shared/contracts.ts ConnectionState.
/// Never set `.connected` until NETunnelProviderManager reports `.connected`.
public enum TunnelConnectionState: String, Codable {
    case disconnected
    case connecting
    case connected
    case reconnecting
    case error
}

public struct TunnelTelemetry: Codable {
    public let state: TunnelConnectionState
    public let homeNetworkName: String?
    public let durationSeconds: TimeInterval
    public let rxBytesPerSecond: UInt64
    public let txBytesPerSecond: UInt64
    public let lastError: String?
}

/// Native iOS WireGuardKit / Network Extension integration contract.
/// Private keys must be generated on-device and persisted only in the iOS Keychain.
public protocol WireGuardTunnelManaging: AnyObject {
    var onTelemetryUpdate: ((TunnelTelemetry) -> Void)? { get set }

    func generateLocalPublicKey() throws -> String
    func startTunnel(name: String, wgQuickConfig: String) async throws
    func stopTunnel(name: String) async
    func syncStatusFromOS() async -> TunnelConnectionState
}
