import { useCallback, useRef, useState } from 'react';
import { Peminjaman } from '../types';
import { correctPickup, getPeminjaman, hydrateFromBackend, PickupCorrectionPayload } from '../data/db';
import { getLocalDateString } from '../dateAvailability';
import { useAccessibleDialog } from '../useAccessibleDialog';
import ReturnConditionFields from './ReturnConditionFields';
import { jumlahPengembalian, type JumlahKerusakan } from '../returnConditions';

export default function PickupCorrectionDialog({ loan, onClose, onSaved }: { loan: Peminjaman; onClose: () => void; onSaved: (loan: Peminjaman) => void }) {
  const [currentLoan, setCurrentLoan] = useState(loan);
  const [hasil, setHasil] = useState<PickupCorrectionPayload['hasil']>('belum_kembali');
  const [pickup, setPickup] = useState('');
  const [returned, setReturned] = useState('');
  const [reason, setReason] = useState('');
  const [conditions, setConditions] = useState<Record<string, JumlahKerusakan>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const close = useCallback(() => { if (!saving.current) onClose(); }, [onClose]);
  const dialog = useAccessibleDialog<HTMLDivElement>(true, close);
  const today = getLocalDateString();
  const inputClass = 'w-full min-h-11 border border-[#D9DFE7] rounded-lg px-3 py-2 text-sm font-normal bg-white';
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    setError('');
    if (!reason.trim()) { setError('Alasan koreksi wajib diisi.'); return; }
    if (hasil !== 'tidak_diambil' && (!pickup || pickup < loan.tgl_mulai || pickup > today)) { setError('Isi tanggal pengambilan sebenarnya, antara tanggal mulai dan hari ini.'); return; }
    if (hasil === 'sudah_kembali' && (!returned || returned < pickup || returned > today)) { setError('Tanggal kembali harus antara tanggal pengambilan dan hari ini.'); return; }
    const items = hasil === 'sudah_kembali' ? currentLoan.items.map(item => ({
      barang_id: item.barang_id,
      jumlah: item.jumlah,
      jumlah_kondisi_kembali: jumlahPengembalian(item.jumlah, conditions[item.barang_id]),
      catatan_kondisi: notes[item.barang_id] || '',
    })) : undefined;
    if (items?.some(item => !item.jumlah_kondisi_kembali)) { setError('Periksa kembali jumlah barang untuk setiap kondisi.'); return; }
    saving.current = true; setBusy(true);
    try {
      const result = await correctPickup(currentLoan, { hasil, alasan: reason.trim(), tgl_ambil_aktual: pickup || undefined, tgl_kembali_aktual: returned || undefined, items });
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
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172841]/50 p-3 sm:p-5" onClick={close}>
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="pickup-correction-title" tabIndex={-1} className="sip-panel max-h-[90dvh] w-full max-w-[800px] overflow-y-auto p-4 shadow-lg sm:p-6" onClick={e => e.stopPropagation()}>
      <h2 id="pickup-correction-title" className="text-xl font-semibold text-[#172841] sm:text-2xl">Koreksi Pengambilan</h2>
      <p className="sip-muted mt-1 text-sm">{loan.kode} · {loan.peminjam_nama}. Catat hasil serah terima yang sebenarnya.</p>
      <form onSubmit={submit} noValidate className="mt-4 space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <fieldset disabled={busy} className="space-y-4">
          <label className="block text-sm font-medium">Hasil pemeriksaan<select value={hasil} onChange={e => setHasil(e.target.value as typeof hasil)} className={inputClass}>
            <option value="belum_kembali">Sudah diambil, belum dikembalikan</option><option value="sudah_kembali">Sudah diambil dan sudah dikembalikan</option><option value="tidak_diambil">Tidak pernah diambil</option>
          </select></label>
          {hasil !== 'tidak_diambil' && <label className="block text-sm font-medium">Tanggal pengambilan aktual<input type="date" min={loan.tgl_mulai} max={today} value={pickup} onChange={e => setPickup(e.target.value)} className={inputClass} required /></label>}
          {hasil === 'sudah_kembali' && <>
            <label className="block text-sm font-medium">Tanggal pengembalian aktual<input type="date" min={pickup || loan.tgl_mulai} max={today} value={returned} onChange={e => setReturned(e.target.value)} className={inputClass} required /></label>
            {currentLoan.items.map(item => (
              <div key={item.barang_id} className="space-y-2 rounded-lg border border-[#D9DFE7] bg-[#F0F3F8] p-3">
                <ReturnConditionFields nama={item.barang_nama || item.barang_id} jumlah={item.jumlah} kerusakan={conditions[item.barang_id]}
                  onChange={value => setConditions(current => ({ ...current, [item.barang_id]: value }))} />
                <label className="block text-sm">Catatan kondisi (opsional)
                  <input maxLength={1000} value={notes[item.barang_id] || ''} onChange={e => setNotes(current => ({ ...current, [item.barang_id]: e.target.value }))} className={inputClass} />
                </label>
              </div>
            ))}
          </>}
          <label className="block text-sm font-medium">Alasan koreksi (wajib)<textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={2000} rows={3} className={inputClass} placeholder="Contoh: Barang sudah diserahkan, petugas lupa mencatat pengambilan." required /></label>
        </fieldset>
        <p className="rounded-lg bg-[#E8EFFD] p-3 text-sm text-[#172841]">{hasil === 'belum_kembali' ? 'Status menjadi Terlambat dan barang mengurangi stok fisik.' : hasil === 'sudah_kembali' ? 'Status menjadi Selesai. Kondisi rusak berat/hilang mengurangi total stok.' : 'Status menjadi Tidak Diambil; tidak ada barang yang diserahkan.'} Nama petugas dan waktu pencatatan disimpan otomatis.</p>
        <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={busy} onClick={close} className="sip-button-secondary">Batal</button><button disabled={busy} type="submit" className="sip-button">{busy ? 'Menyimpan…' : 'Simpan Koreksi'}</button></div>
      </form>
    </div>
  </div>;
}
