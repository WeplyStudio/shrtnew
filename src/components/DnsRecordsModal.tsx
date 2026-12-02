import React, { useState, useEffect } from 'react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  deleteDoc,
  serverTimestamp,
  query,
  orderBy,
} from 'firebase/firestore';
import { Plus, Trash2, X, Server, KeyRound } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType, apiUrl, safeJson } from '../firebase';
import { DnsRecordDoc, DnsRecordType, SubdomainDoc } from '../types';

interface DnsRecordsModalProps {
  subdomain: SubdomainDoc;
  currentUserId: string;
  personalApiToken: string;
  onClose: () => void;
  onUpdatePrimaryRecord: (
    sub: SubdomainDoc,
    updates: {
      recordType: SubdomainDoc['recordType'];
      targetValue: string;
      ttl: number;
      proxied: boolean;
    }
  ) => Promise<void>;
}

const RECORD_TYPES: DnsRecordType[] = ['A', 'AAAA', 'CNAME', 'TXT', 'MX'];

export const DnsRecordsModal: React.FC<DnsRecordsModalProps> = ({
  subdomain,
  currentUserId,
  personalApiToken,
  onClose,
  onUpdatePrimaryRecord,
}) => {
  const [records, setRecords] = useState<DnsRecordDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [host, setHost] = useState('www');
  const [type, setType] = useState<DnsRecordType>('CNAME');
  const [content, setContent] = useState(subdomain.fullDomain);
  const [ttl] = useState<number>(3600);
  const [submitting, setSubmitting] = useState(false);
  const [deletingRecordId, setDeletingRecordId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [primaryType, setPrimaryType] = useState<SubdomainDoc['recordType']>(subdomain.recordType);
  const [primaryTarget, setPrimaryTarget] = useState(
    subdomain.targetValue === 'parking' ? '' : subdomain.targetValue
  );
  const [primaryTtl, setPrimaryTtl] = useState(subdomain.ttl > 1 ? subdomain.ttl : 3600);
  const [savingPrimary, setSavingPrimary] = useState(false);

  useEffect(() => {
    const path = `subdomains/${subdomain.id}/records`;
    const q = query(collection(db, path), orderBy('createdAt', 'desc'));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const now = Date.now();
        const TXT_EXPIRY_MS = 64 * 60 * 60 * 1000;
        const validList: DnsRecordDoc[] = [];

        snapshot.docs.forEach((d) => {
          const item: DnsRecordDoc = {
            id: d.id,
            ...(d.data() as Omit<DnsRecordDoc, 'id'>),
          };

          let createdMs = 0;
          if (
            item.createdAt &&
            typeof (item.createdAt as { toMillis?: () => number }).toMillis === 'function'
          ) {
            createdMs = (item.createdAt as { toMillis: () => number }).toMillis();
          }

          if (item.type === 'TXT' && createdMs > 0 && now - createdMs >= TXT_EXPIRY_MS) {
            auth.currentUser
              ?.getIdToken()
              .then((idToken) =>
                fetch(
                  apiUrl(
                    `/api/dns/records/${encodeURIComponent(item.cfRecordId)}?name=${encodeURIComponent(item.host)}`
                  ),
                  {
                    method: 'DELETE',
                    headers: {
                      Authorization: idToken ? `Bearer ${idToken}` : '',
                      'X-Shrtdomain-Token': personalApiToken,
                    },
                  }
                )
              )
              .catch(() => {});
            deleteDoc(doc(db, path, item.id)).catch(() => {});
          } else {
            validList.push(item);
          }
        });

        setRecords(validList);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return () => unsub();
  }, [subdomain.id, personalApiToken]);

  const handleSavePrimary = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (primaryTarget.trim().length > 255) {
      setErrorMsg('Target DNS utama maksimal 255 karakter.');
      return;
    }
    setSavingPrimary(true);
    try {
      await onUpdatePrimaryRecord(subdomain, {
        recordType: primaryType,
        targetValue: primaryTarget.trim() || 'parking',
        ttl: primaryTtl > 1 ? primaryTtl : 3600,
        proxied: false,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui DNS utama.');
    } finally {
      setSavingPrimary(false);
    }
  };

  const handleAddRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanHost = host.trim().toLowerCase().slice(0, 120);
    const cleanContent = content.trim().slice(0, 255);

    if (!cleanHost || !cleanContent) {
      setErrorMsg('Host dan target content wajib diisi.');
      return;
    }

    setSubmitting(true);
    const recordId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const fqdnHost =
      type === 'TXT'
        ? cleanHost === '@'
          ? subdomain.fullDomain
          : cleanHost
        : cleanHost === '@'
        ? subdomain.fullDomain
        : cleanHost.endsWith(subdomain.rootDomain)
        ? cleanHost
        : `${cleanHost}.${subdomain.fullDomain}`;

    const canProxy = false;

    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken || !personalApiToken) {
        throw new Error('Wajib login Google dan memiliki Personal Security Token aktif.');
      }

      const dnsRes = await fetch(apiUrl('/api/dns/records'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
          'X-Shrtdomain-Token': personalApiToken,
        },
        body: JSON.stringify({
          name: fqdnHost,
          rawHost: cleanHost,
          subdomainPrefix: subdomain.subdomain,
          type,
          content: cleanContent,
          ttl,
          proxied: canProxy,
          comment:
            type === 'TXT'
              ? 'TXT verification record (auto-delete 64h)'
              : 'Domain verification record',
        }),
      });
      const { data: dnsData, isJson } = await safeJson<{
        cfRecordId?: string;
        result?: { id?: string };
        error?: string;
      }>(dnsRes);
      if (!dnsRes.ok || !isJson || !dnsData) {
        throw new Error(
          dnsData?.error || 'Gagal menyinkronkan record ke shrtdomain DNS Engine.'
        );
      }

      const resolvedRecordId = dnsData.result?.id || dnsData.cfRecordId || `shrt_rec_${recordId}`;

      const path = `subdomains/${subdomain.id}/records`;
      try {
        await setDoc(doc(db, path, recordId), {
          subdomainId: subdomain.id,
          ownerId: currentUserId,
          host: fqdnHost.slice(0, 165),
          type,
          content: cleanContent,
          ttl: Number(ttl) || 3600,
          proxied: canProxy,
          cfRecordId: resolvedRecordId.slice(0, 128),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `${path}/${recordId}`);
      }

      setHost('');
      setContent('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambahkan DNS record.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRecord = async (rec: DnsRecordDoc) => {
    if (deletingRecordId === rec.id) return;
    setDeletingRecordId(rec.id);
    setErrorMsg('');
    try {
      const path = `subdomains/${subdomain.id}/records`;
      const recRef = doc(db, path, rec.id);
      const snap = await getDoc(recRef);
      if (!snap.exists()) {
        setRecords((prev) => prev.filter((item) => item.id !== rec.id));
        return;
      }

      try {
        const idToken = await auth.currentUser?.getIdToken();
        await fetch(
          apiUrl(
            `/api/dns/records/${encodeURIComponent(rec.cfRecordId)}?name=${encodeURIComponent(rec.host)}`
          ),
          {
            method: 'DELETE',
            headers: {
              Authorization: idToken ? `Bearer ${idToken}` : '',
              'X-Shrtdomain-Token': personalApiToken,
            },
          }
        );
      } catch {
        // Proceed with Firestore removal
      }

      await deleteDoc(recRef);
      setRecords((prev) => prev.filter((item) => item.id !== rec.id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus record.');
    } finally {
      setDeletingRecordId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02040D]/80 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-4xl bg-white text-[#050816] rounded-2xl overflow-hidden my-auto shadow-2xl border border-slate-200">
        {/* Cobalt Header matching Landing Page */}
        <div className="cobalt-card-bg flex items-start justify-between gap-4 px-5 sm:px-6 py-5 text-white">
          <div className="min-w-0">
            <h3 className="font-display text-lg sm:text-xl font-bold truncate">
              Manajemen DNS — <span className="font-mono text-sky-200">{subdomain.fullDomain}</span>
            </h3>
            <p className="text-xs text-blue-100/90 mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="font-mono">
                {subdomain.targetValue === 'parking' || subdomain.cfRecordId === 'wildcard_parking'
                  ? 'Wildcard (*) Parking Aktif'
                  : `Record ID: ${subdomain.cfRecordId.slice(0, 14)}...`}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono text-sky-200">
                <KeyRound className="w-3 h-3" />
                <span>Token Aktif</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono text-white">
                <Server className="w-3 h-3" />
                <span>DNS Only (Langsung ke Hosting)</span>
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-blue-100 hover:text-white hover:bg-white/15 rounded-lg transition-colors shrink-0"
            aria-label="Tutup dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-6 max-h-[82vh] overflow-y-auto">
          {errorMsg && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-medium">
              {errorMsg}
            </div>
          )}

          {/* Primary Root Subdomain Record Editor */}
          <form onSubmit={handleSavePrimary} className="space-y-3.5 pb-6 border-b border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="text-xs font-semibold text-[#050816]">
                Record Utama (@ · {subdomain.fullDomain})
              </span>
              <span className="text-xs text-slate-500 font-mono">
                {subdomain.targetValue === 'parking'
                  ? 'Kosong di DNS (Ditangkap Wildcard *)'
                  : `${subdomain.recordType} → ${subdomain.targetValue} (DNS Only)`}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tipe</label>
                <select
                  value={primaryType}
                  onChange={(e) => setPrimaryType(e.target.value as SubdomainDoc['recordType'])}
                  className="w-full px-3 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                >
                  <option value="A">A</option>
                  <option value="AAAA">AAAA</option>
                  <option value="CNAME">CNAME</option>
                  <option value="TXT">TXT</option>
                </select>
              </div>
              <div className="sm:col-span-6">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Target IPv4 / Hostname (Kosong = Parking)
                </label>
                <input
                  type="text"
                  value={primaryTarget}
                  onChange={(e) => setPrimaryTarget(e.target.value)}
                  placeholder="76.76.21.21 atau cname.hosting-anda.com"
                  className="w-full px-3 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">TTL</label>
                <select
                  value={primaryTtl}
                  onChange={(e) => setPrimaryTtl(Number(e.target.value))}
                  className="w-full px-3 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                >
                  <option value={300}>5 Menit</option>
                  <option value={3600}>1 Jam</option>
                  <option value={86400}>24 Jam</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={savingPrimary || subdomain.status === 'suspended'}
                  className="w-full px-3 py-2.5 text-xs font-semibold text-white bg-[#091230] hover:bg-[#132252] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  {savingPrimary ? 'Menyimpan...' : 'Simpan Utama'}
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Record utama otomatis disinkronkan dalam mode{' '}
              <strong className="text-[#2563EB]">DNS Only</strong> agar trafik langsung masuk ke
              server hosting atau VPS Anda tanpa dicegat halaman parking.
            </p>
          </form>

          {/* Add Child DNS Record Form */}
          <form onSubmit={handleAddRecord} className="space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <div className="text-xs font-semibold text-[#050816]">
                Tambah Sub-Record / TXT Verifikasi (Contoh: _verify, www, api)
              </div>
              {type === 'TXT' && (
                <div className="text-xs font-mono text-amber-700 font-medium">
                  Host TXT disimpan persis (misal _verify) · Auto-hapus 64 jam
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tipe</label>
                <select
                  value={type}
                  onChange={(e) => {
                    const nextType = e.target.value as DnsRecordType;
                    setType(nextType);
                    if (nextType === 'TXT') {
                      if (host === 'www' || !host) setHost('_verify');
                      if (content === subdomain.fullDomain) setContent('');
                    }
                  }}
                  className="w-full px-3 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] focus:border-[#2563EB] focus:bg-white focus:outline-none"
                >
                  {RECORD_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {type === 'TXT' ? 'Host TXT (Tanpa imbuhan)' : 'Host Label'}
                </label>
                <input
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder={type === 'TXT' ? '_verify' : 'www atau api'}
                  className="w-full px-3 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="sm:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {type === 'TXT' ? 'Value TXT Verifikasi' : 'Content / Target'}
                </label>
                <input
                  type="text"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={type === 'TXT' ? 'kode-verifikasi-hosting=...' : 'IP atau domain tujuan'}
                  className="w-full px-3 py-2.5 text-xs font-mono bg-[#F4F6FB] border border-slate-200 rounded-lg text-[#050816] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{submitting ? 'Proses...' : 'Tambah'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* Records Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F4F6FB] text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Tipe</th>
                    <th className="py-2.5 px-4">Host</th>
                    <th className="py-2.5 px-4">Target Content</th>
                    <th className="py-2.5 px-4">Mode / Masa Aktif</th>
                    <th className="py-2.5 px-4 text-right">TTL</th>
                    <th className="py-2.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  <tr className="bg-[#EEF2FF]/60">
                    <td className="py-3 px-4 font-mono font-semibold text-[#2563EB]">
                      {subdomain.targetValue === 'parking' ? 'WILDCARD (*)' : subdomain.recordType}
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#050816]">
                      {subdomain.fullDomain}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 truncate max-w-[220px]">
                      {subdomain.targetValue === 'parking'
                        ? 'Wildcard * Parking Aktif'
                        : subdomain.targetValue}
                    </td>
                    <td className="py-3 px-4">
                      {subdomain.targetValue === 'parking' ? (
                        <span className="text-amber-700 font-mono font-medium">
                          Fallback (/parking/{subdomain.subdomain})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                          <Server className="w-3.5 h-3.5" />
                          <span>DNS Only (Langsung)</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {subdomain.ttl <= 1 ? '3600s' : `${subdomain.ttl}s`}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-500 font-medium">Utama</td>
                  </tr>

                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        Memuat daftar record DNS...
                      </td>
                    </tr>
                  ) : records.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        Belum ada sub-record tambahan. Gunakan formulir di atas untuk menambahkan
                        TXT (_verify), CNAME, atau A record.
                      </td>
                    </tr>
                  ) : (
                    records.map((rec) => (
                      <tr key={rec.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-4 font-mono font-semibold text-[#050816]">
                          {rec.type}
                        </td>
                        <td className="py-3 px-4 font-mono text-[#050816]">{rec.host}</td>
                        <td className="py-3 px-4 font-mono text-slate-600 truncate max-w-[220px]">
                          {rec.content}
                        </td>
                        <td className="py-3 px-4">
                          {rec.type === 'TXT' ? (
                            <span className="text-amber-700 font-mono font-medium">
                              Auto-hapus 64 Jam
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                              <Server className="w-3.5 h-3.5" />
                              <span>DNS Only</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                          {rec.ttl <= 1 ? '3600s' : `${rec.ttl}s`}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteRecord(rec)}
                            disabled={deletingRecordId === rec.id}
                            className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-700 font-medium disabled:opacity-40 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{deletingRecordId === rec.id ? 'Menghapus...' : 'Hapus'}</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
