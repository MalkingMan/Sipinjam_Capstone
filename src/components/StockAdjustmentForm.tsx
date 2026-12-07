import { useState, type FormEvent } from 'react';
import { hydrateFromBackend, proposeStockAdjustment } from '../data/db';
import type { Barang, Peminjaman, StockAdjustmentInput } from '../types';

export default function StockAdjustmentForm({ loan, goods, onSaved }: {
  loan: Peminjaman;
  goods: Barang[];
  onSaved: (loan: Peminjaman) => void;
}) {
  const [kind, setKind] = useState<StockAdjustmentInput['jenis'] | ''>('');
  const [itemId, setItemId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const adjustment = loan.penyesuaian_stok;
  if (adjustment?.status !== 'perlu_penyesuaian') return null;

  const eligibleItems = adjustment.items.filter(item => kind !== 'kurangi_jumlah' || item.tersedia > 0);
  const item = eligibleItems.find(item => item.barang_id === itemId) || eligibleItems[0];
  const substitutes = goods.filter(good => good.status === 'aktif' && !loan.items.some(row => row.barang_id === good.id));
  const control = 'mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-base';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !kind) return;
    const fields = new FormData(event.currentTarget);
    const read = (name: string) => String(fields.get(name) || '');
    const alasan = read('alasan');
    let proposal: StockAdjustmentInput;
    if (kind === 'jadwal_alternatif') {
      proposal = { jenis: kind, alasan, tgl_mulai: read('tgl_mulai'), tgl_kembali_rencana: read('tgl_kembali_rencana'), jam_ambil: read('jam_ambil'), jam_kembali: read('jam_kembali') };
    } else {
      if (!item) return;
      const identification = { alasan, barang_id: item.barang_id };
      proposal = kind === 'kurangi_jumlah'
        ? { ...identification, jenis: kind, jumlah: Number(read('jumlah')) }
        : { ...identification, jenis: kind, barang_pengganti_id: read('barang_pengganti_id') };
    }
    setBusy(true);
    setError('');
    try {
      onSaved((await proposeStockAdjustment(loan, proposal)).loan);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Usulan belum tersimpan.');
      await hydrateFromBackend();
    } finally {
      setBusy(false);
    }
  }

  return <details className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-slate-900">
    <summary className="min-h-11 cursor-pointer content-center font-semibold">{adjustment.usulan ? 'Ubah usulan penyesuaian' : 'Catat usulan penyesuaian'}</summary>
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={busy} className="space-y-3">
        <label className="block">Pilihan penyesuaian
          <select required value={kind} onChange={event => { setKind(event.target.value as typeof kind); setItemId(''); }} className={control}>
            <option value="">Pilih jenis usulan</option>
            <option value="kurangi_jumlah" disabled={!adjustment.items.some(item => item.tersedia > 0)}>Kurangi jumlah</option>
            <option value="barang_pengganti" disabled={!substitutes.length}>Barang pengganti</option>
            <option value="jadwal_alternatif">Jadwal alternatif</option>
          </select>
        </label>
        {(kind === 'kurangi_jumlah' || kind === 'barang_pengganti') && <label className="block">Barang yang terdampak
          <select required value={item?.barang_id || ''} onChange={event => setItemId(event.target.value)} className={control}>
            {eligibleItems.map(item => <option key={item.barang_id} value={item.barang_id}>{item.barang_nama} ({item.tersedia}/{item.jumlah} unit)</option>)}
          </select>
        </label>}
        {kind === 'kurangi_jumlah' && item && <label className="block">Jumlah yang diusulkan
          <input required key={item.barang_id} type="number" name="jumlah" min={1} max={item.tersedia} defaultValue={item.tersedia} className={control} />
        </label>}
        {kind === 'barang_pengganti' && <label className="block">Barang pengganti
          <select required name="barang_pengganti_id" className={control} defaultValue="">
            <option value="">Pilih barang</option>
            {substitutes.map(good => <option key={good.id} value={good.id}>{good.nama} ({good.kode})</option>)}
          </select>
        </label>}
        {kind === 'jadwal_alternatif' && <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
          <label className="block">Tanggal ambil<input required type="date" name="tgl_mulai" className={control} /></label>
          <label className="block">Jam ambil (WIB)<input required type="time" name="jam_ambil" className={control} /></label>
          <label className="block">Tanggal kembali<input required type="date" name="tgl_kembali_rencana" className={control} /></label>
          <label className="block">Jam kembali (WIB)<input required type="time" name="jam_kembali" className={control} /></label>
        </div>}
        <label className="block">Alasan untuk peminjam
          <textarea required name="alasan" rows={3} maxLength={1000} className={control} />
          <span className="mt-1 block text-xs text-slate-700">Tulis alasan tanpa menyebut identitas peminjam lain.</span>
        </label>
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <button type="submit" disabled={busy || !kind || (kind !== 'jadwal_alternatif' && !item)} className="min-h-11 rounded-lg bg-slate-700 px-3 font-medium text-white disabled:opacity-50">
        {busy ? 'Menyimpan…' : 'Kirim usulan ke peminjam'}
      </button>
    </form>
  </details>;
}
