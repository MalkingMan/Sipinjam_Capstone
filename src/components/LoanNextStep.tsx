import { hasVerifiedPickupProof, loanDeadlines, schoolClock, serviceHours, serviceIssue } from '../../shared/loan-time.js';
import { getServiceCalendar } from '../data/db';
import type { Peminjaman } from '../types';
import { fmtTgl } from '../utils';

export function pickupLabel(loan: Peminjaman, clock = schoolClock()) {
  const deadlines = loanDeadlines(loan, clock, getServiceCalendar());
  if (loan.pengambilan_perlu_diperiksa || deadlines.pickupClosed) return 'Pengambilan perlu diperiksa TU';
  if (loan.penyesuaian_stok?.status === 'perlu_penyesuaian') return 'Perlu penyesuaian stok';
  if (!hasVerifiedPickupProof(loan)) {
    if (loan.verifikasi_bukti?.status === 'perlu_perbaikan') return 'Surat perlu perbaikan';
    return loan.bukti_pengambilan ? 'Menunggu verifikasi surat TU' : 'Menunggu surat bertanda tangan';
  }
  if (deadlines.pickupOpen) return 'Siap Diambil';
  return clock.date < loan.tgl_mulai ? 'Disetujui — menunggu jadwal' : 'Disetujui — di luar jam layanan';
}

