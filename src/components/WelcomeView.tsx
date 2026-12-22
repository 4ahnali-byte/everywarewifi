import { ArrowRight, KeyRound, Router, ShieldCheck, Smartphone, Wifi } from 'lucide-react';
import { LogoMark } from './LogoMark';

interface WelcomeViewProps {
  onGetStarted: () => void;
  onLogin: () => void;
  onCreateAccount: () => void;
}

const HERO_IMAGE = '/src/assets/images/wifi_everywhere_hero_1797966048001.jpg';
const GATEWAY_IMAGE = '/src/assets/images/home_gateway_hardware_1797966048607.jpg';

export function WelcomeView({
  onGetStarted,
  onLogin,
  onCreateAccount,
}: WelcomeViewProps) {
  return (
    <div className="min-h-screen bg-white text-[#0B1F3A] flex flex-col">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E2EAF4]">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-[#0B1F3A] whitespace-nowrap shrink-0"
          >
            <LogoMark size={26} />
            <span>WiFi Everywhere</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5A7496]">
            <a
              href="#how-it-works"
              className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#hardware"
              className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
            >
              Home Gateway
            </a>
            <a
              href="#platforms"
              className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
            >
              Platforms
            </a>
            <a
              href="#telecom"
              className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0"
            >
              Telecom Policy
            </a>
          </nav>

          <button
            type="button"
            onClick={onLogin}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#1D63ED] hover:bg-[#1249BD] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Login
          </button>
        </div>
      </header>

      {/* Hero Split */}
      <main id="top" className="flex-1">
        <section className="max-w-6xl mx-auto px-6 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-semibold text-[#1D63ED] mb-4">
                Your Home Internet, Everywhere.
              </p>
              <h1 className="text-4xl lg:text-5xl font-bold tracking-tight text-[#0B1F3A] leading-[1.1] mb-6">
                Secure remote access to your own home broadband.
              </h1>
              <p className="text-base text-[#5A7496] leading-relaxed max-w-xl mb-8">
                Connect your compatible OpenWrt router or dedicated Linux gateway with WireGuard.
                Your private keys remain strictly on your devices, and your home connection is
                never shared with anyone else.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
                >
                  Get Started
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onCreateAccount}
                  className="px-6 py-3 bg-white hover:bg-[#F3F7FF] text-[#0B1F3A] border border-[#E2EAF4] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
                >
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={onLogin}
                  className="px-4 py-3 text-sm font-semibold text-[#3A5A85] hover:text-[#0B1F3A] transition-colors whitespace-nowrap"
                >
                  Sign In
                </button>
              </div>

              <div className="mt-10 pt-6 border-t border-[#E2EAF4] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#5A7496]">
                <span>WireGuard Protocol</span>
                <span aria-hidden="true">·</span>
                <span>Zero Private Key Storage</span>
                <span aria-hidden="true">·</span>
                <span>Personal Single-Owner Tunnels</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[300px] lg:min-h-[420px] rounded-2xl overflow-hidden bg-gradient-to-br from-[#F3F7FF] to-[#E8F0FE] border border-[#E2EAF4]">
                <img
                  src={HERO_IMAGE}
                  alt="Modern home broadband router and compact Linux gateway on a bright wooden desk"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Architecture Principles */}
        <section id="how-it-works" className="bg-[#F6F9FC] border-y border-[#E2EAF4]">
          <div className="max-w-6xl mx-auto px-6 py-16">
            <div className="max-w-2xl mb-12">
              <h2 className="text-2xl lg:text-3xl font-bold text-[#0B1F3A] tracking-tight mb-3">
                Built around personal network privacy
              </h2>
              <p className="text-sm text-[#5A7496] leading-relaxed">
                Every control plane record is isolated to your Firebase account. VPN data flows
                directly between your remote client and your home gateway—never through Firebase.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="space-y-3">
                <div className="w-10 h-10 rounded-lg bg-white border border-[#E2EAF4] flex items-center justify-center text-[#1D63ED]">
                  <KeyRound className="w-5 h-5" />
                </div>
                <h3 className="text-base font-semibold text-[#0B1F3A]">
                  On-device Curve25519 keys
                </h3>
                <p className="text-sm text-[#5A7496] leading-relaxed">
                  Private keys are generated and stored locally on each phone, PC, or gateway. The
                  backend rejects any payload containing private key fields.
                </p>
              </div>

              <div className="space-y-3">
                <div className="w-10 h-10 rounded-lg bg-white border border-[#E2EAF4] flex items-center justify-center text-[#1D63ED]">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h3 className="text-base font-semibold text-[#0B1F3A]">
                  Honest connection state
                </h3>
                <p className="text-sm text-[#5A7496] leading-relaxed">
                  The app never displays Connected or simulated traffic speeds until the native OS
                  WireGuard interface confirms an active encrypted tunnel.
                </p>
              </div>

              <div className="space-y-3">
                <div className="w-10 h-10 rounded-lg bg-white border border-[#E2EAF4] flex items-center justify-center text-[#1D63ED]">
                  <Router className="w-5 h-5" />
                </div>
                <h3 className="text-base font-semibold text-[#0B1F3A]">
                  Safe router verification
                </h3>
                <p className="text-sm text-[#5A7496] leading-relaxed">
                  Check RAM, CPU architecture, firmware, and RFC 6598 CGNAT before touching any
                  settings. No automatic firmware flashing is ever performed.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Hardware & Dedicated Gateway */}
        <section id="hardware" className="max-w-6xl mx-auto px-6 py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-5">
              <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-[#F3F7FF] border border-[#E2EAF4]">
                <img
                  src={GATEWAY_IMAGE}
                  alt="Compact matte-white and brushed-aluminum dedicated WireGuard home gateway"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
            <div className="lg:col-span-7 space-y-4">
              <p className="text-sm font-semibold text-[#1D63ED]">Home Gateway Options</p>
              <h2 className="text-2xl lg:text-3xl font-bold text-[#0B1F3A] tracking-tight">
                Use OpenWrt or add a dedicated Linux gateway
              </h2>
              <p className="text-sm text-[#5A7496] leading-relaxed max-w-2xl">
                Most stock consumer routers—including many Tenda models—do not ship WireGuard
                server support. WiFi Everywhere guides you through verifying your current router
                and seamlessly switches to a dedicated Linux gateway (Raspberry Pi or mini-PC) when
                your ISP router is incompatible or behind CGNAT.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="inline-flex items-center gap-2 text-sm font-semibold text-[#1D63ED] hover:text-[#1249BD] transition-colors"
                >
                  Open Router Compatibility Wizard
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Supported Native Platforms */}
        <section id="platforms" className="border-t border-[#E2EAF4] bg-[#F6F9FC]">
          <div className="max-w-6xl mx-auto px-6 py-16">
            <h2 className="text-2xl font-bold text-[#0B1F3A] tracking-tight mb-8">
              Cross-platform client architecture
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  title: 'Android',
                  stack: 'Kotlin · Jetpack Compose',
                  desc: 'Native VpnService & WireGuard GoBackend interface with Android Keystore key isolation.',
                },
                {
                  title: 'iOS',
                  stack: 'Swift · SwiftUI',
                  desc: 'Network Extension & WireGuardKit manager contract backed by the iOS Keychain.',
                },
                {
                  title: 'Windows',
                  stack: 'C# · .NET',
                  desc: 'Native WireGuard adapter service interface with Windows DPAPI credential protection.',
                },
              ].map((platform) => (
                <div
                  key={platform.title}
                  className="bg-white border border-[#E2EAF4] rounded-xl p-6 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-[#0B1F3A]">
                      {platform.title}
                    </h3>
                    <Smartphone className="w-4 h-4 text-[#5A7496]" />
                  </div>
                  <p className="text-xs font-medium text-[#1D63ED]">{platform.stack}</p>
                  <p className="text-sm text-[#5A7496] leading-relaxed pt-1">
                    {platform.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Honest Telecom Policy */}
        <section id="telecom" className="max-w-6xl mx-auto px-6 py-14">
          <div className="bg-white border border-[#E2EAF4] rounded-xl p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-3xl">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0B1F3A]">
                <Wifi className="w-4 h-4 text-[#1D63ED]" />
                <span>Authorized Telecom Zero-Rated Connectivity</span>
              </div>
              <p className="text-sm text-[#5A7496] leading-relaxed">
                Long-term support for zero mobile balance with Jazz, Zong, Ufone, and Telenor
                requires formal operator partnerships and sponsored-data bootstrap endpoints. This
                module remains strictly disabled until an authorized carrier agreement is active.
                Standard WireGuard requires an underlying internet connection.
              </p>
            </div>
            <button
              type="button"
              onClick={onCreateAccount}
              className="px-5 py-2.5 bg-[#F3F7FF] hover:bg-[#E8F0FE] text-[#1D63ED] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              View Console
            </button>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E2EAF4] bg-white">
        <div className="max-w-6xl mx-auto px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#5A7496]">
          <span>WiFi Everywhere · Your Home Internet, Everywhere.</span>
          <span>WireGuard® personal gateway architecture</span>
        </div>
      </footer>
    </div>
  );
}
