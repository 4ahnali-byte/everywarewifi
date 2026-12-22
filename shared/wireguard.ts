/**
 * WiFi Everywhere — WireGuard Utilities, Compatibility Evaluator & CGNAT Detector
 * Private keys are strictly generated and retained on-device.
 */

import {
  CgnatStatus,
  CpuArch,
  DnsPreset,
  NatTraversalMode,
  RouterCompatibilityCheckItem,
  RouterCompatibilityInput,
  RouterCompatibilityResult,
  TunnelMode,
  WG_PUBLIC_KEY_REGEX,
} from './contracts';

export function isValidWireGuardPublicKey(key: string): boolean {
  return WG_PUBLIC_KEY_REGEX.test(key.trim());
}

/**
 * Classify an IPv4 address for public routability vs RFC 6598 CGNAT vs RFC 1918 private LAN.
 */
export function detectCgnatFromIpv4(ipInput: string): CgnatStatus {
  const trimmed = ipInput.trim();
  if (!trimmed) return 'unknown';

  const parts = trimmed.split('.');
  if (parts.length !== 4) return 'unknown';

  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return 'unknown';

  const [a, b] = nums;

  // RFC 6598 Carrier-Grade NAT: 100.64.0.0/10 (100.64.0.0 - 100.127.255.255)
  if (a === 100 && b >= 64 && b <= 127) return 'cgnat_detected';

  // RFC 1918 private addresses (double NAT / behind ISP modem)
  if (a === 10) return 'private_ip';
  if (a === 172 && b >= 16 && b <= 31) return 'private_ip';
  if (a === 192 && b === 168) return 'private_ip';

  // Loopback / link-local
  if (a === 127 || (a === 169 && b === 254)) return 'private_ip';

  return 'public_ip';
}

