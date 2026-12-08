import { useCallback, useRef, useState } from 'react';
import { loanDays, scheduleError, serviceHours, serviceIssue, serviceTimeOptions, shiftDate } from '../../shared/loan-time.js';
import { extendLoan, getServiceCalendar, reviseLoan, submitLoanReplacement, type LoanRevision } from '../data/db';
import { ApiError } from '../data/api';
import type { Peminjaman } from '../types';
import { useAccessibleDialog } from '../useAccessibleDialog';
import LoanDateInput from './LoanDateInput';
import LoanScheduleFields from './LoanScheduleFields';
import SchoolTimePicker from './SchoolTimePicker';

export type LoanChangeMode = 'revision' | 'extension' | 'replacement';
type RevisionFields = Omit<LoanRevision, 'items'>;

export default function LoanChangeDialog({ loan, mode, onClose }: {
  loan: Peminjaman; mode: LoanChangeMode; onClose: () => void;
}) {
  const revision = mode !== 'extension';
  const isReplacement = mode === 'replacement';
  const proposal = revision ? loan.penyesuaian_stok?.usulan : null;
  const alternate = proposal?.jenis === 'jadwal_alternatif' ? proposal : null;
  const replacement = isReplacement && proposal?.jenis === 'barang_pengganti' ? proposal : null;
  const [start, setStart] = useState(alternate?.tgl_mulai || loan.tgl_mulai);
  const [end, setEnd] = useState(revision ? alternate?.tgl_kembali_rencana || loan.tgl_kembali_rencana : '');
  const [pickupTime, setPickupTime] = useState(alternate?.jam_ambil || loan.jam_ambil || loan.surat_waktu_mulai || '07:00');
  const [returnTime, setReturnTime] = useState(alternate?.jam_kembali || loan.jam_kembali || loan.surat_waktu_selesai || '15:30');
  const existingEvent = loan.surat_tanggal_kegiatan || loan.tgl_mulai;
  const [eventDate, setEventDate] = useState(alternate && (existingEvent < alternate.tgl_mulai || existingEvent > alternate.tgl_kembali_rencana) ? '' : existingEvent);
  const [startTime, setStartTime] = useState(loan.surat_waktu_mulai || '07:00');
  const [endTime, setEndTime] = useState(loan.surat_waktu_selesai || '15:30');
  const [purpose, setPurpose] = useState(loan.keperluan);
  const [items, setItems] = useState(() => proposal?.jenis === 'kurangi_jumlah'
    ? loan.items.map(item => item.barang_id === proposal.barang_id ? { ...item, jumlah: proposal.jumlah } : item)
    : loan.items);
  const [approval, setApproval] = useState(isReplacement && loan.alur_harian?.klaim_pembina === true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [replacementRequestId] = useState(() => isReplacement ? crypto.randomUUID() : '');
  const [pendingReplacement, setPendingReplacement] = useState<RevisionFields | null>(null);
  const saving = useRef(false);
  const close = useCallback(() => { if (!saving.current) onClose(); }, [onClose]);
  const dialog = useAccessibleDialog<HTMLDivElement>(true, close);
  const field = 'block min-h-11 w-full rounded-[7px] border border-[var(--sip-border)] bg-white px-3 py-2 text-sm text-[var(--sip-ink)]';
  const extensionMin = shiftDate(loan.tgl_kembali_rencana, 1);
  const calendar = getServiceCalendar();
  const returnTimes = !revision && end ? serviceTimeOptions(calendar, end, 'return') : [];

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || (isReplacement && !replacement)) return;
    const issue = pendingReplacement ? null : revision
      ? scheduleError({ tgl_mulai: start, tgl_kembali_rencana: end, jam_ambil: pickupTime, jam_kembali: returnTime,
          surat_tanggal_kegiatan: eventDate, surat_waktu_mulai: startTime, surat_waktu_selesai: endTime }, new Date(), calendar)
      : !end ? 'Pilih tanggal pengembalian baru.' : serviceIssue(calendar, end, returnTime, 'return');
    if (issue) { setError(issue); return; }
    const fields = pendingReplacement ?? {
      tgl_mulai: start, tgl_kembali_rencana: end, jam_ambil: pickupTime, jam_kembali: returnTime,
      surat_tanggal_kegiatan: eventDate, surat_waktu_mulai: startTime, surat_waktu_selesai: endTime,
      keperluan: purpose, persetujuan_pembina: approval,
    };
    saving.current = true;
    setBusy(true); setError('');
    try {
      if (isReplacement) {
        await submitLoanReplacement(loan, fields, replacementRequestId);
      } else if (revision) {
        await reviseLoan(loan, { ...fields, items });
      } else {
        await extendLoan(loan, 'request', { tgl_kembali: end, jam_kembali: returnTime, note: reason });
      }
      onClose();
    } catch (e) {
      if (isReplacement && (!(e instanceof ApiError) || e.status >= 500)) {
        setPendingReplacement(fields);
        setError('Hasil pengiriman belum terkonfirmasi. Kirim ulang pengajuan yang sama untuk memeriksa hasilnya.');
        return;
      }
      setPendingReplacement(null);
      setError(e instanceof Error ? e.message : 'Perubahan belum tersimpan.');
    } finally {
      saving.current = false; setBusy(false);
    }
  }

  return <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[var(--sip-ink)]/55 p-4">
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="loan-change-title" tabIndex={-1} className="sip-panel max-h-[calc(100dvh-2rem)] w-full max-w-[45rem] overflow-y-auto p-4 shadow-lg sm:p-6">
      <h2 id="loan-change-title" className="mb-1 break-words text-xl font-semibold text-[var(--sip-navy)] sm:text-2xl">{isReplacement ? 'Tinjau barang pengganti' : revision ? 'Revisi pengajuan' : 'Ajukan perpanjangan'}</h2>
      <p className="sip-muted mb-3 break-words text-sm">{loan.kode}</p>
      <p className="sip-muted mb-4 text-sm">{isReplacement ? 'Reservasi saat ini tetap berlaku sampai pengajuan pengganti tersimpan. Setelah mengirim, cetak surat terbaru dan serahkan ke TU untuk persetujuan ulang.' : revision ? 'Setelah revisi, cetak ulang surat dan serahkan ke TU untuk diperiksa kembali.' : 'Tanggal kembali berubah setelah TU menyetujui. Tetap ikuti jadwal lama selama permintaan diproses.'}</p>
      {revision && loan.bukti_pengambilan && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">{loan.verifikasi_bukti?.status === 'terverifikasi' ? 'Verifikasi surat sebelumnya gugur setelah perubahan disimpan.' : 'Surat yang sudah diunggah perlu diganti.'}</p>
          <p className="mt-1">Setelah pengajuan versi baru disetujui, unggah ulang surat bertanda tangan yang terbaru dan tunggu verifikasi TU sebelum mengambil barang.</p>
        </div>
      )}
      {(alternate || proposal?.jenis === 'kurangi_jumlah') && <p className="mb-4 rounded-[7px] bg-amber-50 p-3 text-sm text-amber-900">Formulir memuat usulan TU. Periksa kembali jumlah, jadwal pengambilan, dan waktu kegiatan sebelum menyimpan.</p>}
      {replacement && <div className="mb-4 space-y-3 rounded-[7px] border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
        <div>
          <p className="font-semibold">Usulan TU</p>
          <p className="break-words">Ganti {replacement.barang_nama} dengan {replacement.barang_pengganti_nama}.</p>
          <p className="break-words">{replacement.alasan}</p>
        </div>
        <ul aria-label="Barang yang akan diajukan" className="space-y-1 border-t border-amber-200 pt-2">
          {loan.items.map(item => <li key={item.barang_id} className="flex justify-between gap-2 break-words">
            <span className="min-w-0">{item.barang_id === replacement.barang_id ? replacement.barang_pengganti_nama || replacement.barang_pengganti_id : item.barang_nama || item.barang_id}</span>
            <span className="shrink-0 font-medium">{item.barang_id === replacement.barang_id ? replacement.jumlah : item.jumlah} unit</span>
          </li>)}
        </ul>
      </div>}
      <form onSubmit={submit} className="space-y-4">
        {error && <p role="alert" className="rounded-[7px] border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <fieldset disabled={busy || pendingReplacement !== null} className="min-w-0 space-y-3">
          {revision ? <>
            {isReplacement && <dl className="grid grid-cols-1 gap-3 rounded-[7px] border border-[var(--sip-border)] bg-[var(--sip-tint)] p-3 text-sm sm:grid-cols-2">
              <div><dt className="text-slate-600">Organisasi</dt><dd className="break-words font-medium">{loan.organisasi_nama || loan.ekstra_nama || loan.kategori_kegiatan}</dd></div>
              <div><dt className="text-slate-600">Nama kegiatan</dt><dd className="break-words font-medium">{loan.surat_nama_kegiatan}</dd></div>
              <div><dt className="text-slate-600">Tempat kegiatan</dt><dd className="break-words font-medium">{loan.surat_tempat}</dd></div>
              <div><dt className="text-slate-600">Penanggung jawab</dt><dd className="break-words font-medium">{loan.surat_ketua_panitia}</dd></div>
              {loan.catatan_peminjam && <div className="sm:col-span-2"><dt className="text-slate-600">Catatan peminjam</dt><dd className="break-words font-medium">{loan.catatan_peminjam}</dd></div>}
            </dl>}
            <LoanScheduleFields idPrefix="revision_" schedule={{ tglMulai: start, tglKembali: end, jamAmbil: pickupTime, jamKembali: returnTime }}
              onChange={next => { setError(''); setStart(next.tglMulai); setEnd(next.tglKembali); setPickupTime(next.jamAmbil); setReturnTime(next.jamKembali); }} />
            <label className="block space-y-1 text-sm font-medium">Tanggal kegiatan<input required type="date" min={start} max={end} value={eventDate} onChange={e => setEventDate(e.target.value)} className={field} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-sm font-medium">Jam mulai kegiatan (WIB)<input required type="time" value={startTime} onChange={e => setStartTime(e.target.value)} className={field} /></label>
              <label className="block space-y-1 text-sm font-medium">Jam selesai kegiatan (WIB)<input required type="time" value={endTime} onChange={e => setEndTime(e.target.value)} className={field} /></label>
            </div>
            <label className="block space-y-1 text-sm font-medium">Keperluan<input required maxLength={200} value={purpose} onChange={e => setPurpose(e.target.value)} className={field} /></label>
            {!isReplacement && items.map((item, index) => <label key={item.barang_id} className="block text-sm">Jumlah {item.barang_nama || item.barang_id}<input required type="number" min={1} step={1} value={Number.isFinite(item.jumlah) ? item.jumlah : ''} onChange={e => { const jumlah = e.target.valueAsNumber; setItems(old => old.map((row, i) => i === index ? { ...row, jumlah } : row)); }} className={field} /></label>)}
            {loanDays(start, end) > 7 && <label className="flex min-h-11 items-center gap-2 text-sm"><input required type="checkbox" checked={approval} onChange={e => setApproval(e.target.checked)} />Saya sudah memperoleh persetujuan wali kelas atau pembina.</label>}
          </> : <>
            <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
              <div>
                <label htmlFor="extension_date" className="mb-1.5 block text-xs font-medium text-[var(--sip-muted)]">Tanggal kembali baru</label>
                <LoanDateInput id="extension_date" min={extensionMin} value={end} className={field} calendarLabel="Kalender perpanjangan"
                  disabledDateReason={date => serviceHours(calendar, date) ? null : 'TU tutup pada tanggal pengembalian tersebut.'}
                  onChange={date => { setError(''); setEnd(date); if (!serviceTimeOptions(calendar, date, 'return').includes(returnTime)) setReturnTime(''); }} />
              </div>
              <SchoolTimePicker id="extension_time" label="Jam pengembalian (WIB)" value={returnTime} allowed={returnTimes} onChange={setReturnTime} />
            </div>
            <label className="block space-y-1 text-sm font-medium">Alasan perpanjangan<textarea required maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} className={field} /></label>
          </>}
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={close} className="sip-button-secondary">{isReplacement ? 'Tutup' : 'Batal'}</button>
          <button disabled={busy || (isReplacement && !replacement)} className="sip-button">{busy ? 'Menyimpan…' : pendingReplacement ? 'Kirim ulang' : isReplacement ? 'Kirim Pengajuan Pengganti' : revision ? 'Simpan revisi' : 'Kirim permintaan'}</button>
        </div>
      </form>
    </div>
  </div>;
}
