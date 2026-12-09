import { useState } from 'react';
import { ArrowRight, CalendarDays, Clock, Download, MapPin, Package, Search, Upload } from 'lucide-react';
import { canUploadPickupProof, loanDeadlines, schoolClock, serviceHours } from '../../shared/loan-time.js';
import { getBarang, getKategori, getPeminjaman, getServiceCalendar } from '../data/db';
import { getDashboardTask } from '../borrowerDashboard';
import { spreadsheetText } from '../csvSafety';
import type { Peminjaman, PeminjamanStatus, User } from '../types';
import { fmtTgl } from '../utils';
import LoanNextStep, { pickupLabel } from './LoanNextStep';

interface PeminjamDashboardProps {
  currentUser: User;
  onNavigate: (tab: string) => void;
  onSelectPeminjaman: (loan: Peminjaman, section?: 'proof') => void;
}

const labels: Record<PeminjamanStatus, string> = {
  menunggu: 'Menunggu Verifikasi',
  menunggu_verifikasi: 'Menunggu Verifikasi',
  menunggu_surat: 'Menunggu Surat Fisik',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
  dibatalkan: 'Dibatalkan',
  dipinjam: 'Dipinjam',
  selesai: 'Selesai',
  terlambat: 'Terlambat',
  tidak_diambil: 'Tidak Diambil',
  kedaluwarsa: 'Kedaluwarsa',
};

function statusTone(status: PeminjamanStatus, label: string) {
  if (label === 'Menunggu verifikasi surat TU') return 'bg-[var(--sip-tint)] text-[var(--sip-navy)]';
  if (status === 'selesai' || label === 'Siap Diambil') return 'bg-[#e8f2e9] text-[#245940]';
  if (status === 'terlambat' || status === 'ditolak') return 'bg-[#fae9e8] text-[#982f35]';
  if (status.startsWith('menunggu') || status === 'disetujui') return 'bg-[#f8eddb] text-[#76461b]';
  return 'bg-[#f0f3f8] text-[#526179]';
}

