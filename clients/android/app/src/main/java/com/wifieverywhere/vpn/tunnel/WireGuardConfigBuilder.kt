package com.wifieverywhere.vpn.tunnel

import com.wireguard.config.Config
import java.io.BufferedReader
import java.io.StringReader

enum class TunnelMode {
    FULL_TUNNEL,
    SPLIT_TUNNEL
}

data class GatewayTunnelParams(
    val routerName: String,
    val assignedAddressCidr: String,
    val dnsServers: List<String>,
    val routerPublicKey: String,
    val endpointHostPort: String,
    val tunnelMode: TunnelMode = TunnelMode.FULL_TUNNEL,
    val splitSubnets: List<String> = listOf("10.66.66.0/24", "192.168.1.0/24"),
    val includeIpv6: Boolean = true,
    val mtu: Int = 1420,
    val persistentKeepaliveSeconds: Int = 25
)

object WireGuardConfigBuilder {

    private val WG_KEY_REGEX = Regex("^[A-Za-z0-9+/]{43}=$")

    fun buildWgQuickText(
        privateKeyBase64: String,
        params: GatewayTunnelParams
    ): String {
        require(WG_KEY_REGEX.matches(privateKeyBase64.trim())) {
            "Invalid local WireGuard private key format."
        }
        require(WG_KEY_REGEX.matches(params.routerPublicKey.trim())) {
            "Invalid home gateway WireGuard public key format."
        }
        require(params.endpointHostPort.contains(":")) {
            "Endpoint must be formatted as host:port or [ipv6]:port."
        }
        require(params.mtu in 1280..1500) {
            "MTU must be between 1280 and 1500."
        }

        val allowedIps = when (params.tunnelMode) {
            TunnelMode.FULL_TUNNEL ->
                if (params.includeIpv6) "0.0.0.0/0, ::/0" else "0.0.0.0/0"
            TunnelMode.SPLIT_TUNNEL ->
                params.splitSubnets.joinToString(", ")
        }

        val dnsLine = params.dnsServers.filter { it.isNotBlank() }.joinToString(", ")

        return buildString {
            appendLine("[Interface]")
            appendLine("PrivateKey = ${privateKeyBase64.trim()}")
            appendLine("Address = ${params.assignedAddressCidr.trim()}")
            if (dnsLine.isNotEmpty()) {
                appendLine("DNS = $dnsLine")
            }
            appendLine("MTU = ${params.mtu}")
            appendLine()
            appendLine("[Peer]")
            appendLine("PublicKey = ${params.routerPublicKey.trim()}")
            appendLine("AllowedIPs = $allowedIps")
            appendLine("Endpoint = ${params.endpointHostPort.trim()}")
            appendLine("PersistentKeepalive = ${params.persistentKeepaliveSeconds}")
        }
    }

    /**
     * Parses and validates configuration using the official WireGuard Android Config parser.
     */
    fun parseOfficialConfig(wgQuickConfig: String): Config {
        return Config.parse(BufferedReader(StringReader(wgQuickConfig)))
    }
}
