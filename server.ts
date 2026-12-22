import crypto from 'crypto';
import dns from 'dns/promises';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import {
  TELECOM_OPERATORS,
  WG_PUBLIC_KEY_REGEX,
  SHA256_HEX_REGEX,
} from './shared/contracts.js';
import {
  buildWireGuardClientConfigTemplate,
  detectCgnatFromIpv4,
  evaluatePairingTokenState,
  evaluateRouterCompatibility,
  parseWireGuardConfig,
  resolveDnsAddress,
  validateEndpointHostPort,
} from './shared/wireguard.js';
import {
  AuthenticatedRequest,
  enforceOwnerMatch,
  requireFirebaseAuth,
  requireVerifiedEmail,
  timingSafeSha256Equals,
} from './server/auth.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

const app = express();

// Trust reverse proxy headers (Cloud Run / Cloudflare) for accurate rate limiting & client IP detection.
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

// Security headers (allow iframe embedding in AI Studio preview without X-Frame-Options)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  next();
});

// Rate limiters
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a minute and try again.' },
});

const pairingLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Pairing token rate limit reached.' },
});

app.use('/api', apiLimiter);

// Strict guard rejecting any accidental private key payload submitted to the backend
const FORBIDDEN_KEY_NAMES = new Set([
  'privateKey',
  'private_key',
  'wireGuardPrivateKey',
  'wireguard_private_key',
  'wgPrivateKey',
  'presharedSecret',
]);

function containsForbiddenPrivateKey(value: unknown, depth = 0): boolean {
  if (depth > 5 || !value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsForbiddenPrivateKey(item, depth + 1));
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEY_NAMES.has(k)) return true;
    if (containsForbiddenPrivateKey(v, depth + 1)) return true;
  }
  return false;
}

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (req.body && containsForbiddenPrivateKey(req.body)) {
    res.status(400).json({
      error:
        'Rejected: WireGuard private keys must never be sent to or stored on the backend. Keep private keys strictly on your device or home gateway.',
    });
    return;
  }
  next();
});

// ---------- /api/health (public) ----------
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    service: 'wifi-everywhere-api',
    status: 'ok',
    privateKeyStorage: 'never',
    serverIdTokenVerification: 'firebase_admin_rs256',
    telecomBootstrapEnabled: process.env.TELECOM_BOOTSTRAP_ENABLED === 'true',
    relayConfigured: Boolean(process.env.WIREGUARD_RELAY_HOST?.trim()),
    timestamp: new Date().toISOString(),
  });
});

// ---------- /api/auth/session-contract (public contract info) ----------
app.get('/api/auth/session-contract', (_req: Request, res: Response) => {
  res.json({
    provider: 'firebase_auth',
    serverVerification: 'cryptographic_rs256_id_token',
    supportedMethods: ['google_oauth_popup', 'email_password', 'password_reset'],
    note: 'Protected endpoints cryptographically verify Firebase ID token signatures using projectId only. No passwords, router credentials, or private keys are stored.',
  });
});

// ---------- /api/users/me (protected) ----------
app.get('/api/users/me', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    sourceOfTruth: 'firestore:/users/{uid}',
    authenticated: true,
    uid: req.authUser!.uid,
    emailVerified: req.authUser!.emailVerified,
    note: 'Profile and VPN preferences are persisted directly inside your private Firestore document protected by owner-only security rules.',
  });
});

// ---------- /api/routers/compatibility (protected) ----------
const routerCompatibilitySchema = z.object({
  vendor: z.string().min(1).max(60),
  model: z.string().min(1).max(80),
  firmware: z.string().min(1).max(80),
  cpuArch: z.enum(['arm64', 'armv7', 'x86_64', 'mipsel', 'mips', 'unknown']),
  ramMb: z.number().int().min(0).max(1048576),
  supportsWireGuard: z.boolean(),
  supportsFirewall: z.boolean(),
  supportsPortForward: z.boolean(),
  gatewayType: z.enum(['openwrt_router', 'dedicated_linux_gateway']),
  detectedWanIp: z.string().max(64).optional().default(''),
});

app.post(
  '/api/routers/compatibility',
  requireFirebaseAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = routerCompatibilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid router compatibility payload.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    const result = evaluateRouterCompatibility(parsed.data);
    res.json({
      ...result,
      checkedAt: new Date().toISOString(),
      checkedByUid: req.authUser!.uid,
      safetyNotice:
        'No firmware flashing or router configuration changes were made. User approval is required before running any setup commands.',
    });
  }
);

// ---------- /api/routers/cgnat-check (protected) ----------
const cgnatSchema = z.object({
  wanIpv4: z.string().min(1).max(64),
});

