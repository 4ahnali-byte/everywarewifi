import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  buildWireGuardClientConfigTemplate,
  canTransitionTunnelState,
  detectCgnatFromIpv4,
  evaluatePairingTokenState,
  evaluateRouterCompatibility,
  isValidWireGuardPublicKey,
  parseWireGuardConfig,
  validateEndpointHostPort,
} from '../shared/wireguard.ts';
import {
  createRequireFirebaseAuth,
  enforceOwnerMatch,
  extractBearerToken,
  timingSafeSha256Equals,
} from '../server/auth.ts';
import { generateWireGuardKeyPairOnDevice } from '../src/lib/crypto.ts';

// Helper mock Express res/next for middleware tests
function makeMockRes() {
  const out = { statusCode: 200, body: null as unknown };
  const res = {
    status(code: number) {
      out.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      out.body = payload;
      return res;
    },
  };
  return { res: res as never, out };
}

test('Curve25519 local key generation produces valid unique 44-char base64 keys', async () => {
  const a = await generateWireGuardKeyPairOnDevice();
  const b = await generateWireGuardKeyPairOnDevice();
  assert.equal(isValidWireGuardPublicKey(a.publicKey), true);
  assert.equal(isValidWireGuardPublicKey(a.privateKey), true);
  assert.notEqual(a.publicKey, b.publicKey);
  assert.notEqual(a.privateKey, b.privateKey);
});

test('WireGuard config parser validates full tunnel and split tunnel configs', () => {
  const sampleKey = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
  const fullCfg = buildWireGuardClientConfigTemplate({
    assignedTunnelIp: '10.66.66.2',
    dns: '10.66.66.1',
    routerPublicKey: sampleKey,
    endpointHost: 'home.example.com',
    listenPort: 51820,
    tunnelMode: 'full_tunnel',
  });
  const parsedFull = parseWireGuardConfig(fullCfg);
  assert.equal(parsedFull.valid, true);
  assert.deepEqual(parsedFull.peerSection.allowedIps, ['0.0.0.0/0', '::/0']);
  assert.equal(parsedFull.peerSection.endpointPort, 51820);

  const splitCfg = buildWireGuardClientConfigTemplate({
    assignedTunnelIp: '10.66.66.3',
    dns: '1.1.1.1',
    routerPublicKey: sampleKey,
    endpointHost: 'home.example.com',
    listenPort: 51820,
    tunnelMode: 'split_tunnel',
  });
  const parsedSplit = parseWireGuardConfig(splitCfg);
  assert.equal(parsedSplit.valid, true);
  assert.equal(parsedSplit.peerSection.allowedIps.includes('0.0.0.0/0'), false);
});

test('WireGuard config parser rejects invalid keys, CIDRs, endpoints, and MTU', () => {
  const bad = [
    '[Interface]',
    'PrivateKey = <local>',
    'Address = 999.0.0.1/32',
    'MTU = 900',
    '[Peer]',
    'PublicKey = not-a-key',
    'AllowedIPs = invalid-cidr',
    'Endpoint = badendpoint',
  ].join('\n');
  const parsed = parseWireGuardConfig(bad);
  assert.equal(parsed.valid, false);
  assert.ok(parsed.errors.length >= 4);
  assert.equal(validateEndpointHostPort('[2001:db8::1]:51820').valid, true);
  assert.equal(validateEndpointHostPort('home.example.com:70000').valid, false);
});

test('Pairing token verification enforces expiration, single-use, revocation, and constant-time hash', () => {
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const expectedHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const now = Date.now();

  assert.equal(timingSafeSha256Equals(rawToken, expectedHash), true);
  assert.equal(timingSafeSha256Equals('wrong-token', expectedHash), false);

  assert.equal(
    evaluatePairingTokenState({
      status: 'active',
      expiresAtMs: now + 60_000,
      nowMs: now,
      hashMatches: true,
    }).allowed,
    true
  );

  // Expired
  assert.equal(
    evaluatePairingTokenState({
      status: 'active',
      expiresAtMs: now - 1,
      nowMs: now,
      hashMatches: true,
    }).allowed,
    false
  );

  // Consumed (single-use)
  assert.equal(
    evaluatePairingTokenState({
      status: 'consumed',
      expiresAtMs: now + 60_000,
      nowMs: now,
      hashMatches: true,
    }).allowed,
    false
  );

  // Revoked
  assert.equal(
    evaluatePairingTokenState({
      status: 'revoked',
      expiresAtMs: now + 60_000,
      nowMs: now,
      hashMatches: true,
    }).allowed,
    false
  );

  // Signature mismatch
  assert.equal(
    evaluatePairingTokenState({
      status: 'active',
      expiresAtMs: now + 60_000,
      nowMs: now,
      hashMatches: false,
    }).allowed,
    false
  );
});

