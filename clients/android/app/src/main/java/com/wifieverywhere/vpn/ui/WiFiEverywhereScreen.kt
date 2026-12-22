package com.wifieverywhere.vpn.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.wifieverywhere.vpn.tunnel.TunnelConnectionState
import com.wifieverywhere.vpn.tunnel.TunnelTelemetry

private val Navy900 = Color(0xFF0B1F3A)
private val Navy500 = Color(0xFF5A7496)
private val Electric600 = Color(0xFF1D63ED)
private val Green700 = Color(0xFF15803D)
private val Amber700 = Color(0xFFB45309)
private val Red700 = Color(0xFFB91C1C)
private val CanvasBg = Color(0xFFF6F9FC)
private val Hairline = Color(0xFFE2EAF4)

@Composable
fun WiFiEverywhereScreen(
    telemetry: TunnelTelemetry,
    publicKeyPreview: String?,
    onToggleConnection: () -> Unit,
    onGenerateKey: () -> Unit,
    onRevokeDevice: () -> Unit
) {
    val stateLabel = when (telemetry.state) {
        TunnelConnectionState.DISCONNECTED -> "Disconnected"
        TunnelConnectionState.CONNECTING -> "Connecting"
        TunnelConnectionState.CONNECTED -> "Connected"
        TunnelConnectionState.RECONNECTING -> "Reconnecting"
        TunnelConnectionState.ERROR -> "Error"
    }

    val stateColor = when (telemetry.state) {
        TunnelConnectionState.CONNECTED -> Green700
        TunnelConnectionState.CONNECTING -> Electric600
        TunnelConnectionState.RECONNECTING -> Amber700
        TunnelConnectionState.ERROR -> Red700
        TunnelConnectionState.DISCONNECTED -> Navy500
    }

    val buttonColor = if (telemetry.state == TunnelConnectionState.CONNECTED) Green700 else Electric600

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CanvasBg)
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp)
    ) {
        Column {
            Text(
                text = "WiFi Everywhere",
                style = MaterialTheme.typography.headlineSmall,
                color = Navy900,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = "Your Home Internet, Everywhere.",
                fontSize = 13.sp,
                color = Navy500
            )
        }

        Surface(
            shape = RoundedCornerShape(16.dp),
            color = Color.White,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, Hairline, RoundedCornerShape(16.dp))
        ) {
            Column(
                modifier = Modifier.padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Button(
                    onClick = onToggleConnection,
                    shape = CircleShape,
                    colors = ButtonDefaults.buttonColors(containerColor = buttonColor),
                    modifier = Modifier.size(116.dp)
                ) {
                    Text(
                        text = if (telemetry.state == TunnelConnectionState.CONNECTED) "Stop" else "Connect",
                        color = Color.White,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 16.sp
                    )
                }

                Text(
                    text = stateLabel,
                    fontSize = 22.sp,
                    fontWeight = FontWeight.Bold,
                    color = stateColor
                )

                Text(
                    text = telemetry.activeHomeNetworkName ?: "No gateway configured",
                    fontSize = 13.sp,
                    color = Navy500
                )

                telemetry.lastError?.takeIf { it.isNotBlank() }?.let { err ->
                    Text(
                        text = err,
                        fontSize = 12.sp,
                        color = Red700
                    )
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            MetricCard(
                label = "Download",
                value = if (telemetry.state == TunnelConnectionState.CONNECTED) {
                    "${telemetry.rxBytesPerSecond / 1024} KB/s"
                } else "—",
                modifier = Modifier.weight(1f)
            )
            MetricCard(
                label = "Upload",
                value = if (telemetry.state == TunnelConnectionState.CONNECTED) {
                    "${telemetry.txBytesPerSecond / 1024} KB/s"
                } else "—",
                modifier = Modifier.weight(1f)
            )
        }

        Surface(
            shape = RoundedCornerShape(16.dp),
            color = Color.White,
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, Hairline, RoundedCornerShape(16.dp))
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text(
                    text = "Device Public Key (Keystore Protected)",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Navy900
                )
                Text(
                    text = publicKeyPreview ?: "Not generated yet",
                    fontSize = 12.sp,
                    color = Navy500
                )
                Spacer(modifier = Modifier.height(4.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(onClick = onGenerateKey) {
                        Text("Generate Keypair", color = Electric600)
                    }
                    OutlinedButton(onClick = onRevokeDevice) {
                        Text("Wipe & Revoke", color = Red700)
                    }
                }
            }
        }
    }
}

@Composable
private fun MetricCard(label: String, value: String, modifier: Modifier = Modifier) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = Color.White,
        modifier = modifier.border(1.dp, Hairline, RoundedCornerShape(12.dp))
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(text = label, fontSize = 12.sp, color = Navy500)
            Spacer(modifier = Modifier.height(4.dp))
            Text(text = value, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Navy900)
        }
    }
}
