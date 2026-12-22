/**
 * Real on-device Curve25519 (X25519) WireGuard keypair generation.
 * Private keys stay strictly in local device memory and are NEVER sent to the backend or Firestore.
 */

export interface WireGuardKeyPair {
  publicKey: string;
  privateKey: string;
  method: 'webcrypto_x25519' | 'rfc7748_bigint';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// Minimal RFC 7748 X25519 scalar multiplication fallback for browsers without SubtleCrypto X25519
const P = (1n << 255n) - 19n;
const A24 = 121665n;

function mod(a: bigint): bigint {
  const r = a % P;
  return r >= 0n ? r : r + P;
}

function powMod(base: bigint, exp: bigint): bigint {
  let result = 1n;
  let b = mod(base);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = mod(result * b);
    b = mod(b * b);
    e >>= 1n;
  }
  return result;
}

function inv(a: bigint): bigint {
  return powMod(a, P - 2n);
}

function bytesToLittleEndianBigInt(bytes: Uint8Array): bigint {
  let out = 0n;
  for (let i = bytes.length - 1; i >= 0; i -= 1) {
    out = (out << 8n) + BigInt(bytes[i]);
  }
  return out;
}

function bigIntToLittleEndianBytes(value: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let v = mod(value);
  for (let i = 0; i < 32; i += 1) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

function x25519BasePoint(privateBytes: Uint8Array): Uint8Array {
  const k = new Uint8Array(privateBytes);
  k[0] &= 248;
  k[31] &= 127;
  k[31] |= 64;

  const scalar = bytesToLittleEndianBigInt(k);
  const x1 = 9n;
  let x2 = 1n;
  let z2 = 0n;
  let x3 = x1;
  let z3 = 1n;
  let swap = 0n;

  for (let t = 254; t >= 0; t -= 1) {
    const kt = (scalar >> BigInt(t)) & 1n;
    swap ^= kt;
    if (swap === 1n) {
      [x2, x3] = [x3, x2];
      [z2, z3] = [z3, z2];
    }
    swap = kt;

    const A = mod(x2 + z2);
    const AA = mod(A * A);
    const B = mod(x2 - z2);
    const BB = mod(B * B);
    const E = mod(AA - BB);
    const C = mod(x3 + z3);
    const D = mod(x3 - z3);
    const DA = mod(D * A);
    const CB = mod(C * B);
    const x3p = mod(DA + CB);
    const z3p = mod(DA - CB);
    x3 = mod(x3p * x3p);
    z3 = mod(x1 * mod(z3p * z3p));
    x2 = mod(AA * BB);
    z2 = mod(E * mod(AA + mod(A24 * E)));
  }

  if (swap === 1n) {
    [x2, x3] = [x3, x2];
    [z2, z3] = [z3, z2];
  }

  return bigIntToLittleEndianBytes(mod(x2 * inv(z2)));
}

export async function generateWireGuardKeyPairOnDevice(): Promise<WireGuardKeyPair> {
  // Prefer native Web Crypto X25519 when available
  try {
    const subtle = crypto.subtle as SubtleCrypto;
    const generated = await subtle.generateKey(
      { name: 'X25519' } as AlgorithmIdentifier,
      true,
      ['deriveBits']
    );
    const pair = generated as CryptoKeyPair;
    const rawPub = new Uint8Array(await subtle.exportKey('raw', pair.publicKey));
    const pkcs8Priv = new Uint8Array(await subtle.exportKey('pkcs8', pair.privateKey));
    // Raw X25519 private key is the trailing 32 bytes in PKCS#8 DER encoding
    const rawPriv = pkcs8Priv.slice(pkcs8Priv.length - 32);

    if (rawPub.length === 32 && rawPriv.length === 32) {
      return {
        publicKey: bytesToBase64(rawPub),
        privateKey: bytesToBase64(rawPriv),
        method: 'webcrypto_x25519',
      };
    }
  } catch {
    // Fall through to RFC 7748 pure-JS Curve25519 implementation
  }

  const privBytes = new Uint8Array(32);
  crypto.getRandomValues(privBytes);
  privBytes[0] &= 248;
  privBytes[31] &= 127;
  privBytes[31] |= 64;

  const pubBytes = x25519BasePoint(privBytes);
  return {
    publicKey: bytesToBase64(pubBytes),
    privateKey: bytesToBase64(privBytes),
    method: 'rfc7748_bigint',
  };
}
