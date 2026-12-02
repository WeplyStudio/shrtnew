import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  ArrowRight,
  Check,
  X,
  Plus,
  Minus,
  Globe,
  ShieldCheck,
  Server,
  KeyRound,
  ArrowUpRight,
  Sparkles,
  Users,
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

interface LandingPageProps {
  rootDomain: string;
  onSearchSubdomain: (query: string) => void;
  onNavigateToConsole: () => void;
  onNavigateToCheck: () => void;
  onOpenUpgradeModal: () => void;
}

type ShowcaseCategory = 'Unggulan' | 'AI & Tech' | 'Developer' | 'Portfolio' | 'SaaS' | 'Kreatif';

interface CuratedSubdomain {
  prefix: string;
  category: Exclude<ShowcaseCategory, 'Unggulan'>;
  featured: boolean;
  tagline: string;
  tierLabel: string;
  surface: 'cobalt' | 'periwinkle' | 'white';
  tall?: boolean;
}

const SHOWCASE_CATEGORIES: ShowcaseCategory[] = [
  'Unggulan',
  'AI & Tech',
  'Developer',
  'Portfolio',
  'SaaS',
  'Kreatif',
];

const CURATED_SUBDOMAINS: CuratedSubdomain[] = [
  {
    prefix: 'velora',
    category: 'AI & Tech',
    featured: true,
    tagline: 'Ideal untuk produk AI, asisten cerdas, atau aplikasi web modern.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'cobalt',
    tall: true,
  },
  {
    prefix: 'lumora',
    category: 'Kreatif',
    featured: true,
    tagline: 'Nama ringkas dan elegan untuk studio desain atau agensi kreatif.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'periwinkle',
  },
  {
    prefix: 'nexora',
    category: 'SaaS',
    featured: true,
    tagline: 'Siap diarahkan ke dashboard SaaS, dokumentasi, atau landing page.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'white',
  },
  {
    prefix: 'orbitly',
    category: 'Developer',
    featured: true,
    tagline: 'Cocok untuk API gateway, proyek open-source, atau staging server.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'white',
  },
  {
    prefix: 'karya-studio',
    category: 'Portfolio',
    featured: true,
    tagline: 'Tampilkan portofolio, studi kasus, dan profil profesional Anda.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'cobalt',
    tall: true,
  },
  {
    prefix: 'kindra',
    category: 'AI & Tech',
    featured: true,
    tagline: 'Identitas bersih untuk aplikasi mobile landing atau startup baru.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'white',
  },
  {
    prefix: 'synthlab',
    category: 'AI & Tech',
    featured: false,
    tagline: 'Ruang eksperimen model, demo produk, dan riset teknologi.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'periwinkle',
  },
  {
    prefix: 'ruangdev',
    category: 'Developer',
    featured: false,
    tagline: 'Portal dokumentasi, webhook endpoint, dan proyek side-hustle.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'cobalt',
  },
  {
    prefix: 'aksara',
    category: 'Portfolio',
    featured: false,
    tagline: 'Blog teknis, jurnal produk, atau situs personal minimalis.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'periwinkle',
  },
  {
    prefix: 'pijar-app',
    category: 'SaaS',
    featured: false,
    tagline: 'Siap langsung terhubung ke Cloud Hosting atau VPS dengan DNS Only.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'cobalt',
  },
  {
    prefix: 'nusa-kreatif',
    category: 'Kreatif',
    featured: false,
    tagline: 'Kolektif visual, fotografi, dan portofolio digital interaktif.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'white',
  },
  {
    prefix: 'kodeku',
    category: 'Developer',
    featured: false,
    tagline: 'Domain pendek untuk demo aplikasi Next.js, Vite, dan API backend.',
    tierLabel: 'Gratis (Kuota Starter)',
    surface: 'white',
  },
];

const SUPPORTED_TARGETS = [
  'Cloud Hosting',
  'Netlify',
  'GitHub Pages',
  'Railway',
  'Render',
  'Fly.io',
  'VPS Linux',
  'Next.js',
  'Vite SPA',
  'Cloud Run',
];

