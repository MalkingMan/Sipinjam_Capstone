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
import LoanNextStep, { pickupLabel } from './LoanNextStep';
import LoanChangeDialog, { type LoanChangeMode } from './LoanChangeDialog';
import { canUploadPickupProof, schoolClock } from '../../shared/loan-time.js';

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
  const clock = schoolClock();
  const waitingLoans = myLoans.filter(loan => (
    ['menunggu', 'menunggu_surat', 'menunggu_verifikasi'].includes(loan.status) ||
    (loan.status === 'disetujui' && canUploadPickupProof(loan, clock) && pickupLabel(loan, clock) !== 'Siap Diambil')
  ));
  const readyLoans = myLoans.filter(loan => loan.status === 'disetujui' && pickupLabel(loan, clock) === 'Siap Diambil');
  const loanGroups: Partial<Record<typeof filter, Peminjaman[]>> = {
    semua: myLoans, menunggu: waitingLoans, siap: readyLoans,
  };
  const filteredLoans = loanGroups[filter] ?? myLoans.filter(loan => loan.status === filter);

  const tabFilters: { key: typeof filter; label: string }[] = [
    { key: 'semua', label: `Semua status (${myLoans.length})` },
    { key: 'menunggu', label: `Menunggu (${waitingLoans.length})` },
    { key: 'siap', label: `Siap Diambil (${readyLoans.length})` },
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
    <div id="peminjaman_saya_view" className="sip-page space-y-5 sm:space-y-6">
      <header>
        <h1 className="sip-title">Peminjaman saya</h1>
        <p className="sip-muted mt-2 text-sm sm:text-base">Lihat status, jadwal, dan langkah berikutnya untuk setiap pinjaman.</p>
      </header>

      <div className="w-full sm:max-w-xs">
        <label htmlFor="loan-filter" className="mb-1.5 block text-sm font-semibold">Filter status</label>
        <select id="loan-filter" value={filter} onChange={event => setFilter(event.target.value as typeof filter)}
          className="min-h-11 w-full rounded-[7px] border border-[var(--sip-border)] bg-white px-3 text-sm">
          {tabFilters.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>

      <section aria-labelledby="loan-history" className="sip-panel px-4 sm:px-5">
        <h2 id="loan-history" className="pt-4 pb-2 text-lg font-semibold text-[var(--sip-navy)] sm:pt-5">Riwayat pinjaman</h2>
        {filteredLoans.length === 0 ? (
          <div className="space-y-2 p-5 text-center sm:p-8">
            <span className="mx-auto grid size-11 place-items-center rounded-[7px] bg-[var(--sip-tint)] text-[var(--sip-blue)]">
              <ClipboardList className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="font-semibold">{filter === 'semua' ? 'Belum ada pengajuan' : 'Belum ada pengajuan dengan status ini'}</p>
            <p className="sip-muted text-sm">{filter === 'semua' ? 'Pilih barang dari katalog untuk mengajukan pinjaman.' : 'Pilih filter lain untuk melihat pengajuan lainnya.'}</p>
            <button type="button" onClick={() => onNavigate('katalog')} className="sip-button-secondary mt-2">
              Lihat katalog barang
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--sip-border)]">
            {filteredLoans.map(loan => (
              <article key={loan.id} aria-labelledby={`loan-title-${loan.id}`} className="space-y-3 py-4">
                <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <h3 id={`loan-title-${loan.id}`} className="break-words text-base font-semibold text-[var(--sip-navy)]">{loan.keperluan || loan.kode}</h3>
                    <p className="sip-muted break-words text-sm">{loan.kode} · {loan.organisasi_nama || loan.kategori_kegiatan}</p>
                    <p className="sip-muted break-words text-sm">
                      {loan.items.map(item => {
                        const barang = allBarang.find(candidate => candidate.id === item.barang_id);
                        return `${item.barang_nama || barang?.nama || 'Barang'} ×${item.jumlah}`;
                      }).join(', ')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 lg:justify-end">
                    <LoanStatus loan={loan} clock={clock} />
                    <button
                      type="button"
                      onClick={() => onSelectPeminjaman(loan)}
                      aria-label={`Lihat detail peminjaman ${loan.kode}`}
                      className="sip-button-link"
                    >
                      Lihat detail
                      <ChevronRight aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <p className="sip-muted flex items-start gap-2 text-sm">
                  <CalendarDays aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sip-blue)]" />
                  <span>Ambil {fmtTgl(loan.tgl_mulai)}{loan.jam_ambil && ` · ${loan.jam_ambil} WIB`}<br className="sm:hidden" /><span className="hidden sm:inline"> · </span>Kembali {fmtTgl(loan.tgl_kembali_rencana)}{loan.jam_kembali && ` · ${loan.jam_kembali} WIB`}</span>
                </p>
                <div className="empty:hidden"><LoanNextStep loan={loan} /></div>

                <div className="flex flex-wrap gap-2 empty:hidden">
                  {loan.status === 'disetujui' && !loan.pengambilan_perlu_diperiksa && loan.penyesuaian_stok?.usulan?.jenis === 'barang_pengganti' && (
                    <button type="button" className="sip-button-secondary" onClick={() => setChange({ loan, mode: 'replacement' })}>Tinjau barang pengganti</button>
                  )}
                  {['menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui', 'kedaluwarsa'].includes(loan.status) && !loan.pengambilan_perlu_diperiksa && (
                    <button type="button" className="sip-button-secondary" onClick={() => setChange({ loan, mode: 'revision' })}>Revisi pengajuan</button>
                  )}
                  {loan.status === 'dipinjam' && loan.alur_harian?.perpanjangan?.at(-1)?.status !== 'menunggu' && (
                    <button type="button" className="sip-button-secondary" onClick={() => setChange({ loan, mode: 'extension' })}>Ajukan perpanjangan</button>
                  )}
                  {['menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui'].includes(loan.status) && (
                    <button type="button" onClick={() => onNavigate(`cetak_surat_${loan.id}`)} className="sip-button">
                      <Printer aria-hidden="true" className="h-4 w-4 shrink-0" />
                      Cetak surat
                    </button>
                  )}
                  {['menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui'].includes(loan.status) && !loan.pengambilan_perlu_diperiksa && (
                    <button
                      type="button"
                      onClick={() => { setActionError(''); setLoanToCancel(loan); }}
                      className="min-h-11 rounded-[7px] border border-red-200 px-3 text-sm font-semibold text-red-700 hover:bg-red-50"
                    >
                      Batalkan
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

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

const loanStatusDisplay = {
  menunggu_surat: ['Menunggu surat fisik', 'bg-amber-50 text-amber-900'],
  menunggu_verifikasi: ['Surat diterima · menunggu verifikasi', 'bg-amber-50 text-amber-900'],
  menunggu: ['Surat diterima · menunggu verifikasi', 'bg-amber-50 text-amber-900'],
  dipinjam: ['Sedang dipinjam', 'bg-[var(--sip-tint)] text-[var(--sip-navy)]'],
  selesai: ['Selesai dikembalikan', 'bg-green-50 text-green-800'],
  ditolak: ['Ditolak admin', 'bg-red-50 text-red-700'],
  dibatalkan: ['Dibatalkan', 'bg-[var(--sip-paper)] text-[var(--sip-muted)]'],
  kedaluwarsa: ['Kedaluwarsa', 'bg-[var(--sip-paper)] text-[var(--sip-muted)]'],
  tidak_diambil: ['Tidak diambil', 'bg-[var(--sip-paper)] text-[var(--sip-muted)]'],
  terlambat: ['Terlambat', 'bg-red-50 text-red-700'],
};

const pickupStatusTones: Record<ReturnType<typeof pickupLabel>, string> = {
  'Siap Diambil': 'bg-green-50 text-green-800',
  'Menunggu verifikasi surat TU': 'bg-[var(--sip-tint)] text-[var(--sip-navy)]',
  'Disetujui — menunggu jadwal': 'bg-[var(--sip-tint)] text-[var(--sip-navy)]',
  'Disetujui — di luar jam layanan': 'bg-[var(--sip-tint)] text-[var(--sip-navy)]',
  'Pengambilan perlu diperiksa TU': 'bg-amber-50 text-amber-900',
  'Perlu penyesuaian stok': 'bg-amber-50 text-amber-900',
  'Surat perlu perbaikan': 'bg-amber-50 text-amber-900',
  'Menunggu surat bertanda tangan': 'bg-amber-50 text-amber-900',
};

function LoanStatus({ loan, clock }: { loan: Peminjaman; clock: ReturnType<typeof schoolClock> }) {
  const pickup = loan.status === 'disetujui' ? pickupLabel(loan, clock) : null;
  const [label, color] = pickup ? [pickup, pickupStatusTones[pickup]]
    : loanStatusDisplay[loan.status] ?? [loan.status, 'bg-[var(--sip-paper)] text-[var(--sip-muted)]'];

  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${color}`}>
      {loan.status === 'terlambat' && <AlertTriangle aria-hidden="true" className="h-3 w-3 shrink-0" />}
      {label}
    </span>
  );
}
