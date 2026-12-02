import React, { useEffect } from 'react';
import {
  Menu,
  X,
  LayoutDashboard,
  Search,
  ShieldCheck,
  Activity,
  Home,
  LogOut,
  ArrowUpRight,
  ChevronRight,
  Sparkles,
} from 'lucide-react';

export type NavRoutePage = 'landing' | 'check' | 'dashboard' | 'scanner' | 'admin' | 'visit';

interface SharedNavProps {
  routePage: NavRoutePage;
  rootDomain: string;
  userEmail: string | null | undefined;
  userPhotoUrl?: string | null;
  userDisplayName?: string | null;
  isAdminUser: boolean;
  currentPlan: 'free' | 'unlimited';
  proExpiresAt?: string;
  subdomainCount: number;
  onNavigate: (page: NavRoutePage) => void;
  onLoginGoogle: () => void;
  onLogout: () => void;
  onOpenUpgrade: () => void;
  onOpenMobileMenu: () => void;
}

function BrandWordmark({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-2.5 text-white hover:text-blue-100 transition-colors whitespace-nowrap shrink-0"
    >
      <span className="w-7 h-7 rounded-md bg-white text-[#050816] flex items-center justify-center font-display font-bold text-sm leading-none shadow-xs">
        S
      </span>
      <span className="font-display text-lg font-bold tracking-tight">shrtdomain</span>
    </button>
  );
}

/**
 * 3-Zone Translucent Midnight Navy Topbar for Public Pages (Landing & Check Domain)
 */
export const PublicTopbar: React.FC<
  Pick<
    SharedNavProps,
    'routePage' | 'userEmail' | 'isAdminUser' | 'onNavigate' | 'onLoginGoogle' | 'onOpenMobileMenu'
  >