const FAQS = [
  {
    q: 'Bagaimana cara menentukan ketersediaan subdomain di shrtdomain?',
    a: 'Apabila suatu subdomain belum terhubung ke akun pengguna mana pun di database kami dan lolos filter kebijakan nama, maka subdomain tersebut berstatus tersedia dan dapat langsung Anda klaim.',
  },
  {
    q: 'Apakah web saya di hosting akan tertimpa halaman parking?',
    a: 'Tidak. Semua record A dan CNAME milik pengguna otomatis disinkronkan dalam mode DNS Only sehingga trafik langsung masuk ke server hosting atau VPS Anda tanpa dicegat halaman parking.',
  },
  {
    q: 'Nama subdomain apa saja yang dilarang di shrtdomain?',
    a: 'Sistem memblokir otomatis nama platform pembayaran (GoPay, OVO, DANA, PayPal, dll.), pinjol/paylater, bank, nama perusahaan besar, aplikasi toko online, judol, phishing, serta merek shrt / shrtdomain.',
  },
  {
    q: 'Berapa kuota subdomain gratis dan bagaimana cara kerja TXT 64 jam?',
    a: 'Setiap akun Google mendapatkan 1 subdomain gratis selamanya, atau Rp 10.000/bulan untuk Pro Unlimited. Record TXT verifikasi seperti _verify disimpan persis sesuai host dan dibersihkan otomatis setelah 64 jam.',
  },
  {
    q: 'Apa yang terjadi apabila subdomain saya ditangguhkan (suspended)?',
    a: 'Subdomain yang melanggar kebijakan layanan dapat ditangguhkan oleh Administrator dan menampilkan pemberitahuan penangguhan resmi hingga proses pengajuan selesai.',
  },
];

/**
 * Geometric Dotted Wireframe Globe SVG matching the luminous sapphire hero reference
 */
function DottedWireframeGlobe() {
  const dots = useMemo(() => {
    const pts: { x: number; y: number; r: number; o: number }[] = [];
    const cx = 420;
    const cy = 380;
    const radius = 340;
    const latSteps = 26;

    for (let i = 1; i < latSteps; i++) {
      const phi = (Math.PI * i) / latSteps - Math.PI / 2;
      const y = cy + radius * Math.sin(phi);
      if (y > 410) continue;
      const ringRadius = radius * Math.cos(phi);
      const count = Math.max(12, Math.round((ringRadius / radius) * 76));

      for (let j = 0; j < count; j++) {
        const theta = (Math.PI * j) / count - Math.PI / 2;
        const x = cx + ringRadius * Math.sin(theta);
        const depth = Math.cos(theta);
        if (depth < 0.08) continue;
        pts.push({
          x: Math.round(x * 10) / 10,
          y: Math.round(y * 10) / 10,
          r: depth > 0.72 ? 2.05 : depth > 0.42 ? 1.55 : 1.15,
          o: Math.min(0.92, Math.max(0.2, depth * 0.88)),
        });
      }
    }
    return pts;
  }, []);

  return (
    <div className="relative w-full max-w-[820px] mx-auto mt-8 sm:mt-10 h-[210px] sm:h-[265px] overflow-hidden select-none pointer-events-none">
      <svg
        viewBox="0 0 840 360"
        className="w-full h-auto block"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="globeGlow" cx="50%" cy="62%" r="54%">
            <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.48" />
            <stop offset="55%" stopColor="#2563EB" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#071138" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="globeRim" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#DBEAFE" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.08" />
          </linearGradient>
        </defs>

        {/* Ambient Sphere Fill */}
        <circle cx="420" cy="380" r="344" fill="url(#globeGlow)" />
        <circle
          cx="420"
          cy="380"
          r="342"
          fill="none"
          stroke="url(#globeRim)"
          strokeWidth="1.5"
        />

        {/* Subtle Latitude & Longitude Arcs */}
        <ellipse
          cx="420"
          cy="380"
          rx="235"
          ry="342"
          fill="none"
          stroke="rgba(219, 234, 254, 0.16)"
          strokeWidth="1"
        />
        <ellipse
          cx="420"
          cy="380"
          rx="120"
          ry="342"
          fill="none"
          stroke="rgba(219, 234, 254, 0.14)"
          strokeWidth="1"
        />
        <ellipse
          cx="420"
          cy="220"
          rx="298"
          ry="58"
          fill="none"
          stroke="rgba(219, 234, 254, 0.14)"
          strokeWidth="1"
        />

        {/* Dotted Matrix */}
        {dots.map((p, idx) => (
          <circle
            key={idx}
            cx={p.x}
            cy={p.y}
            r={p.r}
            fill="#EFF6FF"
            fillOpacity={p.o}
          />
        ))}
      </svg>

      {/* Clean Floating Icon Nodes on the Globe Surface (matching reference) */}
      <div className="absolute left-[26%] top-[34%] w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/95 text-[#1D4ED8] shadow-lg shadow-blue-950/50 ring-4 ring-white/25 flex items-center justify-center">
        <Globe className="w-4 h-4 sm:w-5 sm:h-5" />
      </div>
      <div className="absolute left-[49%] top-[52%] -translate-x-1/2 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/95 text-[#1D4ED8] shadow-lg shadow-blue-950/50 ring-4 ring-white/25 flex items-center justify-center">
        <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5" />
      </div>
      <div className="absolute right-[22%] top-[44%] w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/95 text-[#1D4ED8] shadow-lg shadow-blue-950/50 ring-4 ring-white/25 flex items-center justify-center">
        <Server className="w-4 h-4 sm:w-5 sm:h-5" />
      </div>
      <div className="hidden sm:flex absolute left-[34%] bottom-[12%] w-10 h-10 rounded-full bg-white/95 text-[#1D4ED8] shadow-lg shadow-blue-950/50 ring-4 ring-white/25 items-center justify-center">
        <KeyRound className="w-4 h-4" />
      </div>
    </div>
  );
}

