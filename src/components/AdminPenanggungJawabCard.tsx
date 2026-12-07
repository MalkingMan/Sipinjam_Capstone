import { useRef, useState } from 'react';
import { getPenanggungJawab, savePenanggungJawab, deletePenanggungJawab } from '../data/db';
import { PenanggungJawab } from '../types';
import ConfirmDialog from './ConfirmDialog';

export default function AdminPenanggungJawabCard() {
  const all = getPenanggungJawab();
  const [jenis, setJenis] = useState<PenanggungJawab['jenis']>('guru');
  const [nama, setNama] = useState('');
  const [nip, setNip] = useState('');
  const [aktif, setAktif] = useState(true);
  const [editing, setEditing] = useState<PenanggungJawab | null>(null);
  const [target, setTarget] = useState<PenanggungJawab | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const inputClass = 'w-full min-h-11 rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white disabled:bg-gray-100';
  function reset() { setEditing(null); setNama(''); setNip(''); setAktif(true); }
  function edit(person: PenanggungJawab) { setEditing(person); setJenis(person.jenis); setNama(person.nama); setNip(person.nip || ''); setAktif(Boolean(person.aktif)); setError(''); setMessage(''); }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    setError(''); setMessage('');
    if (!nama.trim()) { setError('Nama wajib diisi.'); return; }
    if (jenis === 'guru' && nip && !/^\d{18}$/.test(nip)) { setError('NIP yang diisi harus 18 digit angka.'); return; }
    lock.current = true; setBusy(true);
    try { await savePenanggungJawab({ id: editing?.id, version: editing?.version, jenis, nama: nama.trim(), nip: jenis === 'guru' ? nip : null, aktif: Number(aktif) }); reset(); setMessage('Data berhasil disimpan.'); }
    catch(e) { setError(e instanceof Error ? e.message : 'Data belum tersimpan.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <section aria-labelledby="pj-card-title" className="bg-white rounded-2xl border border-gray-200 shadow-soft p-4 sm:p-6 space-y-4">
    <div><h3 id="pj-card-title" className="font-semibold text-gray-900">Daftar Guru & Pelatih Ekstrakurikuler</h3><p className="mt-1 text-sm text-gray-600">NIP opsional untuk guru non-ASN; jika diisi harus 18 digit. Pelatih ekstrakurikuler cukup dengan nama, tanpa NIP.</p></div>
    {message && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{message}</p>}
    {error && !target && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <form onSubmit={save} noValidate className="space-y-3"><fieldset disabled={busy} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <label className="text-sm font-medium">Jenis<select value={jenis} disabled={Boolean(editing)} onChange={e => { setJenis(e.target.value as typeof jenis); setNip(''); }} className={inputClass}><option value="guru">Guru</option><option value="pelatih">Pelatih Ekstrakurikuler</option></select></label>
      <label className="text-sm font-medium">{jenis === 'guru' ? 'Nama guru' : 'Nama pelatih'}<input value={nama} maxLength={100} onChange={e => setNama(e.target.value)} required className={inputClass} /></label>
      {jenis === 'guru' && <label className="text-sm font-medium">NIP guru (opsional)<input value={nip} maxLength={18} inputMode="numeric" onChange={e => { if (/^\d*$/.test(e.target.value)) setNip(e.target.value); }} className={inputClass} /></label>}
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={aktif} onChange={e => setAktif(e.target.checked)} />Aktif pada formulir peminjaman</label>
    </fieldset><div className="flex gap-2"><button disabled={busy} type="submit" className="min-h-11 rounded-lg bg-slate-700 px-4 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Menyimpan…' : editing ? 'Simpan Perubahan' : 'Tambah Data'}</button>{editing && <button type="button" disabled={busy} onClick={reset} className="min-h-11 rounded-lg border px-4 text-sm">Batal Edit</button>}</div></form>
    {(['guru','pelatih'] as const).map(kind => <div key={kind} className="space-y-2"><h4 className="font-semibold text-sm text-gray-800">{kind === 'guru' ? 'Daftar Guru' : 'Daftar Pelatih Ekstrakurikuler'}</h4><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-gray-600"><th className="p-2">Nama</th>{kind === 'guru' && <th className="p-2">NIP</th>}<th className="p-2">Status</th><th className="p-2">Tindakan</th></tr></thead><tbody>
      {!all.some(p => p.jenis === kind) && <tr><td colSpan={kind === 'guru' ? 4 : 3} className="p-5 text-center text-gray-600">Belum ada {kind === 'guru' ? 'guru' : 'pelatih'} terdaftar.</td></tr>}
      {all.filter(p => p.jenis === kind).sort((a,b) => a.nama.localeCompare(b.nama)).map(person => <tr key={person.id} className="border-b border-gray-100"><td className="p-2">{person.nama}</td>{kind === 'guru' && <td className="p-2">{person.nip}</td>}<td className="p-2">{person.aktif ? 'Aktif' : 'Nonaktif'}</td><td className="p-2"><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => edit(person)} aria-label={`Edit ${person.nama}`} className="min-h-11 rounded-lg border px-3 text-slate-700">Edit</button><button type="button" disabled={busy} onClick={() => { setTarget(person); setError(''); }} aria-label={`Hapus ${person.nama}`} className="min-h-11 rounded-lg border border-red-200 px-3 text-red-700">Hapus</button></div></td></tr>)}
    </tbody></table></div></div>)}
    <ConfirmDialog isOpen={Boolean(target)} title="Hapus data?" description={`Hapus ${target?.nama || ''}? Data yang sudah digunakan dalam pengajuan hanya dapat dinonaktifkan.`} error={error} destructive confirmLabel="Hapus" onCancel={() => setTarget(null)} onConfirm={async () => { if (!target || lock.current) return; lock.current = true; setBusy(true); try { await deletePenanggungJawab(target); if (editing?.id === target.id) reset(); setTarget(null); setMessage('Data berhasil dihapus.'); } catch(e) { setError(e instanceof Error ? e.message : 'Penghapusan gagal.'); } finally { lock.current = false; setBusy(false); } }} />
  </section>;
}
