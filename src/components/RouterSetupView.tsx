import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  QrCode,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  CpuArch,
  DevicePlatform,
  GatewayType,
  HomeRouterRecord,
  PairingQrPayload,
  RouterCompatibilityResult,
  UserProfileRecord,
} from '../../shared/contracts';
import {
  allocateNextTunnelIp,
  isValidWireGuardPublicKey,
  resolveDnsAddress,
} from '../../shared/wireguard';
import {
  authenticatedFetch,
  removeHomeRouter,
  saveHomeRouter,
  savePairingTokenHash,
} from '../lib/firebase';

interface RouterSetupViewProps {
  userId: string;
  emailVerified: boolean;
  profile: UserProfileRecord | null;
  routers: HomeRouterRecord[];
  existingDeviceIps: string[];
  onRefresh: () => Promise<void>;
}

const STEPS = [
  'Compatibility',
  'Requirements',
  'WireGuard',
  'Pairing QR',
  'Mobile Scan',
  'Test Remote',
  'Confirm',
];

export function RouterSetupView({
  userId,
  emailVerified,
  profile,
  routers,
  existingDeviceIps,
  onRefresh,
}: RouterSetupViewProps) {
  const existing = routers[0] || null;
  const [step, setStep] = useState(0);

  // Router form state
  const [name, setName] = useState(existing?.name || 'Home Fiber Gateway');
  const [vendor, setVendor] = useState(existing?.vendor || '');
  const [model, setModel] = useState(existing?.model || '');
  const [firmware, setFirmware] = useState(existing?.firmware || 'OpenWrt 23.05');
  const [gatewayType, setGatewayType] = useState<GatewayType>(
    existing?.gatewayType || 'openwrt_router'
  );
  const [cpuArch, setCpuArch] = useState<CpuArch>(existing?.cpuArch || 'arm64');
  const [ramMb, setRamMb] = useState<number>(existing?.ramMb || 512);
  const [supportsWireGuard, setSupportsWireGuard] = useState(
    existing?.supportsWireGuard ?? true
  );
  const [supportsFirewall, setSupportsFirewall] = useState(
    existing?.supportsFirewall ?? true
  );
  const [supportsPortForward, setSupportsPortForward] = useState(
    existing?.supportsPortForward ?? true
  );
  const [detectedWanIp, setDetectedWanIp] = useState('');
  const [endpointHost, setEndpointHost] = useState(existing?.endpointHost || '');
  const [listenPort, setListenPort] = useState(existing?.listenPort || 51820);
  const [wireGuardPublicKey, setWireGuardPublicKey] = useState(
    existing?.wireGuardPublicKey || ''
  );
  const [userApprovedConfig, setUserApprovedConfig] = useState(false);

  // Compatibility & Pairing state
  const [compatResult, setCompatResult] =
    useState<RouterCompatibilityResult | null>(null);
  const [savedRouterId, setSavedRouterId] = useState<string>(existing?.id || '');
  const [pairingDeviceName, setPairingDeviceName] = useState('My Phone');
  const [pairingPlatform, setPairingPlatform] =
    useState<DevicePlatform>('android');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [pairingMeta, setPairingMeta] = useState<{
    tokenId: string;
    expiresAtIso: string;
    payloadJson: string;
  } | null>(null);
  const [endpointCheckMsg, setEndpointCheckMsg] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    if (existing && !savedRouterId) {
      setSavedRouterId(existing.id);
    }
  }, [existing, savedRouterId]);

  const shellCommand = [
    '# WiFi Everywhere — dry-run first (no router changes until --apply + APPROVE):',
    'sh gateway/openwrt/setup-wireguard-gateway.sh',
    gatewayType === 'openwrt_router'
      ? 'opkg update && opkg install wireguard-tools luci-proto-wireguard'
      : 'sudo apt-get update && sudo apt-get install -y wireguard qrencode iptables',
    'umask 077 && wg genkey | tee /etc/wireguard/private.key | wg pubkey > /etc/wireguard/public.key',
    'cat /etc/wireguard/public.key',
  ].join('\n');

  async function runCompatibilityCheck() {
    setError('');
    setNotice('');
    if (!vendor.trim() || !model.trim()) {
      setError('Enter your router or gateway vendor and model first.');
      return;
    }
    setBusy(true);
    try {
      const res = await authenticatedFetch('/api/routers/compatibility', {
        method: 'POST',
        body: JSON.stringify({
          vendor,
          model,
          firmware,
          cpuArch,
          ramMb: Number(ramMb),
          supportsWireGuard,
          supportsFirewall,
          supportsPortForward,
          gatewayType,
          detectedWanIp,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Compatibility check failed.');
      }
      setCompatResult(json as RouterCompatibilityResult);
      setNotice('Compatibility assessment completed. Review checks below.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleEndpointCheck() {
    setError('');
    setEndpointCheckMsg('');
    if (!endpointHost.trim()) {
      setError('Enter a home DDNS hostname or public IPv4 address in Step 3 first.');
      return;
    }
    setBusy(true);
    try {
      const res = await authenticatedFetch('/api/routers/endpoint-check', {
        method: 'POST',
        body: JSON.stringify({ endpoint: `${endpointHost.trim()}:${listenPort}` }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Endpoint check failed.');
      setEndpointCheckMsg(json.detail || 'Endpoint syntax verified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRouter(statusOverride?: HomeRouterRecord['setupStatus']) {
    if (!emailVerified) {
      setError('Please verify your email address before saving gateway configuration.');
      return null;
    }
    if (wireGuardPublicKey.trim() && !isValidWireGuardPublicKey(wireGuardPublicKey)) {
      setError(
        'Router WireGuard public key must be a valid 44-character base64 Curve25519 key (paste public.key only, never private.key).'
      );
      return null;
    }
    setBusy(true);
    setError('');
    try {
      const routerId = await saveHomeRouter(
        userId,
        {
          name: name.trim() || 'Home Fiber Gateway',
          vendor: vendor.trim() || 'Generic',
          model: model.trim() || 'Gateway',
          firmware: firmware.trim() || 'Linux / WireGuard',
          firmwareCompatible: compatResult?.compatible ?? (gatewayType === 'dedicated_linux_gateway'),
          cpuArch,
          ramMb: Number(ramMb) || 0,
          supportsWireGuard,
          supportsFirewall,
          supportsPortForward,
          cgnatStatus: compatResult?.cgnatStatus ?? 'unknown',
          natTraversalMode: compatResult?.natTraversalMode ?? 'unverified',
          gatewayType,
          wireGuardPublicKey: wireGuardPublicKey.trim(),
          listenPort: Number(listenPort) || 51820,
          endpointHost: endpointHost.trim(),
          setupStatus:
            statusOverride ||
            (wireGuardPublicKey.trim() ? 'configured' : 'compatibility_checked'),
        },
        savedRouterId || undefined
      );
      setSavedRouterId(routerId);
      await onRefresh();
      setNotice('Gateway metadata saved securely to Firestore (no private keys stored).');
      return routerId;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleGeneratePairingQr() {
    setError('');
    setNotice('');
    if (!emailVerified) {
      setError('Please verify your email address before generating pairing tokens.');
      return;
    }
    const routerId = savedRouterId || (await handleSaveRouter('pairing_ready'));
    if (!routerId) return;

    setBusy(true);
    try {
      const res = await authenticatedFetch('/api/pairing/create', {
        method: 'POST',
        body: JSON.stringify({
          ownerUserId: userId,
          routerId,
          routerName: name.trim() || 'Home Fiber Gateway',
          deviceName: pairingDeviceName.trim() || 'My Phone',
          platform: pairingPlatform,
          ttlMinutes: 15,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to generate pairing token.');
      }

      // Persist ONLY the SHA-256 hash in Firestore
      await savePairingTokenHash(userId, {
        id: json.tokenId,
        routerId,
        deviceName: pairingDeviceName.trim() || 'My Phone',
        platform: pairingPlatform,
        tokenHash: json.tokenHash,
        expiresAtIso: json.expiresAtIso,
      });

      const dns = resolveDnsAddress(
        profile?.dnsPreset || 'home_router',
        profile?.customDns || ''
      );
      const qrPayload: PairingQrPayload = {
        version: 1,
        app: 'wifi_everywhere',
        tokenId: json.tokenId,
        token: json.rawToken,
        routerId,
        routerName: name.trim() || 'Home Fiber Gateway',
        endpoint: endpointHost.trim()
          ? `${endpointHost.trim()}:${listenPort}`
          : `<HOME_DDNS_OR_PUBLIC_IP>:${listenPort}`,
        routerPublicKey: wireGuardPublicKey.trim() || '<ROUTER_PUBLIC_KEY>',
        assignedTunnelIp: allocateNextTunnelIp(existingDeviceIps),
        dns,
        allowedIps:
          profile?.tunnelMode === 'split_tunnel'
            ? '10.66.66.0/24, 192.168.1.0/24'
            : '0.0.0.0/0, ::/0',
        platform: pairingPlatform,
        expiresAtIso: json.expiresAtIso,
        natTraversalMode: compatResult?.natTraversalMode || 'unverified',
      };

      const payloadJson = JSON.stringify(qrPayload);
      const dataUrl = await QRCode.toDataURL(payloadJson, {
        width: 240,
        margin: 2,
        color: { dark: '#0B1F3A', light: '#FFFFFF' },
      });
      setQrDataUrl(dataUrl);
      setPairingMeta({
        tokenId: json.tokenId,
        expiresAtIso: json.expiresAtIso,
        payloadJson,
      });
      await onRefresh();
      setNotice('Single-use pairing QR generated. Only the SHA-256 token hash was saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteGateway() {
    if (!savedRouterId) return;
    setBusy(true);
    setError('');
    try {
      await removeHomeRouter(userId, savedRouterId);
      setSavedRouterId('');
      setNotice('Gateway record removed.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function handleCopyCmd() {
    navigator.clipboard.writeText(shellCommand).catch(() => undefined);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-[#0B1F3A] tracking-tight">
            Home Router Setup
          </h1>
          <p className="text-sm text-[#5A7496] mt-1">
            Guided 7-step setup for OpenWrt routers or dedicated Linux WireGuard gateways.
          </p>
        </div>
        {savedRouterId && (
          <button
            type="button"
            disabled={busy}
            onClick={handleDeleteGateway}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B91C1C] hover:text-[#991B1B] whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove saved gateway
          </button>
        )}
      </div>

      {/* Stepper Bar */}
      <div className="bg-white border border-[#E2EAF4] rounded-xl p-2 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {STEPS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx)}
              className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                idx === step
                  ? 'bg-[#1D63ED] text-white'
                  : idx < step
                    ? 'bg-[#F3F7FF] text-[#1D63ED]'
                    : 'text-[#5A7496] hover:text-[#0B1F3A]'
              }`}
            >
              <span className="tabular-nums">{idx + 1}.</span>
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
          {error}
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#1E40AF]">
          {notice}
        </div>
      )}

      {/* Wizard Content Card */}
      <div className="bg-white border border-[#E2EAF4] rounded-2xl p-6 lg:p-8 space-y-6">
        {step === 0 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-[#0B1F3A]">
                1. Check router & CGNAT compatibility
              </h2>
              <p className="text-sm text-[#5A7496] mt-1">
                We verify hardware specifications and detect RFC 6598 CGNAT before making any
                recommendations. No router settings are modified automatically.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Home gateway label
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg"
                  placeholder="Home Fiber Gateway"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Gateway type
                </label>
                <select
                  value={gatewayType}
                  onChange={(e) => setGatewayType(e.target.value as GatewayType)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg bg-white"
                >
                  <option value="openwrt_router">Compatible OpenWrt Router</option>
                  <option value="dedicated_linux_gateway">Dedicated Linux Gateway (recommended if ISP router is locked)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Vendor (e.g. GL.iNet, MikroTik, Raspberry Pi, Tenda)
                </label>
                <input
                  type="text"
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg"
                  placeholder="GL.iNet"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Model
                </label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg"
                  placeholder="GL-MT6000 or Raspberry Pi 5"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Firmware / OS
                </label>
                <input
                  type="text"
                  value={firmware}
                  onChange={(e) => setFirmware(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg"
                  placeholder="OpenWrt 23.05 or Debian 12"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  CPU architecture
                </label>
                <select
                  value={cpuArch}
                  onChange={(e) => setCpuArch(e.target.value as CpuArch)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg bg-white"
                >
                  <option value="arm64">arm64 (aarch64)</option>
                  <option value="armv7">armv7</option>
                  <option value="x86_64">x86_64</option>
                  <option value="mipsel">mipsel</option>
                  <option value="mips">mips</option>
                  <option value="unknown">Unknown</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Available RAM (MB)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1048576}
                  value={ramMb}
                  onChange={(e) => setRamMb(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Router WAN IPv4 (optional, for CGNAT check)
                </label>
                <input
                  type="text"
                  value={detectedWanIp}
                  onChange={(e) => setDetectedWanIp(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2EAF4] rounded-lg"
                  placeholder="e.g. 100.64.12.5 or 203.0.113.42"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-2 text-sm text-[#0B1F3A]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={supportsWireGuard}
                  onChange={(e) => setSupportsWireGuard(e.target.checked)}
                  className="rounded border-[#CBD5E1] text-[#1D63ED]"
                />
                <span>Supports WireGuard</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={supportsFirewall}
                  onChange={(e) => setSupportsFirewall(e.target.checked)}
                  className="rounded border-[#CBD5E1] text-[#1D63ED]"
                />
                <span>Firewall / NAT controls</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={supportsPortForward}
                  onChange={(e) => setSupportsPortForward(e.target.checked)}
                  className="rounded border-[#CBD5E1] text-[#1D63ED]"
                />
                <span>UDP port forwarding</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={runCompatibilityCheck}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Run Compatibility Check
              </button>
              <button
                type="button"
                disabled={busy || !emailVerified}
                onClick={() => void handleSaveRouter('compatibility_checked')}
                className="px-4 py-2.5 bg-[#F3F7FF] hover:bg-[#E8F0FE] text-[#1D63ED] text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
              >
                Save Gateway Specs
              </button>
            </div>

            {compatResult && (
              <div className="pt-4 border-t border-[#E2EAF4] space-y-4">
                <div className="flex items-start gap-3">
                  {compatResult.compatible ? (
                    <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
                  )}
                  <div>
                    <p className="text-sm font-bold text-[#0B1F3A]">
                      {compatResult.summary}
                    </p>
                    <p className="text-xs text-[#5A7496] mt-0.5">
                      Recommended path: {compatResult.recommendedPath.replace(/_/g, ' ')} ·
                      CGNAT: {compatResult.cgnatStatus.replace(/_/g, ' ')}
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-[#E2EAF4] border border-[#E2EAF4] rounded-xl overflow-hidden">
                  {compatResult.checks.map((item) => (
                    <div key={item.key} className="p-3.5 flex items-start justify-between gap-4 bg-white">
                      <div>
                        <p className="text-xs font-semibold text-[#0B1F3A]">{item.label}</p>
                        <p className="text-xs text-[#5A7496] mt-0.5">{item.detail}</p>
                      </div>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                          item.severity === 'pass'
                            ? 'text-[#15803D]'
                            : item.severity === 'warning'
                              ? 'text-[#B45309]'
                              : 'text-[#B91C1C]'
                        }`}
                      >
                        {item.severity === 'pass'
                          ? 'Pass'
                          : item.severity === 'warning'
                            ? 'Warning'
                            : 'Blocker'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              2. Supported router & gateway requirements
            </h2>
            <p className="text-sm text-[#5A7496] leading-relaxed">
              Initial support targets OpenWrt 22.03+/23.05+ routers and dedicated Linux gateways.
              Stock ISP routers and many Tenda models do not ship a WireGuard server — never flash
              third-party firmware automatically.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              <div className="border border-[#E2EAF4] rounded-xl p-5 space-y-2">
                <h3 className="text-sm font-bold text-[#0B1F3A]">Option A: OpenWrt Router</h3>
                <ul className="text-xs text-[#5A7496] space-y-1.5 list-disc list-inside leading-relaxed">
                  <li>At least 128 MB RAM (512 MB+ recommended).</li>
                  <li>Package support for <span className="font-mono">wireguard-tools</span>.</li>
                  <li>Firewall zone access for NAT masquerading.</li>
                  <li>Direct UDP forwarding or ISP public IPv4 (IPv6 optional).</li>
                </ul>
              </div>
              <div className="border border-[#E2EAF4] rounded-xl p-5 space-y-2">
                <h3 className="text-sm font-bold text-[#0B1F3A]">Option B: Dedicated Linux Gateway</h3>
                <ul className="text-xs text-[#5A7496] space-y-1.5 list-disc list-inside leading-relaxed">
                  <li>Raspberry Pi 4/5, mini-PC, or spare Ethernet Linux box.</li>
                  <li>Connects via Ethernet to your existing ISP/Tenda router.</li>
                  <li>Leaves existing WiFi and router firmware untouched.</li>
                  <li>Supports relay fallback cleanly under CGNAT (100.64.0.0/10).</li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              3. Configure WireGuard on your home gateway
            </h2>
            <p className="text-sm text-[#5A7496] leading-relaxed">
              Generate keys strictly on the router or Linux gateway. Never paste a private key into
              this console—paste only the contents of <span className="font-mono">public.key</span>.
            </p>

            <div className="relative bg-[#0B1F3A] text-[#E2EAF4] rounded-xl p-4 font-mono text-xs overflow-x-auto leading-relaxed">
              <pre>{shellCommand}</pre>
              <button
                type="button"
                onClick={handleCopyCmd}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-md text-xs font-sans font-medium"
              >
                {copiedCmd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCmd ? 'Copied' : 'Copy commands'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Gateway WireGuard Public Key (44-char base64, public.key only)
                </label>
                <input
                  type="text"
                  value={wireGuardPublicKey}
                  onChange={(e) => setWireGuardPublicKey(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2EAF4] rounded-lg"
                  placeholder="Base64 public key from /etc/wireguard/public.key"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Home DDNS hostname or public IP
                </label>
                <input
                  type="text"
                  value={endpointHost}
                  onChange={(e) => setEndpointHost(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2EAF4] rounded-lg"
                  placeholder="home.example-ddns.net"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  WireGuard UDP listen port
                </label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={listenPort}
                  onChange={(e) => setListenPort(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2EAF4] rounded-lg tabular-nums"
                />
              </div>
            </div>

            <label className="inline-flex items-start gap-2.5 text-xs text-[#0B1F3A] cursor-pointer">
              <input
                type="checkbox"
                checked={userApprovedConfig}
                onChange={(e) => setUserApprovedConfig(e.target.checked)}
                className="mt-0.5 rounded border-[#CBD5E1] text-[#1D63ED]"
              />
              <span>
                I explicitly approve storing this gateway metadata (public key, hostname, and UDP
                port) in my private Firestore account.
              </span>
            </label>

            <div>
              <button
                type="button"
                disabled={busy || !userApprovedConfig || !emailVerified}
                onClick={() => void handleSaveRouter('configured')}
                className="px-5 py-2.5 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
              >
                Save Gateway Configuration
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              4. Generate secure device pairing QR code
            </h2>
            <p className="text-sm text-[#5A7496]">
              Creates a cryptographically random, single-use pairing token that expires in 15
              minutes. Only its SHA-256 hash is stored in Firestore. No private keys are embedded.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Device name
                </label>
                <input
                  type="text"
                  value={pairingDeviceName}
                  onChange={(e) => setPairingDeviceName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg"
                  placeholder="My Android Phone"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                  Client platform
                </label>
                <select
                  value={pairingPlatform}
                  onChange={(e) => setPairingPlatform(e.target.value as DevicePlatform)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg bg-white"
                >
                  <option value="android">Android</option>
                  <option value="ios">iOS</option>
                  <option value="windows">Windows</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              disabled={busy || !emailVerified}
              onClick={handleGeneratePairingQr}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
              Generate Expiring Pairing QR
            </button>

            {qrDataUrl && pairingMeta && (
              <div className="pt-4 border-t border-[#E2EAF4] flex flex-col sm:flex-row gap-6 items-start">
                <img
                  src={qrDataUrl}
                  alt="WiFi Everywhere single-use device pairing QR code"
                  className="w-52 h-52 border border-[#E2EAF4] rounded-xl p-2 bg-white shrink-0"
                />
                <div className="space-y-2 text-xs text-[#5A7496]">
                  <p className="text-sm font-bold text-[#0B1F3A]">
                    Pairing QR Ready
                  </p>
                  <p>
                    Token ID: <span className="font-mono text-[#0B1F3A]">{pairingMeta.tokenId}</span>
                  </p>
                  <p>
                    Expires:{' '}
                    <span className="font-mono text-[#0B1F3A] tabular-nums">
                      {new Date(pairingMeta.expiresAtIso).toLocaleTimeString()}
                    </span>
                  </p>
                  <p className="leading-relaxed pt-1">
                    Scan this code from your native WiFi Everywhere client. The native client
                    generates its own Curve25519 keypair locally and registers only the public key.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              5. Scan QR code from your mobile client
            </h2>
            <p className="text-sm text-[#5A7496] leading-relaxed">
              Open the WiFi Everywhere native client on Android (Kotlin + Jetpack Compose) or iOS
              (Swift + SwiftUI), choose <strong>Pair Home Gateway</strong>, and scan the QR code
              generated in Step 4.
            </p>
            <div className="p-4 rounded-xl bg-[#F6F9FC] border border-[#E2EAF4] text-xs text-[#5A7496] leading-relaxed">
              Native mobile binaries are currently interface scaffolds in{' '}
              <span className="font-mono text-[#0B1F3A]">/clients/android</span> and{' '}
              <span className="font-mono text-[#0B1F3A]">/clients/ios</span>. While native apps
              are being compiled, you can register devices manually under <strong>My Devices</strong>{' '}
              and import the WireGuard <span className="font-mono">.conf</span> file into the
              official WireGuard app.
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              6. Test remote connectivity (cellular / external network)
            </h2>
            <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
              <p className="text-xs text-[#92400E] leading-relaxed">
                This console never simulates a successful handshake. WireGuard ignores
                unauthenticated UDP probes, so run the DNS/CGNAT check below, then switch your
                Android device to mobile data and confirm an authenticated handshake via{' '}
                <span className="font-mono">wg show</span>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleEndpointCheck()}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg disabled:opacity-50"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                Check Endpoint DNS & CGNAT
              </button>
              <span className="text-xs font-mono text-[#5A7496]">
                {endpointHost ? `${endpointHost}:${listenPort}` : 'No endpoint set yet'}
              </span>
            </div>
            {endpointCheckMsg && (
              <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#1E40AF] leading-relaxed">
                {endpointCheckMsg}
              </div>
            )}
          </div>
        )}

        {step === 6 && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-[#0B1F3A]">
              7. Confirm setup summary
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm border border-[#E2EAF4] rounded-xl p-5">
              <div>
                <span className="text-xs text-[#5A7496]">Gateway</span>
                <p className="font-semibold text-[#0B1F3A]">{name || '—'}</p>
              </div>
              <div>
                <span className="text-xs text-[#5A7496]">Hardware</span>
                <p className="font-semibold text-[#0B1F3A]">
                  {vendor || '—'} {model || ''}
                </p>
              </div>
              <div>
                <span className="text-xs text-[#5A7496]">Endpoint</span>
                <p className="font-mono text-xs text-[#0B1F3A]">
                  {endpointHost ? `${endpointHost}:${listenPort}` : 'Not set'}
                </p>
              </div>
              <div>
                <span className="text-xs text-[#5A7496]">Saved in Firestore</span>
                <p className="font-semibold text-[#0B1F3A]">
                  {savedRouterId ? 'Yes' : 'Not yet'}
                </p>
              </div>
            </div>
            <p className="text-xs text-[#5A7496]">
              You can return to this wizard anytime to re-check CGNAT status or issue a fresh
              single-use pairing QR code.
            </p>
          </div>
        )}

        {/* Footer Step Navigation */}
        <div className="pt-6 border-t border-[#E2EAF4] flex items-center justify-between gap-4">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-[#3A5A85] hover:text-[#0B1F3A] disabled:opacity-40"
          >
            <ArrowLeft className="w-4 h-4" />
            Previous
          </button>

          <button
            type="button"
            disabled={step === STEPS.length - 1}
            onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
            className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg disabled:opacity-40"
          >
            Next Step
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
