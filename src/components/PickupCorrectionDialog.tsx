import { useCallback, useRef, useState } from 'react';
import { Peminjaman, DetailPeminjaman } from '../types';
import { correctPickup, getPeminjaman, hydrateFromBackend, PickupCorrectionPayload } from '../data/db';
import { getLocalDateString } from '../dateAvailability';
import { useAccessibleDialog } from '../useAccessibleDialog';

export default function PickupCorrectionDialog({ loan, onClose, onSaved }: { loan: Peminjaman; onClose: () => void; onSaved: (loan: Peminjaman) => void }) {
  const [currentLoan, setCurrentLoan] = useState(loan);
  const [hasil, setHasil] = useState<PickupCorrectionPayload['hasil']>('belum_kembali');
  const [pickup, setPickup] = useState('');
  const [returned, setReturned] = useState('');
  const [reason, setReason] = useState('');
  const [conditions, setConditions] = useState<Record<string, DetailPeminjaman['kondisi_kembali']>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const close = useCallback(() => { if (!saving.current) onClose(); }, [onClose]);
  const dialog = useAccessibleDialog<HTMLDivElement>(true, close);
  const today = getLocalDateString();
  const inputClass = 'w-full min-h-11 border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white';
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    setError('');
    if (!reason.trim()) { setError('Alasan koreksi wajib diisi.'); return; }
    if (hasil !== 'tidak_diambil' && (!pickup || pickup < loan.tgl_mulai || pickup > today)) { setError('Isi tanggal pengambilan sebenarnya, antara tanggal mulai dan hari ini.'); return; }
    if (hasil === 'sudah_kembali' && (!returned || returned < pickup || returned > today)) { setError('Tanggal kembali harus antara tanggal pengambilan dan hari ini.'); return; }
    if (hasil === 'sudah_kembali' && loan.items.some(i => !conditions[i.barang_id])) { setError('Pilih kondisi pengembalian untuk setiap barang.'); return; }
    saving.current = true; setBusy(true);
    try {
      const result = await correctPickup(currentLoan, { hasil, alasan: reason.trim(), tgl_ambil_aktual: pickup || undefined, tgl_kembali_aktual: returned || undefined, items: hasil === 'sudah_kembali' ? loan.items.map(i => ({ ...i, kondisi_kembali: conditions[i.barang_id], catatan_kondisi: notes[i.barang_id] || '' })) : undefined });
      onSaved(result.loan);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Koreksi belum tersimpan.');
      await hydrateFromBackend();
      const latest = getPeminjaman().find(l => l.id === loan.id);
      if (latest) {
        setCurrentLoan(latest);
        if (latest.koreksi_pengambilan && latest.status !== 'disetujui') onSaved(latest);
      }
    } finally { saving.current = false; setBusy(false); }
  }
  return <div className="fixed inset-0 z-50 bg-gray-900/50 p-4 flex items-center justify-center" onClick={close}>
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="pickup-correction-title" tabIndex={-1} className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
      <h2 id="pickup-correction-title" className="text-lg font-semibold text-gray-900">Koreksi Pengambilan</h2>
      <p className="mt-1 text-sm text-gray-600">{loan.kode} — {loan.peminjam_nama}. Catat kejadian sebenarnya; tanggal pengajuan dan jadwal awal tetap tersimpan.</p>
      <form onSubmit={submit} noValidate className="mt-4 space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <fieldset disabled={busy} className="space-y-4">
          <label className="block text-sm font-medium">Kondisi sebenarnya<select value={hasil} onChange={e => setHasil(e.target.value as typeof hasil)} className={inputClass}>
            <option value="belum_kembali">Sudah diambil, belum dikembalikan</option><option value="sudah_kembali">Sudah diambil dan sudah dikembalikan</option><option value="tidak_diambil">Tidak pernah diambil</option>
          </select></label>
          {hasil !== 'tidak_diambil' && <label className="block text-sm font-medium">Tanggal pengambilan sebenarnya<input type="date" min={loan.tgl_mulai} max={today} value={pickup} onChange={e => setPickup(e.target.value)} className={inputClass} required /></label>}
          {hasil === 'sudah_kembali' && <>
            <label className="block text-sm font-medium">Tanggal pengembalian sebenarnya<input type="date" min={pickup || loan.tgl_mulai} max={today} value={returned} onChange={e => setReturned(e.target.value)} className={inputClass} required /></label>
            {loan.items.map(i => <div key={i.barang_id} className="rounded-lg border p-3 space-y-2"><label className="block text-sm font-medium">Kondisi {i.barang_nama || i.barang_id} (×{i.jumlah})<select className={inputClass} value={conditions[i.barang_id] || ''} onChange={e => setConditions(c => ({ ...c, [i.barang_id]: e.target.value as DetailPeminjaman['kondisi_kembali'] }))} required><option value="">Pilih kondisi</option><option value="baik">Baik</option><option value="rusak_ringan">Rusak ringan</option><option value="rusak_berat">Rusak berat — ditarik dari stok</option><option value="hilang">Hilang — ditarik dari stok</option></select></label><label className="block text-sm">Catatan kondisi (opsional)<input maxLength={1000} value={notes[i.barang_id] || ''} onChange={e => setNotes(n => ({ ...n, [i.barang_id]: e.target.value }))} className={inputClass} /></label></div>)}
          </>}
          <label className="block text-sm font-medium">Alasan koreksi (wajib)<textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={2000} rows={3} className={inputClass} placeholder="Contoh: Barang sudah diserahkan, petugas lupa mencatat pengambilan." required /></label>
        </fieldset>
        <p className="text-xs text-gray-600">{hasil === 'belum_kembali' ? 'Status menjadi Terlambat dan barang mengurangi stok fisik.' : hasil === 'sudah_kembali' ? 'Status menjadi Selesai. Kondisi rusak berat/hilang mengurangi total stok.' : 'Status menjadi Tidak Diambil; tidak ada barang yang diserahkan.'} Nama petugas dan waktu pencatatan disimpan otomatis.</p>
        <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={close} className="min-h-11 rounded-lg border px-4 text-sm">Batal</button><button disabled={busy} type="submit" className="min-h-11 rounded-lg bg-slate-700 px-4 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Menyimpan…' : 'Simpan Koreksi'}</button></div>
      </form>
    </div>
  </div>;
}
