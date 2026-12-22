import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { DecodedIdToken, getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID?.trim()) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  const configPath = path.resolve(__dirname, '../firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as { projectId?: string };
  if (!parsed.projectId || parsed.projectId === 'remixed-project-id') {
    throw new Error('Firebase projectId is missing or unconfigured in firebase-applet-config.json.');
  }
  return parsed.projectId;
}

const projectId = loadFirebaseProjectId();

// Initialize Admin SDK strictly with projectId only — NO Firestore Admin or IAM calls.
const adminApp = getApps().length ? getApp() : initializeApp({ projectId });
const adminAuth = getAuth(adminApp);

export interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email: string | null;
    emailVerified: boolean;
    claims: DecodedIdToken;
  };
}

export type TokenVerifier = (idToken: string) => Promise<{
  uid: string;
  email?: string | null;
  email_verified?: boolean;
  [key: string]: unknown;
}>;

export function extractBearerToken(headerValue?: string | null): string | null {
  if (!headerValue || !headerValue.startsWith('Bearer ')) return null;
  const token = headerValue.slice('Bearer '.length).trim();
  return token.length >= 20 && token.split('.').length === 3 ? token : null;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  // Cryptographic RS256 verification against Google public keys (no IAM role required).
  return adminAuth.verifyIdToken(idToken, false);
}

/**
 * Express middleware enforcing real cryptographic Firebase ID token verification.
 */
export function createRequireFirebaseAuth(
  verifier: TokenVerifier = verifyFirebaseIdToken
) {
  return async function requireFirebaseAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({
        error: 'Authentication required. Provide a valid Firebase ID token in Authorization: Bearer <token>.',
      });
      return;
    }

    try {
      const decoded = await verifier(token);
      if (!decoded || typeof decoded.uid !== 'string' || !decoded.uid.trim()) {
        res.status(401).json({ error: 'Invalid Firebase ID token claims.' });
        return;
      }
      req.authUser = {
        uid: decoded.uid,
        email: typeof decoded.email === 'string' ? decoded.email : null,
        emailVerified: Boolean(decoded.email_verified),
        claims: decoded as DecodedIdToken,
      };
      next();
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      res.status(401).json({
        error:
          code === 'auth/id-token-expired'
            ? 'Firebase ID token expired. Refresh your session and try again.'
            : 'Invalid or unverifiable Firebase ID token signature.',
      });
    }
  };
}

export const requireFirebaseAuth = createRequireFirebaseAuth();

export function requireVerifiedEmail(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!req.authUser.emailVerified) {
    res.status(403).json({
      error: 'Email verification is required before registering gateways, devices, or pairing tokens.',
    });
    return;
  }
  next();
}

export function enforceOwnerMatch(
  authenticatedUid: string,
  requestedOwnerUid?: string | null
): boolean {
  if (!requestedOwnerUid) return true;
  return requestedOwnerUid === authenticatedUid;
}

export function timingSafeSha256Equals(rawSecret: string, expectedHexHash: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(expectedHexHash)) return false;
  const computed = crypto.createHash('sha256').update(rawSecret).digest();
  const expected = Buffer.from(expectedHexHash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}
