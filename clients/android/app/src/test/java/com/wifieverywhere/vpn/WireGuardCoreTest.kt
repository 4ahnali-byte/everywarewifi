package com.wifieverywhere.vpn

import com.wifieverywhere.vpn.tunnel.GatewayTunnelParams
import com.wifieverywhere.vpn.tunnel.TunnelMode
import com.wifieverywhere.vpn.tunnel.WireGuardConfigBuilder
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WireGuardCoreTest {

    private val sampleValidKey = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="

    @Test
    fun buildFullTunnelConfig_includesIpv4AndIpv6() {
        val cfg = WireGuardConfigBuilder.buildWgQuickText(
            privateKeyBase64 = sampleValidKey,
            params = GatewayTunnelParams(
                routerName = "Home Fiber",
                assignedAddressCidr = "10.66.66.2/32",
                dnsServers = listOf("10.66.66.1"),
                routerPublicKey = sampleValidKey,
                endpointHostPort = "home.example.com:51820",
                tunnelMode = TunnelMode.FULL_TUNNEL,
                includeIpv6 = true
            )
        )
        assertTrue(cfg.contains("AllowedIPs = 0.0.0.0/0, ::/0"))
        assertTrue(cfg.contains("DNS = 10.66.66.1"))
    }

    @Test
    fun buildSplitTunnelConfig_excludesDefaultRoute() {
        val cfg = WireGuardConfigBuilder.buildWgQuickText(
            privateKeyBase64 = sampleValidKey,
            params = GatewayTunnelParams(
                routerName = "Home Fiber",
                assignedAddressCidr = "10.66.66.2/32",
                dnsServers = listOf("1.1.1.1"),
                routerPublicKey = sampleValidKey,
                endpointHostPort = "home.example.com:51820",
                tunnelMode = TunnelMode.SPLIT_TUNNEL,
                splitSubnets = listOf("10.66.66.0/24", "192.168.1.0/24")
            )
        )
        assertFalse(cfg.contains("0.0.0.0/0"))
        assertTrue(cfg.contains("192.168.1.0/24"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun buildConfig_rejectsInvalidPublicKey() {
        WireGuardConfigBuilder.buildWgQuickText(
            privateKeyBase64 = sampleValidKey,
            params = GatewayTunnelParams(
                routerName = "Home",
                assignedAddressCidr = "10.66.66.2/32",
                dnsServers = listOf("10.66.66.1"),
                routerPublicKey = "invalid-key",
                endpointHostPort = "home.example.com:51820"
            )
        )
    }
}
