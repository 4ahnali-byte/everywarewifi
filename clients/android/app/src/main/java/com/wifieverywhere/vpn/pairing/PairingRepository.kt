package com.wifieverywhere.vpn.pairing

import com.google.firebase.auth.FirebaseAuth
import com.wifieverywhere.vpn.BuildConfig
import com.wifieverywhere.vpn.security.KeystoreManager
import com.wifieverywhere.vpn.tunnel.GatewayTunnelParams
import com.wifieverywhere.vpn.tunnel.TunnelMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.time.Instant

data class ScannedPairingQr(
    val tokenId: String,
    val rawToken: String,
    val routerId: String,
    val routerName: String,
    val endpoint: String,
    val routerPublicKey: String,
    val assignedTunnelIp: String,
    val dns: String,
    val allowedIps: String,
    val expiresAtIso: String
)

/**
 * Verifies single-use pairing QR payloads against the authenticated backend API.
 * Strictly transmits ONLY the locally generated Curve25519 public key.
 */
class PairingRepository(
    private val keystoreManager: KeystoreManager,
    private val httpClient: OkHttpClient = OkHttpClient(),
    private val firebaseAuth: FirebaseAuth = FirebaseAuth.getInstance()
) {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    fun parsePairingQr(rawJson: String): ScannedPairingQr {
        val obj = JSONObject(rawJson)
        require(obj.optString("app") == "wifi_everywhere") {
            "QR code does not belong to WiFi Everywhere."
        }
        return ScannedPairingQr(
            tokenId = obj.getString("tokenId"),
            rawToken = obj.getString("token"),
            routerId = obj.getString("routerId"),
            routerName = obj.getString("routerName"),
            endpoint = obj.getString("endpoint"),
            routerPublicKey = obj.getString("routerPublicKey"),
            assignedTunnelIp = obj.getString("assignedTunnelIp"),
            dns = obj.getString("dns"),
            allowedIps = obj.getString("allowedIps"),
            expiresAtIso = obj.getString("expiresAtIso")
        )
    }

    suspend fun verifyAndBuildTunnelParams(
        qr: ScannedPairingQr,
        expectedTokenHash: String,
        tokenStatus: String,
        tunnelMode: TunnelMode
    ): Result<GatewayTunnelParams> = withContext(Dispatchers.IO) {
        runCatching {
            val expiresMs = Instant.parse(qr.expiresAtIso).toEpochMilli()
            require(System.currentTimeMillis() < expiresMs) {
                "Pairing QR code has expired. Generate a fresh QR code in Router Setup."
            }

            val user = firebaseAuth.currentUser
                ?: error("Sign in with Firebase Authentication before pairing a gateway.")
            val idToken = user.getIdToken(false).await().token
                ?: error("Could not obtain Firebase ID token.")

            val devicePublicKey =
                keystoreManager.getStoredPublicKey() ?: keystoreManager.generateAndStoreKeyPair()

            // Never include private keys in any network payload.
            val bodyJson = JSONObject()
                .put("ownerUserId", user.uid)
                .put("rawToken", qr.rawToken)
                .put("expectedTokenHash", expectedTokenHash)
                .put("status", tokenStatus)
                .put("expiresAtIso", qr.expiresAtIso)
                .put("devicePublicKey", devicePublicKey)

            val request = Request.Builder()
                .url("${BuildConfig.API_BASE_URL}/api/pairing/verify")
                .addHeader("Authorization", "Bearer $idToken")
                .post(bodyJson.toString().toRequestBody(jsonMedia))
                .build()

            httpClient.newCall(request).execute().use { response ->
                val respText = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    val reason = runCatching {
                        JSONObject(respText).optString("reason")
                            .ifBlank { JSONObject(respText).optString("error") }
                    }.getOrDefault("")
                    error(reason.ifBlank { "Pairing verification rejected (HTTP ${response.code})." })
                }
            }

            GatewayTunnelParams(
                routerName = qr.routerName,
                assignedAddressCidr = if (qr.assignedTunnelIp.contains("/")) {
                    qr.assignedTunnelIp
                } else {
                    "${qr.assignedTunnelIp}/32"
                },
                dnsServers = qr.dns.split(",").map { it.trim() }.filter { it.isNotEmpty() },
                routerPublicKey = qr.routerPublicKey,
                endpointHostPort = qr.endpoint,
                tunnelMode = tunnelMode
            )
        }
    }
}
