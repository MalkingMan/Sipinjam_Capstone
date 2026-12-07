import LoanNextStep, { pickupLabel } from './LoanNextStep';
import LoanChangeDialog, { type LoanChangeMode } from './LoanChangeDialog';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { User, Peminjaman } from '../types';
import { getPeminjaman, getBarang, actOnLoan } from '../data/db';
import { fmtTgl } from '../utils';
import { ClipboardList, AlertTriangle, ChevronRight, CalendarDays, Printer } from 'lucide-react';
import { useState } from 'react';
import ConfirmDialog from './ConfirmDialog';

interface PeminjamanSayaProps {
  key?: any;
  currentUser: User;
  onSelectPeminjaman: (pjm: Peminjaman) => void;
  onNavigate: (tab: string) => void;
}

export default function PeminjamanSaya({ currentUser, onSelectPeminjaman, onNavigate }: PeminjamanSayaProps) {
  const [filter, setFilter] = useState<'semua' | 'menunggu' | 'siap' | 'kedaluwarsa' | 'dipinjam' | 'selesai' | 'ditolak' | 'dibatalkan' | 'terlambat' | 'tidak_diambil'>('semua');
  const [loanToCancel, setLoanToCancel] = useState<Peminjaman | null>(null);
  const [change, setChange] = useState<{ loan: Peminjaman; mode: LoanChangeMode } | null>(null);
  const [actionError, setActionError] = useState('');

  const allLoans = getPeminjaman();
  const allBarang = getBarang();

  const myLoans = allLoans.filter((l) => l.peminjam_id === currentUser.id);
  const filteredLoans = myLoans.filter((l) => {
    if (filter === 'semua') return true;
    if (filter === 'menunggu') return l.status === 'menunggu' || l.status === 'menunggu_surat' || l.status === 'menunggu_verifikasi';
    if (filter === 'siap') return l.status === 'disetujui' && pickupLabel(l) === 'Siap Diambil';
    if (filter === 'dipinjam') return l.status === 'dipinjam';
    return l.status === filter;
  });

  const tabFilters: { key: typeof filter; label: string }[] = [
    { key: 'semua', label: `Semua (${myLoans.length})` },
    { key: 'menunggu', label: `Menunggu (${myLoans.filter(l => l.status === 'menunggu' || l.status === 'menunggu_surat' || l.status === 'menunggu_verifikasi').length})` },
    { key: 'siap', label: `Siap Diambil (${myLoans.filter(l => l.status === 'disetujui' && pickupLabel(l) === 'Siap Diambil').length})` },
    { key: 'kedaluwarsa', label: `Kedaluwarsa (${myLoans.filter(l => l.status === 'kedaluwarsa').length})` },
    { key: 'dipinjam', label: 'Dipinjam (' + myLoans.filter(l => l.status === 'dipinjam').length + ')' },
    { key: 'terlambat', label: 'Terlambat (' + myLoans.filter(l => l.status === 'terlambat').length + ')' },
    { key: 'selesai', label: 'Selesai (' + myLoans.filter(l => l.status === 'selesai').length + ')' },
    { key: 'ditolak', label: 'Ditolak (' + myLoans.filter(l => l.status === 'ditolak').length + ')' },
    { key: 'dibatalkan', label: 'Dibatalkan (' + myLoans.filter(l => l.status === 'dibatalkan').length + ')' },
    { key: 'tidak_diambil', label: 'Tidak Diambil (' + myLoans.filter(l => l.status === 'tidak_diambil').length + ')' },
  ];

  const handleCancel = async (loan: Peminjaman) => {
    setActionError('');
    try { await actOnLoan(loan, 'cancel'); } catch (error) { setActionError(error instanceof Error ? error.message : 'Pembatalan belum tersimpan.'); return; }
    setLoanToCancel(null);
  };

  return (
    <div id="peminjaman_saya_view" className="p-4 md:p-6 max-w-5xl mx-auto space-y-6 font-sans">

      {/* Title */}
      <div className="flex justify-between items-center flex-wrap gap-4 pb-4 border-b border-gray-200">
        <div>
          <h2 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-gray-500" />
            Riwayat & Daftar Peminjaman Saya
          </h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Pantau status verifikasi dan lihat pesan dari Tata Usaha.
          </p>
        </div>
      </div>

      {/* Tab Bar */}
      <div role="group" aria-label="Filter status peminjaman" className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-gray-200 shadow-soft">
        {tabFilters.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={`min-h-11 text-center py-2 text-xs font-medium rounded-lg transition-colors shrink-0 px-3.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 ${
              filter === key ? 'bg-[#334155] text-white shadow-sm' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* List */}
      {filteredLoans.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-2xl shadow-soft p-12 text-center">
          <div className="w-12 h-12 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-3 text-gray-500">
            <ClipboardList className="w-6 h-6" />
          </div>
          <p className="font-semibold text-gray-900 text-sm">Belum ada peminjaman aktif</p>
          <p className="text-xs text-gray-500 mt-1">Tidak ada pengajuan berstatus "{filter}" saat ini.</p>
          <button
            onClick={() => onNavigate('katalog')}
            className="mt-4 bg-[#334155] hover:bg-[#1E293B] text-white font-medium text-xs px-4 py-2 rounded-lg transition cursor-pointer inline-block"
          >
            Lihat Katalog Barang
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredLoans.map((loan) => (
            <article
              key={loan.id}
              aria-labelledby={`loan-title-${loan.id}`}
              className="bg-white border border-gray-200 rounded-2xl shadow-soft p-4 sm:p-5 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-4"
            >
              <div className="min-w-0 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 id={`loan-title-${loan.id}`} className="min-w-0 font-semibold text-sm text-[#334155] [overflow-wrap:anywhere]">{loan.kode}</h3>
                  <span className="bg-gray-100 text-gray-600 border border-gray-200 text-xs font-medium px-2 py-0.5 rounded uppercase shrink-0">
                    {loan.organisasi_nama || loan.kategori_kegiatan}
                  </span>
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium text-gray-900 leading-relaxed [overflow-wrap:anywhere]">{loan.keperluan}</p>
                  <p className="flex items-start gap-2 text-xs leading-5 text-gray-600">
                    <CalendarDays aria-hidden="true" className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>Ambil {fmtTgl(loan.tgl_mulai)}{loan.jam_ambil && ` pukul ${loan.jam_ambil} WIB`} · Kembali {fmtTgl(loan.tgl_kembali_rencana)}{loan.jam_kembali && ` pukul ${loan.jam_kembali} WIB`}</span>
                  </p>
                </div>

                {/* Item Tags */}
                <div className="flex flex-wrap gap-2">
                  {loan.items.map((it, idx) => {
                    const match = allBarang.find(b => b.id === it.barang_id);
                    return (
                      <span key={idx} className="max-w-full bg-gray-50 text-gray-600 border border-gray-200 text-xs font-medium leading-5 px-2 py-1 rounded-md [overflow-wrap:anywhere]">
                        {it.barang_nama || match?.nama || 'Barang'} ×{it.jumlah}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Status + Actions */}
              <div className="self-start md:max-w-64">
                <div className="flex items-center gap-2 flex-wrap md:justify-end">
                  {loan.status === 'menunggu_surat' && (
                    <span className="bg-amber-50 text-amber-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Menunggu Surat Fisik</span>
                  )}
                  {(loan.status === 'menunggu_verifikasi' || loan.status === 'menunggu') && (
                    <span className="bg-amber-50 text-amber-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Surat Diterima — Menunggu Verifikasi</span>
                  )}
                  {loan.status === 'disetujui' && (
                    <span className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${loan.penyesuaian_stok?.status === 'perlu_penyesuaian' ? 'bg-amber-50 text-amber-900' : 'bg-green-50 text-green-700'}`}>{pickupLabel(loan)}</span>
                  )}
                  {loan.status === 'dipinjam' && (
                    <span className="bg-blue-50 text-blue-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Sedang Dipinjam</span>
                  )}
                  {loan.status === 'selesai' && (
                    <span className="bg-gray-100 text-gray-500 text-xs font-medium px-2.5 py-0.5 rounded-full">Selesai Dikembalikan</span>
                  )}
                  {loan.status === 'ditolak' && (
                    <span className="bg-red-50 text-red-600 text-xs font-medium px-2.5 py-0.5 rounded-full">Ditolak Admin</span>
                  )}
                  {loan.status === 'dibatalkan' && (
                    <span className="bg-gray-100 text-gray-600 text-xs font-medium px-2.5 py-0.5 rounded-full">Dibatalkan</span>
                  )}
                  {loan.status === 'kedaluwarsa' && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700">Kedaluwarsa</span>}
                  {loan.status === 'tidak_diambil' && <span className="bg-gray-100 text-gray-700 text-xs font-medium px-2.5 py-0.5 rounded-full">Tidak Diambil</span>}
                  {loan.status === 'terlambat' && (
                    <span className="bg-red-50 text-red-700 text-xs font-medium px-2.5 py-0.5 rounded-full flex items-center gap-1">
                      <AlertTriangle aria-hidden="true" className="w-3 h-3" />
                      Terlambat
                    </span>
                  )}

                </div>
              </div>

              <div className="md:col-span-2"><LoanNextStep loan={loan} /></div>
              <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-gray-100 pt-4">
                <button
                  type="button"
                  onClick={() => onSelectPeminjaman(loan)}
                  aria-label={`Lihat detail peminjaman ${loan.kode}`}
                  className="min-h-11 inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-gray-50 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2"
                >
                  Lihat Detail
                  <ChevronRight aria-hidden="true" className="w-4 h-4" />
                </button>
                <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
                  {loan.status === 'disetujui' && !loan.pengambilan_perlu_diperiksa && loan.penyesuaian_stok?.usulan?.jenis === 'barang_pengganti' && (
                    <button type="button" className="min-h-11 rounded-lg border border-amber-300 bg-amber-50 px-4 text-sm font-semibold text-amber-950 hover:bg-amber-100" onClick={() => setChange({ loan, mode: 'replacement' })}>Tinjau Barang Pengganti</button>
                  )}
                  {['menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui', 'kedaluwarsa'].includes(loan.status) && !loan.pengambilan_perlu_diperiksa && (
                    <button type="button" className="min-h-11 rounded-lg border px-4 text-sm" onClick={() => setChange({ loan, mode: 'revision' })}>Revisi Pengajuan</button>
                  )}
                  {loan.status === 'dipinjam' && loan.alur_harian?.perpanjangan?.at(-1)?.status !== 'menunggu' && (
                    <button type="button" className="min-h-11 rounded-lg border px-4 text-sm" onClick={() => setChange({ loan, mode: 'extension' })}>Ajukan Perpanjangan</button>
                  )}
                  {(loan.status === 'menunggu_surat' || loan.status === 'menunggu_verifikasi' || loan.status === 'menunggu' || loan.status === 'disetujui') && (
                    <button
                      type="button"
                      onClick={() => onNavigate(`cetak_surat_${loan.id}`)}
                      className="min-h-11 inline-flex items-center justify-center gap-2 bg-slate-700 hover:bg-slate-800 text-white font-medium text-xs px-4 py-2 rounded-lg cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2"
                    >
                      <Printer aria-hidden="true" className="w-4 h-4 shrink-0" />
                      Cetak Surat Pengajuan
                    </button>
                  )}
                  {(['menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui'].includes(loan.status) && !loan.pengambilan_perlu_diperiksa) && (
                    <button
                      type="button"
                      onClick={() => { setActionError(''); setLoanToCancel(loan); }}
                      className="min-h-11 border border-red-200 text-red-700 hover:bg-red-50 font-medium text-xs px-4 py-2 rounded-lg cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2"
                    >
                      Batalkan
                    </button>
                  )}
                </div>

              </div>
            </article>
          ))}
        </div>
      )}
      {change && <LoanChangeDialog loan={change.loan} mode={change.mode} onClose={() => setChange(null)} />}
      <ConfirmDialog
        error={actionError}
        isOpen={loanToCancel !== null}
        title="Batalkan pengajuan?"
        description={`Pengajuan ${loanToCancel?.kode || ''} akan dibatalkan dan reservasi dilepas. Lanjutkan jika barang belum diambil.`}
        confirmLabel="Ya, Batalkan"
        destructive
        onCancel={() => setLoanToCancel(null)}
        onConfirm={() => loanToCancel && handleCancel(loanToCancel)}
      />
    </div>
  );
}
