# Telecom Zero-Rated Connectivity Integration (Inactive Blueprint)

**Status:** Disabled (`TELECOM_BOOTSTRAP_ENABLED=false`) until an authorized operator agreement is executed.

## Supported Target Operators (Future Partnerships)
- **Jazz** (Pakistan)
- **Zong** (Pakistan)
- **Ufone** (Pakistan)
- **Telenor** (Pakistan)

## Compliance & Engineering Requirements
1. **No Unauthorized Bypass:** Ordinary WireGuard VPN traffic cannot establish a tunnel without an underlying IP network or carrier-approved route. This application never implements carrier billing bypasses or unauthorized free-access endpoints.
2. **Authorized Bootstrap Endpoint:** Zero-balance users can reach the WiFi Everywhere control plane only when the mobile operator explicitly zero-rates (sponsored data / DPI allowlist) a dedicated TLS 1.3 bootstrap endpoint.
3. **Accounting & Abuse Controls:** Mutual traffic caps, certificate pinning, authenticated session tokens, and per-MSISDN/device rate limits are required prior to activating any operator integration.
4. **Activation Gate:** Each operator record remains strictly `disabled_awaiting_agreement` until signed bilateral commercial and technical agreements are provisioned.
