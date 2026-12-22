# WiFi Everywhere — Architecture & Deliverable Status

## Implemented in This Deliverable
1. **Blue + White Design System** (`src/index.css`): Manrope display face, Plus Jakarta Sans body face, JetBrains Mono tabular numerals, Navy typography (`#0B1F3A`), Electric Blue primary actions (`#1D63ED`), clean hairline cards, responsive sidebar + mobile bottom-safe navigation.
2. **Authentication & Security** (`src/lib/firebase.ts`, `src/components/AuthView.tsx`): Real Firebase Authentication with Google Sign-In (`signInWithPopup`), Email/Password registration, Login, Password Recovery, email verification reminders, and hardened Firestore rules (`firestore.rules`).
3. **Responsive Control Dashboard** (`src/components/DashboardView.tsx`): Honest OS-tunnel-backed connection state machine (`Disconnected`, `Connecting`, `Connected`, `Reconnecting`, `Error`), never reporting `Connected` or fake live speeds in a browser. Attempts native bridge dispatch and surfaces clear native-client instructions.
4. **Home Router Setup Wizard** (`src/components/RouterSetupView.tsx`): 7-step guided workflow covering router compatibility checker, supported hardware guidelines (OpenWrt & dedicated Linux gateway, explicit Tenda stock firmware warning), non-destructive setup commands, CGNAT RFC 6598 detection, real single-use pairing QR code generation (`qrcode`), connectivity test contract, and Firestore persistence.
5. **My Devices Management** (`src/components/DevicesView.tsx`): Android, iOS, and Windows device registry backed by Firestore. Supports real on-device Curve25519 (X25519) keypair generation via Web Crypto (with private key download/display strictly local — never transmitted to backend or Firestore), device renaming, terminal revocation, deletion, and `.conf` template export.
6. **VPN Settings & Account** (`src/components/SettingsView.tsx`, `src/components/AccountView.tsx`): Persisted auto-connect, kill switch, DNS presets, full vs split tunnel, reconnection interval, append-only audit log viewer, and inactive Telecom Zero-Rated Partnership documentation module.
7. **Backend API & Cloud Structure**:
   - Express + TypeScript server (`server.ts`) with `/api/health`, `/api/auth/session-contract`, `/api/users/me`, `/api/routers/compatibility`, `/api/routers/cgnat-check`, `/api/devices/validate`, `/api/pairing/create`, `/api/configurations/template`, `/api/connection-status`, `/api/telecom/providers`.
   - Middleware blocking any private key fields from entering backend routes.
   - Cloudflare Workers API scaffold (`workers/src/index.ts`, `workers/wrangler.toml`).
   - Shared TypeScript contracts (`shared/contracts.ts`) and WireGuard/CGNAT utilities (`shared/wireguard.ts`).
8. **Native Client Interfaces**: Kotlin (`clients/android/WireGuardVpnBridge.kt`), Swift (`clients/ios/WireGuardTunnelManager.swift`), C# (`clients/windows/WireGuardTunnelService.cs`), and OpenWrt/Linux preflight script (`gateway/openwrt/setup-wireguard-gateway.sh`).

## Not Yet Implemented (Requires Native Toolchains, Hardware, or Operator Agreements)
- Compiled Android APK (Kotlin + Jetpack Compose + WireGuard `GoBackend` runtime).
- Compiled iOS IPA (Swift + SwiftUI + Network Extension / WireGuardKit entitlement).
- Compiled Windows EXE/MSIX (C# + .NET + WireGuardNT service installer).
- Production WireGuard relay / DERP-style NAT traversal server infrastructure for CGNAT households.
- Live Cloudflare Worker deployment and Firebase JWKS edge token verification.
- Authorized telecom zero-rated integrations with Jazz, Zong, Ufone, or Telenor.
