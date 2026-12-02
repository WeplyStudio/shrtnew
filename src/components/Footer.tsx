import React from 'react';
import { NavRoutePage } from './NavigationShell';

interface FooterProps {
  rootDomain: string;
  isAdminUser: boolean;
  onNavigate: (page: NavRoutePage) => void;
  onOpenUpgrade: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  rootDomain,
  isAdminUser,
  onNavigate,
  onOpenUpgrade,
}) => {
  return (
    <footer className="bg-[#050816] text-slate-400 border-t border-blue-300/12">
      <div className="max-w-[1400px] mx-auto px-5 sm:px-8 lg:px-14 pt-16 pb-10">
        {/* 4-Column Architectural Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8 pb-14 border-b border-blue-300/12">
          {/* Column 1: Brand & Zone Identity */}
          <div className="sm:col-span-2 lg:col-span-4 space-y-4">
            <button
              type="button"
              onClick={() => onNavigate('landing')}
              className="inline-flex items-center gap-2.5 text-white hover:text-blue-100 transition-colors"
            >
              <span className="w-7 h-7 rounded-md bg-white text-[#050816] flex items-center justify-center font-display font-bold text-sm leading-none">
                S
              </span>
              <span className="font-display text-xl font-bold tracking-tight">shrtdomain</span>
            </button>
            <p className="text-sm text-slate-400 leading-relaxed max-w-sm">
              Platform penyedia subdomain resmi{' '}
              <span className="font-mono text-slate-200">.{rootDomain}</span> dengan manajemen
              shrtdomain DNS otomatis (DNS Only anti-bentrok), proteksi token API personal, dan
              filter keamanan nama domain.
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-slate-500 pt-1">
              <span>Zona: {rootDomain}</span>
              <span aria-hidden="true">·</span>
              <span>DNS Only &amp; Wildcard Parking</span>
            </div>
          </div>

          {/* Column 2: Platform Links */}
          <div className="lg:col-span-2 space-y-3.5">
            <h3 className="text-xs font-semibold text-white">Platform</h3>
            <ul className="space-y-2.5 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('landing')}
                  className="text-slate-400 hover:text-white transition-colors"
                >
                  Beranda
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('check')}
                  className="text-slate-400 hover:text-white transition-colors"
                >
                  Cek Subdomain
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('dashboard')}
                  className="text-slate-400 hover:text-white transition-colors"
                >
                  Dashboard DNS
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('scanner')}
                  className="text-slate-400 hover:text-white transition-colors"
                >
                  URL Scanner
                </button>
              </li>
            </ul>
          </div>

          {/* Column 3: Layanan & Paket */}
          <div className="lg:col-span-3 space-y-3.5">
            <h3 className="text-xs font-semibold text-white">Layanan &amp; Paket</h3>
            <ul className="space-y-2.5 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('check')}
                  className="text-slate-400 hover:text-white transition-colors text-left"
                >
                  Starter Gratis — 1 Subdomain
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenUpgrade}
                  className="text-slate-400 hover:text-white transition-colors text-left"
                >
                  Pro Unlimited — Rp 10.000/bln
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('dashboard')}
                  className="text-slate-400 hover:text-white transition-colors text-left"
                >
                  Wildcard (*) Parking Otomatis
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('dashboard')}
                  className="text-slate-400 hover:text-white transition-colors text-left"
                >
                  Record A, AAAA, CNAME &amp; TXT 64 Jam
                </button>
              </li>
            </ul>
          </div>

          {/* Column 4: Keamanan & Kebijakan */}
          <div className="lg:col-span-3 space-y-3.5">
            <h3 className="text-xs font-semibold text-white">Keamanan &amp; Proteksi</h3>
            <ul className="space-y-2.5 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('dashboard')}
                  className="text-slate-400 hover:text-white transition-colors text-left"
                >
                  Personal API Security Token
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('check')}
                  className="text-slate-400 hover:text-white transition-colors text-left"
                >
                  Filter Bank, Pinjol, E-Commerce &amp; Merek
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('scanner')}
                  className="text-slate-400 hover:text-white transition-colors text-left"
                >
                  Pemeriksaan Keamanan URL
                </button>
              </li>
              {isAdminUser && (
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('admin')}
                    className="text-sky-400 hover:text-sky-300 transition-colors text-left font-medium"
                  >
                    Trafik &amp; Moderasi Admin
                  </button>
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* Bottom Copyright Row */}
        <div className="pt-7 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
          <div>&copy; {new Date().getFullYear()} shrtdomain. Hak cipta dilindungi.</div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono">
            <span>shrtdomain DNS Engine</span>
            <span aria-hidden="true">·</span>
            <span>WHOIS Privacy Aktif</span>
            <span aria-hidden="true">·</span>
            <span>.{rootDomain}</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
