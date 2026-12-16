import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../data/api';
import { readAccountWorkbook } from '../accountWorkbook';
import { Plus, Search, FileSpreadsheet } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';
import AdminOrganisasiCard from './AdminOrganisasiCard';
import AdminPenanggungJawabCard from './AdminPenanggungJawabCard';

interface Account {id:string;nis_nip:string;nama:string;kelas_jabatan:string;role:string;identity_type:string;account_status:string;account_version:number;registration_submitted:number;credential_code_purpose?:'activate'|'reset'|null;has_loan_history?:boolean}
interface Reset {id:number;user_id:string;nama:string;nis_nip:string;status:string}
interface Audit {id:number;actor_id:string;target_id:string;action:string;detail:string;created_at:string}
interface IssuedCode {
  user_id: string;
  nis_nip: string;
  nama: string;
  code: string;
  purpose: 'activate' | 'reset';
  expires_in_hours: number;
}
interface CreatedAccounts { users: Account[]; codes: IssuedCode[] }
const empty={nis_nip:'',nama:'',kelas_jabatan:'',role:'siswa',identity_type:'nis'};
const roleLabels: Record<string, string> = { siswa: 'Siswa', guru: 'Guru / staf', admin: 'Admin TU' };
const statusLabels: Record<string, string> = { active: 'Aktif', pending: 'Menunggu aktivasi', inactive: 'Nonaktif' };