test('Firebase auth middleware rejects missing, malformed, and invalid tokens and verifies valid ownership', async () => {
  assert.equal(extractBearerToken(undefined), null);
  assert.equal(extractBearerToken('Bearer short'), null);

  const mwReject = createRequireFirebaseAuth(async () => {
    const err = new Error('expired') as Error & { code: string };
    err.code = 'auth/id-token-expired';
    throw err;
  });

  // Missing header -> 401
  {
    const { res, out } = makeMockRes();
    let called = false;
    await mwReject({ headers: {} } as never, res, () => {
      called = true;
    });
    assert.equal(called, false);
    assert.equal(out.statusCode, 401);
  }

  // Expired token -> 401
  {
    const { res, out } = makeMockRes();
    let called = false;
    await mwReject(
      { headers: { authorization: 'Bearer aaaaaaaaaa.bbbbbbbbbb.cccccccccc' } } as never,
      res,
      () => {
        called = true;
      }
    );
    assert.equal(called, false);
    assert.equal(out.statusCode, 401);
  }

  // Valid verified token -> next() + ownership check
  const mwAllow = createRequireFirebaseAuth(async () => ({
    uid: 'user_alice',
    email: 'alice@example.com',
    email_verified: true,
  }));
  {
    const req = {
      headers: { authorization: 'Bearer aaaaaaaaaa.bbbbbbbbbb.cccccccccc' },
    } as { headers: Record<string, string>; authUser?: { uid: string; emailVerified: boolean } };
    const { res } = makeMockRes();
    let called = false;
    await mwAllow(req as never, res, () => {
      called = true;
    });
    assert.equal(called, true);
    assert.equal(req.authUser?.uid, 'user_alice');
    assert.equal(enforceOwnerMatch('user_alice', 'user_alice'), true);
    assert.equal(enforceOwnerMatch('user_alice', 'user_bob'), false);
  }
});

test('Tunnel state machine validates realistic transitions and rejects invalid jumps', () => {
  assert.equal(canTransitionTunnelState('disconnected', 'connecting'), true);
  assert.equal(canTransitionTunnelState('connecting', 'connected'), true);
  assert.equal(canTransitionTunnelState('connected', 'reconnecting'), true);
  assert.equal(canTransitionTunnelState('connecting', 'error'), true);
  assert.equal(canTransitionTunnelState('error', 'disconnected'), true);
  // Prevent jumping straight from disconnected -> connected without OS handshake
  assert.equal(canTransitionTunnelState('disconnected', 'connected'), false);
  assert.equal(canTransitionTunnelState('disconnected', 'reconnecting'), false);
});

test('CGNAT and router compatibility checks enforce RFC 6598, RFC 1918, and Tenda stock warnings', () => {
  assert.equal(detectCgnatFromIpv4('100.64.5.1'), 'cgnat_detected');
  assert.equal(detectCgnatFromIpv4('100.127.255.254'), 'cgnat_detected');
  assert.equal(detectCgnatFromIpv4('192.168.10.1'), 'private_ip');
  assert.equal(detectCgnatFromIpv4('203.0.113.10'), 'public_ip');

  const tenda = evaluateRouterCompatibility({
    vendor: 'Tenda',
    model: 'F3',
    firmware: 'Stock 12.01',
    cpuArch: 'mipsel',
    ramMb: 32,
    supportsWireGuard: false,
    supportsFirewall: true,
    supportsPortForward: false,
    gatewayType: 'openwrt_router',
    detectedWanIp: '100.64.22.8',
  });
  assert.equal(tenda.compatible, false);
  assert.equal(tenda.cgnatStatus, 'cgnat_detected');
  assert.equal(tenda.recommendedPath, 'relay_with_gateway');
});