> = ({ routePage, userEmail, isAdminUser, onNavigate, onLoginGoogle, onOpenMobileMenu }) => {
  const navItems: { id: NavRoutePage; label: string }[] = [
    { id: 'landing', label: 'Beranda' },
    { id: 'check', label: 'Cek Domain' },
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'scanner', label: 'Scanner' },
    ...(isAdminUser ? [{ id: 'admin' as NavRoutePage, label: 'Admin' }] : []),
  ];

  return (
    <header className="sticky top-0 z-40 h-16 bg-[#060B20]/82 backdrop-blur-md border-b border-blue-200/12">
      <div className="max-w-[1400px] mx-auto h-full px-5 sm:px-8 lg:px-14 flex items-center justify-between gap-8">
        {/* Zone 1: Brand emblem + wordmark */}
        <BrandWordmark onClick={() => onNavigate('landing')} />

        {/* Zone 2: Clean centered single-line links with active underline */}
        <nav className="hidden md:flex items-center gap-8 text-sm font-medium">
          {navItems.map((item) => {
            const active = routePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-white' : 'text-blue-100/70 hover:text-white'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute left-0 right-0 -bottom-[21px] h-[2px] bg-white rounded-full" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Auth Actions + Mobile Trigger */}
        <div className="flex items-center gap-3 shrink-0">
          {userEmail ? (
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#050816] bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span>Buka Console</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <div className="hidden sm:flex items-center gap-4">
              <button
                type="button"
                onClick={onLoginGoogle}
                className="text-xs font-medium text-blue-100/85 hover:text-white transition-colors whitespace-nowrap"
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={onLoginGoogle}
                className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-[#050816] bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Mulai Gratis
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg bg-[#0D1536] border border-blue-200/15 text-blue-100 hover:text-white hover:border-blue-200/30 transition-colors"
            aria-label="Buka menu navigasi"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </div>
    </header>
  );
};

/**
 * Persistent Desktop Workspace Sidebar (256px) for Console Routes (Dashboard, Scanner, Admin)
 */
export const WorkspaceSidebar: React.FC<Omit<SharedNavProps, 'onOpenMobileMenu'>> = ({
  routePage,
  rootDomain,
  userEmail,
  userDisplayName,
  isAdminUser,
  currentPlan,
  proExpiresAt,
  subdomainCount,
  onNavigate,
  onLoginGoogle,
  onLogout,
  onOpenUpgrade,
}) => {
  const consoleNav = [
    { id: 'dashboard' as NavRoutePage, label: 'Dashboard DNS', icon: LayoutDashboard },
    { id: 'check' as NavRoutePage, label: 'Cek Subdomain', icon: Search },
    { id: 'scanner' as NavRoutePage, label: 'URL Scanner', icon: ShieldCheck },
  ];

  const quotaRatio = currentPlan === 'unlimited' ? 100 : Math.min(100, subdomainCount * 100);
  const avatarLetter = (userDisplayName || userEmail || 'U').trim().charAt(0).toUpperCase();

  return (
    <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[#070B1E] border-r border-blue-300/12 sticky top-0 h-screen select-none">
      {/* Sidebar Brand Header */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-blue-300/12">
        <BrandWordmark onClick={() => onNavigate('landing')} />
        <span className="font-mono text-[11px] text-slate-400 truncate max-w-[90px]">
          .{rootDomain}
        </span>
      </div>

      {/* Scrollable Navigation Groups */}
      <div className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
        <div className="space-y-1">
          <div className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-400">Workspace</div>
          {consoleNav.map((item) => {
            const Icon = item.icon;
            const active = routePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1D4ED8]/25 text-white border border-blue-400/30'
                    : 'text-slate-300 hover:text-white hover:bg-blue-400/10 border border-transparent'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-sky-300' : 'text-slate-400'}`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {isAdminUser && (
          <div className="space-y-1">
            <div className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-400">Administrasi</div>
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                routePage === 'admin'
                  ? 'bg-[#1D4ED8]/25 text-white border border-blue-400/30'
                  : 'text-slate-300 hover:text-white hover:bg-blue-400/10 border border-transparent'
              }`}
            >
              <Activity
                className={`w-4 h-4 shrink-0 ${
                  routePage === 'admin' ? 'text-sky-300' : 'text-slate-400'
                }`}
              />
              <span className="truncate">Trafik &amp; Moderasi</span>
            </button>
          </div>
        )}

        <div className="space-y-1 pt-3 border-t border-blue-300/10">
          <div className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-400">Halaman Publik</div>
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium text-slate-300 hover:text-white hover:bg-blue-400/10 rounded-lg transition-colors whitespace-nowrap"
          >
            <Home className="w-4 h-4 shrink-0 text-slate-400" />
            <span>Beranda</span>
          </button>
        </div>
      </div>

      {/* Quota & Account Footer */}
      <div className="p-3.5 border-t border-blue-300/12 space-y-3">
        {userEmail && (
          <div className="p-3.5 rounded-xl bg-[#0D1430] border border-blue-300/15 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">
                {currentPlan === 'unlimited' ? 'Pro Unlimited' : 'Starter Gratis'}
              </span>
              <span className="font-mono tabular-nums text-sky-300">
                {currentPlan === 'unlimited' ? `${subdomainCount} / ∞` : `${subdomainCount} / 1`}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-blue-200/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  currentPlan === 'unlimited'
                    ? 'bg-[#3B82F6]'
                    : subdomainCount >= 1
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
                }`}
                style={{ width: `${Math.max(quotaRatio, 12)}%` }}
              />
            </div>
            {currentPlan === 'free' ? (
              <button
                type="button"
                onClick={onOpenUpgrade}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Upgrade Pro · Rp 10rb</span>
              </button>
            ) : (
              <div className="text-[11px] font-mono text-slate-400 truncate">
                Aktif hingga: {proExpiresAt && proExpiresAt !== 'none' ? proExpiresAt : 'Aktif'}
              </div>
            )}
          </div>
        )}

        {userEmail ? (
          <div className="flex items-center justify-between gap-2 px-1.5 py-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#1D4ED8]/30 border border-blue-400/30 flex items-center justify-center text-xs font-semibold text-white shrink-0">
                {avatarLetter}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-white truncate">
                  {userDisplayName || 'Akun Google'}
                </div>
                <div className="text-[11px] font-mono text-slate-400 truncate">{userEmail}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="p-2 text-slate-400 hover:text-white hover:bg-blue-400/10 rounded-lg transition-colors shrink-0"
              title="Keluar akun"
              aria-label="Keluar akun"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onLoginGoogle}
            className="w-full py-2.5 px-4 text-xs font-semibold text-[#050816] bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap"
          >
            Masuk dengan Google
          </button>
        )}
      </div>
    </aside>
  );
};

/**
 * Contextual Breadcrumb Topbar for Console Routes
 */
export const WorkspaceTopbar: React.FC<{
  routePage: NavRoutePage;
  rootDomain: string;
  userEmail: string | null | undefined;
  onNavigate: (page: NavRoutePage) => void;
  onLoginGoogle: () => void;
  onOpenMobileMenu: () => void;
}> = ({ routePage, rootDomain, userEmail, onNavigate, onLoginGoogle, onOpenMobileMenu }) => {
  const pageTitleMap: Record<NavRoutePage, string> = {
    dashboard: 'Dashboard DNS',
    scanner: 'URL Security Scanner',
    admin: 'Trafik & Moderasi Admin',
    check: 'Cek Subdomain',
    landing: 'Beranda',
    visit: 'Status Domain',
  };

  return (
    <header className="sticky top-0 z-30 h-16 bg-[#070B1E]/88 backdrop-blur-md border-b border-blue-300/12 px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg bg-[#0D1536] border border-blue-300/15 text-blue-100 hover:text-white transition-colors shrink-0"
          aria-label="Buka menu navigasi"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="font-display font-semibold text-slate-400 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            shrtdomain
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
          <span className="font-medium text-white truncate">{pageTitleMap[routePage]}</span>
          <span className="hidden sm:inline text-slate-600">·</span>
          <span className="hidden sm:inline font-mono text-xs text-slate-400 whitespace-nowrap">
            {rootDomain}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {userEmail ? (
          <button
            type="button"
            onClick={() => onNavigate('check')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Cek Subdomain</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onLoginGoogle}
            className="px-4 py-2 text-xs font-semibold text-[#050816] bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Masuk Google
          </button>
        )}
      </div>
    </header>
  );
};

/**
 * Full-Height Midnight Navy Slide-Out Mobile Sidemenu Drawer
 */
export const MobileDrawer: React.FC<
  Omit<SharedNavProps, 'onOpenMobileMenu'> & {
    open: boolean;
    onClose: () => void;
  }
> = ({
  open,
  onClose,
  routePage,
  rootDomain,
  userEmail,
  userDisplayName,
  isAdminUser,
  currentPlan,
  subdomainCount,
  onNavigate,
  onLoginGoogle,
  onLogout,
  onOpenUpgrade,
}) => {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const handleNav = (page: NavRoutePage) => {
    onClose();
    onNavigate(page);
  };

  const primaryLinks = [
    { id: 'landing' as NavRoutePage, label: 'Beranda', icon: Home },
    { id: 'check' as NavRoutePage, label: 'Cek Subdomain', icon: Search },
    { id: 'dashboard' as NavRoutePage, label: 'Dashboard DNS', icon: LayoutDashboard },
    { id: 'scanner' as NavRoutePage, label: 'URL Scanner', icon: ShieldCheck },
  ];

  const avatarLetter = (userDisplayName || userEmail || 'U').trim().charAt(0).toUpperCase();

  return (
    <div
      className={`fixed inset-0 z-50 transition-opacity duration-200 ${
        open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      aria-hidden={!open}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-[#02040D]/80 backdrop-blur-xs" onClick={onClose} />

      {/* Drawer Panel */}
      <div
        className={`relative ml-auto w-[86vw] max-w-[320px] h-full bg-[#070B1E] border-l border-blue-300/15 flex flex-col justify-between transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Header */}
        <div className="px-5 h-16 flex items-center justify-between border-b border-blue-300/12 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-md bg-white text-[#050816] flex items-center justify-center font-display font-bold text-xs">
              S
            </span>
            <span className="font-display text-base font-bold tracking-tight text-white">
              shrtdomain
            </span>
            <span className="font-mono text-[11px] text-slate-400">.{rootDomain}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center w-11 h-11 -mr-2 text-slate-400 hover:text-white rounded-lg transition-colors"
            aria-label="Tutup menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <div className="flex-1 overflow-y-auto px-4 py-5 space-y-6">
          <div className="space-y-1">
            <div className="px-3 pb-1.5 text-[11px] font-medium text-slate-400">Menu Utama</div>
            {primaryLinks.map((item) => {
              const Icon = item.icon;
              const active = routePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                    active
                      ? 'bg-[#1D4ED8]/25 text-white border border-blue-400/30'
                      : 'text-slate-300 hover:text-white hover:bg-blue-400/10 border border-transparent'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'text-sky-300' : 'text-slate-400'}`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {isAdminUser && (
            <div className="space-y-1 pt-2 border-t border-blue-300/10">
              <div className="px-3 pb-1.5 text-[11px] font-medium text-slate-400">Administrasi</div>
              <button
                type="button"
                onClick={() => handleNav('admin')}
                className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                  routePage === 'admin'
                    ? 'bg-[#1D4ED8]/25 text-white border border-blue-400/30'
                    : 'text-slate-300 hover:text-white hover:bg-blue-400/10 border border-transparent'
                }`}
              >
                <Activity
                  className={`w-4 h-4 shrink-0 ${
                    routePage === 'admin' ? 'text-sky-300' : 'text-slate-400'
                  }`}
                />
                <span>Trafik &amp; Moderasi Admin</span>
              </button>
            </div>
          )}

          {userEmail && (
            <div className="p-4 rounded-xl bg-[#0D1430] border border-blue-300/15 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">
                  {currentPlan === 'unlimited' ? 'Paket Pro Unlimited' : 'Paket Starter Gratis'}
                </span>
                <span className="font-mono tabular-nums text-sky-300">
                  {currentPlan === 'unlimited' ? `${subdomainCount} / ∞` : `${subdomainCount} / 1`}
                </span>
              </div>
              {currentPlan === 'free' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenUpgrade();
                  }}
                  className="w-full min-h-[40px] py-2 px-3 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors"
                >
                  Upgrade Pro · Rp 10.000/bln
                </button>
              )}
            </div>
          )}
        </div>

        {/* Bottom Account Area */}
        <div className="p-4 border-t border-blue-300/12 shrink-0">
          {userEmail ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3 px-1">
                <div className="w-9 h-9 rounded-lg bg-[#1D4ED8]/30 border border-blue-400/30 flex items-center justify-center text-xs font-semibold text-white shrink-0">
                  {avatarLetter}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">
                    {userDisplayName || 'Pengguna Google'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate">{userEmail}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-medium text-slate-200 bg-[#0D1536] hover:bg-blue-400/15 border border-blue-300/15 rounded-lg transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar dari Akun</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                onClose();
                onLoginGoogle();
              }}
              className="w-full min-h-[44px] py-3 px-4 text-xs font-semibold text-[#050816] bg-white hover:bg-blue-50 rounded-lg transition-colors"
            >
              Masuk dengan Google
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