app.post(
  '/api/routers/cgnat-check',
  requireFirebaseAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = cgnatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid IPv4 address string.' });
      return;
    }
    const status = detectCgnatFromIpv4(parsed.data.wanIpv4);
    res.json({
      wanIpv4: parsed.data.wanIpv4.trim(),
      cgnatStatus: status,
      natTraversalRequired: status === 'cgnat_detected' || status === 'private_ip',
      explanation:
        status === 'public_ip'
          ? 'Address appears publicly routable. Direct UDP port forwarding should work if allowed by your ISP firewall.'
          : status === 'cgnat_detected'
            ? 'RFC 6598 shared carrier-grade NAT address (100.64.0.0/10) detected. Direct inbound connections require a relay or ISP public IP. CGNAT relay support is not yet deployed.'
            : status === 'private_ip'
              ? 'Private RFC 1918 address detected (double NAT). Enable bridge mode or port forward from your upstream modem.'
              : 'Unable to classify address as IPv4.',
    });
  }
);

// ---------- /api/routers/endpoint-check (protected, SSRF-safe DNS check) ----------
const endpointCheckSchema = z.object({
  endpoint: z.string().min(3).max(130),
});

app.post(
  '/api/routers/endpoint-check',
  requireFirebaseAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = endpointCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide endpoint in host:port or [ipv6]:port format.' });
      return;
    }
    const parsedEp = validateEndpointHostPort(parsed.data.endpoint);
    if (!parsedEp.valid) {
      res.status(400).json({
        error: 'Invalid endpoint format. Use hostname:51820, ipv4:51820, or [ipv6]:51820.',
      });
      return;
    }

    const host = parsedEp.host;
    let resolvedIps: string[] = [];
    let cgnatStatus = detectCgnatFromIpv4(host);

    if (cgnatStatus === 'unknown' && !parsedEp.isIpv6) {
      try {
        const records = await dns.lookup(host, { all: true });
        resolvedIps = records.map((r) => r.address).slice(0, 6);
        const firstV4 = records.find((r) => r.family === 4)?.address;
        if (firstV4) cgnatStatus = detectCgnatFromIpv4(firstV4);
      } catch {
        res.json({
          validSyntax: true,
          dnsResolved: false,
          host,
          port: parsedEp.port,
          cgnatStatus: 'unknown',
          udpHandshakeVerified: false,
          detail:
            'Hostname did not resolve via DNS. Confirm DDNS updates on your home gateway before attempting remote WireGuard handshakes.',
        });
        return;
      }
    } else if (cgnatStatus !== 'unknown') {
      resolvedIps = [host];
    }

    res.json({
      validSyntax: true,
      dnsResolved: resolvedIps.length > 0 || parsedEp.isIpv6,
      host,
      port: parsedEp.port,
      resolvedIps,
      cgnatStatus,
      udpHandshakeVerified: false,
      detail:
        cgnatStatus === 'public_ip'
          ? 'Endpoint resolves to a public IPv4 address. WireGuard is silent to unauthenticated UDP probes, so perform an authenticated handshake from the native client over cellular data to verify reachability.'
          : cgnatStatus === 'cgnat_detected' || cgnatStatus === 'private_ip'
            ? 'Endpoint resolves to a non-public (CGNAT/private) range. Direct inbound connections will fail without ISP public IP assignment or a relay server.'
            : 'Endpoint syntax verified. Test authenticated handshake from an external network.',
    });
  }
);

// ---------- /api/devices/validate (protected + ownership enforced) ----------
const deviceValidationSchema = z.object({
  ownerUserId: z.string().min(1).max(128).optional(),
  name: z.string().min(1).max(80),
  platform: z.enum(['android', 'ios', 'windows']),
  publicKey: z
    .string()
    .regex(WG_PUBLIC_KEY_REGEX, 'Must be a valid 44-char base64 Curve25519 WireGuard public key.'),
  routerId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
});

app.post(
  '/api/devices/validate',
  requireFirebaseAuth,
  requireVerifiedEmail,
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = deviceValidationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid device registration metadata.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    if (!enforceOwnerMatch(req.authUser!.uid, parsed.data.ownerUserId)) {
      res.status(403).json({ error: 'Forbidden: cannot register devices under another user account.' });
      return;
    }
    res.json({
      valid: true,
      ownerUid: req.authUser!.uid,
      platform: parsed.data.platform,
      publicKeyFingerprint: crypto
        .createHash('sha256')
        .update(parsed.data.publicKey)
        .digest('hex')
        .slice(0, 16),
      storageNote:
        'Persist approved device public key metadata inside Firestore under /users/{uid}/devices/{deviceId}.',
    });
  }
);

// ---------- /api/pairing/create (protected + verified email + ownership) ----------
const pairingCreateSchema = z.object({
  ownerUserId: z.string().min(1).max(128).optional(),
  routerId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_\-]+$/),
  routerName: z.string().min(1).max(80),
  deviceName: z.string().min(1).max(80),
  platform: z.enum(['android', 'ios', 'windows']),
  ttlMinutes: z.number().int().min(5).max(60).optional().default(15),
});

