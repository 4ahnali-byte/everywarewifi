import { NativeVpnTelemetry } from '../../shared/contracts';

interface InjectedNativeBridge {
  platform: 'android' | 'ios' | 'windows';
  connect: (routerId: string) => Promise<void>;
  disconnect: () => Promise<void>;
  getStatus: () => Promise<NativeVpnTelemetry>;
}

declare global {
  interface Window {
    WiFiEverywhereNative?: InjectedNativeBridge;
  }
}

export function getInjectedNativeBridge(): InjectedNativeBridge | null {
  if (typeof window !== 'undefined' && window.WiFiEverywhereNative) {
    return window.WiFiEverywhereNative;
  }
  return null;
}

export async function requestOsTunnelConnect(routerId: string): Promise<NativeVpnTelemetry> {
  const bridge = getInjectedNativeBridge();
  if (!bridge) {
    return {
      state: 'error',
      reportedSource: 'web_console',
      durationSec: null,
      downloadMbps: null,
      uploadMbps: null,
      connectionLocation: '',
      lastError:
        'Web browsers cannot create OS-level WireGuard TUN interfaces. Open WiFi Everywhere on Android, iOS, or Windows (or import the WireGuard .conf into the official WireGuard app) to establish a real encrypted tunnel.',
    };
  }

  await bridge.connect(routerId);
  return bridge.getStatus();
}

export async function requestOsTunnelDisconnect(): Promise<NativeVpnTelemetry> {
  const bridge = getInjectedNativeBridge();
  if (!bridge) {
    return {
      state: 'disconnected',
      reportedSource: 'web_console',
      durationSec: null,
      downloadMbps: null,
      uploadMbps: null,
      connectionLocation: '',
      lastError: '',
    };
  }
  await bridge.disconnect();
  return bridge.getStatus();
}
