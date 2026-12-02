import React, { useEffect, useState } from 'react';
import { X, Printer, Copy, Check, CheckCircle2, Clock, AlertTriangle, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import { PaymentTransactionDoc } from '../types';

interface PaymentInvoiceModalProps {
  transaction: PaymentTransactionDoc;
  rootDomain: string;
  onClose: () => void;
}

export const PaymentInvoiceModal: React.FC<PaymentInvoiceModalProps> = ({
  transaction,
  rootDomain,
  onClose,
}) => {
  const [copiedRef, setCopiedRef] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    if (transaction.statusPembayaran !== 'pending' || !transaction.qrString) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(transaction.qrString, {
      width: 220,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#050816',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [transaction.qrString, transaction.statusPembayaran]);

  const formatRupiah = (amount: number) =>
    `Rp ${Number(amount || 0).toLocaleString('id-ID')}`;

  const formatTimestamp = (ts?: { toDate?: () => Date } | null) => {
    try {
      if (ts && typeof ts.toDate === 'function') {
        return ts.toDate().toLocaleString('id-ID', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
    } catch {
      // Fallback
    }
    return '-';
  };

  const handleCopyRef = async () => {
    try {
      await navigator.clipboard.writeText(transaction.refId);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handlePrintInvoice = () => {
    try {
      window.print();
    } catch {
      // Ignore in restricted iframe
    }
  };

  const isPaid = transaction.statusPembayaran === 'paid';
  const isPending = transaction.statusPembayaran === 'pending';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02040D]/80 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-lg bg-white text-[#050816] rounded-2xl overflow-hidden my-auto shadow-2xl border border-slate-200">
        {/* Cobalt Header */}
        <div className="cobalt-card-bg flex items-start justify-between gap-4 px-6 py-5 text-white">
          <div>
            <div className="text-[11px] font-mono text-blue-100">
              INVOICE PEMBAYARAN · {rootDomain.toUpperCase()}
            </div>
            <h3 className="font-display text-lg font-bold mt-0.5">
              #{transaction.refId}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-blue-100 hover:text-white hover:bg-white/15 rounded-lg transition-colors"
            aria-label="Tutup invoice"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Status Banner */}
          <div
            className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
              isPaid
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : isPending
                ? 'bg-[#DCE3FF] border-blue-200 text-[#050816]'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {isPaid ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : isPending ? (
                <Clock className="w-4 h-4 text-[#2563EB] shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>
                Status Invoice:{' '}
                <strong className="font-mono uppercase">
                  {isPaid
                    ? 'LUNAS (PAID)'
                    : isPending
                    ? 'MENUNGGU PEMBAYARAN (PENDING)'
                    : transaction.statusPembayaran.toUpperCase()}
                </strong>
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-600">
              {formatTimestamp(transaction.createdAt)}
            </span>
          </div>

          {/* Pending QRIS preview if transaction is still pending */}
          {isPending && qrDataUrl && (
            <div className="flex flex-col items-center justify-center p-4 bg-[#F4F6FB] border border-slate-200 rounded-xl space-y-2">
              <div className="text-xs font-bold text-[#050816] flex items-center gap-1.5">
                <QrCode className="w-4 h-4 text-[#2563EB]" />
                <span>Scan QRIS untuk Menyelesaikan Pembayaran</span>
              </div>
              <div className="p-2.5 bg-white border border-slate-300 rounded-xl">
                <img
                  src={qrDataUrl}
                  alt={`QRIS ${transaction.refId}`}
                  referrerPolicy="no-referrer"
                  className="w-44 h-44 object-contain"
                />
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                Batas Waktu: {transaction.expired}
              </div>
            </div>
          )}

          {/* Customer & Invoice Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-[#F4F6FB] border border-slate-200 rounded-xl text-xs">
            <div className="space-y-1">
              <div className="text-slate-500">Ditagihkan Kepada</div>
              <div className="font-mono font-semibold text-[#050816] break-all">
                {transaction.email}
              </div>
            </div>
            <div className="space-y-1 sm:text-right">
              <div className="text-slate-500">Referensi Gateway</div>
              <div className="font-mono font-semibold text-[#1D4ED8]">
                {transaction.trxReference || transaction.refId}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-slate-500">Nomor Invoice (Ref ID)</div>
              <div className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#050816]">
                <span>{transaction.refId}</span>
                <button
                  type="button"
                  onClick={handleCopyRef}
                  className="p-1 text-slate-500 hover:text-[#2563EB]"
                  title="Salin Nomor Invoice"
                >
                  {copiedRef ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
            <div className="space-y-1 sm:text-right">
              <div className="text-slate-500">Metode Pembayaran</div>
              <div className="font-mono font-bold text-[#050816]">
                {transaction.paymentMethod} (WijayaPay)
              </div>
            </div>
          </div>

          {/* Line Items Breakdown */}
          <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
            <div className="bg-[#F4F6FB] px-4 py-2.5 border-b border-slate-200 flex items-center justify-between font-semibold text-slate-600">
              <span>Deskripsi Layanan</span>
              <span>Jumlah</span>
            </div>
            <div className="p-4 space-y-3 bg-white">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-bold text-[#050816]">
                    Paket Creator Pro Unlimited (30 Hari)
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Subdomain .{rootDomain} tanpa batas, DNS Only &amp; Rate-Limit API 60 req/menit
                  </div>
                </div>
                <span className="font-mono tabular-nums font-semibold text-[#050816] shrink-0">
                  {formatRupiah(transaction.nominal)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 text-slate-600">
                <span>Biaya Layanan Payment Gateway (QRIS)</span>
                <span className="font-mono tabular-nums">
                  {formatRupiah(transaction.totalFee)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200">
                <span className="font-bold text-sm text-[#050816]">Total Pembayaran</span>
                <span className="font-mono tabular-nums text-base font-bold text-[#1D4ED8]">
                  {formatRupiah(transaction.totalBayar)}
                </span>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={handlePrintInvoice}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#DCE3FF] hover:bg-blue-200 text-[#1E3A8A] text-xs font-semibold rounded-lg transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak / Simpan PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 bg-[#091230] text-white text-xs font-semibold rounded-lg hover:bg-[#132252] transition-colors"
            >
              Tutup Invoice
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
