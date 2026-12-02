import React, { useState, useEffect } from 'react';
import {
  Search,
  CheckCircle2,
  ShieldAlert,
  AlertTriangle,
  ExternalLink,
  KeyRound,
  ArrowRight,
  Server,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db, apiUrl, safeJson } from '../firebase';
import { validateSubdomainName } from '../domainPolicy';
import { PrimaryRecordType, SubdomainDoc } from '../types';

interface CheckSubdomainPageProps {
  rootDomain: string;
  initialQuery: string;
  userEmail: string | null | undefined;
  userPlan: 'free' | 'unlimited';
  userSubdomains: SubdomainDoc[];
  personalApiToken: string;
  onClaimSubdomain: (params: {
    prefix: string;
    recordType: PrimaryRecordType;
    targetValue: string;
    proxied: boolean;
  }) => Promise<{ success: boolean; message: string }>;
  onOpenUpgradeModal: () => void;
  onLoginGoogle: () => void;
  onVisitDomain: (domainPrefix: string) => void;
}

const QUICK_TESTS = [
  { label: 'karya-studio', hint: 'Tersedia', tone: 'safe' as const },
  { label: 'gopay-promo', hint: 'Pembayaran', tone: 'blocked' as const },
  { label: 'kredivo-cepat', hint: 'Pinjol', tone: 'blocked' as const },
  { label: 'klikbca-login', hint: 'Bank', tone: 'blocked' as const },
  { label: 'shopee-diskon', hint: 'Toko Online', tone: 'blocked' as const },
  { label: 'shrt-official', hint: 'Brand shrt', tone: 'blocked' as const },
];

