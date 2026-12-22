import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  Activity,
  Loader2,
  Menu,
  Router,
  Settings,
  Smartphone,
  UserCircle2,
  X,
} from 'lucide-react';
import {
  AuditLogRecord,
  ClientDeviceRecord,
  HomeRouterRecord,
  TunnelStatusRecord,
  UserProfileRecord,
} from '../shared/contracts';
import {
  auth,
  getOrCreateUserProfile,
  listAuditLogs,
  listDevices,
  listRouters,
  listTunnelStatuses,
} from './lib/firebase';
import { AuthMode, AuthView } from './components/AuthView';
import { AccountView } from './components/AccountView';
import { DashboardView } from './components/DashboardView';
import { DevicesView } from './components/DevicesView';
import { LogoMark } from './components/LogoMark';
import { RouterSetupView } from './components/RouterSetupView';
import { SettingsView } from './components/SettingsView';
import { WelcomeView } from './components/WelcomeView';

type TabId = 'dashboard' | 'router' | 'devices' | 'settings' | 'account';

const NAV_ITEMS: { id: TabId; label: string; icon: typeof Activity }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Activity },
  { id: 'router', label: 'Router Setup', icon: Router },
  { id: 'devices', label: 'My Devices', icon: Smartphone },
  { id: 'settings', label: 'VPN Settings', icon: Settings },
  { id: 'account', label: 'Account', icon: UserCircle2 },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authScreen, setAuthScreen] = useState<AuthMode | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [routers, setRouters] = useState<HomeRouterRecord[]>([]);
  const [devices, setDevices] = useState<ClientDeviceRecord[]>([]);
  const [tunnelStatuses, setTunnelStatuses] = useState<TunnelStatusRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setAuthScreen(null);
      }
    });
    return unsub;
  }, []);

  const refreshData = useCallback(async () => {
    if (!user) return;
    setLoadingData(true);
    setLoadError('');
    try {
      const [prof, rtrs, devs, statuses, logs] = await Promise.all([
        getOrCreateUserProfile(user),
        listRouters(user.uid),
        listDevices(user.uid),
        listTunnelStatuses(user.uid),
        listAuditLogs(user.uid),
      ]);
      setProfile(prof);
      setRouters(rtrs);
      setDevices(devs);
      setTunnelStatuses(statuses);
      setAuditLogs(logs);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load account records.'
      );
    } finally {
      setLoadingData(false);
    }
  }, [user]);

  useEffect(() => {
    if (authReady && user) {
      void refreshData();
    } else if (authReady && !user) {
      setProfile(null);
      setRouters([]);
      setDevices([]);
      setTunnelStatuses([]);
      setAuditLogs([]);
    }
  }, [authReady, user, refreshData]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F9FC] flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-[#1D63ED] animate-spin" />
      </div>
    );
  }

  if (!user) {
    if (authScreen) {
      return (
        <AuthView
          initialMode={authScreen}
          onBack={() => setAuthScreen(null)}
        />
      );
    }
    return (
      <WelcomeView
        onGetStarted={() => setAuthScreen('register')}
        onLogin={() => setAuthScreen('login')}
        onCreateAccount={() => setAuthScreen('register')}
      />
    );
  }

  const activeLabel =
    NAV_ITEMS.find((i) => i.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-[#F6F9FC] text-[#0B1F3A] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-[#E2EAF4]">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-[#E2EAF4]">
          <LogoMark size={26} />
          <span className="text-base font-bold tracking-tight text-[#0B1F3A] whitespace-nowrap">
            WiFi Everywhere
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#F3F7FF] text-[#1D63ED]'
                    : 'text-[#5A7496] hover:text-[#0B1F3A] hover:bg-[#F6F9FC]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E2EAF4] text-xs text-[#5A7496] space-y-0.5">
          <div className="font-semibold text-[#0B1F3A] truncate">
            {profile?.displayName || user.displayName || 'Home User'}
          </div>
          <div className="truncate">{user.email}</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0B1F3A]/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-white h-full flex flex-col border-r border-[#E2EAF4]">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#E2EAF4]">
              <div className="flex items-center gap-2">
                <LogoMark size={24} />
                <span className="text-sm font-bold text-[#0B1F3A]">WiFi Everywhere</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#5A7496]"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold ${
                      active
                        ? 'bg-[#F3F7FF] text-[#1D63ED]'
                        : 'text-[#5A7496] hover:text-[#0B1F3A]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-[#E2EAF4] px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#0B1F3A]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-[#5A7496] hidden sm:inline">WiFi Everywhere</span>
              <span className="text-[#CBD5E1] hidden sm:inline">/</span>
              <span className="font-semibold text-[#0B1F3A] truncate">{activeLabel}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void refreshData()}
            disabled={loadingData}
            className="text-xs font-semibold text-[#1D63ED] hover:text-[#1249BD] whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {loadingData ? 'Syncing…' : 'Refresh'}
          </button>
        </header>

        <main className="flex-1 p-6 lg:p-10 max-w-6xl w-full mx-auto space-y-6">
          {!user.emailVerified && (
            <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] leading-relaxed">
              Your email address is not yet verified. Open the verification email sent to{' '}
              <strong>{user.email}</strong> (or click Resend under Account) to enable saving
              gateways, devices, and VPN settings under hardened Firestore security rules.
            </div>
          )}

          {loadError && (
            <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] break-words">
              {loadError}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              routers={routers}
              devices={devices}
              tunnelStatuses={tunnelStatuses}
              onNavigate={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'router' && (
            <RouterSetupView
              userId={user.uid}
              emailVerified={user.emailVerified}
              profile={profile}
              routers={routers}
              existingDeviceIps={devices.map((d) => d.assignedTunnelIp)}
              onRefresh={refreshData}
            />
          )}

          {activeTab === 'devices' && (
            <DevicesView
              userId={user.uid}
              emailVerified={user.emailVerified}
              profile={profile}
              routers={routers}
              devices={devices}
              onRefresh={refreshData}
              onNavigateRouter={() => setActiveTab('router')}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              userId={user.uid}
              emailVerified={user.emailVerified}
              profile={profile}
              onRefresh={refreshData}
            />
          )}

          {activeTab === 'account' && (
            <AccountView
              user={user}
              profile={profile}
              deviceCount={devices.length}
              routerCount={routers.length}
              auditLogs={auditLogs}
            />
          )}
        </main>
      </div>
    </div>
  );
}
