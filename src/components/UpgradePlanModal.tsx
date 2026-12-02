import React, { useState, useEffect, useRef } from 'react';
import { X, Check, QrCode, RefreshCw, Copy, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import QRCode from 'qrcode';
import { User } from 'firebase/auth';
import { doc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db, apiUrl, safeJson, handleFirestoreError, OperationType } from '../firebase';
import { WijayaPayQrisResponseData } from '../types';

interface UpgradePlanModalProps {
  currentPlan: 'free' | 'unlimited';
  user: User | null;
  userEmail: string;
  onClose: () => void;
  onConfirmUpgrade: (paymentMethod: string, invoiceRef?: string) => Promise<void>;
}

export const UpgradePlanModal: React.FC<UpgradePlanModalProps> = ({
  currentPlan,
  user,
  userEmail,
  onClose,
  onConfirmUpgrade,
}) => {
  const [generatingQr, setGeneratingQr] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [error, setError] = useState('');
  const [qrisOrder, setQrisOrder] = useState<WijayaPayQrisResponseData | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'pending' | 'paid' | 'expired' | 'failed'>('pending');
  const [copiedRef, setCopiedRef] = useState(false);
  const [copiedQrString, setCopiedQrString] = useState(false);
  const completedRef = useRef(false);

  // Convert qr_string directly into a scannable QR Code image data URL
  useEffect(() => {
    if (!qrisOrder?.qr_string) {
      setQrDataUrl('');
      return;
    }

    let cancelled = false;
    QRCode.toDataURL(qrisOrder.qr_string, {
      width: 300,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#050816',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('Gagal merender kode QR dari qr_string.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [qrisOrder?.qr_string]);

  // Generate QRIS Payment via WijayaPay POST /api/payment/qris/create
  const handleGenerateQrisPayment = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user || !user.email) {
      setError('Silakan login dengan akun Google terlebih dahulu sebelum membuat pembayaran QRIS.');
      return;
    }

    setError('');
    setGeneratingQr(true);
    completedRef.current = false;

    try {
      const idToken = await user.getIdToken();
      const uniqueRefId = `SHRTPRO${Date.now()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

      const res = await fetch(apiUrl('/api/payment/qris/create'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ref_id: uniqueRefId,
        }),
      });

      const { data, isJson } = await safeJson<{
        success?: boolean;
        error?: string;
        data?: WijayaPayQrisResponseData;
        status_pembayaran?: 'pending' | 'paid' | 'expired' | 'failed';
      }>(res);

      if (!res.ok || !isJson || !data?.success || !data.data?.qr_string) {
        throw new Error(
          data?.error ||
            'Gagal membuat transaksi QRIS WijayaPay. Pastikan Administrator sudah mengatur code_merchant dan api_key.'
        );
      }

      const tx = data.data;
      const initialStatus = data.status_pembayaran || 'pending';
      setQrisOrder(tx);
      setPaymentStatus(initialStatus);

      // Persist transaction in Firestore /payment_transactions/{ref_id}
      const txPath = `payment_transactions/${tx.ref_id}`;
      try {
        await setDoc(doc(db, 'payment_transactions', tx.ref_id), {
          ownerId: user.uid,
          email: user.email.slice(0, 254),
          refId: tx.ref_id.slice(0, 100),
          trxReference: (tx.trx_reference || tx.ref_id).slice(0, 100),
          paymentMethod: 'QRIS',
          nominal: Number(tx.nominal) || 10000,
          totalBayar: Number(tx.total_bayar) || 10000,
          totalFee: Number(tx.total_fee) || 0,
          qrString: tx.qr_string.slice(0, 2048),
          expired: (tx.expired || '-').slice(0, 64),
          statusPembayaran: initialStatus,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, txPath);
      }

      if (initialStatus === 'paid' && !completedRef.current) {
        completedRef.current = true;
        await onConfirmUpgrade('QRIS WijayaPay', tx.ref_id);
        onClose();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal membuat pembayaran QRIS WijayaPay.'
      );
    } finally {
      setGeneratingQr(false);
    }
  };

  // Check Payment Status via WijayaPay GET /api/payment/qris/status?ref_id=...
  const handleCheckPaymentStatus = async (silent = false) => {
    if (!user || !qrisOrder?.ref_id || completedRef.current) return;
    if (!silent) {
      setCheckingStatus(true);
      setError('');
    }

    try {
      const idToken = await user.getIdToken();
      const res = await fetch(
        apiUrl(`/api/payment/qris/status?ref_id=${encodeURIComponent(qrisOrder.ref_id)}`),
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        }
      );

      const { data, isJson } = await safeJson<{
        success?: boolean;
        error?: string;
        data?: WijayaPayQrisResponseData;
        status_pembayaran?: 'pending' | 'paid' | 'expired' | 'failed';
      }>(res);

      if (!res.ok || !isJson || !data) {
        if (!silent) {
          throw new Error(data?.error || 'Gagal memeriksa status pembayaran QRIS.');
        }
        return;
      }

      const nextStatus = data.status_pembayaran || 'pending';
      setPaymentStatus(nextStatus);

      if (data.data?.qr_string) {
        setQrisOrder((prev) => (prev ? { ...prev, ...data.data } : data.data!));
      }

      // Sync status in Firestore /payment_transactions/{ref_id}
      try {
        await updateDoc(doc(db, 'payment_transactions', qrisOrder.ref_id), {
          statusPembayaran: nextStatus,
          trxReference: (data.data?.trx_reference || qrisOrder.trx_reference || qrisOrder.ref_id).slice(
            0,
            100
          ),
          totalBayar: Number(data.data?.total_bayar || qrisOrder.total_bayar || 10000),
          totalFee: Number(data.data?.total_fee || qrisOrder.total_fee || 0),
          qrString: (data.data?.qr_string || qrisOrder.qr_string).slice(0, 2048),
          expired: (data.data?.expired || qrisOrder.expired || '-').slice(0, 64),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore transient Firestore update warning during polling
      }

      if (nextStatus === 'paid' && !completedRef.current) {
        completedRef.current = true;
        await onConfirmUpgrade('QRIS WijayaPay', qrisOrder.ref_id);
        onClose();
      }
    } catch (err) {
      if (!silent) {
        setError(
          err instanceof Error ? err.message : 'Gagal memeriksa status pembayaran QRIS.'
        );
      }
    } finally {
      if (!silent) {
        setCheckingStatus(false);
      }
    }
  };

  // Automatic status polling every 6 seconds while QRIS order is pending
  useEffect(() => {
    if (!qrisOrder?.ref_id || paymentStatus !== 'pending') return;
    const interval = setInterval(() => {
      handleCheckPaymentStatus(true);
    }, 6000);
    return () => clearInterval(interval);
  }, [qrisOrder?.ref_id, paymentStatus]);

  const handleCopyRefId = async () => {
    if (!qrisOrder?.ref_id) return;
    try {
      await navigator.clipboard.writeText(qrisOrder.ref_id);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleCopyQrString = async () => {
    if (!qrisOrder?.qr_string) return;
    try {
      await navigator.clipboard.writeText(qrisOrder.qr_string);
      setCopiedQrString(true);
      setTimeout(() => setCopiedQrString(false), 1800);
    } catch {
      // Ignore
    }
  };

  const formatRupiah = (amount: number) =>
    `Rp ${Number(amount || 0).toLocaleString('id-ID')}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02040D]/80 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-lg bg-white text-[#050816] rounded-2xl overflow-hidden my-auto shadow-2xl border border-slate-200">
        {/* Cobalt Header */}
        <div className="cobalt-card-bg flex items-start justify-between gap-4 px-6 py-5 text-white">
          <div>
            <h3 className="font-display text-lg font-bold">Upgrade shrtdomain Pro Unlimited</h3>
            <p className="text-xs text-blue-100/90 mt-0.5">
              Pembayaran Instan Hanya Melalui QRIS · Subdomain Tanpa Batas
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-blue-100 hover:text-white hover:bg-white/15 rounded-lg transition-colors"
            aria-label="Tutup dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {error && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-medium flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!qrisOrder ? (
            <form onSubmit={handleGenerateQrisPayment} className="space-y-5">
              {/* Ice Periwinkle Plan Summary Card */}
              <div className="p-5 bg-[#DCE3FF] border border-blue-200 rounded-xl space-y-3 text-[#050816]">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-bold">Creator Pro Unlimited</span>
                  <span className="text-2xl font-bold font-mono tabular-nums text-[#1D4ED8]">
                    Rp 10.000<span className="text-xs font-normal text-slate-600"> / bln</span>
                  </span>
                </div>
                <ul className="space-y-2 text-xs text-slate-700 pt-3 border-t border-[#1E3A8A]/15">
                  <li className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span>Klaim &amp; kelola subdomain tanpa batas (Unlimited Subdomains)</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span>
                      Sinkronisasi DNS Only (A, AAAA, CNAME &amp; TXT) anti-bentrok Cloud Hosting
                      &amp; VPS
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span>Kuota Rate-Limit API 60 request/menit &amp; Pemindai Keamanan URL</span>
                  </li>
                </ul>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">Akun Terdaftar</label>
                <div className="px-3.5 py-2.5 bg-[#F4F6FB] border border-slate-200 rounded-lg text-xs font-mono text-slate-700 truncate">
                  {userEmail || 'Belum login (Silakan login Google terlebih dahulu)'}
                </div>
              </div>

              {/* Strictly QRIS Only Payment Method */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Metode Pembayaran Resmi (Hanya Menerima QRIS)
                </label>
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[#2563EB] bg-[#EEF2FF] text-[#050816]">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                      <QrCode className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#050816]">
                        QRIS (Semua E-Wallet &amp; Mobile Banking)
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Kode QR dirender langsung dari <span className="font-mono">qr_string</span>{' '}
                        untuk dipindai
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-[#1D4ED8]">QRIS</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-xs font-medium text-slate-500 hover:text-[#050816] transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={generatingQr || currentPlan === 'unlimited'}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" />
                  <span>
                    {currentPlan === 'unlimited'
                      ? 'Paket Unlimited Aktif'
                      : generatingQr
                      ? 'Membuat QRIS...'
                      : 'Generate QRIS Sekarang'}
                  </span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              {/* Status Banner */}
              <div
                className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
                  paymentStatus === 'paid'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : paymentStatus === 'expired' || paymentStatus === 'failed'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-[#DCE3FF] border-blue-200 text-[#050816]'
                }`}
              >
                <div className="flex items-center gap-2">
                  {paymentStatus === 'paid' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <Clock className="w-4 h-4 text-[#2563EB] shrink-0" />
                  )}
                  <span>
                    Status Pembayaran:{' '}
                    <strong className="font-mono uppercase">{paymentStatus}</strong>
                  </span>
                </div>
                {qrisOrder.expired && (
                  <span className="text-[11px] font-mono text-slate-600 shrink-0">
                    Batas: {qrisOrder.expired}
                  </span>
                )}
              </div>

              {/* Rendered QR Code from qr_string */}
              <div className="flex flex-col items-center justify-center p-5 bg-[#F4F6FB] border border-slate-200 rounded-2xl space-y-3">
                <div className="text-xs font-bold text-[#050816] text-center">
                  Scan QRIS Ini Menggunakan M-Banking atau E-Wallet Anda
                </div>

                <div className="p-3 bg-white border-2 border-[#091230] rounded-2xl shadow-md flex items-center justify-center">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QRIS ${qrisOrder.ref_id} dari qr_string`}
                      referrerPolicy="no-referrer"
                      className="w-60 h-60 sm:w-64 sm:h-64 object-contain"
                    />
                  ) : (
                    <div className="w-60 h-60 flex items-center justify-center text-xs text-slate-500 font-mono">
                      Merender qr_string...
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-slate-600 text-center max-w-xs">
                  QR di atas dihasilkan langsung dari payload{' '}
                  <span className="font-mono font-semibold text-[#1D4ED8]">qr_string</span>{' '}
                  ({qrisOrder.payment_name || 'QRIS'})
                </div>
              </div>

              {/* Transaction Details Table */}
              <div className="p-4 bg-[#F4F6FB] border border-slate-200 rounded-xl space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Metode Pembayaran</span>
                  <span className="font-mono font-bold text-[#050816]">
                    {qrisOrder.payment_method} ({qrisOrder.payment_name})
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Ref ID</span>
                  <div className="inline-flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-[#050816]">
                      {qrisOrder.ref_id}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyRefId}
                      className="p-1 text-slate-500 hover:text-[#2563EB] transition-colors"
                      title="Salin Ref ID"
                    >
                      {copiedRef ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {qrisOrder.trx_reference && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Referensi Gateway</span>
                    <span className="font-mono text-slate-800">{qrisOrder.trx_reference}</span>
                  </div>
                )}

                {qrisOrder.total_fee > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Biaya Layanan QRIS</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {formatRupiah(qrisOrder.total_fee)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                  <span className="font-bold text-[#050816]">Total Bayar</span>
                  <span className="text-base font-bold font-mono tabular-nums text-[#1D4ED8]">
                    {formatRupiah(qrisOrder.total_bayar)}
                  </span>
                </div>
              </div>

              {/* Raw qr_string preview & copy */}
              <div className="p-3 bg-[#F4F6FB] border border-slate-200 rounded-xl flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold text-slate-500">Payload qr_string</div>
                  <div className="text-[11px] font-mono text-slate-700 truncate">
                    {qrisOrder.qr_string}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyQrString}
                  className="px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-[#050816] text-[11px] font-semibold rounded-lg shrink-0 inline-flex items-center gap-1 transition-colors"
                >
                  {copiedQrString ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      <span>Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Salin String</span>
                    </>
                  )}
                </button>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => handleGenerateQrisPayment()}
                  disabled={generatingQr || checkingStatus}
                  className="px-3.5 py-2.5 text-xs font-semibold text-slate-600 hover:text-[#050816] bg-[#F4F6FB] hover:bg-slate-200/70 rounded-lg transition-colors whitespace-nowrap"
                >
                  {generatingQr ? 'Membuat...' : 'Buat QR Baru'}
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2.5 text-xs font-medium text-slate-500 hover:text-[#050816] transition-colors"
                  >
                    Tutup
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCheckPaymentStatus(false)}
                    disabled={checkingStatus}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                    <span>{checkingStatus ? 'Mengecek Status...' : 'Cek Status Pembayaran'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
