import React, { useEffect, useState } from 'react';
import { Globe, CheckCircle2, AlertCircle, ArrowLeft, ArrowUpRight, RefreshCw } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { SubdomainDoc } from '../types';

interface SubdomainVisitPageProps {
  domainQuery: string;
  rootDomain: string;
  onConnectNow: (sub: SubdomainDoc | null) => void;
  onRegisterNow: (prefix: string) => void;
  onBackHome: () => void;
}

export const SubdomainVisitPage: React.FC<SubdomainVisitPageProps> = ({
  domainQuery,
  rootDomain,
  onConnectNow,
  onRegisterNow,
  onBackHome,
}) => {
  const [loading, setLoading] = useState(true);
  const [subdomainDoc, setSubdomainDoc] = useState<SubdomainDoc | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const escapedRoot = rootDomain.replace(/\./g, '\\.');
  const cleanPrefix = domainQuery
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .split('/')[0]
    .replace(new RegExp(`\\.${escapedRoot}$`, 'i'), '');

  const fullDomain = cleanPrefix ? `${cleanPrefix}.${rootDomain}` : rootDomain;
  const docId = `${cleanPrefix}-${rootDomain.replace(/[^a-z0-9]/g, '-')}`.slice(0, 120);

  useEffect(() => {
    let active = true;
    async function lookupDomain() {
      if (!cleanPrefix) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setLookupError(null);
      try {
        const snap = await getDoc(doc(db, 'subdomains', docId));
        if (!active) return;
        if (snap.exists()) {
          const data = snap.data() as Omit<SubdomainDoc, 'id'>;
          if (data.ownerId && String(data.ownerId).trim().length > 0) {
            setSubdomainDoc({
              id: snap.id,
              ...data,
            });
          } else {
            setSubdomainDoc(null);
          }
        } else {
          setSubdomainDoc(null);
        }
      } catch (err) {
        console.error('Failed to lookup subdomain status from Firestore:', err);
        if (active) {
          setSubdomainDoc(null);
          setLookupError(
            err instanceof Error
              ? err.message
              : 'Gagal memuat status domain dari server database.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    lookupDomain();
    return () => {
      active = false;
    };
  }, [cleanPrefix, docId, reloadNonce]);

  // Exact suspended requirement: display ONLY the required suspension notice text
  if (!loading && subdomainDoc && subdomainDoc.status === 'suspended') {
    return (
      <main className="min-h-screen bg-[#050816] text-[#F4F7FF] flex items-center justify-center p-6 text-center">
        <p className="text-lg sm:text-xl font-medium text-white max-w-xl leading-relaxed">
          Domain ini tersuspend! Silahkan hubungi admin untuk pengajuan!
        </p>
      </main>
    );
  }

  const isEmptyTarget =
    !subdomainDoc?.targetValue ||
    subdomainDoc.targetValue === 'parking' ||
    subdomainDoc.targetValue === '0.0.0.0' ||
    subdomainDoc.targetValue === rootDomain ||
    subdomainDoc.targetValue === `parking.${rootDomain}`;

  return (
    <div className="min-h-screen bg-[#050816] aurora-hero-bg text-[#F4F7FF] flex flex-col justify-between p-5 sm:p-8 lg:p-14">
      <div className="max-w-3xl mx-auto w-full flex items-center justify-between pt-2">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-xs font-medium text-blue-100/80 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke shrtdomain</span>
        </button>
        <span className="font-mono text-xs text-blue-100/75">{rootDomain}</span>
      </div>

      <div className="max-w-xl mx-auto w-full my-auto py-12">
        {loading ? (
          <div className="p-10 bg-white text-[#050816] rounded-2xl shadow-2xl shadow-blue-950/50 text-center space-y-2">
            <div className="text-xs font-mono text-[#2563EB] font-semibold">{fullDomain}</div>
            <div className="text-sm text-slate-600">Memeriksa status domain...</div>
          </div>
        ) : lookupError ? (
          <div
            data-aos="fade-up"
            className="p-8 sm:p-10 bg-white text-[#050816] rounded-2xl shadow-2xl shadow-blue-950/50 text-center space-y-5"
          >
            <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6 text-amber-600" />
            </div>
            <div className="space-y-2">
              <div className="text-xs font-mono text-slate-500">{fullDomain}</div>
              <h1
                className="font-display text-2xl sm:text-3xl font-bold text-[#050816]"
                style={{ textWrap: 'balance' }}
              >
                Tidak dapat memeriksa status domain saat ini
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Koneksi ke database status domain terganggu. Silakan coba muat ulang beberapa saat lagi.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Coba Lagi</span>
            </button>
          </div>
        ) : !subdomainDoc ? (
          <div
            data-aos="fade-up"
            className="rounded-2xl overflow-hidden shadow-2xl shadow-blue-950/60 border border-white/20"
          >
            <div className="cobalt-card-bg p-8 sm:p-10 text-center text-white space-y-3">
              <div className="text-xs font-mono text-sky-200">
                Wildcard Parking · /parking/{cleanPrefix}
              </div>
              <h1
                className="font-display text-3xl sm:text-4xl font-bold text-white"
                style={{ textWrap: 'balance' }}
              >
                Domain belum kedaftar nih
              </h1>
            </div>
            <div className="bg-white text-[#050816] p-7 sm:p-8 text-center space-y-5">
              <p className="text-sm text-slate-600 leading-relaxed">
                Alamat <strong className="text-[#050816] font-mono">{fullDomain}</strong> belum
                terhubung ke akun mana pun sehingga masih tersedia untuk Anda klaim sekarang.
              </p>
              <a
                href={`https://${rootDomain}/?claim=${encodeURIComponent(cleanPrefix)}`}
                onClick={(e) => {
                  e.preventDefault();
                  onRegisterNow(cleanPrefix);
                }}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] transition-colors"
              >
                <span>Klaim Sekarang</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        ) : isEmptyTarget ? (
          <div
            data-aos="fade-up"
            className="rounded-2xl overflow-hidden shadow-2xl shadow-blue-950/60 border border-white/20"
          >
            <div className="cobalt-card-bg p-8 sm:p-10 text-center text-white space-y-3">
              <CheckCircle2 className="w-8 h-8 text-sky-200 mx-auto" />
              <div className="text-xs font-mono text-sky-200">
                Wildcard Parking · /parking/{cleanPrefix}
              </div>
              <h1
                className="font-display text-3xl sm:text-4xl font-bold text-white"
                style={{ textWrap: 'balance' }}
              >
                Domain kamu sudah aktif
              </h1>
            </div>
            <div className="bg-white text-[#050816] p-7 sm:p-8 text-center space-y-5">
              <p className="text-sm text-slate-600 leading-relaxed">
                <strong className="text-[#050816] font-mono">{fullDomain}</strong> sudah terdaftar,
                namun belum diarahkan ke IP VPS atau CNAME hosting Anda.
              </p>
              <button
                type="button"
                onClick={() => onConnectNow(subdomainDoc)}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#2563EB] text-white text-xs font-semibold rounded-lg hover:bg-[#1D4ED8] transition-colors"
              >
                <span>Hubungkan ke Hosting / DNS</span>
                <ArrowUpRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div
            data-aos="fade-up"
            className="rounded-2xl overflow-hidden shadow-2xl shadow-blue-950/60 border border-white/20"
          >
            <div className="bg-[#DCE3FF] text-[#050816] p-8 text-center space-y-2.5">
              <Globe className="w-7 h-7 text-[#2563EB] mx-auto" />
              <div className="text-xs font-mono text-[#1D4ED8] font-semibold">{fullDomain}</div>
              <h1
                className="font-display text-2xl sm:text-3xl font-bold"
                style={{ textWrap: 'balance' }}
              >
                Domain aktif &amp; terhubung ke DNS
              </h1>
            </div>
            <div className="bg-white text-[#050816] p-7 text-center space-y-5">
              <p className="text-xs font-mono text-slate-600 bg-[#F4F6FB] py-2.5 px-4 rounded-lg inline-block">
                {subdomainDoc.recordType} → {subdomainDoc.targetValue}
              </p>
              <div>
                <button
                  type="button"
                  onClick={() => onConnectNow(subdomainDoc)}
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] transition-colors"
                >
                  <span>Kelola Koneksi DNS</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="text-center text-xs text-blue-100/70 font-mono">
        shrtdomain · {rootDomain}
      </div>
    </div>
  );
};