export default function LoanNextStep({ loan, admin = false }: { loan: Peminjaman; admin?: boolean }) {
  const clock = schoolClock();
  const calendar = getServiceCalendar();
  const deadlines = loanDeadlines(loan, clock, calendar);
  const scheduledReturnTime = deadlines.pickupEnd.slice(-5);
  const returnIssue = ['disetujui', 'dipinjam'].includes(loan.status) && !deadlines.pickupClosed
    ? serviceIssue(calendar, loan.tgl_kembali_rencana, scheduledReturnTime, 'return')
    : null;
  const returnMessage = returnIssue
    ? `Jadwal kembali ${fmtTgl(loan.tgl_kembali_rencana)} pukul ${scheduledReturnTime} WIB terdampak perubahan jam layanan. Hubungi TU dan sebutkan kode ${loan.kode}.`
    : null;
  const extension = loan.alur_harian?.perpanjangan?.at(-1);
  const stock = loan.status === 'disetujui' && !loan.pengambilan_perlu_diperiksa && !deadlines.pickupClosed ? loan.penyesuaian_stok : null;
  if (stock?.status === 'perlu_penyesuaian') {
    const proposal = stock.usulan;
    const summary = proposal?.jenis === 'kurangi_jumlah'
      ? `Kurangi jumlah ${proposal.barang_nama} menjadi ${proposal.jumlah} unit.`
      : proposal?.jenis === 'barang_pengganti'
        ? `Ganti ${proposal.barang_nama} dengan ${proposal.barang_pengganti_nama} (${proposal.jumlah} unit).`
        : proposal?.jenis === 'jadwal_alternatif'
          ? `Ambil ${fmtTgl(proposal.tgl_mulai)} pukul ${proposal.jam_ambil} WIB. Kembali ${fmtTgl(proposal.tgl_kembali_rencana)} pukul ${proposal.jam_kembali} WIB.`
          : null;
    const next = proposal?.jenis === 'barang_pengganti'
      ? 'Pilih Tinjau Barang Pengganti di Peminjaman Saya untuk memeriksa barang, jadwal, dan surat sebelum mengirim.'
      : proposal ? 'Gunakan Revisi Pengajuan di Peminjaman Saya. Jika jam ambil sudah lewat, pilih jam ambil baru.'
        : 'Hubungi TU dengan kode pengajuan ini. Anda dapat menyesuaikan jumlah atau jadwal lewat Revisi Pengajuan di Peminjaman Saya.';
    return <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">Perlu penyesuaian stok</p>
      <ul className="list-disc space-y-1 pl-4">
        {stock.items.map(item => <li key={item.barang_id}>{item.barang_nama} tersedia {item.tersedia} dari {item.jumlah} unit yang dibutuhkan.</li>)}
      </ul>
      {proposal && <div className="space-y-1 border-t border-amber-200 pt-2">
        <p className="font-semibold">Usulan TU</p>
        <p>{summary}</p>
        <p className="break-words">{proposal.alasan}</p>
        <p>{proposal.bersyarat_stok ? 'Jadwal ini bergantung pada stok yang masih tertahan. Hubungi TU sebelum merevisi.' : 'Ketersediaan usulan diperiksa kembali saat pengajuan baru atau revisi.'}</p>
      </div>}
      {!admin && <p>{next}</p>}
      {returnMessage && <p>{returnMessage}</p>}
    </div>;
  }
  let message: string | undefined;
  if (loan.status === 'menunggu_surat') {
    message = `Cetak dan serahkan surat fisik ke TU sebelum ${fmtTgl(loan.tgl_mulai)} pukul ${deadlines.letter.slice(-5)} WIB.`;
  } else if (loan.status === 'kedaluwarsa') {
    message = loan.alasan_kedaluwarsa === 'surat' ? 'Tenggat penyerahan surat terlewati. Revisi jadwal untuk mengajukan kembali.' : 'Jadwal berakhir sebelum pengajuan disetujui. Revisi jadwal untuk mengajukan kembali.';
  } else if (loan.status === 'disetujui') {
    if (loan.pengambilan_perlu_diperiksa || deadlines.pickupClosed) {
      message = 'Batas pengambilan sudah lewat. Hubungi TU untuk memastikan apakah barang sudah diambil.';
    } else if (!hasVerifiedPickupProof(loan)) {
      message = loan.verifikasi_bukti?.status === 'perlu_perbaikan'
        ? (admin ? 'Peminjam perlu memperbaiki surat sebelum pengambilan.' : 'Baca catatan TU dan unggah ulang surat sebelum mengambil barang.')
        : loan.bukti_pengambilan
          ? (admin ? 'Periksa surat bertanda tangan sebelum menyerahkan barang.' : 'Surat sudah dikirim. Tunggu verifikasi TU sebelum mengambil barang.')
          : (admin ? 'Tunggu unggahan surat bertanda tangan sebelum menyerahkan barang.' : 'Unggah surat bertanda tangan di bagian Surat bukti pengambilan. Tunggu verifikasi TU sebelum mengambil barang.');
    } else {
      const planned = loan.jam_ambil || loan.surat_waktu_mulai || deadlines.pickupStart.slice(-5);
      const hours = serviceHours(calendar, loan.tgl_mulai);
      message = serviceIssue(calendar, loan.tgl_mulai, planned, 'pickup')
        ? `Jadwal ambil ${fmtTgl(loan.tgl_mulai)} pukul ${planned} WIB terdampak perubahan jam layanan. Hubungi TU dan sebutkan kode ${loan.kode}.`
        : `Jadwal ambil di Ruang TU ${fmtTgl(loan.tgl_mulai)} pukul ${planned} WIB. Jika perlu mengambil lebih awal pada tanggal yang sama, hubungi TU pada jam layanan ${hours.open}–${hours.close} WIB. Tunjukkan kode ${loan.kode}. Batas pengambilan ${fmtTgl(loan.tgl_kembali_rencana)} pukul ${deadlines.pickupEnd.slice(-5)} WIB.`;
    }
  } else if (loan.status === 'terlambat') {
    message = 'Batas pengembalian terlewati. Segera kembalikan barang ke Ruang TU.';
  } else if (loan.status === 'dipinjam') {
    if (!returnIssue && loan.tgl_kembali_rencana === clock.date) {
      message = `Jatuh tempo hari ini. Kembalikan barang ke Ruang TU sebelum ${scheduledReturnTime} WIB.`;
    }
  }

  if (!message && !returnMessage && !extension) return null;
  const extensionLabels = {
    menunggu: 'Perpanjangan diajukan hingga',
    disetujui: 'Perpanjangan disetujui hingga',
    ditolak: 'Perpanjangan ditolak',
    ditutup: 'Permintaan perpanjangan ditutup',
  };
  const awaitingExtension = extension?.status === 'menunggu';
  const proposedReturn = extension ? fmtTgl(extension.tanggal_baru) + (extension.jam_baru ? ` pukul ${extension.jam_baru} WIB` : '') : '';
  return <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800 space-y-1">
    {stock?.status === 'stok_kembali' && <p className="font-semibold text-green-800">Stok tersedia kembali. Pengambilan dapat dilanjutkan sesuai jadwal layanan.</p>}
    {message && <p>{message}</p>}
    {returnMessage && <p>{returnMessage}</p>}
    {awaitingExtension && <p><strong>Wajib kembali</strong> {fmtTgl(loan.tgl_kembali_rencana)} pukul {scheduledReturnTime} WIB.</p>}
    {extension && (
      <div>
        <p>
          <strong>{extensionLabels[extension.status]}</strong>
          {awaitingExtension || extension.status === 'disetujui' ? ` ${proposedReturn}` : ` · Usulan hingga ${proposedReturn}`}
          {awaitingExtension && (loan.status === 'terlambat'
            ? ' · Tenggat pengembalian terlewati. Hubungi TU.'
            : ' · Menunggu keputusan TU.')}
        </p>
        {extension.catatan && <p className="break-words">Catatan TU: {extension.catatan}</p>}
      </div>
    )}
  </div>;
}