export function evaluateRouterCompatibility(
  input: RouterCompatibilityInput
): RouterCompatibilityResult {
  const vendorLower = input.vendor.trim().toLowerCase();
  const firmwareLower = input.firmware.trim().toLowerCase();
  const modelLower = input.model.trim().toLowerCase();

  const isTendaStock =
    vendorLower.includes('tenda') && !firmwareLower.includes('openwrt');
  const isOpenWrt =
    firmwareLower.includes('openwrt') ||
    firmwareLower.includes('gl-inet') ||
    input.gatewayType === 'dedicated_linux_gateway';
  const hasEnoughRam = input.ramMb >= 128;
  const supportedCpu: CpuArch[] = ['arm64', 'armv7', 'x86_64', 'mipsel', 'mips'];
  const cpuOk = supportedCpu.includes(input.cpuArch);

  const cgnatStatus = detectCgnatFromIpv4(input.detectedWanIp || '');
  const natTraversalMode: NatTraversalMode =
    cgnatStatus === 'public_ip' && input.supportsPortForward
      ? 'direct'
      : cgnatStatus === 'cgnat_detected' || cgnatStatus === 'private_ip'
        ? 'relay_required'
        : 'unverified';

  const checks: RouterCompatibilityCheckItem[] = [
    {
      key: 'wireguard',
      label: 'WireGuard kernel or package support',
      passed: input.supportsWireGuard && !isTendaStock,
      severity: input.supportsWireGuard && !isTendaStock ? 'pass' : 'blocker',
      detail: isTendaStock
        ? 'Stock Tenda firmware rarely ships WireGuard server support. Do not assume Tenda models support WireGuard without checking exact hardware revisions — use a dedicated Linux gateway instead.'
        : input.supportsWireGuard
          ? 'WireGuard support confirmed by user/hardware spec.'
          : 'WireGuard package or kernel module is missing on this device.',
    },
    {
      key: 'firmware',
      label: 'Firmware compatibility',
      passed: isOpenWrt && !isTendaStock,
      severity: isOpenWrt && !isTendaStock ? 'pass' : 'blocker',
      detail:
        input.gatewayType === 'dedicated_linux_gateway'
          ? 'Dedicated Linux gateway (Debian / Ubuntu / Alpine / Raspberry Pi OS) supports WireGuard cleanly without modifying your ISP router.'
          : isOpenWrt
            ? `OpenWrt-compatible firmware noted (${input.firmware}). Never flash firmware automatically; verify exact model ${modelLower || 'revision'} first.`
            : 'Stock ISP or consumer firmware typically restricts WireGuard server configuration.',
    },
    {
      key: 'cpu_arch',
      label: 'CPU architecture',
      passed: cpuOk,
      severity: cpuOk ? 'pass' : 'warning',
      detail: cpuOk
        ? `Architecture ${input.cpuArch} has standard WireGuard package availability.`
        : 'Unknown CPU architecture. Verify hardware specs before installing WireGuard packages.',
    },
    {
      key: 'ram',
      label: 'Available memory (RAM)',
      passed: hasEnoughRam,
      severity: hasEnoughRam ? 'pass' : 'blocker',
      detail: hasEnoughRam
        ? `${input.ramMb} MB RAM meets the 128 MB minimum (512 MB+ recommended for gigabit throughput).`
        : `${input.ramMb} MB RAM is below the 128 MB minimum required for stable OpenWrt + WireGuard operation.`,
    },
    {
      key: 'firewall',
      label: 'Firewall & packet forwarding',
      passed: input.supportsFirewall,
      severity: input.supportsFirewall ? 'pass' : 'blocker',
      detail: input.supportsFirewall
        ? 'Firewall supports NAT masquerading and least-privilege forwarding rules.'
        : 'Firewall controls required for isolating VPN peers and routing home broadband traffic.',
    },
    {
      key: 'port_forward',
      label: 'UDP port forwarding',
      passed: input.supportsPortForward,
      severity: input.supportsPortForward ? 'pass' : 'warning',
      detail: input.supportsPortForward
        ? 'UDP forwarding available for direct WireGuard peer connections.'
        : 'Without UDP port forwarding, an authorized relay or NAT traversal service is required.',
    },
    {
      key: 'cgnat',
      label: 'Public IP / CGNAT detection',
      passed: cgnatStatus === 'public_ip',
      severity:
        cgnatStatus === 'public_ip'
          ? 'pass'
          : cgnatStatus === 'unknown'
            ? 'warning'
            : 'warning',
      detail:
        cgnatStatus === 'public_ip'
          ? 'Provided WAN IPv4 appears publicly routable (direct WireGuard endpoint possible).'
          : cgnatStatus === 'cgnat_detected'
            ? 'RFC 6598 CGNAT range (100.64.0.0/10) detected. Direct inbound connections fail under CGNAT — a relay or supported NAT traversal solution is required.'
            : cgnatStatus === 'private_ip'
              ? 'Private RFC 1918 IP detected (double NAT behind ISP modem). Enable bridge mode/port forward or use a relay.'
              : 'No WAN IPv4 provided yet. Check your router WAN status page to verify public IP vs CGNAT.',
    },
  ];

  const warnings: string[] = [];
  if (isTendaStock) {
    warnings.push(
      'Automatic firmware flashing is disabled. Keep your existing Tenda router untouched and place a dedicated Linux gateway on its LAN.'
    );
  }
  if (cgnatStatus === 'cgnat_detected') {
    warnings.push(
      'CGNAT detected on your broadband connection. Direct peer-to-peer UDP handshakes require either ISP public IP assignment or a relay fallback.'
    );
  }
  if (cgnatStatus === 'private_ip') {
    warnings.push(
      'Double NAT detected. Forward the WireGuard UDP port from your upstream ISP modem to this router or use relay fallback.'
    );
  }

  const hasBlocker = checks.some((c) => c.severity === 'blocker');
  const compatible = !hasBlocker;

  let recommendedPath: RouterCompatibilityResult['recommendedPath'];
  if (!compatible) {
    recommendedPath =
      natTraversalMode === 'relay_required'
        ? 'relay_with_gateway'
        : 'dedicated_linux_gateway';
  } else if (natTraversalMode === 'relay_required') {
    recommendedPath = 'relay_with_gateway';
  } else if (input.gatewayType === 'dedicated_linux_gateway') {
    recommendedPath = 'dedicated_linux_gateway';
  } else {
    recommendedPath = 'openwrt_wireguard';
  }

  const summary = compatible
    ? natTraversalMode === 'relay_required'
      ? 'Compatible hardware, but CGNAT/double NAT requires relay fallback or ISP public IP.'
      : 'Hardware appears compatible for direct WireGuard home gateway setup after explicit user approval.'
    : 'Existing router is not compatible with direct WireGuard hosting. Use a dedicated Linux gateway alongside your current router.';

  return {
    compatible,
    recommendedPath,
    cgnatStatus,
    natTraversalMode,
    summary,
    checks,
    warnings,
  };
}

export function resolveDnsAddress(preset: DnsPreset, customDns: string): string {
  switch (preset) {
    case 'cloudflare':
      return '1.1.1.1, 1.0.0.1';
    case 'quad9':
      return '9.9.9.9, 149.112.112.112';
    case 'custom':
      return customDns.trim() || '10.66.66.1';
    case 'home_router':
    default:
      return '10.66.66.1';
  }
}

