package com.wifieverywhere.vpn.tunnel

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.VpnService
import android.provider.Settings
import com.wireguard.android.backend.Backend
import com.wireguard.android.backend.GoBackend
import com.wireguard.android.backend.Tunnel
import com.wireguard.config.Config
import com.wifieverywhere.vpn.security.KeystoreManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Real Android WireGuard VPN controller backed by official com.wireguard.android.backend.GoBackend.
 *
 * Truth-in-state guarantee:
 * - Never emits CONNECTED until GoBackend/OS reports Tunnel.State.UP.
 * - Reports real RX/TX counters from backend.getStatistics(tunnel) only when UP.
 * - Monitors underlying network changes via ConnectivityManager.NetworkCallback for safe reconnect.
 */
class GoBackendVpnController(
    private val context: Context,
    private val keystoreManager: KeystoreManager,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
) : WireGuardVpnBridge {

    private val backend: Backend = GoBackend(context.applicationContext)
    private val connectivityManager =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val _telemetry = MutableStateFlow(
        TunnelTelemetry(
            state = TunnelConnectionState.DISCONNECTED,
            activeHomeNetworkName = null,
            durationSeconds = 0L,
            rxBytesPerSecond = 0L,
            txBytesPerSecond = 0L,
            lastError = null
        )
    )
    override val telemetry: StateFlow<TunnelTelemetry> = _telemetry.asStateFlow()

    private var statsJob: Job? = null
    private var reconnectJob: Job? = null
    private var activeTunnel: ManagedTunnel? = null
    private var activeConfig: Config? = null
    private var activeTunnelName: String = "wifi-everywhere"
    private var userRequestedUp: Boolean = false
    private var connectedAtMillis: Long = 0L
    private var lastRxBytes: Long = 0L
    private var lastTxBytes: Long = 0L

    private inner class ManagedTunnel(private val tunnelName: String) : Tunnel {
        override fun getName(): String = tunnelName

        override fun onStateChange(newState: Tunnel.State) {
            when (newState) {
                Tunnel.State.UP -> {
                    connectedAtMillis = System.currentTimeMillis()
                    lastRxBytes = 0L
                    lastTxBytes = 0L
                    _telemetry.value = _telemetry.value.copy(
                        state = TunnelConnectionState.CONNECTED,
                        lastError = null
                    )
                    startStatisticsLoop()
                }
                Tunnel.State.DOWN -> {
                    stopStatisticsLoop()
                    connectedAtMillis = 0L
                    _telemetry.value = _telemetry.value.copy(
                        state = if (userRequestedUp) {
                            TunnelConnectionState.RECONNECTING
                        } else {
                            TunnelConnectionState.DISCONNECTED
                        },
                        durationSeconds = 0L,
                        rxBytesPerSecond = 0L,
                        txBytesPerSecond = 0L
                    )
                }
                Tunnel.State.TOGGLE -> Unit
            }
        }
    }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            if (userRequestedUp && activeTunnel != null && activeConfig != null) {
                scheduleReconnect()
            }
        }

        override fun onLost(network: Network) {
            if (userRequestedUp && _telemetry.value.state == TunnelConnectionState.CONNECTED) {
                _telemetry.value = _telemetry.value.copy(
                    state = TunnelConnectionState.RECONNECTING,
                    rxBytesPerSecond = 0L,
                    txBytesPerSecond = 0L
                )
            }
        }
    }

    init {
        val req = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
            .build()
        runCatching { connectivityManager.registerNetworkCallback(req, networkCallback) }
    }

    /**
     * Returns an Intent if Android VPN permission has not yet been granted by the user.
     * Launch with ActivityResultContracts.StartActivityForResult before calling connectWithConfig.
     */
    fun prepareVpnPermissionIntent(): Intent? = VpnService.prepare(context)

    override suspend fun generateLocalKeyPair(): Result<String> = withContext(Dispatchers.IO) {
        runCatching { keystoreManager.generateAndStoreKeyPair() }
    }

    override suspend fun connectWithConfig(
        tunnelName: String,
        wgQuickConfig: String
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val permissionIntent = VpnService.prepare(context)
            require(permissionIntent == null) {
                "Android VPN permission must be granted before activating the tunnel."
            }

            userRequestedUp = true
            activeTunnelName = tunnelName
            _telemetry.value = _telemetry.value.copy(
                state = TunnelConnectionState.CONNECTING,
                activeHomeNetworkName = tunnelName,
                lastError = null
            )

            val parsedConfig = WireGuardConfigBuilder.parseOfficialConfig(wgQuickConfig)
            val tunnel = ManagedTunnel(tunnelName)
            activeTunnel = tunnel
            activeConfig = parsedConfig

            val resultingState = backend.setState(tunnel, Tunnel.State.UP, parsedConfig)
            if (resultingState != Tunnel.State.UP) {
                error("Operating system did not confirm an active WireGuard tunnel (state=$resultingState).")
            }
        }.onFailure { err ->
            userRequestedUp = false
            stopStatisticsLoop()
            _telemetry.value = _telemetry.value.copy(
                state = TunnelConnectionState.ERROR,
                durationSeconds = 0L,
                rxBytesPerSecond = 0L,
                txBytesPerSecond = 0L,
                lastError = err.message ?: "Failed to activate WireGuard tunnel."
            )
        }
    }

    override suspend fun disconnect(tunnelName: String): Result<Unit> = withContext(Dispatchers.IO) {
        userRequestedUp = false
        reconnectJob?.cancel()
        stopStatisticsLoop()
        runCatching {
            val tunnel = activeTunnel ?: ManagedTunnel(tunnelName)
            backend.setState(tunnel, Tunnel.State.DOWN, null)
            _telemetry.value = _telemetry.value.copy(
                state = TunnelConnectionState.DISCONNECTED,
                durationSeconds = 0L,
                rxBytesPerSecond = 0L,
                txBytesPerSecond = 0L,
                lastError = null
            )
        }.onFailure { err ->
            _telemetry.value = _telemetry.value.copy(
                state = TunnelConnectionState.ERROR,
                lastError = err.message ?: "Failed to stop WireGuard tunnel."
            )
        }
    }

    override suspend fun isAlwaysOnKillSwitchEnabled(): Boolean {
        return runCatching {
            val alwaysOnPkg = Settings.Secure.getString(
                context.contentResolver,
                "always_on_vpn_app"
            )
            val lockdown = Settings.Secure.getInt(
                context.contentResolver,
                "always_on_vpn_lockdown",
                0
            )
            alwaysOnPkg == context.packageName && lockdown == 1
        }.getOrDefault(false)
    }

    fun revokeAndWipeDevice() {
        scope.launch {
            disconnect(activeTunnelName)
            keystoreManager.wipeAllKeys()
        }
    }

    private fun startStatisticsLoop() {
        stopStatisticsLoop()
        statsJob = scope.launch {
            while (isActive && _telemetry.value.state == TunnelConnectionState.CONNECTED) {
                val tunnel = activeTunnel ?: break
                runCatching {
                    val stats = backend.getStatistics(tunnel)
                    val totalRx = stats.totalRx()
                    val totalTx = stats.totalTx()
                    val rxRate = if (lastRxBytes > 0) (totalRx - lastRxBytes).coerceAtLeast(0L) else 0L
                    val txRate = if (lastTxBytes > 0) (totalTx - lastTxBytes).coerceAtLeast(0L) else 0L
                    lastRxBytes = totalRx
                    lastTxBytes = totalTx

                    val duration = if (connectedAtMillis > 0L) {
                        (System.currentTimeMillis() - connectedAtMillis) / 1000L
                    } else {
                        0L
                    }

                    _telemetry.value = _telemetry.value.copy(
                        durationSeconds = duration,
                        rxBytesPerSecond = rxRate,
                        txBytesPerSecond = txRate
                    )
                }
                delay(1000L)
            }
        }
    }

    private fun scheduleReconnect() {
        reconnectJob?.cancel()
        reconnectJob = scope.launch {
            val tunnel = activeTunnel ?: return@launch
            val config = activeConfig ?: return@launch
            if (_telemetry.value.state == TunnelConnectionState.CONNECTED) return@launch

            _telemetry.value = _telemetry.value.copy(state = TunnelConnectionState.RECONNECTING)
            delay(2000L)
            runCatching { backend.setState(tunnel, Tunnel.State.UP, config) }
                .onFailure { err ->
                    _telemetry.value = _telemetry.value.copy(
                        state = TunnelConnectionState.ERROR,
                        lastError = err.message ?: "Automatic reconnection failed."
                    )
                }
        }
    }

    private fun stopStatisticsLoop() {
        statsJob?.cancel()
        statsJob = null
    }

    fun release() {
        stopStatisticsLoop()
        reconnectJob?.cancel()
        runCatching { connectivityManager.unregisterNetworkCallback(networkCallback) }
    }
}
