package com.wifieverywhere.vpn.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.wireguard.crypto.KeyPair
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed Android Keystore storage for WireGuard Curve25519 private keys.
 *
 * Security invariants:
 * - Private keys are generated locally via com.wireguard.crypto.KeyPair.
 * - Private keys are encrypted with AES-256-GCM under an AndroidKeyStore master key.
 * - Private keys are NEVER uploaded, included in pairing requests, or written to logs.
 */
class KeystoreManager(private val context: Context) {

    private companion object {
        const val KEYSTORE_PROVIDER = "AndroidKeyStore"
        const val MASTER_KEY_ALIAS = "wifi_everywhere_wg_master_v1"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val GCM_TAG_BITS = 128
        const val IV_SIZE_BYTES = 12
        const val KEY_FILE_NAME = "wg_private_key.enc"
        const val PUB_KEY_FILE_NAME = "wg_public_key.b64"
    }

    private fun getOrCreateMasterKey(): SecretKey {
        val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        val existing = keyStore.getKey(MASTER_KEY_ALIAS, null) as? SecretKey
        if (existing != null) return existing

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            MASTER_KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    /**
     * Generates a fresh Curve25519 keypair, seals the private key with AndroidKeyStore AES-GCM,
     * and returns ONLY the Base64-encoded public key.
     */
    fun generateAndStoreKeyPair(): String {
        val pair = KeyPair()
        val privateBytes = pair.privateKey.bytes
        val publicKeyBase64 = pair.publicKey.toBase64()

        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateMasterKey())
            val iv = cipher.iv
            val ciphertext = cipher.doFinal(privateBytes)

            val output = ByteArray(iv.size + ciphertext.size)
            System.arraycopy(iv, 0, output, 0, iv.size)
            System.arraycopy(ciphertext, 0, output, iv.size, ciphertext.size)

            File(context.noBackupFilesDir, KEY_FILE_NAME).writeBytes(output)
            File(context.noBackupFilesDir, PUB_KEY_FILE_NAME).writeText(publicKeyBase64)
            return publicKeyBase64
        } finally {
            privateBytes.fill(0)
        }
    }

    fun getStoredPublicKey(): String? {
        val file = File(context.noBackupFilesDir, PUB_KEY_FILE_NAME)
        if (!file.exists()) return null
        return file.readText().trim().takeIf { it.length == 44 }
    }

    /**
     * Decrypts the stored WireGuard private key in memory solely to construct a WireGuard Config.
     * Caller MUST never log or persist the returned value.
     */
    fun readPrivateKeyBase64ForTunnel(): String {
        val file = File(context.noBackupFilesDir, KEY_FILE_NAME)
        require(file.exists()) { "No local WireGuard keypair found. Generate or pair a device first." }
        val payload = file.readBytes()
        require(payload.size > IV_SIZE_BYTES + 16) { "Stored encrypted key material is corrupted." }

        val iv = payload.copyOfRange(0, IV_SIZE_BYTES)
        val ciphertext = payload.copyOfRange(IV_SIZE_BYTES, payload.size)

        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateMasterKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
        val plaintext = cipher.doFinal(ciphertext)
        return try {
            Base64.encodeToString(plaintext, Base64.NO_WRAP)
        } finally {
            plaintext.fill(0)
        }
    }

    /**
     * Wipes local key material upon device revocation or account sign-out.
     */
    fun wipeAllKeys() {
        val privFile = File(context.noBackupFilesDir, KEY_FILE_NAME)
        if (privFile.exists()) {
            privFile.writeBytes(ByteArray(privFile.length().toInt().coerceAtLeast(32)))
            privFile.delete()
        }
        File(context.noBackupFilesDir, PUB_KEY_FILE_NAME).delete()
    }
}
