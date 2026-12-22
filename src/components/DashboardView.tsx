import { useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Clock,
  MapPin,
  Power,
  RefreshCw,
  Router,
  ShieldOff,
  Smartphone,
} from 'lucide-react';
import {
  ClientDeviceRecord,
  ConnectionState,
  HomeRouterRecord,
  TunnelStatusRecord,
} from '../../shared/contracts';
import { formatFirestoreTime } from '../lib/firebase';
import {
  getInjectedNativeBridge,
  requestOsTunnelConnect,
  requestOsTunnelDisconnect,
} from '../lib/nativeBridge';

interface DashboardViewProps {
  routers: HomeRouterRecord[];
  devices: ClientDeviceRecord[];
  tunnelStatuses: TunnelStatusRecord[];
  onNavigate: (tab: 'router' | 'devices' | 'settings') => void;
}

const STATE_LABELS: Record<
  ConnectionState,
  { label: string; colorClass: string; desc: string }
> = {
  disconnected: {
    label: 'Disconnected',
    colorClass: 'text-[#5A7496]',
    desc: 'No active OS WireGuard tunnel reported.',
  },
  connecting: {
    label: 'Connecting',
    colorClass: 'text-[#1D63ED]',
    desc: 'Awaiting OS WireGuard handshake confirmation.',
  },
  connected: {
    label: 'Connected',
    colorClass: 'text-[#15803D]',
    desc: 'Confirmed active encrypted tunnel via native OS client.',
  },
  reconnecting: {
    label: 'Reconnecting',
    colorClass: 'text-[#B45309]',
    desc: 'Attempting to restore tunnel with home gateway.',
  },
  error: {
    label: 'Error',
    colorClass: 'text-[#B91C1C]',
    desc: 'Tunnel could not be started in this environment.',
  },
};