export function buildWireGuardClientConfigTemplate(params: {
  assignedTunnelIp: string;
  dns: string;
  routerPublicKey: string;
  endpointHost: string;
  listenPort: number;
  tunnelMode: TunnelMode;
}): string {
  const allowedIps =
    params.tunnelMode === 'full_tunnel'
      ? '0.0.0.0/0, ::/0'
      : '10.66.66.0/24, 192.168.1.0/24';

  const endpoint = params.endpointHost.trim()
    ? `${params.endpointHost.trim()}:${params.listenPort}`
    : `<YOUR_HOME_DDNS_OR_PUBLIC_IP>:${params.listenPort}`;

  const peerKey = isValidWireGuardPublicKey(params.routerPublicKey)
    ? params.routerPublicKey.trim()
    : '<HOME_GATEWAY_PUBLIC_KEY>';

  return [
    '[Interface]',
    '# Generated by WiFi Everywhere — replace placeholder locally on your device.',
    '# Private keys are NEVER uploaded to or stored by the backend.',
    'PrivateKey = <GENERATE_AND_KEEP_ON_DEVICE>',
    `Address = ${params.assignedTunnelIp}/32`,
    `DNS = ${params.dns}`,
    'MTU = 1420',
    '',
    '[Peer]',
    `PublicKey = ${peerKey}`,
    `AllowedIPs = ${allowedIps}`,
    `Endpoint = ${endpoint}`,
    'PersistentKeepalive = 25',
  ].join('\n');
}

