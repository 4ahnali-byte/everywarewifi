package com.wifieverywhere.vpn

import android.app.Activity
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.lifecycleScope
import com.wifieverywhere.vpn.security.KeystoreManager
import com.wifieverywhere.vpn.tunnel.GoBackendVpnController
import com.wifieverywhere.vpn.tunnel.TunnelConnectionState
import com.wifieverywhere.vpn.ui.WiFiEverywhereScreen
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private lateinit var keystoreManager: KeystoreManager
    private lateinit var vpnController: GoBackendVpnController
    private var pendingWgQuickConfig: String? = null
    private var pendingTunnelName: String = "wifi-everywhere"
    private var publicKeyState by mutableStateOf<String?>(null)

    private val vpnPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            val cfg = pendingWgQuickConfig
            if (cfg != null) {
                lifecycleScope.launch {
                    vpnController.connectWithConfig(pendingTunnelName, cfg)
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        keystoreManager = KeystoreManager(this)
        vpnController = GoBackendVpnController(this, keystoreManager, lifecycleScope)
        publicKeyState = keystoreManager.getStoredPublicKey()

        setContent {
            val telemetry by vpnController.telemetry.collectAsState()
            WiFiEverywhereScreen(
                telemetry = telemetry,
                publicKeyPreview = publicKeyState,
                onToggleConnection = {
                    lifecycleScope.launch {
                        if (telemetry.state == TunnelConnectionState.CONNECTED) {
                            vpnController.disconnect(pendingTunnelName)
                        } else {
                            val permIntent = vpnController.prepareVpnPermissionIntent()
                            val cfg = pendingWgQuickConfig
                            if (permIntent != null) {
                                vpnPermissionLauncher.launch(permIntent)
                            } else if (cfg != null) {
                                vpnController.connectWithConfig(pendingTunnelName, cfg)
                            }
                        }
                    }
                },
                onGenerateKey = {
                    lifecycleScope.launch {
                        vpnController.generateLocalKeyPair().onSuccess { pubKey ->
                            publicKeyState = pubKey
                        }
                    }
                },
                onRevokeDevice = {
                    vpnController.revokeAndWipeDevice()
                    publicKeyState = null
                    pendingWgQuickConfig = null
                }
            )
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        vpnController.release()
    }
}
