import { useRef, useState } from 'react';
import { getOrganisasi, saveOrganisasi, deleteOrganisasi } from '../data/db';
import ConfirmDialog from './ConfirmDialog';
import { OrganisasiPeminjam } from '../types';

export default function AdminOrganisasiCard() {
  const all = getOrganisasi();
  const [editing, setEditing] = useState<OrganisasiPeminjam | null>(null);
  const [kode, setKode] = useState('');
  const [nama, setNama] = useState('');
  const [jenis, setJenis] = useState<OrganisasiPeminjam['jenis']>('osis');
  const [parent, setParent] = useState('');
  const [aktif, setAktif] = useState(true);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<OrganisasiPeminjam | null>(null);
  const inputClass = 'w-full min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm disabled:bg-gray-100';
  function reset() { setEditing(null); setKode(''); setNama(''); setJenis('osis'); setParent(''); setAktif(true); }
  function edit(row: OrganisasiPeminjam) { setEditing(row); setKode(row.kode); setNama(row.nama); setJenis(row.jenis); setParent(row.induk_id || ''); setAktif(Boolean(row.aktif)); setMessage(''); setError(''); }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    setMessage(''); setError('');
    if (!/^[A-Z0-9_-]{1,30}$/.test(kode.trim().toUpperCase()) || !nama.trim()) { setError('Isi kode (huruf/angka, maksimal 30 karakter) dan nama organisasi.'); return; }
    lock.current = true; setBusy(true);
    try {
      if (!editing && ['kelas','ekskul'].includes(jenis) && !parent) { setError('Kategori induk tidak tersedia. Aktifkan kategori utama terlebih dahulu.'); return; }
      await saveOrganisasi({ id: editing?.id, version: editing?.version, kode: kode.trim().toUpperCase(), nama: nama.trim(), jenis, induk_id: parent || null, aktif: Number(aktif) });
      reset(); setMessage('Organisasi berhasil disimpan. Pilihan pada formulir peminjaman ikut diperbarui.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Organisasi belum tersimpan.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <section className="bg-white rounded-2xl border border-gray-200 shadow-soft p-4 sm:p-6 space-y-4" aria-labelledby="organisasi-settings-title">
    <div><h3 id="organisasi-settings-title" className="font-semibold text-gray-900">Pengaturan Kode & Organisasi Peminjam</h3><p className="mt-1 text-sm text-gray-600">Atur kode, nama, dan kategori peminjam. Semua kategori wajib menggunakan surat pengajuan.</p></div>
    {message && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{message}</p>}
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={busy} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-sm font-medium">Kode peminjam<input value={kode} onChange={e => setKode(e.target.value.toUpperCase())} maxLength={30} placeholder="Contoh: OSIS / PRAMUKA" required className={inputClass} /></label>
        <label className="text-sm font-medium">Nama organisasi / ekstrakurikuler / kelas<input value={nama} onChange={e => setNama(e.target.value)} maxLength={100} placeholder={jenis === 'kelas' ? 'Contoh: X-1 atau XI IPA 1' : ''} required className={inputClass} /></label>
        <label className="text-sm font-medium">Kategori<select disabled={Boolean(editing)} value={jenis} onChange={e => { const value = e.target.value as typeof jenis; setJenis(value); setParent(['ekskul','kelas'].includes(value) ? all.find(o => !o.induk_id && o.jenis === value && o.aktif)?.id || '' : ''); }} className={inputClass}><option value="osis">Organisasi</option><option value="ekskul">Ekstrakurikuler</option><option value="kelas">Kelas</option></select></label>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={aktif} onChange={e => setAktif(e.target.checked)} />Aktif pada formulir peminjaman</label>
      </fieldset>
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-slate-700 px-4 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Menyimpan…' : editing ? 'Simpan Perubahan Organisasi' : 'Tambah Organisasi'}</button>{editing && <button type="button" disabled={busy} onClick={reset} className="min-h-11 rounded-lg border px-4 text-sm">Batal Edit</button>}</div>
    </form>
    <p className="text-xs text-gray-600">Nonaktifkan pilihan yang tidak dipakai. Kode dan nama pada pengajuan lama tetap tersimpan. Untuk ekstra, kode ekstra digunakan pada nomor surat.</p>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-gray-600"><th className="py-2 pr-3">Kode</th><th className="py-2 pr-3">Nama</th><th className="py-2 pr-3">Kategori</th><th className="py-2 pr-3">Status</th><th className="py-2">Tindakan</th></tr></thead><tbody>{[...all].sort((a,b) => a.jenis.localeCompare(b.jenis) || a.nama.localeCompare(b.nama)).map(o => <tr key={o.id} className="border-b border-gray-100"><td className="py-2 pr-3 font-medium">{o.kode}</td><td className="py-2 pr-3">{o.nama}</td><td className="py-2 pr-3">{{ osis: 'Organisasi', ekskul: 'Ekstrakurikuler', kelas: 'Kelas' }[o.jenis]}</td><td className="py-2 pr-3">{o.aktif ? 'Aktif' : 'Nonaktif'}</td><td className="py-2"><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => edit(o)} aria-label={`Edit ${o.nama}`} className="min-h-11 rounded-lg border px-3 text-slate-700">Edit</button>{o.induk_id && <button type="button" disabled={busy} onClick={() => { setError(''); setDeleteTarget(o); }} aria-label={`Hapus ${o.nama}`} className="min-h-11 rounded-lg border border-red-200 px-3 text-red-700">Hapus</button>}</div></td></tr>)}</tbody></table></div>
    <ConfirmDialog isOpen={Boolean(deleteTarget)} title="Hapus pilihan?" description={`Hapus ${deleteTarget?.nama || ''} dari daftar? Pilihan yang telah digunakan dalam pengajuan hanya dapat dinonaktifkan.`} error={error} confirmLabel="Hapus" destructive onCancel={() => setDeleteTarget(null)} onConfirm={async () => { if (!deleteTarget || lock.current) return; lock.current = true; setBusy(true); try { await deleteOrganisasi(deleteTarget); if (editing?.id === deleteTarget.id) reset(); setDeleteTarget(null); setMessage('Pilihan berhasil dihapus.'); } catch (e) { setError(e instanceof Error ? e.message : 'Penghapusan gagal.'); } finally { lock.current = false; setBusy(false); } }} />
  </section>;
}
