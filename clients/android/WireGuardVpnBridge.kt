package com.wifieverywhere.vpn.tunnel

import kotlinx.coroutines.flow.StateFlow

/**
 * Mirrors shared/contracts.ts ConnectionState.
 * Never emit CONNECTED until Android VpnService / WireGuard GoBackend confirms an active tunnel.
 */
enum class TunnelConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    RECONNECTING,
    ERROR
}

data class TunnelTelemetry(
    val state: TunnelConnectionState,
    val activeHomeNetworkName: String?,
    val durationSeconds: Long,
    val rxBytesPerSecond: Long,
    val txBytesPerSecond: Long,
    val lastError: String? = null
)

/**
 * Native WireGuard tunnel bridge interface for Kotlin + Jetpack Compose.
 * Private keys must be generated on-device via com.wireguard.crypto.KeyPair
 * and stored inside Android Keystore-backed EncryptedSharedPreferences.
 */
interface WireGuardVpnBridge {
    val telemetry: StateFlow<TunnelTelemetry>

    suspend fun generateLocalKeyPair(): Result<String> // Returns Base64 public key only
    suspend fun connectWithConfig(
        tunnelName: String,
        wgQuickConfig: String
    ): Result<Unit>

    suspend fun disconnect(tunnelName: String): Result<Unit>
    suspend fun isAlwaysOnKillSwitchEnabled(): Boolean
}
