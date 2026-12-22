# WiFi Everywhere — Security Specification & Payload TDD

## 1. Data Invariants
1. **Strict Personal Isolation**: Every router, client device, pairing token, tunnel status, and audit log belongs exclusively to `/users/{userId}/...`. One user can never read, list, create, modify, or delete another user's home network resources.
2. **Zero Private Key Persistence**: No document schema permits `privateKey`, `wireGuardPrivateKey`, or `presharedSecret` fields. Strict `hasOnly(...)` allowlists reject shadow fields.
3. **Referential Integrity**: A `ClientDevice`, `PairingToken`, or `TunnelStatus` cannot be created unless its referenced `routerId` exists under the same user's `/routers` subcollection.
4. **Terminal State Locking**: Once a `ClientDevice` is marked `revoked`, or a `PairingToken` is marked `consumed`, `expired`, or `revoked`, it cannot be reverted to `active`.
5. **Immutable Audit Trail**: `AuditLog` entries are append-only (`allow update, delete: if false`).
6. **Honest Web Tunnel Reporting**: A `web_console` source cannot write `state: 'connected'` into `tunnelStatuses`; only native client bridges (`android_native`, `ios_native`, `windows_native`) are structurally permitted to report connected OS tunnel state.
7. **Server Timestamp Integrity**: `createdAt` and `updatedAt` must match `request.time`.
8. **Verified Identity**: Write operations require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-User Read/Write**: User A requests `get /users/userB/routers/r1` -> `PERMISSION_DENIED`.
2. **Private Key Shadow Field**: Create device with extra key `privateKey: "AAAA..."` -> `PERMISSION_DENIED` (`hasOnly` rejection).
3. **Identity Spoofing**: Create router under `/users/userA/routers/r1` with `userId: "userB"` -> `PERMISSION_DENIED`.
4. **Orphan Device Record**: Create device referencing non-existent `routerId: "missing-router"` -> `PERMISSION_DENIED` (`exists()` check).
5. **Revoked Device Reactivation**: Update device from `status: "revoked"` to `status: "active"` -> `PERMISSION_DENIED`.
6. **Public Key Poisoning**: Create device with malformed `publicKey: "not-a-valid-key"` -> `PERMISSION_DENIED` (regex & 44-char length check).
7. **ID Poisoning**: Create router with 1500-char document ID or invalid characters -> `PERMISSION_DENIED` (`isValidId`).
8. **Fake Web Connected Claim**: Write `tunnelStatuses` with `reportedSource: "web_console"` and `state: "connected"` -> `PERMISSION_DENIED`.
9. **Audit Log Tampering**: Update or delete `/users/userA/auditLogs/log1` -> `PERMISSION_DENIED`.
10. **Pairing Token Reuse**: Update `pairingTokens` from `status: "consumed"` to `status: "active"` -> `PERMISSION_DENIED`.
11. **Unverified Email Write**: Write profile/router with `email_verified: false` -> `PERMISSION_DENIED`.
12. **Client Timestamp Forgery**: Create router with client-supplied `createdAt: "2020-01-01T00:00:00Z"` -> `PERMISSION_DENIED`.
