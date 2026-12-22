import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  AuditLogRecord,
  AuditTargetType,
  ClientDeviceRecord,
  DevicePlatform,
  DnsPreset,
  HomeRouterRecord,
  PairingTokenRecord,
  TunnelMode,
  TunnelStatusRecord,
  UserProfileRecord,
  ID_REGEX,
  WG_PUBLIC_KEY_REGEX,
} from '../../shared/contracts';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isPermissionDeniedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
  }
}

// Run startup connectivity probe
void testConnection();

export async function getCurrentIdToken(forceRefresh = false): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in before making authenticated API requests.');
  }
  return user.getIdToken(forceRefresh);
}

export async function authenticatedFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const idToken = await getCurrentIdToken(false);
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${idToken}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

// ---------- Auth Actions ----------
export async function loginWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function registerWithEmail(
  displayName: string,
  email: string,
  password: string
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 100) });
  }
  await sendEmailVerification(cred.user).catch(() => undefined);
  return cred.user;
}

export async function requestPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

// ---------- Helpers ----------
function makeId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export function formatFirestoreTime(value: unknown): string {
  if (!value) return '—';
  if (value instanceof Timestamp) {
    return value.toDate().toLocaleString([], {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  }
  if (typeof value === 'string') {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    }
  }
  return '—';
}

// ---------- User Profile ----------
export async function getOrCreateUserProfile(user: User): Promise<UserProfileRecord | null> {
  const path = `users/${user.uid}`;
  if (!ID_REGEX.test(user.uid)) return null;

  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfileRecord;
    }

    if (!user.emailVerified) {
      // Unverified email users cannot write under hardened rules until verified.
      return {
        userId: user.uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'Home User').slice(0, 100),
        email: (user.email || '').slice(0, 254),
        plan: 'personal_free',
        autoConnect: false,
        killSwitch: false,
        dnsPreset: 'home_router',
        customDns: '',
        tunnelMode: 'full_tunnel',
        reconnectIntervalSec: 15,
        createdAt: null,
        updatedAt: null,
      };
    }

    const payload = {
      userId: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'Home User').slice(0, 100),
      email: (user.email || 'user@example.com').slice(0, 254),
      plan: 'personal_free' as const,
      autoConnect: false,
      killSwitch: false,
      dnsPreset: 'home_router' as DnsPreset,
      customDns: '',
      tunnelMode: 'full_tunnel' as TunnelMode,
      reconnectIntervalSec: 15,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    const created = await getDoc(ref);
    return created.exists() ? (created.data() as UserProfileRecord) : (payload as UserProfileRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserSettings(
  userId: string,
  updates: {
    displayName: string;
    autoConnect: boolean;
    killSwitch: boolean;
    dnsPreset: DnsPreset;
    customDns: string;
    tunnelMode: TunnelMode;
    reconnectIntervalSec: number;
  }
): Promise<void> {
  const path = `users/${userId}`;
  try {
    await updateDoc(doc(db, 'users', userId), {
      displayName: updates.displayName.trim().slice(0, 100) || 'Home User',
      autoConnect: Boolean(updates.autoConnect),
      killSwitch: Boolean(updates.killSwitch),
      dnsPreset: updates.dnsPreset,
      customDns: updates.customDns.trim().slice(0, 64),
      tunnelMode: updates.tunnelMode,
      reconnectIntervalSec: Math.min(300, Math.max(5, Math.round(updates.reconnectIntervalSec))),
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog(userId, 'settings_updated', 'settings', userId, 'Updated VPN client preferences.');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Audit Logs (Append-Only) ----------
export async function appendAuditLog(
  userId: string,
  action: string,
  targetType: AuditTargetType,
  targetId: string,
  summary: string
): Promise<void> {
  const logId = makeId('log');
  const path = `users/${userId}/auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'users', userId, 'auditLogs', logId), {
      id: logId,
      userId,
      action: action.slice(0, 64),
      targetType,
      targetId: targetId.slice(0, 128),
      summary: summary.slice(0, 240),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Audit log write skipped:', path, error);
  }
}

export async function listAuditLogs(userId: string): Promise<AuditLogRecord[]> {
  const path = `users/${userId}/auditLogs`;
  try {
    const q = query(
      collection(db, 'users', userId, 'auditLogs'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AuditLogRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ---------- Home Routers ----------
export async function listRouters(userId: string): Promise<HomeRouterRecord[]> {
  const path = `users/${userId}/routers`;
  try {
    const q = query(
      collection(db, 'users', userId, 'routers'),
      where('userId', '==', userId),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as HomeRouterRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveHomeRouter(
  userId: string,
  data: Omit<HomeRouterRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const routerId = existingId && ID_REGEX.test(existingId) ? existingId : makeId('rtr');
  const path = `users/${userId}/routers/${routerId}`;

  const cleanKey = data.wireGuardPublicKey.trim();
  if (cleanKey && !WG_PUBLIC_KEY_REGEX.test(cleanKey)) {
    throw new Error('WireGuard router public key must be a valid 44-character base64 Curve25519 key.');
  }

  try {
    const ref = doc(db, 'users', userId, 'routers', routerId);
    if (existingId) {
      await updateDoc(ref, {
        name: data.name.trim().slice(0, 80),
        vendor: data.vendor.trim().slice(0, 60),
        model: data.model.trim().slice(0, 80),
        firmware: data.firmware.trim().slice(0, 80),
        firmwareCompatible: Boolean(data.firmwareCompatible),
        cpuArch: data.cpuArch,
        ramMb: Math.max(0, Math.round(data.ramMb)),
        supportsWireGuard: Boolean(data.supportsWireGuard),
        supportsFirewall: Boolean(data.supportsFirewall),
        supportsPortForward: Boolean(data.supportsPortForward),
        cgnatStatus: data.cgnatStatus,
        natTraversalMode: data.natTraversalMode,
        gatewayType: data.gatewayType,
        wireGuardPublicKey: cleanKey,
        listenPort: Math.min(65535, Math.max(1, Math.round(data.listenPort))),
        endpointHost: data.endpointHost.trim().slice(0, 120),
        setupStatus: data.setupStatus,
        updatedAt: serverTimestamp(),
      });
      await appendAuditLog(userId, 'router_updated', 'router', routerId, `Updated gateway "${data.name.trim().slice(0, 60)}".`);
    } else {
      await setDoc(ref, {
        id: routerId,
        userId,
        name: data.name.trim().slice(0, 80),
        vendor: data.vendor.trim().slice(0, 60),
        model: data.model.trim().slice(0, 80),
        firmware: data.firmware.trim().slice(0, 80),
        firmwareCompatible: Boolean(data.firmwareCompatible),
        cpuArch: data.cpuArch,
        ramMb: Math.max(0, Math.round(data.ramMb)),
        supportsWireGuard: Boolean(data.supportsWireGuard),
        supportsFirewall: Boolean(data.supportsFirewall),
        supportsPortForward: Boolean(data.supportsPortForward),
        cgnatStatus: data.cgnatStatus,
        natTraversalMode: data.natTraversalMode,
        gatewayType: data.gatewayType,
        wireGuardPublicKey: cleanKey,
        listenPort: Math.min(65535, Math.max(1, Math.round(data.listenPort))),
        endpointHost: data.endpointHost.trim().slice(0, 120),
        setupStatus: data.setupStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await appendAuditLog(userId, 'router_created', 'router', routerId, `Registered home gateway "${data.name.trim().slice(0, 60)}".`);
    }
    return routerId;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function removeHomeRouter(userId: string, routerId: string): Promise<void> {
  const path = `users/${userId}/routers/${routerId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'routers', routerId));
    await appendAuditLog(userId, 'router_deleted', 'router', routerId, 'Removed home gateway record.');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Client Devices ----------
export async function listDevices(userId: string): Promise<ClientDeviceRecord[]> {
  const path = `users/${userId}/devices`;
  try {
    const q = query(
      collection(db, 'users', userId, 'devices'),
      where('userId', '==', userId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ClientDeviceRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addClientDevice(
  userId: string,
  params: {
    routerId: string;
    name: string;
    platform: DevicePlatform;
    publicKey: string;
    assignedTunnelIp: string;
  }
): Promise<string> {
  const deviceId = makeId('dev');
  const path = `users/${userId}/devices/${deviceId}`;

  if (!WG_PUBLIC_KEY_REGEX.test(params.publicKey.trim())) {
    throw new Error('Device public key must be a valid 44-character base64 Curve25519 key.');
  }

  try {
    await setDoc(doc(db, 'users', userId, 'devices', deviceId), {
      id: deviceId,
      userId,
      routerId: params.routerId,
      name: params.name.trim().slice(0, 80),
      platform: params.platform,
      publicKey: params.publicKey.trim(),
      assignedTunnelIp: params.assignedTunnelIp.trim().slice(0, 20),
      status: 'pending',
      lastActiveAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog(
      userId,
      'device_registered',
      'device',
      deviceId,
      `Added ${params.platform} device "${params.name.trim().slice(0, 60)}" (public key only).`
    );
    return deviceId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function renameClientDevice(
  userId: string,
  deviceId: string,
  newName: string
): Promise<void> {
  const path = `users/${userId}/devices/${deviceId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'devices', deviceId), {
      name: newName.trim().slice(0, 80),
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog(userId, 'device_renamed', 'device', deviceId, `Renamed device to "${newName.trim().slice(0, 60)}".`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function revokeClientDevice(userId: string, deviceId: string): Promise<void> {
  const path = `users/${userId}/devices/${deviceId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'devices', deviceId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog(userId, 'device_revoked', 'device', deviceId, 'Permanently revoked device peer access.');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteClientDevice(userId: string, deviceId: string): Promise<void> {
  const path = `users/${userId}/devices/${deviceId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'devices', deviceId));
    await appendAuditLog(userId, 'device_removed', 'device', deviceId, 'Removed client device record.');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Pairing Tokens (Stores SHA-256 hash only) ----------
export async function savePairingTokenHash(
  userId: string,
  params: {
    id: string;
    routerId: string;
    deviceName: string;
    platform: DevicePlatform;
    tokenHash: string;
    expiresAtIso: string;
  }
): Promise<void> {
  const path = `users/${userId}/pairingTokens/${params.id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'pairingTokens', params.id), {
      id: params.id,
      userId,
      routerId: params.routerId,
      deviceName: params.deviceName.trim().slice(0, 80),
      platform: params.platform,
      tokenHash: params.tokenHash,
      status: 'active',
      expiresAt: Timestamp.fromDate(new Date(params.expiresAtIso)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog(
      userId,
      'pairing_token_created',
      'pairing_token',
      params.id,
      `Created expiring pairing token hash for "${params.deviceName.trim().slice(0, 60)}".`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listPairingTokens(userId: string): Promise<PairingTokenRecord[]> {
  const path = `users/${userId}/pairingTokens`;
  try {
    const q = query(
      collection(db, 'users', userId, 'pairingTokens'),
      where('userId', '==', userId),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PairingTokenRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ---------- Tunnel Statuses ----------
export async function listTunnelStatuses(userId: string): Promise<TunnelStatusRecord[]> {
  const path = `users/${userId}/tunnelStatuses`;
  try {
    const q = query(
      collection(db, 'users', userId, 'tunnelStatuses'),
      where('userId', '==', userId),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as TunnelStatusRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