app.post(
  '/api/pairing/create',
  pairingLimiter,
  requireFirebaseAuth,
  requireVerifiedEmail,
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = pairingCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid pairing request.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    if (!enforceOwnerMatch(req.authUser!.uid, parsed.data.ownerUserId)) {
      res.status(403).json({ error: 'Forbidden: cannot issue pairing tokens for another user.' });
      return;
    }

    const tokenId = `pair_${crypto.randomBytes(8).toString('hex')}`;
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAtIso = new Date(
      Date.now() + parsed.data.ttlMinutes * 60 * 1000
    ).toISOString();

    res.json({
      tokenId,
      ownerUid: req.authUser!.uid,
      rawToken,
      tokenHash,
      expiresAtIso,
      ttlMinutes: parsed.data.ttlMinutes,
      securityNote:
        'Store only tokenHash in Firestore. Present rawToken once inside the pairing QR code; it expires automatically and cannot be reused.',
    });
  }
);

// ---------- /api/pairing/verify (protected + constant-time hash & expiry check) ----------
const pairingVerifySchema = z.object({
  ownerUserId: z.string().min(1).max(128).optional(),
  rawToken: z.string().min(16).max(128),
  expectedTokenHash: z.string().regex(SHA256_HEX_REGEX),
  status: z.enum(['active', 'consumed', 'expired', 'revoked']),
  expiresAtIso: z.string().min(10).max(64),
  devicePublicKey: z.string().regex(WG_PUBLIC_KEY_REGEX),
});

app.post(
  '/api/pairing/verify',
  pairingLimiter,
  requireFirebaseAuth,
  requireVerifiedEmail,
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = pairingVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid pairing verification request.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    if (!enforceOwnerMatch(req.authUser!.uid, parsed.data.ownerUserId)) {
      res.status(403).json({ error: 'Forbidden: pairing token belongs to a different account.' });
      return;
    }
    const expiresAtMs = Date.parse(parsed.data.expiresAtIso);
    if (Number.isNaN(expiresAtMs)) {
      res.status(400).json({ error: 'Invalid expiresAtIso timestamp.' });
      return;
    }
    const hashMatches = timingSafeSha256Equals(
      parsed.data.rawToken,
      parsed.data.expectedTokenHash
    );
    const verdict = evaluatePairingTokenState({
      status: parsed.data.status,
      expiresAtMs,
      nowMs: Date.now(),
      hashMatches,
    });
    if (!verdict.allowed) {
      res.status(400).json({ verified: false, reason: verdict.reason });
      return;
    }

    res.json({
      verified: true,
      ownerUid: req.authUser!.uid,
      publicKeyFingerprint: crypto
        .createHash('sha256')
        .update(parsed.data.devicePublicKey)
        .digest('hex')
        .slice(0, 16),
      nextStep:
        'Atomically mark this pairing token status as "consumed" in Firestore and register the device public key.',
    });
  }
);

// ---------- /api/configurations/template (protected) ----------
const configTemplateSchema = z.object({
  assignedTunnelIp: z.string().min(7).max(20),
  dnsPreset: z.enum(['home_router', 'cloudflare', 'quad9', 'custom']),
  customDns: z.string().max(64).optional().default(''),
  routerPublicKey: z.string().max(64),
  endpointHost: z.string().max(120),
  listenPort: z.number().int().min(1).max(65535).default(51820),
  tunnelMode: z.enum(['full_tunnel', 'split_tunnel']).default('full_tunnel'),
});

app.post(
  '/api/configurations/template',
  requireFirebaseAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const parsed = configTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid WireGuard configuration parameters.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    const dnsAddr = resolveDnsAddress(parsed.data.dnsPreset, parsed.data.customDns);
    const configText = buildWireGuardClientConfigTemplate({
      assignedTunnelIp: parsed.data.assignedTunnelIp,
      dns: dnsAddr,
      routerPublicKey: parsed.data.routerPublicKey,
      endpointHost: parsed.data.endpointHost,
      listenPort: parsed.data.listenPort,
      tunnelMode: parsed.data.tunnelMode,
    });
    const validation = parseWireGuardConfig(configText);

    res.json({
      dns: dnsAddr,
      configText,
      validation,
      containsPrivateKey: false,
    });
  }
);

// ---------- /api/connection-status (public honest browser notice) ----------
app.get('/api/connection-status', (_req: Request, res: Response) => {
  res.json({
    webBrowserTunnelSupported: false,
    state: 'disconnected',
    reportedSource: 'web_console',
    reason:
      'Standard web browsers cannot establish OS-level WireGuard TUN interfaces. Install the native Android, iOS, or Windows client to report live tunnel status.',
    timestamp: new Date().toISOString(),
  });
});

// ---------- /api/telecom/providers (public policy status) ----------
app.get('/api/telecom/providers', (_req: Request, res: Response) => {
  res.json({
    moduleEnabled: false,
    providers: TELECOM_OPERATORS,
    policyNotice:
      'Zero-balance mobile connectivity requires authorized telecom operator cooperation (sponsored data / zero-rated bootstrap). No carrier billing bypass is implemented.',
  });
});

// ---------- API 404 fallback ----------
app.use('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---------- Vite Middleware (dev) or Static Dist (prod) ----------
async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const clientDist = path.resolve(__dirname, '.');
    app.use(express.static(clientDist));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WiFi Everywhere server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