export function allocateNextTunnelIp(existingIps: string[]): string {
  const used = new Set(
    existingIps
      .map((ip) => ip.trim().split('/')[0])
      .filter(Boolean)
  );
  for (let host = 2; host <= 254; host += 1) {
    const candidate = `10.66.66.${host}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return '10.66.66.254';
}

// ---------- WireGuard Config Parser & Validator ----------
export interface ParsedWireGuardConfig {
  valid: boolean;
  errors: string[];
  interfaceSection: {
    hasPrivateKeyPlaceholderOrKey: boolean;
    addresses: string[];
    dns: string[];
    mtu: number | null;
  };
  peerSection: {
    publicKey: string;
    allowedIps: string[];
    endpointHost: string;
    endpointPort: number | null;
    persistentKeepalive: number | null;
  };
}

export function validateEndpointHostPort(endpoint: string): {
  valid: boolean;
  host: string;
  port: number | null;
  isIpv6: boolean;
} {
  const trimmed = endpoint.trim();
  if (!trimmed) return { valid: false, host: '', port: null, isIpv6: false };

  let host = '';
  let portStr = '';
  let isIpv6 = false;

  if (trimmed.startsWith('[')) {
    const match = trimmed.match(/^\[([a-fA-F0-9:]+)\]:(\d{1,5})$/);
    if (!match) return { valid: false, host: '', port: null, isIpv6: true };
    host = match[1];
    portStr = match[2];
    isIpv6 = true;
  } else {
    const lastColon = trimmed.lastIndexOf(':');
    if (lastColon <= 0) return { valid: false, host: '', port: null, isIpv6: false };
    host = trimmed.slice(0, lastColon);
    portStr = trimmed.slice(lastColon + 1);
  }

  if (!/^\d{1,5}$/.test(portStr)) return { valid: false, host: '', port: null, isIpv6 };
  const port = Number(portStr);
  if (port < 1 || port > 65535) return { valid: false, host: '', port: null, isIpv6 };
  if (host.includes(' ') || host.includes('/') || host.length > 120) {
    return { valid: false, host: '', port: null, isIpv6 };
  }

  return { valid: true, host, port, isIpv6 };
}

function isValidCidr(cidr: string): boolean {
  const trimmed = cidr.trim();
  if (!trimmed.includes('/')) return false;
  const [ip, prefixStr] = trimmed.split('/');
  if (!/^\d{1,3}$/.test(prefixStr)) return false;
  const prefix = Number(prefixStr);

  if (ip.includes(':')) {
    return prefix >= 0 && prefix <= 128 && /^[a-fA-F0-9:]+$/.test(ip);
  }

  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  if (parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return false;
  return prefix >= 0 && prefix <= 32;
}

export function parseWireGuardConfig(configText: string): ParsedWireGuardConfig {
  const errors: string[] = [];
  const interfaceSection = {
    hasPrivateKeyPlaceholderOrKey: false,
    addresses: [] as string[],
    dns: [] as string[],
    mtu: null as number | null,
  };
  const peerSection = {
    publicKey: '',
    allowedIps: [] as string[],
    endpointHost: '',
    endpointPort: null as number | null,
    persistentKeepalive: null as number | null,
  };

  let section: 'none' | 'interface' | 'peer' = 'none';
  let sawInterface = false;
  let sawPeer = false;

  for (const rawLine of configText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line === '[Interface]') {
      section = 'interface';
      sawInterface = true;
      continue;
    }
    if (line === '[Peer]') {
      section = 'peer';
      sawPeer = true;
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) {
      errors.push(`Malformed line: "${line.slice(0, 48)}"`);
      continue;
    }
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();

    if (section === 'interface') {
      if (key === 'PrivateKey') {
        interfaceSection.hasPrivateKeyPlaceholderOrKey = Boolean(val);
      } else if (key === 'Address') {
        const list = val.split(',').map((s) => s.trim()).filter(Boolean);
        interfaceSection.addresses.push(...list);
      } else if (key === 'DNS') {
        interfaceSection.dns.push(...val.split(',').map((s) => s.trim()).filter(Boolean));
      } else if (key === 'MTU') {
        const mtu = Number(val);
        if (!Number.isInteger(mtu) || mtu < 1280 || mtu > 1500) {
          errors.push('MTU must be an integer between 1280 and 1500.');
        } else {
          interfaceSection.mtu = mtu;
        }
      }
    } else if (section === 'peer') {
      if (key === 'PublicKey') {
        peerSection.publicKey = val;
      } else if (key === 'AllowedIPs') {
        peerSection.allowedIps.push(...val.split(',').map((s) => s.trim()).filter(Boolean));
      } else if (key === 'Endpoint') {
        const parsedEp = validateEndpointHostPort(val);
        if (!parsedEp.valid) {
          errors.push('Invalid WireGuard Endpoint format. Expected host:port or [ipv6]:port.');
        } else {
          peerSection.endpointHost = parsedEp.host;
          peerSection.endpointPort = parsedEp.port;
        }
      } else if (key === 'PersistentKeepalive') {
        const ka = Number(val);
        if (!Number.isInteger(ka) || ka < 0 || ka > 65535) {
          errors.push('PersistentKeepalive must be an integer between 0 and 65535.');
        } else {
          peerSection.persistentKeepalive = ka;
        }
      }
    } else {
      errors.push(`Key "${key}" found outside [Interface] or [Peer] section.`);
    }
  }

  if (!sawInterface) errors.push('Missing [Interface] section.');
  if (!sawPeer) errors.push('Missing [Peer] section.');
  if (!interfaceSection.hasPrivateKeyPlaceholderOrKey) {
    errors.push('Missing PrivateKey entry in [Interface].');
  }
  if (interfaceSection.addresses.length === 0 || !interfaceSection.addresses.every(isValidCidr)) {
    errors.push('Interface Address must include at least one valid IPv4/IPv6 CIDR.');
  }
  if (!isValidWireGuardPublicKey(peerSection.publicKey)) {
    errors.push('Peer PublicKey must be a valid 44-character base64 Curve25519 key.');
  }
  if (peerSection.allowedIps.length === 0 || !peerSection.allowedIps.every(isValidCidr)) {
    errors.push('Peer AllowedIPs must contain valid IPv4/IPv6 CIDRs.');
  }

  return {
    valid: errors.length === 0,
    errors,
    interfaceSection,
    peerSection,
  };
}

// ---------- Tunnel State Machine ----------
export type TunnelStateValue =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

const ALLOWED_TUNNEL_TRANSITIONS: Record<TunnelStateValue, TunnelStateValue[]> = {
  disconnected: ['connecting', 'error'],
  connecting: ['connected', 'error', 'disconnected'],
  connected: ['reconnecting', 'disconnected', 'error'],
  reconnecting: ['connected', 'error', 'disconnected'],
  error: ['disconnected', 'connecting'],
};

export function canTransitionTunnelState(
  from: TunnelStateValue,
  to: TunnelStateValue
): boolean {
  if (from === to) return true;
  return ALLOWED_TUNNEL_TRANSITIONS[from].includes(to);
}

// ---------- Pairing Token Verification Logic ----------
export function evaluatePairingTokenState(params: {
  status: 'active' | 'consumed' | 'expired' | 'revoked';
  expiresAtMs: number;
  nowMs: number;
  hashMatches: boolean;
}): { allowed: boolean; reason: string } {
  if (params.status === 'consumed') {
    return { allowed: false, reason: 'Pairing token has already been used and cannot be reused.' };
  }
  if (params.status === 'revoked') {
    return { allowed: false, reason: 'Pairing token was revoked by the gateway owner.' };
  }
  if (params.status === 'expired' || params.nowMs >= params.expiresAtMs) {
    return { allowed: false, reason: 'Pairing token has expired. Generate a new pairing QR code.' };
  }
  if (!params.hashMatches) {
    return { allowed: false, reason: 'Pairing token signature mismatch.' };
  }
  return { allowed: true, reason: 'Valid single-use pairing token.' };
}

