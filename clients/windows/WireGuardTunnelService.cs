using System;
using System.Threading;
using System.Threading.Tasks;

namespace WiFiEverywhere.Windows.Vpn
{
    /// <summary>
    /// Mirrors shared/contracts.ts ConnectionState.
    /// Never report Connected until the Windows WireGuard service confirms an active adapter.
    /// </summary>
    public enum TunnelConnectionState
    {
        Disconnected,
        Connecting,
        Connected,
        Reconnecting,
        Error
    }

    public sealed record TunnelTelemetry(
        TunnelConnectionState State,
        string? HomeNetworkName,
        TimeSpan Duration,
        ulong RxBytesPerSecond,
        ulong TxBytesPerSecond,
        string? LastError = null
    );

    /// <summary>
    /// C# / .NET native WireGuard Windows tunnel service contract.
    /// Private keys must be generated locally and protected via Windows DPAPI / Credential Manager.
    /// </summary>
    public interface IWireGuardTunnelService
    {
        event EventHandler<TunnelTelemetry>? TelemetryChanged;

        Task<string> GenerateLocalPublicKeyAsync(CancellationToken ct = default);
        Task StartTunnelAsync(string tunnelName, string wgQuickConfig, CancellationToken ct = default);
        Task StopTunnelAsync(string tunnelName, CancellationToken ct = default);
        Task<TunnelConnectionState> QueryOsAdapterStateAsync(string tunnelName, CancellationToken ct = default);
    }
}
