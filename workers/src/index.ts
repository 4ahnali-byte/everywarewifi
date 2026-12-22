/**
 * WiFi Everywhere — Cloudflare Workers API Scaffold
 * Mirrors the Express /api/* modules using shared contracts from /shared/.
 * Deployable independently once Wrangler and Firebase JWKS verification secrets are configured.
 */

import { TELECOM_OPERATORS, WG_PUBLIC_KEY_REGEX } from '../../shared/contracts';
import {
  buildWireGuardClientConfigTemplate,
  detectCgnatFromIpv4,
  evaluateRouterCompatibility,
  resolveDnsAddress,
} from '../../shared/wireguard';

export interface Env {
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS?: string;
  TELECOM_BOOTSTRAP_ENABLED?: string;
  WIREGUARD_RELAY_HOST?: string;
}

const FORBIDDEN_KEYS = new Set([
  'privateKey',
  'private_key',
  'wireGuardPrivateKey',
  'wireguard_private_key',
  'presharedSecret',
]);

function hasForbiddenKey(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  if (Array.isArray(val)) return val.some(hasForbiddenKey);
  return Object.entries(val as Record<string, unknown>).some(
    ([k, v]) => FORBIDDEN_KEYS.has(k) || hasForbiddenKey(v)
  );
}

function json(data: unknown, status = 200, corsOrigin?: string): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
  };
  if (corsOrigin) {
    headers['access-control-allow-origin'] = corsOrigin;
    headers['access-control-allow-headers'] = 'authorization, content-type';
    headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('origin') || '';
    const allowedList = (env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const corsOrigin = allowedList.includes(origin) ? origin : undefined;

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsOrigin
          ? {
              'access-control-allow-origin': corsOrigin,
              'access-control-allow-headers': 'authorization, content-type',
              'access-control-allow-methods': 'GET, POST, OPTIONS',
            }
          : {},
      });
    }

    if (url.pathname === '/api/health') {
      return json(
        {
          service: 'wifi-everywhere-worker',
          status: 'ok',
          privateKeyStorage: 'never',
          telecomBootstrapEnabled: env.TELECOM_BOOTSTRAP_ENABLED === 'true',
          relayConfigured: Boolean(env.WIREGUARD_RELAY_HOST),
        },
        200,
        corsOrigin
      );
    }

    if (url.pathname === '/api/telecom/providers' && request.method === 'GET') {
      return json(
        {
          moduleEnabled: false,
          providers: TELECOM_OPERATORS,
        },
        200,
        corsOrigin
      );
    }

    if (request.method === 'POST') {
      const body = await request.json().catch(() => null);
      if (!body || hasForbiddenKey(body)) {
        return json(
          { error: 'Invalid payload or forbidden private key field detected.' },
          400,
          corsOrigin
        );
      }

      if (url.pathname === '/api/routers/compatibility') {
        const result = evaluateRouterCompatibility(body);
        return json(result, 200, corsOrigin);
      }

      if (url.pathname === '/api/routers/cgnat-check') {
        const wanIpv4 = typeof body.wanIpv4 === 'string' ? body.wanIpv4 : '';
        return json({ cgnatStatus: detectCgnatFromIpv4(wanIpv4) }, 200, corsOrigin);
      }

      if (url.pathname === '/api/devices/validate') {
        const pk = typeof body.publicKey === 'string' ? body.publicKey : '';
        return json(
          { valid: WG_PUBLIC_KEY_REGEX.test(pk) },
          WG_PUBLIC_KEY_REGEX.test(pk) ? 200 : 400,
          corsOrigin
        );
      }

      if (url.pathname === '/api/configurations/template') {
        const dns = resolveDnsAddress(body.dnsPreset || 'home_router', body.customDns || '');
        const configText = buildWireGuardClientConfigTemplate({
          assignedTunnelIp: body.assignedTunnelIp || '10.66.66.2',
          dns,
          routerPublicKey: body.routerPublicKey || '',
          endpointHost: body.endpointHost || '',
          listenPort: Number(body.listenPort || 51820),
          tunnelMode: body.tunnelMode === 'split_tunnel' ? 'split_tunnel' : 'full_tunnel',
        });
        return json({ dns, configText, containsPrivateKey: false }, 200, corsOrigin);
      }
    }

    return json({ error: 'Not found' }, 404, corsOrigin);
  },
};