export default function AdminAccounts({ currentUserId }: { currentUserId: string }) {
  const [users,setUsers]=useState<Account[]>([]),[requests,setRequests]=useState<Reset[]>([]),[events,setEvents]=useState<Audit[]>([]);
  const [search,setSearch]=useState(''),[form,setForm]=useState(empty),[selected,setSelected]=useState<Account|null>(null);
  const [bulk,setBulk]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Account | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [loading, setLoading] = useState(true);
  const [issuedCodes, setIssuedCodes] = useState<IssuedCode[]>([]);
  const [copyStatus, setCopyStatus] = useState('');
  const [identityVerified, setIdentityVerified] = useState(false);
  const [codeReason, setCodeReason] = useState('');
  const codesHeading = useRef<HTMLHeadingElement>(null);
  const newCodesShown = useRef(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const accountForm = useRef<HTMLHeadingElement>(null);
  const importForm = useRef<HTMLHeadingElement>(null);
  const [workbook, setWorkbook] = useState<File | null>(null);
  const workbookInput = useRef<HTMLInputElement>(null);
  async function load(){const r=await apiRequest<{users:Account[];requests:Reset[];events:Audit[]}>('/api/admin/accounts');setUsers(r.users);setRequests(r.requests);setEvents(r.events);setSelected(previous=>previous?r.users.find(u=>u.id===previous.id)||null:null);}
  useEffect(()=>{void load().catch(e=>setError(e.message)).finally(()=>setLoading(false));},[]);
  useEffect(() => {
    if (newCodesShown.current) codesHeading.current?.focus();
    newCodesShown.current = false;
  }, [issuedCodes]);
  const writing=useRef(false);
  async function run(fn:()=>Promise<void>){if(writing.current)return;writing.current=true;setBusy(true);setError('');setMessage('');try{await fn();await load();}catch(e){setError(e instanceof Error?e.message:'Gagal memproses.');try{await load();}catch{/* Keep the last confirmed state when offline. */}}finally{writing.current=false;setBusy(false);}}
  function changeStatus(next:string){if(!selected||next===selected.account_status)return;const account=selected;void run(async()=>{await apiRequest(`/api/admin/accounts/${account.id}`,'PATCH',{account_status:next,account_version:account.account_version});hideCode(account.id);setMessage(`Status ${account.nama} berhasil diubah menjadi ${next==='active'?'Aktif':next==='inactive'?'Nonaktif':'Menunggu aktivasi'}.`);});}
  function clearCodeForm() { setIdentityVerified(false); setCodeReason(''); }
  function choose(u:Account){setSelected(u);setForm({nis_nip:u.nis_nip,nama:u.nama,kelas_jabatan:u.kelas_jabatan,role:u.role,identity_type:u.identity_type});setError('');clearCodeForm();}
  function openAccount(account: Account) {
    choose(account);
    requestAnimationFrame(() => accountForm.current?.focus());
  }
  function clear(){setSelected(null);setForm(empty);clearCodeForm();}
  function showCodes(codes: IssuedCode[]) {
    if (!codes.length) return;
    const newIds = new Set(codes.map(code => code.user_id));
    setCopyStatus('');
    newCodesShown.current = true;
    setIssuedCodes(previous => [...codes, ...previous.filter(code => !newIds.has(code.user_id))]);
  }
  function hideCode(userId: string) {
    setIssuedCodes(previous => previous.some(code => code.user_id === userId)
      ? previous.filter(code => code.user_id !== userId) : previous);
  }
  async function copyCode(issued: IssuedCode) {
    try {
      await navigator.clipboard.writeText(issued.code);
      setCopyStatus(`Kode untuk ${issued.nama} disalin.`);
    } catch {
      setCopyStatus('Penyalinan otomatis gagal. Pilih teks kode untuk menyalinnya.');
    }
  }

  const canIssueCode = selected && selected.id !== currentUserId && (
    selected.account_status === 'active' || (selected.account_status === 'pending' &&
      (selected.role === 'siswa' || selected.registration_submitted || selected.credential_code_purpose))
  );
  const query = search.trim().toLowerCase();
  const visibleUsers = users.filter(user =>
    (!roleFilter || user.role === roleFilter) &&
    (!statusFilter || user.account_status === statusFilter) &&
    `${user.nama} ${user.nis_nip} ${user.kelas_jabatan ?? ''}`.toLowerCase().includes(query)
  );

  async function deleteAccount() {
    const account = deleteTarget;
    if (!account) return;
    setDeleteError('');
    await run(async () => {
      try {
        await apiRequest(`/api/admin/accounts/${encodeURIComponent(account.id)}`, 'DELETE', { account_version: account.account_version });
      } catch (error) {
        setDeleteError(error instanceof Error ? error.message : 'Akun belum dapat dihapus.');
        return;
      }
      setUsers(previous => previous.filter(user => user.id !== account.id));
      hideCode(account.id);
      if (selected?.id === account.id) clear();
      setDeleteTarget(null);
      setMessage(`Akun ${account.nama} berhasil dihapus.`);
      window.requestAnimationFrame(() => searchInput.current?.focus());
    });
  }

  const input='mt-1 w-full min-h-11 rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 text-sm';
  const button = 'sip-button-secondary';
  return <div className="sip-page space-y-5">
    <header>
      <h1 className="sip-title">Kelola akun</h1>
      <p className="sip-muted mt-1">Kelola akun warga sekolah, organisasi, kelas, dan penanggung jawab.</p>
    </header>
    {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}{message&&<p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">{message}</p>}
    {issuedCodes.length > 0 && (
      <section className="space-y-3 rounded-xl border border-slate-300 bg-white p-4" aria-labelledby="issued-account-codes">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 ref={codesHeading} id="issued-account-codes" tabIndex={-1} className="font-semibold">Kode sekali pakai ({issuedCodes.length})</h2>
          <button type="button" className={button} onClick={() => { setIssuedCodes([]); setCopyStatus(''); searchInput.current?.focus(); }}>Tutup daftar kode</button>
        </div>
        <p className="text-sm text-gray-600">Verifikasi identitas pemilik akun sebelum memberikan kodenya secara pribadi. Kode hanya tersedia di daftar ini sampai ditutup atau halaman dimuat ulang.</p>
        <ul className="max-h-96 divide-y divide-slate-200 overflow-y-auto" tabIndex={0} aria-label="Kode akun yang baru diterbitkan">
          {issuedCodes.map(issued => (
            <li key={issued.user_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 pr-2">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium">{issued.nama} ({issued.nis_nip})</p>
                <p className="text-xs text-gray-600">{issued.purpose === 'activate' ? 'Aktivasi' : 'Reset password'} · berlaku {issued.expires_in_hours} jam sejak diterbitkan</p>
                <code className="mt-1 block break-all text-sm text-slate-900">{issued.code}</code>
              </div>
              <button type="button" className={button} aria-label={`Salin kode untuk ${issued.nama} (${issued.nis_nip})`} onClick={() => void copyCode(issued)}>Salin kode</button>
            </li>
          ))}
        </ul>
        {copyStatus && <p role="status" className="text-sm text-slate-700">{copyStatus}</p>}
      </section>
    )}
    <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
        Cari akun
        <span className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#526179]" />
          <input ref={searchInput} type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Cari nama, NIS/NIP, atau kelas"
            className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white py-2 pl-9 pr-3 font-normal" />
        </span>
      </label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Peran
        <select id="account-role-filter" value={roleFilter} onChange={event => setRoleFilter(event.target.value)}
          className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 font-normal">
          <option value="">Semua peran</option>
          {Object.entries(roleLabels).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
        </select>
      </label>
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold">Status
        <select id="account-status-filter" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}
          className="min-h-11 w-full rounded-lg border border-[#D9DFE7] bg-white px-3 py-2 font-normal">
          <option value="">Semua status</option>
          {Object.entries(statusLabels).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => { clear(); accountForm.current?.focus(); }} className="sip-button">
          <Plus aria-hidden="true" className="size-4 shrink-0" /> Tambah akun
        </button>
        <button type="button" onClick={() => importForm.current?.focus()} className="sip-button-secondary">
          <FileSpreadsheet aria-hidden="true" className="size-4 shrink-0" /> Impor akun
        </button>
      </div>
    </div>

    <section className="sip-panel min-w-0 space-y-3 p-3.5 sm:p-5" aria-labelledby="accounts-list-title">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div>
          <h2 id="accounts-list-title" className="text-xl font-semibold sm:text-2xl">Akun warga sekolah</h2>
          <p role="status" className="sip-muted mt-1 text-sm">{loading ? 'Memuat daftar akun...' : `${visibleUsers.length} dari ${users.length} akun`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(search || roleFilter || statusFilter) && (
            <button type="button" className={button} onClick={() => { setSearch(''); setRoleFilter(''); setStatusFilter(''); searchInput.current?.focus(); }}>Reset filter</button>
          )}
          <button type="button" disabled={busy || loading} className={button} onClick={() => void run(load)}>Muat ulang</button>
        </div>
      </div>
      {!loading && visibleUsers.length === 0 && (
        <p className="sip-muted rounded-lg bg-[#F0F3F8] p-3 text-sm">
          {search || roleFilter || statusFilter ? 'Tidak ada akun yang cocok. Ubah kata kunci atau reset filter.' : error ? 'Daftar belum tersedia. Coba muat ulang.' : 'Belum ada akun yang dapat ditampilkan.'}
        </p>
      )}
      {visibleUsers.length > 0 && (
        <div className="max-h-[34rem] overflow-auto" role="region" aria-label="Tabel akun warga sekolah" tabIndex={0}>
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="sticky top-0 bg-[#F0F3F8] text-xs text-[#526179]">
              <tr>
                <th scope="col" className="rounded-l-md px-3 py-2.5">Nama</th>
                <th scope="col" className="px-3 py-2.5">NIS/NIP</th>
                <th scope="col" className="px-3 py-2.5">Peran</th>
                <th scope="col" className="px-3 py-2.5">Status</th>
                <th scope="col" className="rounded-r-md px-3 py-2.5">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9DFE7]">
              {visibleUsers.map(account => (
                <tr key={account.id} className={selected?.id === account.id ? 'bg-[#F0F5FF]' : undefined}>
                  <th scope="row" className="px-3 py-3 text-left font-normal">
                    <p className="break-words font-semibold">{account.nama}{account.id === currentUserId && ' (Anda)'}</p>
                    <p className="sip-muted break-words text-xs">{account.kelas_jabatan}</p>
                    <p className="sip-muted text-xs">{account.credential_code_purpose === 'reset' ? 'Menunggu kata sandi baru' : account.registration_submitted ? 'Kata sandi sudah dibuat' : 'Belum membuat kata sandi'}{account.has_loan_history && ' · Riwayat tercatat'}</p>
                  </th>
                  <td className="px-3 py-3">{account.nis_nip}</td>
                  <td className="px-3 py-3">{roleLabels[account.role]}</td>
                  <td className="px-3 py-3">
                    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${account.account_status === 'active'
                      ? 'bg-green-50 text-green-800' : account.account_status === 'pending'
                      ? 'bg-amber-50 text-amber-900' : 'bg-[#F0F3F8] text-[#526179]'}`}>
                      {statusLabels[account.account_status]}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <button type="button" disabled={busy} onClick={() => openAccount(account)} aria-pressed={selected?.id === account.id}
                        aria-label={`Kelola akun ${account.nama}`} className="sip-button-link !px-2">Kelola</button>
                      {account.id !== currentUserId && !account.has_loan_history && (
                        <button type="button" disabled={busy} aria-label={`Hapus akun ${account.nama} (${account.nis_nip})`}
                          className="sip-button-link !px-2 !text-red-700" onClick={() => { setDeleteError(''); setDeleteTarget(account); }}>Hapus</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>

    <details>
      <summary className="sip-button-secondary !inline-flex list-none">Kelola organisasi dan kelas</summary>
      <div className="mt-3"><AdminOrganisasiCard /></div>
    </details>
    <details>
      <summary className="sip-button-secondary !inline-flex list-none">Kelola penanggung jawab</summary>
      <div className="mt-3"><AdminPenanggungJawabCard /></div>
    </details>
      <section className="sip-panel space-y-4 p-4 sm:p-5" aria-labelledby="account-form-title"><h2 id="account-form-title" ref={accountForm} tabIndex={-1} className="text-xl font-semibold">{selected?'Ubah akun':'Tambah akun'}</h2>
        <p className="sip-muted text-sm">Akun siswa baru aktif setelah siswa menggunakan kode dari TU untuk membuat kata sandi pribadi.</p>
        <form className="space-y-4" onSubmit={e=>{e.preventDefault();void run(async()=>{
          if (selected) {
            await apiRequest(`/api/admin/accounts/${selected.id}`,'PATCH',{...form,account_version:selected.account_version});
            if (selected.nis_nip !== form.nis_nip.trim() || selected.identity_type !== form.identity_type || selected.role !== form.role) hideCode(selected.id);
          } else {
            showCodes((await apiRequest<CreatedAccounts>('/api/admin/accounts','POST',form)).codes);
          }
          clear();setMessage('Data akun berhasil disimpan.');
        });}}><fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">Nomor induk<input required maxLength={50} className={input} value={form.nis_nip} onChange={e=>setForm({...form,nis_nip:e.target.value})}/></label>
          <label className="text-sm">Jenis identitas<select className={input} value={form.identity_type} onChange={e=>setForm({...form,identity_type:e.target.value})}><option value="nis">NIS siswa</option><option value="nip">NIP (18 digit)</option><option value="internal">ID sekolah (guru non-ASN/staf)</option></select></label>
          <label className="text-sm">Nama resmi<input required maxLength={100} className={input} value={form.nama} onChange={e=>setForm({...form,nama:e.target.value})}/></label>
          <label className="text-sm">Kelas / jabatan<input required maxLength={50} className={input} value={form.kelas_jabatan} onChange={e=>setForm({...form,kelas_jabatan:e.target.value})}/></label>
          <label className="text-sm">Peran<select className={input} value={form.role} onChange={e=>setForm({...form,role:e.target.value})}><option value="siswa">Siswa</option><option value="guru">Guru / staf peminjam</option><option value="admin">Admin TU (akses pengelolaan)</option></select></label>
          {selected&&<label className="text-sm">Status<select className={input} value={selected.account_status} onChange={e=>changeStatus(e.target.value)} aria-describedby="account-status-hint"><option value="pending">Menunggu aktivasi</option><option value="active" disabled={selected.role === 'siswa' && selected.account_status !== 'active' && !selected.registration_submitted}>Aktif</option><option value="inactive">Nonaktif</option></select></label>}
        </fieldset>{selected&&<p id="account-status-hint" className="text-sm text-gray-600">{selected.role === 'siswa' && selected.account_status === 'pending' && !selected.registration_submitted ? 'Akun siswa aktif otomatis setelah pemilik memakai kode aktivasi dari TU dan membuat kata sandi. Jika kode awal tidak tersedia, terbitkan kode baru pada bagian berikut.' : 'Perubahan status langsung tersimpan. Nama, identitas, dan peran disimpan melalui tombol Simpan akun.'}</p>}<div className="mt-3 flex flex-wrap gap-2"><button disabled={busy} className="sip-button">{busy?'Memproses…':'Simpan akun'}</button><button disabled={busy} type="button" className={button} onClick={clear}>Bersihkan pilihan</button></div></form>
        {selected?.has_loan_history && selected.id !== currentUserId && (
          <p className="text-sm text-slate-700">Akun ini tercatat dalam riwayat peminjaman. Ubah status menjadi Nonaktif untuk mencabut akses dan menyimpan riwayat.</p>
        )}
        {canIssueCode&&<section className="border-t pt-4 space-y-3" aria-labelledby="reset-account-title">
          <h3 id="reset-account-title" className="font-medium">{selected.account_status === 'active' ? 'Reset password oleh TU' : 'Terbitkan kode pengaturan akun'}</h3>
          <p className="text-sm text-gray-600">{selected.account_status === 'active'
            ? 'Reset mencabut password dan seluruh sesi masuk. Pemilik menggunakan kode dari TU untuk membuat password baru.'
            : 'Kode baru menggantikan kode sebelumnya. Pemilik menggunakan kode dari TU untuk membuat password.'}</p>
          <form onSubmit={event => {
            event.preventDefault();
            const account = selected;
            const action = account.account_status === 'active' ? 'reset-password' : 'code';
            void run(async () => {
              const issued = await apiRequest<IssuedCode>(`/api/admin/accounts/${encodeURIComponent(account.id)}/${action}`, 'POST', {
                account_version: account.account_version, identity_verified: identityVerified, reason: codeReason.trim(),
              });
              clearCodeForm();
              showCodes([issued]);
              setMessage(`Kode untuk ${account.nama} telah diterbitkan.`);
            });
          }}>
            <fieldset disabled={busy} className="space-y-2">
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" required checked={identityVerified} onChange={event => setIdentityVerified(event.target.checked)} /> Saya sudah memverifikasi identitas pemilik akun.</label>
              <label className="block text-sm">Alasan penerbitan kode<input required maxLength={500} className={input} value={codeReason} onChange={event => setCodeReason(event.target.value)} /></label>
              <button disabled={!identityVerified || !codeReason.trim()} className={button}>{selected.account_status === 'active' ? 'Terbitkan kode reset' : 'Terbitkan kode baru'}</button>
            </fieldset>
          </form>
        </section>}
      </section>
    <section className="sip-panel space-y-3 p-4 sm:p-5"><h2 className="font-semibold">Permintaan reset password ({requests.length})</h2>{requests.length===0?<p className="text-sm text-gray-600">Tidak ada permintaan terbuka.</p>:requests.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-2"><span>{r.nama} ({r.nis_nip}) — {r.status==='baru'?'Menunggu penanganan TU':'Diproses TU'}</span><button disabled={busy} className={button} onClick={()=>{const u=users.find(u=>u.id===r.user_id);if(u) openAccount(u);}}>Periksa pemilik</button></div>)}</section>
    <section className="sip-panel space-y-3 p-4 sm:p-5">
      <h2 ref={importForm} tabIndex={-1} className="text-xl font-semibold">Impor akun dari Excel</h2>
      <p id="import-excel-help" className="text-sm text-gray-600">
        Gunakan lembar pertama file .xlsx, maksimal 200 akun. Isi header dengan nis_nip, nama, kelas_jabatan, role, dan identity_type.
        Untuk data siswa saja, cukup gunakan NIS, Nama, dan Kelas. Simpan NIS dan NIP sebagai teks agar angka nol awal dan digit NIP tetap utuh.
      </p>
      <p className="text-sm text-gray-600">Peran yang didukung adalah siswa, guru, dan admin. Gunakan jenis identitas nis, nip, atau internal. Impor dibatalkan jika ada data yang tidak valid atau duplikat.</p>
      <label className="block text-sm">File Excel
        <input ref={workbookInput} type="file" accept=".xlsx" aria-describedby="import-excel-help" disabled={busy} className={input} onChange={e => setWorkbook(e.target.files?.[0] ?? null)} />
      </label>
      <button type="button" disabled={busy || !workbook} className="sip-button" onClick={() => {
        if (!workbook) return;
        void run(async () => {
          const rows = await readAccountWorkbook(workbook);
          showCodes((await apiRequest<CreatedAccounts>('/api/admin/accounts', 'POST', { rows })).codes);
          setWorkbook(null);
          if (workbookInput.current) workbookInput.current.value = '';
          setMessage(`${rows.length} akun berhasil diimpor dari Excel.`);
        });
      }}>{busy ? 'Memproses…' : 'Impor file Excel'}</button>
      <details className="border-t pt-3">
        <summary className="cursor-pointer text-sm font-medium">Tempel data dari spreadsheet</summary>
        <p id="import-help" className="mt-2 text-sm text-gray-600">Tempel lima kolom yang dipisahkan TAB tanpa header, dengan urutan nomor induk, nama, kelas/jabatan, peran, dan jenis identitas.</p>
        <label className="block text-sm mt-2">Baris data<textarea aria-describedby="import-help" rows={5} className={input} value={bulk} onChange={e=>setBulk(e.target.value)}/></label>
        <button type="button" disabled={busy || !bulk.trim()} className={button} onClick={() => void run(async () => {
          const rows = bulk.trim().split(/\r?\n/).map(line => {
            const fields = line.split('\t');
            if (fields.length !== 5) throw new Error('Setiap baris harus memiliki tepat 5 kolom TAB.');
            const [nis_nip, nama, kelas_jabatan, role, identity_type] = fields.map(v => v.trim());
            return { nis_nip, nama, kelas_jabatan, role, identity_type };
          });
          showCodes((await apiRequest<CreatedAccounts>('/api/admin/accounts', 'POST', { rows })).codes);
          setBulk('');
          setMessage(`${rows.length} akun berhasil diimpor.`);
        })}>Impor data yang ditempel</button>
      </details>
    </section>
    <section className="sip-panel space-y-3 p-4 sm:p-5"><h2 className="font-semibold">Riwayat keamanan terbaru (100 peristiwa)</h2><ul className="space-y-3 text-sm">{events.map(e=><li key={e.id} className="border-b pb-2 break-words"><p>{e.created_at} UTC · {e.action} · {users.find(u=>u.id===e.target_id)?.nama||e.target_id}</p><p className="text-gray-600">Petugas: {users.find(u=>u.id===e.actor_id)?.nama||e.actor_id||'Operator awal'} · {e.detail}</p></li>)}</ul></section>
    <ConfirmDialog
      isOpen={deleteTarget !== null}
      title="Hapus akun secara permanen?"
      description={`Akun ${deleteTarget?.nama ?? ''} (${deleteTarget?.nis_nip ?? ''}) akan dihapus dan akses login dicabut.`}
      confirmLabel="Hapus akun"
      destructive
      error={deleteError}
      onCancel={() => setDeleteTarget(null)}
      onConfirm={deleteAccount}
    />
  </div>;
}