export const CheckSubdomainPage: React.FC<CheckSubdomainPageProps> = ({
  rootDomain,
  initialQuery,
  userEmail,
  userPlan,
  userSubdomains,
  personalApiToken,
  onClaimSubdomain,
  onOpenUpgradeModal,
  onLoginGoogle,
  onVisitDomain,
}) => {
  const [queryText, setQueryText] = useState(initialQuery || '');
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<{
    subdomain: string;
    fullDomain: string;
    available: boolean;
    policyAllowed: boolean;
    category?: string;
    matchedKeyword?: string;
    reason: string;
  } | null>(null);

  const [recordType, setRecordType] = useState<PrimaryRecordType>('CNAME');
  const [targetValue, setTargetValue] = useState('parking');
  const [claiming, setClaiming] = useState(false);
  const [claimResult, setClaimResult] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const runCheck = async (rawInput: string) => {
    const escapedRoot = rootDomain.replace(/\./g, '\\.');
    const cleanInput = rawInput
      .trim()
      .toLowerCase()
      .replace(new RegExp(`\\.${escapedRoot}$`, 'i'), '');

    if (!cleanInput) return;

    setChecking(true);
    setClaimResult(null);

    const localPolicy = validateSubdomainName(cleanInput);
    const fullDomain = `${cleanInput}.${rootDomain}`;

    if (!localPolicy.allowed) {
      setCheckResult({
        subdomain: cleanInput,
        fullDomain,
        available: false,
        policyAllowed: false,
        category: localPolicy.category,
        matchedKeyword: localPolicy.matchedKeyword,
        reason: localPolicy.reason,
      });
      setChecking(false);
      return;
    }

    try {
      const res = await fetch(apiUrl('/api/dns/check'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subdomain: cleanInput }),
      });
      const { data } = await safeJson<{
        policyAllowed?: boolean;
        category?: string;
        matchedKeyword?: string;
        reason?: string;
      }>(res);

      if (data && data.policyAllowed === false) {
        setCheckResult({
          subdomain: cleanInput,
          fullDomain,
          available: false,
          policyAllowed: false,
          category: data.category,
          matchedKeyword: data.matchedKeyword,
          reason: data.reason || 'Subdomain tidak memenuhi kebijakan platform.',
        });
        setChecking(false);
        return;
      }

      let linkedToAccount = userSubdomains.some(
        (s) =>
          (s.subdomain.toLowerCase() === cleanInput || s.fullDomain.toLowerCase() === fullDomain) &&
          Boolean(s.ownerId)
      );

      if (!linkedToAccount) {
        const docId = `${cleanInput}-${rootDomain.replace(/[^a-z0-9]/g, '-')}`.slice(0, 120);
        try {
          const snap = await getDoc(doc(db, 'subdomains', docId));
          if (snap.exists()) {
            const existingData = snap.data() as { ownerId?: string };
            if (existingData.ownerId && String(existingData.ownerId).trim().length > 0) {
              linkedToAccount = true;
            }
          }
        } catch {
          // Fallback gracefully
        }
      }

      const isAvailable = !linkedToAccount;
      setCheckResult({
        subdomain: cleanInput,
        fullDomain,
        available: isAvailable,
        policyAllowed: true,
        reason: linkedToAccount
          ? `${fullDomain} sudah terhubung ke akun pengguna lain.`
          : `${fullDomain} belum terhubung ke akun mana pun — tersedia dan siap Anda klaim sekarang.`,
      });
    } catch {
      let linkedToAccount = userSubdomains.some(
        (s) =>
          (s.subdomain.toLowerCase() === cleanInput || s.fullDomain.toLowerCase() === fullDomain) &&
          Boolean(s.ownerId)
      );
      if (!linkedToAccount) {
        const docId = `${cleanInput}-${rootDomain.replace(/[^a-z0-9]/g, '-')}`.slice(0, 120);
        try {
          const snap = await getDoc(doc(db, 'subdomains', docId));
          if (snap.exists() && snap.data()?.ownerId) {
            linkedToAccount = true;
          }
        } catch {
          // Ignore error
        }
      }
      setCheckResult({
        subdomain: cleanInput,
        fullDomain,
        available: !linkedToAccount,
        policyAllowed: true,
        reason: linkedToAccount
          ? `${fullDomain} sudah terhubung ke akun pengguna lain.`
          : `${fullDomain} belum terhubung ke akun mana pun — tersedia di shrtdomain DNS.`,
      });
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (initialQuery) {
      setQueryText(initialQuery);
      runCheck(initialQuery);
    }
  }, [initialQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runCheck(queryText);
  };

  const handleDirectClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkResult || !checkResult.available) return;

    setClaiming(true);
    setClaimResult(null);
    const res = await onClaimSubdomain({
      prefix: checkResult.subdomain,
      recordType,
      targetValue: targetValue.trim() || 'parking',
      proxied: false,
    });
    setClaimResult({
      type: res.success ? 'success' : 'error',
      text: res.message,
    });
    if (res.success) {
      setCheckResult({
        ...checkResult,
        available: false,
        reason: `${checkResult.fullDomain} berhasil didaftarkan ke akun Anda.`,
      });
    }
    setClaiming(false);
  };

  const hasReachedFreeQuota = userPlan === 'free' && userSubdomains.length >= 1;

  return (
    <div className="min-h-[82vh] bg-[#050816] text-[#F4F7FF]">
      {/* Luminous Sapphire Aurora Search Header (matching Landing Page hero) */}
      <section className="aurora-hero-bg border-b border-blue-200/15 py-14 sm:py-20 px-5 sm:px-8 lg:px-14">
        <div data-aos="fade-up" className="max-w-3xl mx-auto text-center space-y-6">
          <div className="inline-flex items-center gap-2 text-xs font-mono text-blue-100/85">
            <span>.{rootDomain}</span>
            <span aria-hidden="true">·</span>
            <span>Cek Ketersediaan Akun &amp; Validasi Kebijakan</span>
          </div>

          <h1
            className="font-display text-3xl sm:text-5xl font-semibold text-white leading-[1.06]"
            style={{ textWrap: 'balance' }}
          >
            Temukan &amp; klaim <span className="text-sky-300">subdomain terbaikmu.</span>
          </h1>

          <p className="text-sm sm:text-base text-blue-100/85 max-w-2xl mx-auto leading-relaxed">
            Subdomain yang belum terhubung ke akun mana pun otomatis berstatus{' '}
            <strong className="text-white font-semibold">tersedia</strong>. Nama platform
            pembayaran, pinjol, bank, perusahaan besar, toko online, serta brand{' '}
            <span className="font-mono text-white">shrt</span> diblokir otomatis.
          </p>

          {/* Frosted Glass White Search Input matching Landing Page */}
          <form
            data-aos="fade-up"
            data-aos-delay="80"
            onSubmit={handleSearchSubmit}
            className="max-w-2xl mx-auto p-2 rounded-2xl frosted-search-frame backdrop-blur-md"
          >
            <div className="bg-white rounded-xl flex flex-col sm:flex-row sm:items-center p-1.5 gap-2">
              <div className="flex items-center flex-1 pl-3 pr-2 py-2 min-w-0">
                <Search className="w-4 h-4 text-slate-400 shrink-0 mr-3" />
                <input
                  type="text"
                  value={queryText}
                  onChange={(e) => setQueryText(e.target.value)}
                  placeholder="Ketik nama subdomain (contoh: karya-studio, velora)"
                  className="w-full text-sm sm:text-base font-mono bg-transparent text-[#050816] placeholder:text-slate-400 focus:outline-none min-w-0"
                />
                <span className="font-mono text-xs sm:text-sm text-slate-500 pl-3 border-l border-slate-200 shrink-0">
                  .{rootDomain}
                </span>
              </div>
              <button
                type="submit"
                disabled={checking}
                className="px-5 py-3 sm:py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-50 transition-colors inline-flex items-center justify-center gap-2 shrink-0 whitespace-nowrap"
              >
                <span>{checking ? 'Memeriksa...' : 'Cek Domain'}</span>
                {!checking && <ArrowRight className="w-4 h-4" />}
              </button>
            </div>
          </form>

          {/* Quick Policy & Availability Tests */}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs">
            <span className="text-blue-100/75 mr-1">Uji cepat:</span>
            {QUICK_TESTS.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setQueryText(item.label);
                  runCheck(item.label);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/14 hover:bg-white/24 border border-white/20 rounded-md font-mono text-white transition-colors"
              >
                <span>{item.label}</span>
                <span className={item.tone === 'safe' ? 'text-sky-200' : 'text-rose-200'}>
                  · {item.hint}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Result Section — Matching exact Landing Page Cobalt / Periwinkle / Crisp White Card System */}
      <section className="max-w-3xl mx-auto py-10 sm:py-14 px-5 sm:px-8">
        {checkResult ? (
          <div
            data-aos="fade-up"
            className="rounded-2xl overflow-hidden shadow-2xl shadow-blue-950/50 border border-blue-200/20"
          >
            {/* Top Showcase Banner — Cobalt for Available, Crisp White for Taken/Blocked */}
            <div
              className={`p-6 sm:p-8 ${
                checkResult.available && checkResult.policyAllowed
                  ? 'cobalt-card-bg text-white'
                  : !checkResult.policyAllowed
                  ? 'bg-white text-[#050816]'
                  : 'bg-[#DCE3FF] text-[#050816]'
              }`}
            >
              <div className="flex items-center justify-between gap-3 text-xs font-mono mb-4">
                <span
                  className={
                    checkResult.available && checkResult.policyAllowed
                      ? 'text-blue-100/90'
                      : !checkResult.policyAllowed
                      ? 'text-rose-600 font-semibold'
                      : 'text-[#1E3A8A] font-semibold'
                  }
                >
                  {!checkResult.policyAllowed
                    ? 'Kebijakan Keamanan · Ditolak'
                    : checkResult.available
                    ? 'Subdomain Tersedia · Siap Klaim'
                    : 'Sudah Terhubung ke Akun'}
                </span>

                {checkResult.policyAllowed && (
                  <button
                    type="button"
                    onClick={() => onVisitDomain(checkResult.subdomain)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      checkResult.available
                        ? 'bg-white/15 hover:bg-white/25 text-white border border-white/25'
                        : 'bg-[#091230] hover:bg-[#132252] text-white'
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Lihat Status</span>
                  </button>
                )}
              </div>

              <div className="flex items-start gap-3">
                {!checkResult.policyAllowed ? (
                  <ShieldAlert className="w-6 h-6 text-rose-600 shrink-0 mt-1" />
                ) : checkResult.available ? (
                  <CheckCircle2 className="w-6 h-6 text-sky-200 shrink-0 mt-1" />
                ) : (
                  <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-1" />
                )}
                <div className="space-y-1.5 min-w-0">
                  <div className="font-display text-2xl sm:text-4xl font-bold tracking-tight break-all">
                    {checkResult.subdomain}
                    <span
                      className={
                        checkResult.available && checkResult.policyAllowed
                          ? 'text-sky-200 font-medium'
                          : 'text-[#2563EB] font-medium'
                      }
                    >
                      .{rootDomain}
                    </span>
                  </div>
                  <p
                    className={`text-xs sm:text-sm leading-relaxed ${
                      checkResult.available && checkResult.policyAllowed
                        ? 'text-blue-100/90'
                        : 'text-slate-600'
                    }`}
                  >
                    {checkResult.reason}
                  </p>
                </div>
              </div>
            </div>

            {/* Bottom Crisp Pure White Action Panel */}
            {(claimResult || (checkResult.available && checkResult.policyAllowed)) && (
              <div className="bg-white text-[#050816] p-6 sm:p-8 space-y-6">
                {claimResult && (
                  <div
                    className={`p-4 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      claimResult.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    <span className="font-medium leading-relaxed">{claimResult.text}</span>
                    {claimResult.type === 'success' && (
                      <button
                        type="button"
                        onClick={() => onVisitDomain(checkResult.subdomain)}
                        className="px-4 py-2 bg-[#091230] text-white font-semibold text-xs rounded-lg hover:bg-[#132252] transition-colors shrink-0 whitespace-nowrap"
                      >
                        Lihat Halaman Domain
                      </button>
                    )}
                  </div>
                )}

                {checkResult.available && checkResult.policyAllowed && (
                  <div>
                    {!userEmail ? (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <span className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                          Masuk dengan akun Google untuk mengaktifkan Personal Security Token dan
                          mendaftarkan subdomain ini secara instan.
                        </span>
                        <button
                          type="button"
                          onClick={onLoginGoogle}
                          className="px-5 py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] transition-colors whitespace-nowrap shrink-0"
                        >
                          Masuk dengan Google
                        </button>
                      </div>
                    ) : hasReachedFreeQuota ? (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <span className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                          Kuota 1 subdomain gratis sudah terpakai (
                          <span className="font-mono font-semibold text-[#050816]">
                            {userSubdomains[0]?.fullDomain}
                          </span>
                          ). Upgrade Rp 10.000/bulan untuk membuat subdomain tanpa batas.
                        </span>
                        <button
                          type="button"
                          onClick={onOpenUpgradeModal}
                          className="px-5 py-2.5 bg-[#2563EB] text-white text-xs font-semibold rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0"
                        >
                          Upgrade Rp 10.000/bln
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleDirectClaim} className="space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 text-xs font-mono text-slate-600">
                          <span className="inline-flex items-center gap-1.5">
                            <KeyRound className="w-3.5 h-3.5 text-[#2563EB]" />
                            <span>
                              Token:{' '}
                              <strong className="text-[#050816]">
                                {personalApiToken
                                  ? `${personalApiToken.slice(0, 14)}...`
                                  : 'Menyiapkan...'}
                              </strong>
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-[#1D4ED8] font-medium">
                            <Server className="w-3.5 h-3.5" />
                            <span>DNS Only (Langsung ke Server Hosting / VPS)</span>
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                          <div className="sm:col-span-3">
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                              Tipe Record
                            </label>
                            <select
                              value={recordType}
                              onChange={(e) => setRecordType(e.target.value as PrimaryRecordType)}
                              className="w-full px-3.5 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                            >
                              <option value="CNAME">CNAME</option>
                              <option value="A">A (IPv4)</option>
                              <option value="AAAA">AAAA (IPv6)</option>
                              <option value="TXT">TXT</option>
                            </select>
                          </div>

                          <div className="sm:col-span-6">
                            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                              Target CNAME / IP (Opsional)
                            </label>
                            <input
                              type="text"
                              value={targetValue === 'parking' ? '' : targetValue}
                              onChange={(e) => setTargetValue(e.target.value || 'parking')}
                              placeholder="Kosongkan = Wildcard Parking"
                              className="w-full px-3.5 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <button
                              type="submit"
                              disabled={claiming}
                              className="w-full py-2.5 px-4 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-50 transition-colors whitespace-nowrap"
                            >
                              {claiming ? 'Proses...' : 'Daftarkan Sekarang'}
                            </button>
                          </div>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Same 3-surface Landing Page Card Trio when idle */
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div
              data-aos="fade-up"
              data-aos-delay="0"
              className="p-6 rounded-2xl cobalt-card-bg border border-blue-300/25 text-white space-y-2.5"
            >
              <div className="font-display text-lg font-semibold">Berbasis Kepemilikan Akun</div>
              <p className="text-xs text-blue-100/85 leading-relaxed">
                Selama subdomain belum terhubung ke akun mana pun, domain tersebut otomatis
                berstatus tersedia untuk diklaim.
              </p>
            </div>
            <div
              data-aos="fade-up"
              data-aos-delay="80"
              className="p-6 rounded-2xl bg-[#DCE3FF] border border-blue-200 text-[#050816] space-y-2.5"
            >
              <div className="font-display text-lg font-semibold">Filter Merek &amp; Anti-Abuse</div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Menolak nama platform pembayaran, pinjol, bank, perusahaan besar, toko online, serta
                brand shrt / shrtdomain.
              </p>
            </div>
            <div
              data-aos="fade-up"
              data-aos-delay="160"
              className="p-6 rounded-2xl bg-white border border-slate-200 text-[#050816] space-y-2.5"
            >
              <div className="font-display text-lg font-semibold">DNS Only Anti-Bentrok</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Record A &amp; CNAME milik Anda langsung diarahkan ke Cloud Hosting, Netlify, atau
                VPS tanpa terhalang halaman parking.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
