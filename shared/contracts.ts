/**
 * WiFi Everywhere — Shared API & Data Contracts
 * Used by the React Web Console, Express API Server, Cloudflare Workers API,
 * and mirrored in native Android (Kotlin), iOS (Swift), and Windows (C#) clients.
 */

export const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
export const WG_PUBLIC_KEY_REGEX = /^[A-Za-z0-9+/]{43}=$/;
export const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

export type DevicePlatform = 'android' | 'ios' | 'windows';
export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';
export type ReportedSource =
  | 'web_console'
  | 'android_native'
  | 'ios_native'
  | 'windows_native';
export type CgnatStatus =
  | 'public_ip'
  | 'cgnat_detected'
  | 'private_ip'
  | 'unknown';
export type NatTraversalMode = 'direct' | 'relay_required' | 'unverified';
export type GatewayType = 'openwrt_router' | 'dedicated_linux_gateway';
export type CpuArch = 'arm64' | 'armv7' | 'x86_64' | 'mipsel' | 'mips' | 'unknown';
export type SetupStatus =
  | 'draft'
  | 'compatibility_checked'
  | 'configured'
  | 'pairing_ready'
  | 'verified';
export type DeviceStatus = 'pending' | 'active' | 'revoked';
export type PairingTokenStatus = 'active' | 'consumed' | 'expired' | 'revoked';
export type DnsPreset = 'home_router' | 'cloudflare' | 'quad9' | 'custom';
export type TunnelMode = 'full_tunnel' | 'split_tunnel';
export type AuditTargetType =
  | 'account'
  | 'router'
  | 'device'
  | 'pairing_token'
  | 'settings'
  | 'telecom';

export interface UserProfileRecord {
  userId: string;
  displayName: string;
  email: string;
  plan: 'personal_free' | 'home_plus';
  autoConnect: boolean;
  killSwitch: boolean;
  dnsPreset: DnsPreset;
  customDns: string;
  tunnelMode: TunnelMode;
  reconnectIntervalSec: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface HomeRouterRecord {
  id: string;
  userId: string;
  name: string;
  vendor: string;
  model: string;
  firmware: string;
  firmwareCompatible: boolean;
  cpuArch: CpuArch;
  ramMb: number;
  supportsWireGuard: boolean;
  supportsFirewall: boolean;
  supportsPortForward: boolean;
  cgnatStatus: CgnatStatus;
  natTraversalMode: NatTraversalMode;
  gatewayType: GatewayType;
  wireGuardPublicKey: string;
  listenPort: number;
  endpointHost: string;
  setupStatus: SetupStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ClientDeviceRecord {
  id: string;
  userId: string;
  routerId: string;
  name: string;
  platform: DevicePlatform;
  publicKey: string;
  assignedTunnelIp: string;
  status: DeviceStatus;
  lastActiveAt: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PairingTokenRecord {
  id: string;
  userId: string;
  routerId: string;
  deviceName: string;
  platform: DevicePlatform;
  tokenHash: string;
  status: PairingTokenStatus;
  expiresAt: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface TunnelStatusRecord {
  id: string;
  userId: string;
  routerId: string;
  state: ConnectionState;
  reportedSource: ReportedSource;
  lastError: string;
  connectionLocation: string;
  updatedAt: unknown;
}

export interface AuditLogRecord {
  id: string;
  userId: string;
  action: string;
  targetType: AuditTargetType;
  targetId: string;
  summary: string;
  createdAt: unknown;
}

export interface RouterCompatibilityInput {
  vendor: string;
  model: string;
  firmware: string;
  cpuArch: CpuArch;
  ramMb: number;
  supportsWireGuard: boolean;
  supportsFirewall: boolean;
  supportsPortForward: boolean;
  gatewayType: GatewayType;
  detectedWanIp?: string;
}

export interface RouterCompatibilityCheckItem {
  key: string;
  label: string;
  passed: boolean;
  severity: 'pass' | 'warning' | 'blocker';
  detail: string;
}

export interface RouterCompatibilityResult {
  compatible: boolean;
  recommendedPath: 'openwrt_wireguard' | 'dedicated_linux_gateway' | 'relay_with_gateway';
  cgnatStatus: CgnatStatus;
  natTraversalMode: NatTraversalMode;
  summary: string;
  checks: RouterCompatibilityCheckItem[];
  warnings: string[];
}

export interface PairingQrPayload {
  version: 1;
  app: 'wifi_everywhere';
  tokenId: string;
  token: string;
  routerId: string;
  routerName: string;
  endpoint: string;
  routerPublicKey: string;
  assignedTunnelIp: string;
  dns: string;
  allowedIps: string;
  platform: DevicePlatform;
  expiresAtIso: string;
  natTraversalMode: NatTraversalMode;
}

export interface TelecomOperatorStatus {
  id: 'jazz' | 'zong' | 'ufone' | 'telenor';
  name: string;
  country: string;
  integrationState: 'disabled_awaiting_agreement';
  zeroRatedBootstrapApproved: boolean;
  bootstrapEndpointSpec: string;
  requirementsSummary: string;
}

export interface NativeVpnTelemetry {
  state: ConnectionState;
  reportedSource: ReportedSource;
  durationSec: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  connectionLocation: string;
  lastError: string;
}

export const FIELD_LIMITS = {
  idMax: 128,
  displayNameMax: 100,
  emailMax: 254,
  routerNameMax: 80,
  vendorMax: 60,
  modelMax: 80,
  firmwareMax: 80,
  deviceNameMax: 80,
  endpointHostMax: 120,
  lastErrorMax: 240,
  locationMax: 120,
  summaryMax: 240,
  customDnsMax: 64,
  minReconnectSec: 5,
  maxReconnectSec: 300,
} as const;

export const TELECOM_OPERATORS: TelecomOperatorStatus[] = [
  {
    id: 'jazz',
    name: 'Jazz',
    country: 'Pakistan',
    integrationState: 'disabled_awaiting_agreement',
    zeroRatedBootstrapApproved: false,
    bootstrapEndpointSpec: 'HTTPS TLS 1.3 allowlisted bootstrap endpoint (carrier-signed)',
    requirementsSummary:
      'Requires formal sponsored-data agreement, APN/DPI allowlisting of the VPN bootstrap control plane, and mutually agreed bandwidth accounting.',
  },
  {
    id: 'zong',
    name: 'Zong',
    country: 'Pakistan',
    integrationState: 'disabled_awaiting_agreement',
    zeroRatedBootstrapApproved: false,
    bootstrapEndpointSpec: 'HTTPS TLS 1.3 allowlisted bootstrap endpoint (carrier-signed)',
    requirementsSummary:
      'Requires authorized zero-rating provisioning with Zong enterprise partnerships before any zero-balance connectivity can be offered.',
  },
  {
    id: 'ufone',
    name: 'Ufone',
    country: 'Pakistan',
    integrationState: 'disabled_awaiting_agreement',
    zeroRatedBootstrapApproved: false,
    bootstrapEndpointSpec: 'HTTPS TLS 1.3 allowlisted bootstrap endpoint (carrier-signed)',
    requirementsSummary:
      'Requires operator-approved sponsored data gateway integration and verified billing demarcation.',
  },
  {
    id: 'telenor',
    name: 'Telenor',
    country: 'Pakistan',
    integrationState: 'disabled_awaiting_agreement',
    zeroRatedBootstrapApproved: false,
    bootstrapEndpointSpec: 'HTTPS TLS 1.3 allowlisted bootstrap endpoint (carrier-signed)',
    requirementsSummary:
      'Requires carrier-authorized zero-rated route table rules and mutual abuse-prevention controls.',
  },
];
