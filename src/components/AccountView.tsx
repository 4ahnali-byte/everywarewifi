import { useState } from 'react';
import { User } from 'firebase/auth';
import { LogOut, MailCheck, ShieldCheck } from 'lucide-react';
import { AuditLogRecord, UserProfileRecord } from '../../shared/contracts';
import {
  formatFirestoreTime,
  logoutUser,
  resendVerificationEmail,
} from '../lib/firebase';

interface AccountViewProps {
  user: User;
  profile: UserProfileRecord | null;
  deviceCount: number;
  routerCount: number;
  auditLogs: AuditLogRecord[];
}

export function AccountView({
  user,
  profile,
  deviceCount,
  routerCount,
  auditLogs,
}: AccountViewProps) {
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function handleResendVerification() {
    setNotice('');
    setError('');
    try {
      await resendVerificationEmail(user);
      setNotice('Verification email sent. Refresh after verifying.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-[#0B1F3A] tracking-tight">
            Account & Security
          </h1>
          <p className="text-sm text-[#5A7496] mt-1">
            Private identity, subscription metadata, and append-only audit trail.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void logoutUser()}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white hover:bg-[#FEF2F2] text-[#B91C1C] border border-[#E2EAF4] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#1E40AF]">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2EAF4] rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0B1F3A]">Profile</h2>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-[#5A7496]">Name</span>
              <span className="font-semibold text-[#0B1F3A]">
                {profile?.displayName || user.displayName || 'Home User'}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[#5A7496]">Email</span>
              <span className="font-mono text-xs text-[#0B1F3A]">{user.email}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[#5A7496]">Email verified</span>
              <span
                className={`text-xs font-semibold ${
                  user.emailVerified ? 'text-[#15803D]' : 'text-[#B45309]'
                }`}
              >
                {user.emailVerified ? 'Verified' : 'Unverified'}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[#5A7496]">User ID</span>
              <span className="font-mono text-xs text-[#5A7496] truncate max-w-[180px]">
                {user.uid}
              </span>
            </div>
          </div>

          {!user.emailVerified && (
            <button
              type="button"
              onClick={handleResendVerification}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#F3F7FF] text-[#1D63ED] text-xs font-semibold rounded-lg"
            >
              <MailCheck className="w-4 h-4" />
              Resend Verification Email
            </button>
          )}
        </div>

        <div className="bg-white border border-[#E2EAF4] rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0B1F3A]">Subscription & Usage</h2>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-[#5A7496]">Current plan</span>
              <span className="font-semibold text-[#0B1F3A]">Personal Free</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[#5A7496]">Registered gateways</span>
              <span className="font-mono text-xs text-[#0B1F3A] tabular-nums">{routerCount}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[#5A7496]">Registered devices</span>
              <span className="font-mono text-xs text-[#0B1F3A] tabular-nums">{deviceCount}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[#5A7496]">Private key storage</span>
              <span className="text-xs font-semibold text-[#15803D]">On-device only</span>
            </div>
          </div>
          <p className="text-xs text-[#5A7496] leading-relaxed pt-2 border-t border-[#E2EAF4]">
            Billing and paid relay plans are not yet enabled in this deliverable.
          </p>
        </div>
      </div>

      {/* Append-Only Security Audit Log */}
      <div className="bg-white border border-[#E2EAF4] rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2EAF4] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#1D63ED]" />
          <h2 className="text-sm font-bold text-[#0B1F3A]">Security Audit Log</h2>
        </div>
        {auditLogs.length === 0 ? (
          <p className="p-6 text-xs text-[#5A7496]">
            No security events recorded yet. Actions such as adding routers, registering public
            keys, or revoking peers appear here.
          </p>
        ) : (
          <div className="divide-y divide-[#E2EAF4]">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <span className="font-semibold text-[#0B1F3A]">{log.summary}</span>
                  <div className="text-[#5A7496] font-mono">
                    {log.action} · {log.targetType}
                  </div>
                </div>
                <span className="text-[#5A7496] tabular-nums whitespace-nowrap shrink-0">
                  {formatFirestoreTime(log.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
