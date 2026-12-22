import React, { useState } from 'react';
import {
  Ban,
  Copy,
  Download,
  KeyRound,
  Laptop,
  Loader2,
  Plus,
  Smartphone,
  Trash2,
} from 'lucide-react';
import {
  ClientDeviceRecord,
  DevicePlatform,
  HomeRouterRecord,
  UserProfileRecord,
} from '../../shared/contracts';
import {
  allocateNextTunnelIp,
  isValidWireGuardPublicKey,
} from '../../shared/wireguard';
import { generateWireGuardKeyPairOnDevice } from '../lib/crypto';
import {
  addClientDevice,
  deleteClientDevice,
  formatFirestoreTime,
  revokeClientDevice,
} from '../lib/firebase';

interface DevicesViewProps {
  userId: string;
  emailVerified: boolean;
  profile: UserProfileRecord | null;
  routers: HomeRouterRecord[];
  devices: ClientDeviceRecord[];
  onRefresh: () => Promise<void>;
  onNavigateRouter: () => void;
}

export function DevicesView({
  userId,
  emailVerified,
  profile,
  routers,
  devices,
  onRefresh,
  onNavigateRouter,
}: DevicesViewProps) {
  const [filter, setFilter] = useState<'all' | DevicePlatform>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<DevicePlatform>('android');
  const [publicKey, setPublicKey] = useState('');
  const [localPrivateKey, setLocalPrivateKey] = useState('');
  const [keyGenMethod, setKeyGenMethod] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [configPreview, setConfigPreview] = useState('');

  const primaryRouter = routers[0] || null;
  const filteredDevices =
    filter === 'all' ? devices : devices.filter((d) => d.platform === filter);

  async function handleGenerateKeys() {
    setError('');
    const kp = await generateWireGuardKeyPairOnDevice();
    setPublicKey(kp.publicKey);
    setLocalPrivateKey(kp.privateKey);
    setKeyGenMethod(
      kp.method === 'webcrypto_x25519' ? 'Web Crypto X25519' : 'RFC 7748 Curve25519'
    );
  }

  async function handleAddDevice(e: React.FormEvent) {
    e.preventDefault();
    if (!primaryRouter) {
      setError('Set up a home router or gateway first.');
      return;
    }
    if (!emailVerified) {
      setError('Verify your email address before registering devices.');
      return;
    }
    if (!isValidWireGuardPublicKey(publicKey)) {
      setError('Enter or generate a valid 44-character base64 Curve25519 public key.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const assignedTunnelIp = allocateNextTunnelIp(
        devices.map((d) => d.assignedTunnelIp)
      );
      await addClientDevice(userId, {
        routerId: primaryRouter.id,
        name: name.trim(),
        platform,
        publicKey: publicKey.trim(),
        assignedTunnelIp,
      });
      setName('');
      setPublicKey('');
      setShowAdd(false);
      await onRefresh();
      setNotice(
        'Device public key registered. Remember to save any locally generated private key — it was never uploaded.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(deviceId: string) {
    setBusy(true);
    setError('');
    try {
      await revokeClientDevice(userId, deviceId);
      await onRefresh();
      setNotice('Device access permanently revoked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(deviceId: string) {
    setBusy(true);
    setError('');
    try {
      await deleteClientDevice(userId, deviceId);
      await onRefresh();
      setNotice('Device removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleExportConfig(device: ClientDeviceRecord) {
    if (!primaryRouter) return;
    setError('');
    try {
      const res = await fetch('/api/configurations/template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignedTunnelIp: device.assignedTunnelIp,
          dnsPreset: profile?.dnsPreset || 'home_router',
          customDns: profile?.customDns || '',
          routerPublicKey: primaryRouter.wireGuardPublicKey,
          endpointHost: primaryRouter.endpointHost,
          listenPort: primaryRouter.listenPort,
          tunnelMode: profile?.tunnelMode || 'full_tunnel',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not generate config template.');
      setConfigPreview(json.configText);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-[#0B1F3A] tracking-tight">
            My Devices
          </h1>
          <p className="text-sm text-[#5A7496] mt-1">
            Manage Android, iPhone, and Windows peer public keys for your personal home gateway.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!primaryRouter) {
              onNavigateRouter();
              return;
            }
            setShowAdd((prev) => !prev);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Device
        </button>
      </div>

      {/* Interactive Platform Filter Tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-[#EBF1F8] rounded-lg">
        {(
          [
            { id: 'all', label: 'All Devices' },
            { id: 'android', label: 'Android' },
            { id: 'ios', label: 'iOS' },
            { id: 'windows', label: 'Windows' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              filter === tab.id
                ? 'bg-white text-[#0B1F3A] shadow-sm'
                : 'text-[#5A7496] hover:text-[#0B1F3A]'
            }`}
          >
            {tab.label}
          </button>
        ))}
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

      {showAdd && (
        <form
          onSubmit={handleAddDevice}
          className="bg-white border border-[#E2EAF4] rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0B1F3A]">
              Register a new client device
            </h2>
            <button
              type="button"
              onClick={handleGenerateKeys}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F3F7FF] hover:bg-[#E8F0FE] text-[#1D63ED] text-xs font-semibold rounded-lg"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Generate Curve25519 Keypair Locally
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                Device name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Work Laptop"
                className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
                Platform
              </label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as DevicePlatform)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E2EAF4] rounded-lg bg-white"
              >
                <option value="android">Android</option>
                <option value="ios">iPhone / iOS</option>
                <option value="windows">Windows PC</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0B1F3A] mb-1.5">
              WireGuard Public Key (stored in Firestore)
            </label>
            <input
              type="text"
              required
              value={publicKey}
              onChange={(e) => setPublicKey(e.target.value)}
              placeholder="44-character base64 Curve25519 public key"
              className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2EAF4] rounded-lg"
            />
          </div>

          {localPrivateKey && (
            <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#92400E]">
                  Private key generated locally ({keyGenMethod}) — NEVER uploaded
                </p>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(localPrivateKey)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#92400E]"
                >
                  <Copy className="w-3 h-3" /> Copy
                </button>
              </div>
              <p className="font-mono text-xs text-[#78350F] break-all select-all">
                {localPrivateKey}
              </p>
              <p className="text-xs text-[#92400E]">
                Save this into your device's WireGuard app. Closing this page clears it from memory.
              </p>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg disabled:opacity-60"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              Register Public Key
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAdd(false);
                setLocalPrivateKey('');
              }}
              className="px-4 py-2.5 text-sm font-medium text-[#5A7496] hover:text-[#0B1F3A]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Device Table / Empty State */}
      {filteredDevices.length === 0 ? (
        <div className="bg-white border border-[#E2EAF4] rounded-2xl p-12 text-center space-y-3">
          <Smartphone className="w-8 h-8 text-[#94A3B8] mx-auto" />
          <h3 className="text-base font-semibold text-[#0B1F3A]">
            No devices registered yet
          </h3>
          <p className="text-sm text-[#5A7496] max-w-md mx-auto">
            {primaryRouter
              ? 'Add your Android phone, iPhone, or Windows computer by registering its WireGuard public key.'
              : 'Configure your home router or dedicated Linux gateway first to start pairing client devices.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E2EAF4] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F6F9FC] border-b border-[#E2EAF4] text-xs font-semibold text-[#5A7496]">
                <tr>
                  <th className="px-5 py-3.5">Device</th>
                  <th className="px-5 py-3.5">Tunnel IP</th>
                  <th className="px-5 py-3.5">Public Key</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Last Active</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAF4]">
                {filteredDevices.map((d) => (
                  <tr key={d.id} className="hover:bg-[#F9FBFE]">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        {d.platform === 'windows' ? (
                          <Laptop className="w-4 h-4 text-[#5A7496] shrink-0" />
                        ) : (
                          <Smartphone className="w-4 h-4 text-[#5A7496] shrink-0" />
                        )}
                        <div>
                          <div className="font-semibold text-[#0B1F3A]">{d.name}</div>
                          <div className="text-xs text-[#5A7496] capitalize">{d.platform}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-[#0B1F3A] tabular-nums">
                      {d.assignedTunnelIp}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-[#5A7496]">
                      {d.publicKey.slice(0, 12)}…{d.publicKey.slice(-6)}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`text-xs font-semibold capitalize ${
                          d.status === 'revoked'
                            ? 'text-[#B91C1C]'
                            : d.status === 'active'
                              ? 'text-[#15803D]'
                              : 'text-[#B45309]'
                        }`}
                      >
                        {d.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-[#5A7496] tabular-nums whitespace-nowrap">
                      {formatFirestoreTime(d.lastActiveAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        {d.status !== 'revoked' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleExportConfig(d)}
                              title="Export private-key-free WireGuard config template"
                              className="p-1.5 text-[#1D63ED] hover:bg-[#F3F7FF] rounded-md"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRevoke(d.id)}
                              title="Permanently revoke device access"
                              className="p-1.5 text-[#B45309] hover:bg-[#FFFBEB] rounded-md"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleRemove(d.id)}
                          title="Delete device record"
                          className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {configPreview && (
        <div className="bg-white border border-[#E2EAF4] rounded-2xl p-6 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-sm font-bold text-[#0B1F3A]">
              WireGuard Config Template (no private key included)
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(configPreview)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F3F7FF] text-[#1D63ED] text-xs font-semibold rounded-lg"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy
              </button>
              <button
                type="button"
                onClick={() => setConfigPreview('')}
                className="text-xs font-medium text-[#5A7496]"
              >
                Close
              </button>
            </div>
          </div>
          <pre className="p-4 rounded-xl bg-[#0B1F3A] text-[#E2EAF4] font-mono text-xs overflow-x-auto leading-relaxed">
            {configPreview}
          </pre>
        </div>
      )}
    </div>
  );
}
