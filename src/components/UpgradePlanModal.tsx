import React, { useState } from 'react';
import { X, Check, CreditCard } from 'lucide-react';

interface UpgradePlanModalProps {
  currentPlan: 'free' | 'unlimited';
  userEmail: string;
  onClose: () => void;
  onConfirmUpgrade: (paymentMethod: string) => Promise<void>;
}

const PAYMENT_METHODS = [
  'QRIS Instan (Semua E-Wallet & Mobile Banking)',
  'Virtual Account BCA / Mandiri / BRI / BNI',
  'GoPay / DANA / OVO / ShopeePay',
];

export const UpgradePlanModal: React.FC<UpgradePlanModalProps> = ({
  currentPlan,
  userEmail,
  onClose,
  onConfirmUpgrade,
}) => {
  const [selectedMethod, setSelectedMethod] = useState(PAYMENT_METHODS[0]);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setProcessing(true);
    try {
      await onConfirmUpgrade(selectedMethod);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses aktivasi paket Unlimited.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02040D]/80 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-lg bg-white text-[#050816] rounded-2xl overflow-hidden my-auto shadow-2xl border border-slate-200">
        {/* Cobalt Header matching Landing Page */}
        <div className="cobalt-card-bg flex items-start justify-between gap-4 px-6 py-5 text-white">
          <div>
            <h3 className="font-display text-lg font-bold">Upgrade shrtdomain Pro Unlimited</h3>
            <p className="text-xs text-blue-100/90 mt-0.5">
              Rp 10.000 / bulan · Subdomain tanpa batas dengan shrtdomain DNS penuh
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

        <form onSubmit={handlePay} className="p-6 space-y-5">
          {error && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-medium">
              {error}
            </div>
          )}

          {/* Ice Periwinkle Plan Summary Card matching Landing Page */}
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
                <span>Sinkronisasi DNS Only (A, AAAA, CNAME &amp; TXT) anti-bentrok Cloud Hosting &amp; VPS</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span>Akses penuh Personal API Security Token &amp; URL Scanner</span>
              </li>
            </ul>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">Akun Terdaftar</label>
            <div className="px-3.5 py-2.5 bg-[#F4F6FB] border border-slate-200 rounded-lg text-xs font-mono text-slate-700 truncate">
              {userEmail || 'Belum login (Silakan login Google terlebih dahulu)'}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Pilih Metode Pembayaran
            </label>
            <div className="space-y-2">
              {PAYMENT_METHODS.map((method) => (
                <label
                  key={method}
                  className={`flex items-center gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                    selectedMethod === method
                      ? 'border-[#2563EB] bg-[#EEF2FF] text-[#050816] font-medium'
                      : 'border-slate-200 bg-[#F4F6FB] text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={method}
                    checked={selectedMethod === method}
                    onChange={() => setSelectedMethod(method)}
                    className="accent-[#2563EB]"
                  />
                  <CreditCard className="w-4 h-4 shrink-0 text-[#2563EB]" />
                  <span>{method}</span>
                </label>
              ))}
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
              disabled={processing || currentPlan === 'unlimited'}
              className="px-5 py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {currentPlan === 'unlimited'
                ? 'Paket Unlimited Aktif'
                : processing
                ? 'Memproses...'
                : 'Bayar Rp 10.000 & Aktifkan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