export const LandingPage: React.FC<LandingPageProps> = ({
  rootDomain,
  onSearchSubdomain,
  onNavigateToConsole,
  onNavigateToCheck,
  onOpenUpgradeModal,
}) => {
  const [heroInput, setHeroInput] = useState('');
  const [activeCategory, setActiveCategory] = useState<ShowcaseCategory>('Unggulan');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Real-time Firestore state for Total Active Subdomains & Total Active Users
  const [activeSubdomainsCount, setActiveSubdomainsCount] = useState<number | null>(null);
  const [activeSubdomainOwners, setActiveSubdomainOwners] = useState<string[]>([]);
  const [publicUserMap, setPublicUserMap] = useState<Record<string, 'active' | 'suspended'>>({});

  useEffect(() => {
    const unsubSubdomains = onSnapshot(
      collection(db, 'subdomains'),
      (snapshot) => {
        let activeCount = 0;
        const owners = new Set<string>();
        snapshot.docs.forEach((d) => {
          const data = d.data() as { status?: string; ownerId?: string };
          if (data.status === 'active') {
            activeCount += 1;
            if (data.ownerId && String(data.ownerId).trim()) {
              owners.add(String(data.ownerId).trim());
            }
          }
        });
        setActiveSubdomainsCount(activeCount);
        setActiveSubdomainOwners(Array.from(owners));
      },
      () => {
        // Fallback if offline
      }
    );

    const unsubPublicUsers = onSnapshot(
      collection(db, 'public_users'),
      (snapshot) => {
        const nextMap: Record<string, 'active' | 'suspended'> = {};
        snapshot.docs.forEach((d) => {
          const data = d.data() as { ownerId?: string; status?: string };
          const uid = (data.ownerId || d.id || '').trim();
          if (uid) {
            nextMap[uid] = data.status === 'suspended' ? 'suspended' : 'active';
          }
        });
        setPublicUserMap(nextMap);
      },
      () => {
        // Fallback if offline
      }
    );

    return () => {
      unsubSubdomains();
      unsubPublicUsers();
    };
  }, []);

  const activeUsersCount = useMemo(() => {
    const activeSet = new Set<string>();
    Object.entries(publicUserMap).forEach(([uid, status]) => {
      if (status === 'active') {
        activeSet.add(uid);
      }
    });
    activeSubdomainOwners.forEach((uid) => {
      if (publicUserMap[uid] !== 'suspended') {
        activeSet.add(uid);
      }
    });
    return activeSet.size;
  }, [publicUserMap, activeSubdomainOwners]);

  const visibleShowcase = useMemo(() => {
    if (activeCategory === 'Unggulan') {
      return CURATED_SUBDOMAINS.filter((item) => item.featured);
    }
    return CURATED_SUBDOMAINS.filter((item) => item.category === activeCategory);
  }, [activeCategory]);

  const handleHeroSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchSubdomain(heroInput.trim() || 'velora');
  };

  return (
    <div className="bg-[#050816] text-[#F4F7FF] font-sans-clean">
      {/* SECTION 1: LUMINOUS SAPPHIRE AURORA HERO + DOTTED WIREFRAME GLOBE */}
      <section className="relative overflow-hidden aurora-hero-bg border-b border-blue-200/15 pt-14 sm:pt-20 lg:pt-24">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-8 lg:px-14 text-center">
          <h1
            data-aos="fade-up"
            className="font-display text-4xl sm:text-6xl lg:text-[66px] leading-[1.04] font-semibold text-white max-w-3xl mx-auto"
            style={{ textWrap: 'balance' }}
          >
            Ide besarmu layak dapat{' '}
            <span className="text-sky-300">subdomain terbaik.</span>
          </h1>

          <p
            data-aos="fade-up"
            data-aos-delay="80"
            className="mt-5 text-sm sm:text-base text-blue-100/85 max-w-xl mx-auto leading-relaxed"
          >
            Cari nama <span className="font-mono text-white">.{rootDomain}</span> yang belum
            terhubung ke akun mana pun, klaim gratis, dan hubungkan langsung ke Cloud Hosting atau
            VPS Anda dalam hitungan detik.
          </p>

          {/* Frosted Glass White Search Bar matching reference */}
          <form
            data-aos="fade-up"
            data-aos-delay="140"
            onSubmit={handleHeroSubmit}
            className="mt-8 max-w-2xl mx-auto p-2 rounded-2xl frosted-search-frame backdrop-blur-md"
          >
            <div className="bg-white rounded-xl flex flex-col sm:flex-row sm:items-center p-1.5 gap-2">
              <div className="flex items-center flex-1 pl-3 pr-2 py-2 min-w-0">
                <Search className="w-4 h-4 text-slate-400 shrink-0 mr-3" />
                <input
                  type="text"
                  value={heroInput}
                  onChange={(e) => setHeroInput(e.target.value)}
                  placeholder="Cari nama atau kata kunci subdomain..."
                  className="w-full text-sm sm:text-base font-mono bg-transparent text-[#050816] placeholder:text-slate-400 focus:outline-none min-w-0"
                />
                <span className="font-mono text-xs sm:text-sm text-slate-500 pl-3 border-l border-slate-200 shrink-0">
                  .{rootDomain}
                </span>
              </div>
              <button
                type="submit"
                className="px-5 py-3 sm:py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] transition-colors inline-flex items-center justify-center gap-2 shrink-0 whitespace-nowrap"
              >
                <span>Cek Domain</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>

          {/* Popular Category Quick Filter Row */}
          <div
            data-aos="fade-up"
            data-aos-delay="200"
            className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs"
          >
            <span className="font-mono text-[11px] uppercase tracking-wider text-blue-100/75 mr-1">
              Populer
            </span>
            {SHOWCASE_CATEGORIES.filter((c) => c !== 'Unggulan').map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setActiveCategory(cat);
                  const el = document.getElementById('showcase-domains');
                  el?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="px-3 py-1.5 rounded-md bg-white/12 hover:bg-white/22 text-white border border-white/15 backdrop-blur-xs transition-colors whitespace-nowrap"
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Unified Frosted Glass Real-Time Metrics Bar integrated below Hero Search */}
          <div
            data-aos="fade-up"
            data-aos-delay="220"
            className="mt-6 max-w-2xl mx-auto p-1.5 rounded-2xl frosted-search-frame backdrop-blur-md"
          >
            <div className="grid grid-cols-2 divide-x divide-white/15 rounded-xl bg-[#071138]/55 border border-white/15 px-3 py-3 sm:px-6 sm:py-3.5 text-left">
              <div className="flex items-center gap-3 pr-3 sm:pr-5 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/12 border border-white/20 text-sky-200 flex items-center justify-center shrink-0">
                  <Globe className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-white leading-none">
                      {activeSubdomainsCount === null
                        ? '...'
                        : activeSubdomainsCount.toLocaleString('id-ID')}
                    </span>
                    <span className="hidden sm:inline font-mono text-[11px] text-sky-200/90 truncate">
                      .{rootDomain}
                    </span>
                  </div>
                  <div className="text-[11px] sm:text-xs text-blue-100/80 truncate mt-1">
                    Total Subdomain Aktif
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 pl-3 sm:pl-6 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/12 border border-white/20 text-sky-200 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-white leading-none">
                      {activeSubdomainsCount === null
                        ? '...'
                        : activeUsersCount.toLocaleString('id-ID')}
                    </span>
                    <span className="hidden sm:inline font-mono text-[11px] text-sky-200/90 truncate">
                      Real-Time
                    </span>
                  </div>
                  <div className="text-[11px] sm:text-xs text-blue-100/80 truncate mt-1">
                    Total User Aktif
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* SVG Dotted Wireframe Globe rising cleanly at bottom center */}
        <div data-aos="zoom-in" data-aos-delay="180">
          <DottedWireframeGlobe />
        </div>
      </section>

      {/* SECTION 2: SUPPORTED HOSTING ECOSYSTEM GRID (2x5 hairline cells) */}
      <section className="bg-[#050816] border-b border-blue-300/12">
        <div className="max-w-[1400px] mx-auto px-5 sm:px-8 lg:px-14">
          <div className="grid grid-cols-2 sm:grid-cols-5 border-l border-blue-300/12">
            {SUPPORTED_TARGETS.map((target, idx) => (
              <div
                key={target}
                data-aos="fade-up"
                data-aos-delay={(idx % 5) * 50}
                className="group relative h-20 sm:h-24 px-5 flex items-center justify-center border-r border-b border-blue-300/12 text-slate-300/80 hover:text-white hover:bg-blue-500/[0.06] transition-colors"
              >
                <span className="font-display text-sm sm:text-base font-semibold tracking-tight">
                  {target}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-600 group-hover:text-sky-400 absolute top-3 right-3 transition-colors" />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 3: CURATED SUBDOMAIN DISCOVERY SHOWCASE (Mixed Cobalt / Periwinkle / White Cards) */}
      <section id="showcase-domains" className="py-20 sm:py-24 px-5 sm:px-8 lg:px-14 border-b border-blue-300/12">
        <div className="max-w-[1280px] mx-auto space-y-10">
          <div data-aos="fade-up" className="text-center max-w-2xl mx-auto space-y-3">
            <h2
              className="font-display text-3xl sm:text-5xl font-semibold text-white leading-[1.08]"
              style={{ textWrap: 'balance' }}
            >
              Subdomain pilihan, kemungkinan tanpa batas
            </h2>
            <p className="text-sm sm:text-base text-slate-400 leading-relaxed">
              Inspirasi nama bersih yang lolos filter kebijakan shrtdomain dan siap dihubungkan ke
              proyek Anda berikutnya.
            </p>
          </div>

          {/* Interactive Category Tabs */}
          <div data-aos="fade-up" data-aos-delay="60" className="flex flex-wrap items-center justify-center gap-2">
            {SHOWCASE_CATEGORIES.map((cat) => {
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#050816]'
                      : 'bg-[#0B1024] text-slate-300 hover:text-white border border-blue-300/15 hover:border-blue-300/30'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {/* High-Contrast Mixed Surface Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {visibleShowcase.map((item, idx) => {
              const isCobalt = item.surface === 'cobalt';
              const isPeriwinkle = item.surface === 'periwinkle';
              return (
                <div
                  key={item.prefix}
                  data-aos="fade-up"
                  data-aos-delay={(idx % 3) * 70}
                  className={`rounded-2xl p-6 flex flex-col justify-between min-h-[250px] transition-transform duration-150 hover:-translate-y-0.5 ${
                    isCobalt
                      ? 'cobalt-card-bg text-white border border-blue-300/25 shadow-lg shadow-blue-950/40'
                      : isPeriwinkle
                      ? 'bg-[#DCE3FF] text-[#050816] border border-blue-200'
                      : 'bg-white text-[#050816] border border-slate-200'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span
                        className={
                          isCobalt
                            ? 'text-blue-100/90'
                            : isPeriwinkle
                            ? 'text-[#1E3A8A]'
                            : 'text-slate-500'
                        }
                      >
                        {item.category}
                      </span>
                      <span
                        className={
                          isCobalt
                            ? 'text-sky-200'
                            : isPeriwinkle
                            ? 'text-[#1D4ED8] font-semibold'
                            : 'text-[#2563EB] font-semibold'
                        }
                      >
                        Siap Cek
                      </span>
                    </div>

                    <div className="space-y-2 pt-2">
                      <div className="font-display text-2xl sm:text-3xl font-bold tracking-tight break-all">
                        {item.prefix}
                        <span
                          className={
                            isCobalt
                              ? 'text-sky-200 font-medium text-lg sm:text-xl'
                              : 'text-[#2563EB] font-medium text-lg sm:text-xl'
                          }
                        >
                          .{rootDomain}
                        </span>
                      </div>
                      <p
                        className={`text-xs sm:text-sm leading-relaxed ${
                          isCobalt
                            ? 'text-blue-100/85'
                            : isPeriwinkle
                            ? 'text-slate-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {item.tagline}
                      </p>
                    </div>
                  </div>

                  <div
                    className={`pt-5 mt-6 border-t flex items-center justify-between gap-3 ${
                      isCobalt
                        ? 'border-white/20'
                        : isPeriwinkle
                        ? 'border-[#1E3A8A]/15'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div
                        className={`text-[11px] ${
                          isCobalt ? 'text-blue-100/75' : 'text-slate-500'
                        }`}
                      >
                        {item.tierLabel}
                      </div>
                      <div className="font-mono text-sm font-bold tabular-nums">Rp 0</div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSearchSubdomain(item.prefix)}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                        isCobalt
                          ? 'bg-white text-[#050816] hover:bg-blue-50'
                          : isPeriwinkle
                          ? 'bg-[#091230] text-white hover:bg-[#132252]'
                          : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                      }`}
                    >
                      Cek &amp; Klaim
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 4: 6-BLOCK ASYMMETRIC MIXED-SURFACE BENTO GRID ("A smarter way...") */}
      <section className="py-20 sm:py-24 px-5 sm:px-8 lg:px-14 border-b border-blue-300/12">
        <div className="max-w-[1280px] mx-auto space-y-12">
          <div data-aos="fade-up" className="text-center max-w-2xl mx-auto space-y-3">
            <h2
              className="font-display text-3xl sm:text-5xl font-semibold text-white leading-[1.08]"
              style={{ textWrap: 'balance' }}
            >
              Cara lebih cerdas memiliki &amp; mengelola subdomain
            </h2>
            <p className="text-sm sm:text-base text-slate-400 leading-relaxed">
              Setiap fitur dirancang agar propagasi DNS bersih, cepat, dan aman dari bentrok
              routing maupun penyalahgunaan merek.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Large Featured Cobalt Block (Left, 5 cols, spans 2 rows on desktop) */}
            <div
              data-aos="fade-up"
              data-aos-delay="40"
              className="lg:col-span-5 lg:row-span-2 rounded-2xl cobalt-card-bg border border-blue-300/25 p-7 sm:p-8 flex flex-col justify-between space-y-8 text-white"
            >
              <div className="space-y-3">
                <h3 className="font-display text-2xl sm:text-3xl font-semibold leading-tight">
                  Validasi nama &amp; proteksi merek otomatis
                </h3>
                <p className="text-sm text-blue-100/85 leading-relaxed">
                  Setiap pencarian dan pendaftaran diperiksa otomatis terhadap daftar larangan
                  platform pembayaran, pinjol, bank, perusahaan besar, toko online, dan brand{' '}
                  <span className="font-mono text-white">shrt</span>.
                </p>
              </div>

              {/* Miniature Review List matching reference */}
              <div className="space-y-2.5 pt-2">
                <div className="px-4 py-3 rounded-xl bg-white text-[#050816] flex items-center justify-between gap-2 text-xs font-mono shadow-md">
                  <span className="font-semibold truncate">velora.{rootDomain}</span>
                  <span className="text-emerald-600 font-semibold shrink-0">Lolos</span>
                </div>
                <div className="px-4 py-3 rounded-xl bg-white text-[#050816] flex items-center justify-between gap-2 text-xs font-mono shadow-md">
                  <span className="font-semibold truncate">lumora.{rootDomain}</span>
                  <span className="text-emerald-600 font-semibold shrink-0">Lolos</span>
                </div>
                <div className="px-4 py-3 rounded-xl bg-white text-[#050816] flex items-center justify-between gap-2 text-xs font-mono shadow-md">
                  <span className="font-semibold truncate">orbitly.{rootDomain}</span>
                  <span className="text-emerald-600 font-semibold shrink-0">Lolos</span>
                </div>
                <div className="px-4 py-3 rounded-xl bg-[#091230]/75 text-blue-100 border border-white/15 flex items-center justify-between gap-2 text-xs font-mono">
                  <span className="truncate line-through opacity-75">
                    gopay-promo.{rootDomain}
                  </span>
                  <span className="text-rose-300 shrink-0">Ditolak</span>
                </div>
              </div>
            </div>

            {/* Crisp White Card (Top Middle, 4 cols) */}
            <div
              data-aos="fade-up"
              data-aos-delay="100"
              className="lg:col-span-4 rounded-2xl bg-white text-[#050816] p-7 flex flex-col justify-between space-y-6"
            >
              <div className="space-y-2.5">
                <h3 className="font-display text-xl sm:text-2xl font-semibold">
                  Harga transparan
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Mulai dari 1 subdomain gratis selamanya. Upgrade ke kuota tanpa batas hanya Rp
                  10.000/bulan kapan pun dibutuhkan.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-between text-xs font-mono">
                <span className="text-slate-600">Pro Unlimited</span>
                <span className="font-bold text-[#2563EB] tabular-nums">Rp 10.000/bln</span>
              </div>
            </div>

            {/* Midnight Navy Card (Top Right, 3 cols) */}
            <div
              data-aos="fade-up"
              data-aos-delay="160"
              className="lg:col-span-3 rounded-2xl bg-[#0B1024] border border-blue-300/15 p-7 flex flex-col justify-between space-y-6"
            >
              <div className="space-y-2.5">
                <h3 className="font-display text-xl font-semibold text-white">Token API Aman</h3>
                <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                  Otomatis aktif saat login Google dengan validasi kuota &amp; proteksi anti-abuse.
                </p>
              </div>
              <div className="px-3 py-2 rounded-lg bg-[#050816] border border-blue-300/15 font-mono text-[11px] text-sky-300 truncate">
                X-Shrtdomain-Token: Aktif
              </div>
            </div>

            {/* Bottom Row under right 7 cols: 3 balanced Midnight Navy cards */}
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div
                data-aos="fade-up"
                data-aos-delay="100"
                className="rounded-2xl bg-[#0B1024] border border-blue-300/15 p-6 flex flex-col justify-between space-y-5"
              >
                <div className="space-y-2">
                  <h3 className="font-display text-lg font-semibold text-white">
                    DNS Only Hosting
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Record A &amp; CNAME milik Anda langsung menembus ke server hosting/VPS tanpa
                    dicegat halaman parking.
                  </p>
                </div>
                <div className="font-mono text-[11px] text-emerald-400">
                  Mode: DNS Only Langsung
                </div>
              </div>

              <div
                data-aos="fade-up"
                data-aos-delay="160"
                className="rounded-2xl bg-[#0B1024] border border-blue-300/15 p-6 flex flex-col justify-between space-y-5"
              >
                <div className="space-y-2">
                  <h3 className="font-display text-lg font-semibold text-white">
                    TXT Auto 64 Jam
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Record verifikasi seperti <span className="font-mono text-white">_verify</span>{' '}
                    disimpan persis tanpa imbuhan domain &amp; dibersihkan otomatis.
                  </p>
                </div>
                <div className="font-mono text-[11px] text-amber-300">Auto-cleanup 64 Jam</div>
              </div>

              <div
                data-aos="fade-up"
                data-aos-delay="220"
                className="rounded-2xl bg-[#0B1024] border border-blue-300/15 p-6 flex flex-col justify-between space-y-5"
              >
                <div className="space-y-2">
                  <h3 className="font-display text-lg font-semibold text-white">
                    Cek Berbasis Akun
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Subdomain yang belum terhubung ke akun mana pun langsung berstatus tersedia
                    untuk Anda klaim.
                  </p>
                </div>
                <div className="font-mono text-[11px] text-sky-300">Status Real-Time</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 5: PRICING & COMPARISON MATRIX */}
      <section className="py-20 sm:py-24 px-5 sm:px-8 lg:px-14 border-b border-blue-300/12">
        <div className="max-w-[1280px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          <div data-aos="fade-up" className="lg:col-span-5 space-y-6">
            <div className="space-y-3">
              <div className="text-xs font-mono text-sky-400">Kuota &amp; Paket</div>
              <h2
                className="font-display text-3xl sm:text-4xl font-semibold text-white leading-[1.08]"
                style={{ textWrap: 'balance' }}
              >
                Mulai gratis, tingkatkan kapan saja.
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                Setiap akun Google mendapatkan 1 subdomain gratis selamanya. Butuh banyak proyek
                sekaligus? Aktifkan Pro Unlimited Rp 10.000/bulan.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="p-6 rounded-2xl bg-[#0B1024] border border-blue-300/15 flex flex-col justify-between space-y-5">
                <div className="space-y-2">
                  <div className="text-xs text-slate-400">Untuk proyek personal</div>
                  <div className="text-sm font-semibold text-white">Starter Gratis</div>
                  <div className="text-3xl font-bold font-mono tabular-nums text-white pt-1">
                    Rp 0
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    1 subdomain aktif, record A/CNAME/TXT, dan Personal API Token.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onNavigateToCheck}
                  className="w-full py-2.5 px-3 text-xs font-semibold text-white bg-[#131C3D] hover:bg-[#1B2754] border border-blue-300/20 rounded-lg transition-colors whitespace-nowrap"
                >
                  Cek Subdomain
                </button>
              </div>

              <div className="p-6 rounded-2xl cobalt-card-bg border border-blue-300/30 flex flex-col justify-between space-y-5 text-white">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 text-xs text-sky-200">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Untuk tim &amp; multi-proyek</span>
                  </div>
                  <div className="text-sm font-semibold text-white">Pro Unlimited</div>
                  <div className="text-3xl font-bold font-mono tabular-nums text-white pt-1">
                    Rp 10.000
                    <span className="text-xs font-normal text-blue-100/80">/bln</span>
                  </div>
                  <p className="text-xs text-blue-100/85 leading-relaxed">
                    Subdomain tanpa batas, manajemen DNS penuh, dan prioritas propagasi.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenUpgradeModal}
                  className="w-full py-2.5 px-3 text-xs font-semibold text-[#050816] bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  Upgrade Unlimited
                </button>
              </div>
            </div>
          </div>

          <div
            data-aos="fade-up"
            data-aos-delay="100"
            className="lg:col-span-7 rounded-2xl bg-[#0B1024] border border-blue-300/15 overflow-hidden"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-blue-300/12 bg-[#070B1E] text-xs font-medium text-slate-400">
                    <th className="py-3.5 px-5">Fitur Platform</th>
                    <th className="py-3.5 px-4 text-center">Starter Gratis</th>
                    <th className="py-3.5 px-4 text-center text-sky-400">Pro Unlimited</th>
                    <th className="py-3.5 px-5 text-center">Registrar Lain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-300/10 text-slate-200">
                  <tr>
                    <td className="py-3.5 px-5">WHOIS Privacy Protection</td>
                    <td className="py-3.5 px-4 text-center">
                      <Check className="w-4 h-4 mx-auto text-emerald-400" />
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <Check className="w-4 h-4 mx-auto text-emerald-400" />
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <X className="w-4 h-4 mx-auto text-slate-600" />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5">DNS Only Anti-Bentrok Hosting &amp; VPS</td>
                    <td className="py-3.5 px-4 text-center">
                      <Check className="w-4 h-4 mx-auto text-emerald-400" />
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <Check className="w-4 h-4 mx-auto text-emerald-400" />
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <X className="w-4 h-4 mx-auto text-slate-600" />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5">shrtdomain DNS (A, AAAA, CNAME, TXT 64 Jam)</td>
                    <td className="py-3.5 px-4 text-center">
                      <Check className="w-4 h-4 mx-auto text-emerald-400" />
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <Check className="w-4 h-4 mx-auto text-emerald-400" />
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <X className="w-4 h-4 mx-auto text-slate-600" />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5">Personal API Security Token Guard</td>
                    <td className="py-3.5 px-4 text-center">
                      <Check className="w-4 h-4 mx-auto text-emerald-400" />
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <Check className="w-4 h-4 mx-auto text-emerald-400" />
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <X className="w-4 h-4 mx-auto text-slate-600" />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5">Filter Bank, Pinjol, E-Commerce &amp; Merek</td>
                    <td className="py-3.5 px-4 text-center">
                      <Check className="w-4 h-4 mx-auto text-emerald-400" />
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <Check className="w-4 h-4 mx-auto text-emerald-400" />
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <X className="w-4 h-4 mx-auto text-slate-600" />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5">Kuota Subdomain Aktif</td>
                    <td className="py-3.5 px-4 text-center font-mono tabular-nums">1 Domain</td>
                    <td className="py-3.5 px-4 text-center font-mono font-semibold text-white">
                      Unlimited
                    </td>
                    <td className="py-3.5 px-5 text-center text-slate-500">Berbayar</td>
                  </tr>
                  <tr className="bg-[#070B1E] font-semibold">
                    <td className="py-4 px-5 text-white">Biaya Bulanan</td>
                    <td className="py-4 px-4 text-center font-mono tabular-nums text-emerald-400">
                      Rp 0
                    </td>
                    <td className="py-4 px-4 text-center font-mono tabular-nums text-white">
                      Rp 10.000/bln
                    </td>
                    <td className="py-4 px-5 text-center font-mono tabular-nums text-slate-500">
                      Rp 165.000+
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 6: FAQ ACCORDION */}
      <section className="py-20 sm:py-24 px-5 sm:px-8 lg:px-14 border-b border-blue-300/12">
        <div className="max-w-[1280px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14">
          <div data-aos="fade-up" className="lg:col-span-4 space-y-2.5">
            <div className="text-xs font-mono text-sky-400">Pertanyaan Umum</div>
            <h2
              className="font-display text-3xl sm:text-4xl font-semibold text-white leading-tight"
              style={{ textWrap: 'balance' }}
            >
              Hal yang sering ditanyakan
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Ringkasan cara kerja ketersediaan akun, mode DNS Only, token keamanan, serta kebijakan
              nama subdomain.
            </p>
          </div>

          <div
            data-aos="fade-up"
            data-aos-delay="80"
            className="lg:col-span-8 divide-y divide-blue-300/12 border-t border-b border-blue-300/12"
          >
            {FAQS.map((item, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div key={idx} className="py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 text-left text-sm sm:text-base font-medium text-white hover:text-blue-200 transition-colors py-1"
                  >
                    <span>{item.q}</span>
                    {isOpen ? (
                      <Minus className="w-4 h-4 shrink-0 text-sky-400" />
                    ) : (
                      <Plus className="w-4 h-4 shrink-0 text-slate-500" />
                    )}
                  </button>
                  {isOpen && (
                    <p className="mt-2.5 text-sm text-slate-400 leading-relaxed pr-8">{item.a}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 7: CLOSING CTA BANNER */}
      <section className="py-20 sm:py-24 px-5 sm:px-8 lg:px-14 bg-[#070B1E]">
        <div
          data-aos="fade-up"
          className="max-w-[1280px] mx-auto rounded-3xl cobalt-card-bg border border-blue-300/25 p-8 sm:p-12 flex flex-col md:flex-row md:items-center justify-between gap-8"
        >
          <div className="space-y-2.5 max-w-xl">
            <div className="text-xs font-mono text-sky-200">Siap dalam 10 detik</div>
            <h2
              className="font-display text-3xl sm:text-5xl font-semibold text-white leading-[1.06]"
              style={{ textWrap: 'balance' }}
            >
              Amankan nama subdomain .{rootDomain} Anda hari ini.
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onNavigateToCheck}
              className="inline-flex items-center gap-2 px-6 py-3.5 bg-white text-[#050816] text-xs font-semibold rounded-xl hover:bg-blue-50 transition-colors whitespace-nowrap"
            >
              <span>Cek Ketersediaan Subdomain</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onNavigateToConsole}
              className="inline-flex items-center gap-2 px-5 py-3.5 bg-[#091230]/75 text-white border border-white/20 text-xs font-semibold rounded-xl hover:bg-[#091230] transition-colors whitespace-nowrap"
            >
              <span>Buka Dashboard</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