export default function PeminjamDashboard({ currentUser, onNavigate, onSelectPeminjaman }: PeminjamDashboardProps) {
  const clock = schoolClock();
  const currentYear = clock.date.slice(0, 4);
  const [reportYear, setReportYear] = useState(currentYear);
  const calendar = getServiceCalendar();
  const loans = getPeminjaman()
    .filter((loan) => loan.peminjam_id === currentUser.id)
    .sort((a, b) => b.tgl_pengajuan.localeCompare(a.tgl_pengajuan));
  const inventory = getBarang();
  const task = getDashboardTask(loans, clock, calendar);
  const todayHours = serviceHours(calendar, clock.date);
  const incompleteProofs = loans.filter((loan) => canUploadPickupProof(loan, clock) && loan.verifikasi_bukti?.status !== 'terverifikasi');
  const proofNeedsAction = incompleteProofs.filter(loan => !loan.bukti_pengambilan || loan.verifikasi_bukti?.status === 'perlu_perbaikan');
  const proofWaiting = incompleteProofs.filter(loan => loan.bukti_pengambilan && loan.verifikasi_bukti?.status !== 'perlu_perbaikan');
  const reminders = loans.filter((loan) => loan.status === 'terlambat' || (loan.status === 'dipinjam' && loan.tgl_kembali_rencana <= clock.date));
  const openCatalog = () => onNavigate('katalog');

  function displayItems(loan: Peminjaman) {
    const first = loan.items[0];
    if (!first) return loan.kode;
    const name = first.barang_nama || inventory.find(({ id }) => id === first.barang_id)?.nama || 'Barang';
    const remaining = loan.items.length - 1;
    return `${name} · ${first.jumlah} unit${remaining ? ` dan ${remaining} jenis lain` : ''}`;
  }

  function displayStatus(loan: Peminjaman) {
    const label = loan.status === 'disetujui' ? pickupLabel(loan, clock) : labels[loan.status];
    return <span className={`inline-block w-fit rounded px-2 py-1 text-xs font-semibold ${statusTone(loan.status, label)}`}>{label}</span>;
  }

  function taskContent() {
    if (!task) return (
      <>
        <h2 className="text-2xl font-bold tracking-tight sm:text-[1.75rem]">Pinjam barang untuk kegiatan sekolah</h2>
        <p className="sip-muted text-sm">Tentukan jadwal dan pilih barang yang tersedia di katalog.</p>
        <button type="button" onClick={openCatalog} className="sip-button w-fit"><Search size={17} aria-hidden="true" /> Buka katalog</button>
      </>
    );

    const { loan, kind } = task;
    const deadline = loanDeadlines(loan, clock, calendar);
    const titles = {
      return: 'Kembalikan barang ke TU',
      pickup: 'Ambil barang di TU',
      letter: 'Serahkan surat fisik ke TU',
      review: 'Periksa pengajuan Anda',
      proof: 'Lengkapi bukti pengambilan',
      scheduled: 'Lihat jadwal pengambilan',
    };
    const timing = kind === 'return'
      ? [loan.tgl_kembali_rencana, deadline.pickupEnd.slice(-5), 'Kembali']
      : kind === 'pickup' || kind === 'scheduled'
        ? [loan.tgl_mulai, loan.jam_ambil || loan.surat_waktu_mulai || deadline.pickupStart.slice(-5), 'Ambil']
        : kind === 'letter' ? [loan.tgl_mulai, deadline.letter.slice(-5), 'Batas penyerahan surat'] : null;

    return (
      <>
        {displayStatus(loan)}
        <h2 className="text-2xl font-bold tracking-tight sm:text-[1.75rem]">{titles[kind]}</h2>
        <p className="sip-muted break-words text-sm">{loan.keperluan} · {displayItems(loan)}</p>
        {timing && <p className="flex items-start gap-2 text-sm font-semibold">
          <CalendarDays size={18} aria-hidden="true" className="shrink-0 text-brand-600" />
          <span>{timing[2]} {fmtTgl(timing[0])} · {timing[1]} WIB</span>
        </p>}
        {(kind === 'pickup' || kind === 'return' || kind === 'letter') && <p className="sip-muted flex items-center gap-2 text-sm">
          <MapPin size={18} aria-hidden="true" className="text-brand-600" /> Ruang Tata Usaha
        </p>}
        {kind === 'review' && <LoanNextStep loan={loan} />}
        {kind === 'letter' ? <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onNavigate(`cetak_surat_${loan.id}`)} className="sip-button">Cetak surat</button>
          <button type="button" onClick={() => onSelectPeminjaman(loan)} className="sip-button-secondary">Lihat detail</button>
        </div> : kind === 'proof' ? (
          <button type="button" onClick={() => onSelectPeminjaman(loan, 'proof')} className="sip-button w-fit">
            <Upload size={17} aria-hidden="true" /> {loan.verifikasi_bukti?.status === 'perlu_perbaikan' ? 'Unggah ulang surat' : 'Unggah surat'}
          </button>
        ) : <button type="button" onClick={() => onSelectPeminjaman(loan)} className="sip-button w-fit">
          <ArrowRight size={17} aria-hidden="true" /> Lihat detail
        </button>}
      </>
    );
  }

  const semesterStart = `${clock.date.slice(0, 4)}-${clock.date.slice(5, 7) < '07' ? '01' : '07'}-01`;
  const semesterLoans = loans.filter((loan) => loan.tgl_pengajuan >= semesterStart);
  const categoryCounts = new Map<string, number>();
  if (currentUser.role === 'guru') {
    for (const loan of semesterLoans) {
      for (const item of loan.items) {
        const category = inventory.find(({ id }) => id === item.barang_id)?.kategori_id;
        if (category) categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + item.jumlah);
      }
    }
  }
  const topCategory = [...categoryCounts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const reportYears = [...new Set([currentYear, ...loans.map((loan) => loan.tgl_pengajuan.slice(0, 4))])].sort().reverse();
  const reportLoans = loans.filter((loan) => loan.tgl_pengajuan.startsWith(`${reportYear}-`));

  function downloadReport() {
    const rows = [
      ['Kode', 'Diajukan', 'Kegiatan', 'Status', 'Jadwal ambil', 'Jadwal kembali'],
      ...reportLoans.map((loan) => [loan.kode, loan.tgl_pengajuan, loan.keperluan, labels[loan.status], loan.tgl_mulai, loan.tgl_kembali_rencana]),
    ];
    const csv = rows.map((cells) => cells.map((cell) => `"${spreadsheetText(cell).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `laporan-pribadi-sipinjam-${reportYear}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div id="peminjam_dashboard" className="sip-page space-y-5 sm:space-y-6">
      <header className="space-y-2">
        <h1 className="sip-title">Halo, {currentUser.nama.split(/\s+/)[0]}</h1>
        <p className="sip-muted text-[15px]">Pinjam barang sekolah dan cek langkah berikutnya.</p>
      </header>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_330px] lg:gap-[18px]">
        <section aria-label="Langkah berikutnya" className="grid content-start gap-3 rounded-[10px] bg-brand-100 p-4 sm:gap-4 sm:p-6">
          {taskContent()}
        </section>
        <section className="sip-panel grid gap-3 p-4 sm:p-6">
          <h2 className="flex items-center gap-2 text-xl font-bold"><Package size={21} aria-hidden="true" className="text-brand-600" /> Pinjam barang</h2>
          <p className="sip-muted text-sm">Cari barang dan tentukan jadwal untuk melihat stok yang bisa dipinjam.</p>
          <button type="button" onClick={openCatalog} className="sip-button-secondary w-fit"><Search size={17} aria-hidden="true" /> Buka katalog</button>
          <div className="flex gap-2 border-t border-[var(--sip-border)] pt-3 text-sm">
            <Clock size={18} aria-hidden="true" className="shrink-0 text-brand-600" />
            <div>
              <p className="font-semibold">Jam layanan TU hari ini</p>
              <p className="sip-muted mt-1">{todayHours ? `${todayHours.open}–${todayHours.close} WIB` : 'Tutup hari ini'}</p>
            </div>
          </div>
        </section>
      </div>

      {proofNeedsAction.length > 0 && (
        <section aria-labelledby="pickup-proof-reminder" className="rounded-[10px] border border-amber-200 bg-[#f8eddb] p-4 text-[#76461b] sm:p-5">
          <h2 id="pickup-proof-reminder" className="font-semibold">Surat perlu tindakan Anda</h2>
          <p className="mt-1 text-sm">Lengkapi unggahan atau perbaiki surat sesuai catatan TU.</p>
          <ul className="mt-2 divide-y divide-amber-200">
            {proofNeedsAction.map((loan) => {
              const correction = loan.verifikasi_bukti?.status === 'perlu_perbaikan';
              const action = correction ? 'Unggah ulang surat' : 'Unggah surat bertanda tangan';
              return <li key={loan.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{loan.kode} · {loan.keperluan}</p>
                  <p>{correction ? 'Perlu perbaikan' : 'Belum diunggah'}</p>
                </div>
                <button type="button" onClick={() => onSelectPeminjaman(loan, 'proof')} aria-label={`${action} untuk ${loan.kode}`} className="sip-button-secondary">
                  <Upload size={17} aria-hidden="true" /> {action}
                </button>
              </li>;
            })}
          </ul>
        </section>
      )}

      {proofWaiting.length > 0 && (
        <section aria-labelledby="pickup-proof-pending" className="sip-panel p-4 sm:p-5">
          <h2 id="pickup-proof-pending" className="font-semibold">Menunggu verifikasi TU</h2>
          <p className="sip-muted mt-1 text-sm">Unggahan sudah tersimpan. Tunggu hasil pemeriksaan TU.</p>
          <ul className="mt-2 divide-y divide-[var(--sip-border)]">
            {proofWaiting.map(loan => <li key={loan.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0 break-words font-semibold">{loan.kode} · {loan.keperluan}</span>
              <button type="button" onClick={() => onSelectPeminjaman(loan, 'proof')} className="sip-button-link" aria-label={`Lihat bukti untuk ${loan.kode}`}>Lihat bukti</button>
            </li>)}
          </ul>
        </section>
      )}

      {reminders.length > 0 && <section aria-labelledby="loan-reminders" className="sip-panel space-y-2 p-4 sm:p-5">
        <h2 id="loan-reminders" className="font-semibold">Pengingat pengembalian</h2>
        {reminders.map((loan) => <div key={loan.id}>
          <button type="button" onClick={() => onSelectPeminjaman(loan)} className="sip-button-link text-left">{loan.kode} · {loan.keperluan}</button>
          <LoanNextStep loan={loan} />
        </div>)}
      </section>}

      <section aria-labelledby="recent-loans" className="sip-panel px-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2 py-3">
          <h2 id="recent-loans" className="text-lg font-bold sm:text-[1.375rem]">Peminjaman terbaru</h2>
          <button type="button" className="sip-button-link" onClick={() => onNavigate('peminjaman_saya')}>
            <ArrowRight size={17} aria-hidden="true" /> Lihat semua
          </button>
        </div>
        {loans.length === 0 ? <p className="sip-muted border-t border-[var(--sip-border)] py-5 text-sm">Pengajuan yang Anda kirim akan muncul di sini.</p> :
          <ul className="divide-y divide-[var(--sip-border)] border-t border-[var(--sip-border)]">
            {loans.slice(0, 3).map((loan) => <li key={loan.id} className="flex flex-wrap items-center justify-between gap-2 py-3 sm:gap-4 sm:py-4">
              <div className="w-full min-w-0 break-words sm:flex-1">
                <p className="text-[15px] font-semibold">{loan.keperluan}</p>
                <p className="sip-muted mt-1 text-sm">{displayItems(loan)}</p>
                {loan.status === 'ditolak' && loan.catatan_admin && <p className="mt-1 text-sm text-red-800">{loan.catatan_admin}</p>}
              </div>
              {displayStatus(loan)}
              <button type="button" className="sip-button-link" aria-label={`Detail ${loan.kode}`} onClick={() => onSelectPeminjaman(loan)}>
                <ArrowRight size={17} aria-hidden="true" /> Detail
              </button>
            </li>)}
          </ul>}
      </section>

      {currentUser.role === 'guru' && (
        <section className="sip-panel space-y-3 p-4 sm:p-5" aria-labelledby="teacher-report">
          <h2 id="teacher-report" className="text-lg font-bold">Laporan pribadi guru</h2>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="sip-muted">Pengajuan semester ini</dt><dd className="mt-1 font-semibold">{semesterLoans.length} kali</dd></div>
            <div><dt className="sip-muted">Kategori yang paling sering dipinjam</dt><dd className="mt-1 font-semibold">{getKategori().find(({ id }) => id === topCategory)?.nama || 'Belum ada data'}</dd></div>
          </dl>
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1.5 text-sm font-semibold">
              Tahun laporan
              <select value={reportYear} onChange={(event) => setReportYear(event.target.value)} className="min-h-11 rounded-[7px] border border-[var(--sip-border)] bg-white px-3 font-normal">
                {reportYears.map((year) => <option key={year} value={year}>{year}</option>)}
              </select>
            </label>
            <button type="button" className="sip-button-secondary" onClick={downloadReport} disabled={!reportLoans.length}>
              <Download size={17} aria-hidden="true" /> Unduh laporan
            </button>
          </div>
          {!reportLoans.length && <p className="sip-muted text-sm">Belum ada pengajuan pada tahun ini.</p>}
        </section>
      )}

      <details className="sip-panel px-4 text-sm sm:px-5">
        <summary className="cursor-pointer py-3 font-semibold">Prosedur peminjaman</summary>
        <ol className="sip-muted list-decimal space-y-2 pb-4 pl-5">
          <li>Pilih jadwal dan barang dari katalog.</li>
          <li>Isi data kegiatan. Jika status menunggu surat fisik, cetak surat dan serahkan ke TU.</li>
          <li>Setelah pengajuan disetujui, unggah surat bertanda tangan dan tunggu verifikasi TU sebelum mengambil barang.</li>
          <li>Cek jadwal di Peminjaman Saya, ambil barang saat siap, lalu kembalikan sesuai jadwal.</li>
        </ol>
      </details>
    </div>
  );
}
