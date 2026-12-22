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