export function DashboardView({
  routers,
  devices,
  tunnelStatuses,
  onNavigate,
}: DashboardViewProps) {
  const primaryRouter = routers[0] || null;
  const nativeBridge = getInjectedNativeBridge();
  const latestTunnel = tunnelStatuses[0] || null;

  // Never initialize to 'connected' without native OS confirmation
  const [localState, setLocalState] = useState<ConnectionState>(
    latestTunnel?.state === 'connected' && nativeBridge
      ? 'connected'
      : 'disconnected'
  );
  const [tunnelError, setTunnelError] = useState<string>(
    latestTunnel?.lastError || ''
  );
  const [busy, setBusy] = useState(false);

  const stateMeta = STATE_LABELS[localState];
  const activeDevicesCount = devices.filter((d) => d.status !== 'revoked').length;

  async function handleToggleConnection() {
    if (!primaryRouter) {
      onNavigate('router');
      return;
    }

    setBusy(true);
    setTunnelError('');

    try {
      if (localState === 'connected') {
        const res = await requestOsTunnelDisconnect();
        setLocalState(res.state);
        setTunnelError(res.lastError);
      } else {
        setLocalState('connecting');
        const res = await requestOsTunnelConnect(primaryRouter.id);
        setLocalState(res.state);
        setTunnelError(res.lastError);
      }
    } catch (err) {
      setLocalState('error');
      setTunnelError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-[#0B1F3A] tracking-tight">
            Connection Control
          </h1>
          <p className="text-sm text-[#5A7496] mt-1">
            Personal WireGuard tunnel overview for your home broadband gateway.
          </p>
        </div>
        <div className="text-xs text-[#5A7496] tabular-nums">
          <span>{routers.length} Gateway</span>
          <span className="mx-2" aria-hidden="true">·</span>
          <span>{activeDevicesCount} Active Devices</span>
        </div>
      </div>

      {/* Main Connection Anchor Card */}
      <div className="bg-white border border-[#E2EAF4] rounded-2xl p-8">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
          <div className="flex items-center gap-6">
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleConnection}
              aria-label={
                localState === 'connected' ? 'Disconnect VPN' : 'Connect VPN'
              }
              className={`w-24 h-24 rounded-full flex flex-col items-center justify-center gap-1 transition-all shrink-0 cursor-pointer disabled:opacity-60 ${
                localState === 'connected'
                  ? 'bg-[#15803D] hover:bg-[#166534] text-white'
                  : 'bg-[#1D63ED] hover:bg-[#1249BD] text-white'
              }`}
            >
              {busy ? (
                <RefreshCw className="w-7 h-7 animate-spin" />
              ) : (
                <Power className="w-7 h-7" />
              )}
              <span className="text-xs font-semibold">
                {localState === 'connected'
                  ? 'Stop'
                  : primaryRouter
                    ? 'Connect'
                    : 'Set Up'}
              </span>
            </button>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#5A7496]">
                VPN Tunnel Status
              </div>
              <div className={`text-2xl font-bold tracking-tight ${stateMeta.colorClass}`}>
                {stateMeta.label}
              </div>
              <p className="text-sm text-[#5A7496] max-w-md">{stateMeta.desc}</p>
            </div>
          </div>

          <div className="w-full lg:w-auto lg:min-w-[260px] border-t lg:border-t-0 lg:border-l border-[#E2EAF4] pt-6 lg:pt-0 lg:pl-8 space-y-2.5 text-sm">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#5A7496]">Home network</span>
              <span className="font-semibold text-[#0B1F3A] truncate max-w-[180px]">
                {primaryRouter ? primaryRouter.name : 'Not configured'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#5A7496]">Protocol</span>
              <span className="font-mono text-xs text-[#0B1F3A]">WireGuard UDP</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#5A7496]">NAT traversal</span>
              <span className="font-medium text-[#0B1F3A]">
                {primaryRouter
                  ? primaryRouter.natTraversalMode === 'direct'
                    ? 'Direct endpoint'
                    : primaryRouter.natTraversalMode === 'relay_required'
                      ? 'Relay required'
                      : 'Unverified'
                  : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#5A7496]">Last connection</span>
              <span className="font-mono text-xs text-[#5A7496] tabular-nums">
                {latestTunnel ? formatFirestoreTime(latestTunnel.updatedAt) : 'None yet'}
              </span>
            </div>
          </div>
        </div>

        {/* Honest Error / Environment Guidance */}
        {tunnelError && (
          <div className="mt-6 p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#991B1B]">
                OS VPN tunnel unavailable in browser
              </p>
              <p className="text-xs text-[#B91C1C] leading-relaxed">{tunnelError}</p>
            </div>
          </div>
        )}

        {!tunnelError && !nativeBridge && (
          <div className="mt-6 p-4 rounded-xl bg-[#F3F7FF] border border-[#DCE7FB] flex items-start gap-3">
            <ShieldOff className="w-4 h-4 text-[#1D63ED] shrink-0 mt-0.5" />
            <p className="text-xs text-[#1E4273] leading-relaxed">
              This web console manages your gateways, public keys, pairing QR codes, and VPN
              settings. Because web browsers cannot open OS-level WireGuard tunnels, live speed and
              Connected status appear only inside the native Android, iOS, or Windows client.
            </p>
          </div>
        )}
      </div>

      {/* Real Telemetry Strip (Zero Fake Live Numbers) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2EAF4] rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5A7496]">
            <span>Connection duration</span>
            <Clock className="w-4 h-4 text-[#5A7496]" />
          </div>
          <div className="text-2xl font-mono font-semibold text-[#0B1F3A] tabular-nums">
            {localState === 'connected' ? 'Active' : '—'}
          </div>
          <p className="text-xs text-[#5A7496]">Reported by OS tunnel adapter</p>
        </div>

        <div className="bg-white border border-[#E2EAF4] rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5A7496]">
            <span>Download speed</span>
            <ArrowDown className="w-4 h-4 text-[#1D63ED]" />
          </div>
          <div className="text-2xl font-mono font-semibold text-[#0B1F3A] tabular-nums">
            —
          </div>
          <p className="text-xs text-[#5A7496]">Unavailable while disconnected</p>
        </div>

        <div className="bg-white border border-[#E2EAF4] rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5A7496]">
            <span>Upload speed</span>
            <ArrowUp className="w-4 h-4 text-[#1D63ED]" />
          </div>
          <div className="text-2xl font-mono font-semibold text-[#0B1F3A] tabular-nums">
            —
          </div>
          <p className="text-xs text-[#5A7496]">Unavailable while disconnected</p>
        </div>

        <div className="bg-white border border-[#E2EAF4] rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#5A7496]">
            <span>Connection location</span>
            <MapPin className="w-4 h-4 text-[#5A7496]" />
          </div>
          <div className="text-lg font-semibold text-[#0B1F3A] truncate">
            {latestTunnel?.connectionLocation || primaryRouter?.endpointHost || 'Not paired'}
          </div>
          <p className="text-xs text-[#5A7496]">Your own home gateway endpoint</p>
        </div>
      </div>

      {/* Action Shortcuts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2EAF4] rounded-xl p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[#0B1F3A] font-semibold">
              <Router className="w-4 h-4 text-[#1D63ED]" />
              <span>
                {primaryRouter ? `Manage ${primaryRouter.name}` : 'Configure your home router'}
              </span>
            </div>
            <p className="text-sm text-[#5A7496] leading-relaxed">
              {primaryRouter
                ? `${primaryRouter.vendor} ${primaryRouter.model} · ${primaryRouter.firmware} · Setup: ${primaryRouter.setupStatus.replace('_', ' ')}`
                : 'Run the 7-step compatibility checker, detect CGNAT, and generate your first device pairing QR code.'}
            </p>
          </div>
          <div>
            <button
              type="button"
              onClick={() => onNavigate('router')}
              className="px-4 py-2 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              {primaryRouter ? 'Open Router Wizard' : 'Start Router Setup'}
            </button>
          </div>
        </div>

        <div className="bg-white border border-[#E2EAF4] rounded-xl p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-[#0B1F3A] font-semibold">
              <Smartphone className="w-4 h-4 text-[#1D63ED]" />
              <span>Client devices & public keys</span>
            </div>
            <p className="text-sm text-[#5A7496] leading-relaxed">
              Register Android, iOS, and Windows devices using locally generated Curve25519 public
              keys. Export private-key-free WireGuard config templates or revoke compromised peers.
            </p>
          </div>
          <div>
            <button
              type="button"
              onClick={() => onNavigate('devices')}
              className="px-4 py-2 bg-[#F3F7FF] hover:bg-[#E8F0FE] text-[#1D63ED] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              Manage Devices ({activeDevicesCount})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
