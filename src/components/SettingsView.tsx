import React, { useEffect, useState } from 'react';
import { Loader2, Shield, WifiOff } from 'lucide-react';
import {
  DnsPreset,
  TELECOM_OPERATORS,
  TelecomOperatorStatus,
  TunnelMode,
  UserProfileRecord,
} from '../../shared/contracts';
import { updateUserSettings } from '../lib/firebase';

interface SettingsViewProps {
  userId: string;
  emailVerified: boolean;
  profile: UserProfileRecord | null;
  onRefresh: () => Promise<void>;
}

export function SettingsView({
  userId,
  emailVerified,
  profile,
  onRefresh,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [autoConnect, setAutoConnect] = useState(profile?.autoConnect ?? false);
  const [killSwitch, setKillSwitch] = useState(profile?.killSwitch ?? false);
  const [dnsPreset, setDnsPreset] = useState<DnsPreset>(
    profile?.dnsPreset || 'home_router'
  );
  const [customDns, setCustomDns] = useState(profile?.customDns || '');
  const [tunnelMode, setTunnelMode] = useState<TunnelMode>(
    profile?.tunnelMode || 'full_tunnel'
  );
  const [reconnectIntervalSec, setReconnectIntervalSec] = useState(
    profile?.reconnectIntervalSec ?? 15
  );
  const [operators, setOperators] = useState<TelecomOperatorStatus[]>(TELECOM_OPERATORS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    fetch('/api/telecom/providers')
      .then((r) => r.json())
      .then((json) => {
        if (Array.isArray(json.providers)) {
          setOperators(json.providers);
        }
      })
      .catch(() => undefined);
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!emailVerified) {
      setError('Verify your email address before saving settings.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await updateUserSettings(userId, {
        displayName,
        autoConnect,
        killSwitch,
        dnsPreset,
        customDns,
        tunnelMode,
        reconnectIntervalSec: Number(reconnectIntervalSec),
      });
      await onRefresh();
      setNotice('VPN preferences saved to your private profile.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl lg:text-3xl font-bold text-[#0B1F3A] tracking-tight">
          VPN Settings
        </h1>
        <p className="text-sm text-[#5A7496] mt-1">
          Tunnel routing, DNS, reconnection policy, and protocol configuration.
        </p>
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

      <form
        onSubmit={handleSave}
        className="bg-white border border-[#E2EAF4] rounded-2xl p-6 lg:p-8 space-y-6"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
              Account display name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
              Reconnection interval (seconds)
            </label>
            <input
              type="number"
              min={5}
              max={300}
              value={reconnectIntervalSec}
              onChange={(e) => setReconnectIntervalSec(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2EAF4] rounded-lg tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
              Tunnel mode
            </label>
            <select
              value={tunnelMode}
              onChange={(e) => setTunnelMode(e.target.value as TunnelMode)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg bg-white"
            >
              <option value="full_tunnel">Full tunnel (0.0.0.0/0, ::/0)</option>
              <option value="split_tunnel">Split tunnel (Home LAN only)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
              DNS resolver preset
            </label>
            <select
              value={dnsPreset}
              onChange={(e) => setDnsPreset(e.target.value as DnsPreset)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg bg-white"
            >
              <option value="home_router">Home gateway DNS (10.66.66.1)</option>
              <option value="cloudflare">Cloudflare (1.1.1.1)</option>
              <option value="quad9">Quad9 (9.9.9.9)</option>
              <option value="custom">Custom DNS IP</option>
            </select>
          </div>
        </div>

        {dnsPreset === 'custom' && (
          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
              Custom DNS server address
            </label>
            <input
              type="text"
              value={customDns}
              onChange={(e) => setCustomDns(e.target.value)}
              placeholder="e.g. 192.168.1.53"
              className="w-full max-w-sm px-3.5 py-2.5 text-sm font-mono border border-[#E2EAF4] rounded-lg"
            />
          </div>
        )}

        <div className="space-y-3 pt-2 border-t border-[#E2EAF4]">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoConnect}
              onChange={(e) => setAutoConnect(e.target.checked)}
              className="mt-1 rounded border-[#CBD5E1] text-[#1D63ED]"
            />
            <div>
              <span className="text-sm font-semibold text-[#0B1F3A]">Auto-connect</span>
              <p className="text-xs text-[#5A7496]">
                Automatically trigger tunnel connection on untrusted networks in native clients.
              </p>
            </div>
          </label>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={killSwitch}
              onChange={(e) => setKillSwitch(e.target.checked)}
              className="mt-1 rounded border-[#CBD5E1] text-[#1D63ED]"
            />
            <div>
              <span className="text-sm font-semibold text-[#0B1F3A]">
                Kill switch (where supported by OS)
              </span>
              <p className="text-xs text-[#5A7496]">
                Requests Android Always-On VPN block or OS firewall leak protection inside native
                clients.
              </p>
            </div>
          </label>
        </div>

        <div>
          <button
            type="submit"
            disabled={busy || !emailVerified}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg disabled:opacity-50"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Save Preferences
          </button>
        </div>
      </form>

      {/* Protocol Info */}
      <div className="bg-white border border-[#E2EAF4] rounded-2xl p-6 space-y-2">
        <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
          <Shield className="w-4 h-4 text-[#1D63ED]" />
          <span>Protocol: WireGuard® (ChaCha20-Poly1305 · Curve25519 · BLAKE2s)</span>
        </div>
        <p className="text-xs text-[#5A7496] leading-relaxed">
          All VPN data flows directly between your device and your own home gateway (or an
          authorized relay when CGNAT prevents direct UDP connectivity). VPN traffic never transits
          Firebase.
        </p>
      </div>

      {/* Future Telecom Zero-Rated Partnership Module (Strictly Disabled) */}
      <div className="bg-white border border-[#E2EAF4] rounded-2xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
              <WifiOff className="w-4 h-4 text-[#5A7496]" />
              <span>Telecom Zero-Rated Connectivity (Disabled)</span>
            </div>
            <p className="text-xs text-[#5A7496] leading-relaxed max-w-2xl">
              Zero mobile balance support requires an authorized carrier partnership and
              zero-rated bootstrap route. No carrier billing bypass is implemented or enabled.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#5A7496] whitespace-nowrap shrink-0">
            Inactive
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          {operators.map((op) => (
            <div
              key={op.id}
              className="p-4 rounded-xl bg-[#F6F9FC] border border-[#E2EAF4] space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#0B1F3A]">{op.name}</span>
                <span className="text-xs text-[#5A7496]">Awaiting agreement</span>
              </div>
              <p className="text-xs text-[#5A7496] leading-relaxed">{op.requirementsSummary}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
