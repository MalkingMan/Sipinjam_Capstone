import { useState } from 'react';
import { AlertTriangle, Check, Plus, Trash2 } from 'lucide-react';
import { DEFAULT_SERVICE_CALENDAR, schoolClock, type ServiceCalendar, type ServiceHours } from '../../shared/loan-time.js';
import { getAffectedServiceLoans, getServiceCalendar, updateServiceCalendar } from '../data/db';
import { fmtTgl } from '../utils';

const weekOrder = [1, 2, 3, 4, 5, 6, 0];
const weekdays = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const defaultHours = DEFAULT_SERVICE_CALENDAR.weekly[0];
const field = 'min-h-11 rounded-lg border border-[#D9DFE7] bg-white px-3 text-sm text-[#172841]';

function HoursInputs({ hours, label, onChange }: { hours: ServiceHours; label: string; onChange: (hours: ServiceHours) => void }) {
  return <div className="grid grid-cols-2 gap-2">
    <label className="min-w-0 text-xs text-slate-600">Buka (WIB)
      <input type="time" required aria-label={`Jam buka ${label}`} value={hours.open} onChange={e => onChange({ ...hours, open: e.target.value })} className={`${field} mt-1 w-full min-w-0`} />
    </label>
    <label className="min-w-0 text-xs text-slate-600">Tutup (WIB)
      <input type="time" required aria-label={`Jam tutup ${label}`} value={hours.close} onChange={e => onChange({ ...hours, close: e.target.value })} className={`${field} mt-1 w-full min-w-0`} />
    </label>
  </div>;
}

export default function AdminKalenderLayanan() {
  const current = getServiceCalendar();
  const [draft, setDraft] = useState<ServiceCalendar>(() => current);
  const [busy, setBusy] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const affected = getAffectedServiceLoans();
  const stale = current.version !== draft.version;
  const dirty = JSON.stringify(current) !== JSON.stringify(draft);

  function edit(next: ServiceCalendar) {
    setDraft(next);
    setSaved(false);
    setError('');
  }
  function editWeekday(day: number, hours: ServiceHours | null) {
    edit({ ...draft, weekly: draft.weekly.map((existing, index) => day === index ? hours : existing) });
  }
  function editDate(date: string, hours: ServiceHours | null) {
    edit({ ...draft, overrides: { ...draft.overrides, [date]: hours } });
  }
  function addDate() {
    if (!newDate) return;
    if (Object.hasOwn(draft.overrides, newDate)) { setError('Tanggal tersebut sudah ada di daftar pengecualian.'); return; }
    editDate(newDate, null);
    setNewDate('');
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || stale || !dirty) return;
    setBusy(true);
    setError('');
    try {
      const result = await updateServiceCalendar(draft);
      setDraft(result.calendar);
      setSaved(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Kalender layanan belum dapat disimpan.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="sip-page space-y-5">
    <header>
      <h1 className="sip-title">Kalender layanan</h1>
      <p className="sip-muted mt-1">Atur hari, jam, dan tanggal khusus untuk pengambilan dan pengembalian.</p>
    </header>

    {affected.length > 0 && <section aria-labelledby="service-affected-title" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950 sm:p-5">
      <div className="flex items-center gap-2"><AlertTriangle size={18} aria-hidden="true" /><h2 id="service-affected-title" className="font-semibold">Jadwal terdampak ({affected.length})</h2></div>
      <p className="mt-1 text-sm">Hubungi peminjam untuk menyepakati waktu layanan yang tersedia.</p>
      <ul className="mt-3 max-h-64 divide-y divide-amber-200 overflow-y-auto">
        {affected.map(loan => <li key={loan.id} className="py-2 text-sm">
          <p className="font-semibold">{loan.kode} · {loan.nama}</p>
          {loan.issues.map(issue => <p key={issue.kind} className="mt-1">
            {issue.kind === 'pickup' ? 'Ambil' : 'Kembali'} {fmtTgl(issue.date)} pukul {issue.time} WIB. {issue.reason}
          </p>)}
        </li>)}
      </ul>
    </section>}

    <form onSubmit={save} className="space-y-4">
      <fieldset disabled={busy || stale} className="grid items-start gap-4 md:grid-cols-2">
        <section aria-labelledby="weekly-service-title" className="sip-panel min-w-0 p-4 sm:p-5">
          <h2 id="weekly-service-title" className="text-xl font-semibold">Jam mingguan</h2>
          <ul className="mt-3 divide-y divide-gray-100">
            {weekOrder.map(day => {
              const name = weekdays[day];
              const hours = draft.weekly[day];
              return <li key={day} className="grid items-center gap-2 py-3 sm:grid-cols-[minmax(4.25rem,1fr)_minmax(0,2fr)] md:grid-cols-1 lg:grid-cols-[minmax(4.25rem,1fr)_minmax(0,2fr)]">
                <div>
                  <p className="font-medium text-sm text-slate-900">{name}</p>
                  <label className="mt-1 inline-flex min-h-8 cursor-pointer items-center gap-1.5 text-xs text-slate-700">
                    <input type="checkbox" checked={Boolean(hours)} aria-label={`${name} buka`} onChange={e => editWeekday(day, e.target.checked ? defaultHours : null)} className="size-4 accent-[#214CB0]" />
                    {hours ? 'Buka' : 'Tutup'}
                  </label>
                </div>
                {hours ? <HoursInputs hours={hours} label={name} onChange={next => editWeekday(day, next)} /> : <p className="text-sm text-slate-600">Sepanjang hari</p>}
              </li>;
            })}
          </ul>
        </section>

        <section aria-labelledby="service-overrides-title" className="sip-panel min-w-0 p-4 sm:p-5">
          <h2 id="service-overrides-title" className="text-xl font-semibold">Tanggal khusus</h2>
          <p className="mt-1 text-sm text-slate-600">Tambahkan hari libur atau tanggal dengan jam layanan berbeda.</p>
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 basis-40 text-sm text-[#526179]">Tanggal
              <input type="date" value={newDate} min={schoolClock().date} onChange={e => setNewDate(e.target.value)} className={`${field} mt-1 block w-full`} />
            </label>
            <button type="button" disabled={!newDate || newDate < schoolClock().date} onClick={addDate} className="sip-button-secondary">
              <Plus size={16} aria-hidden="true" /> Tambah
            </button>
          </div>
          {Object.keys(draft.overrides).length === 0 ? <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Belum ada jadwal khusus.</p>
            : <ul className="mt-3 divide-y divide-gray-100">
              {Object.entries(draft.overrides).sort(([a], [b]) => a.localeCompare(b)).map(([date, hours]) => <li key={date} className="space-y-2 py-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900">{fmtTgl(date)}</p>
                  <button type="button" aria-label={`Hapus jadwal khusus ${fmtTgl(date)}`} onClick={() => {
                    const overrides = { ...draft.overrides };
                    delete overrides[date];
                    edit({ ...draft, overrides });
                  }} className="grid size-11 shrink-0 place-items-center rounded-lg text-red-700 hover:bg-red-50"><Trash2 size={17} aria-hidden="true" /></button>
                </div>
                <select aria-label={`Jenis jadwal khusus ${fmtTgl(date)}`} value={hours ? 'custom' : 'closed'} onChange={e => editDate(date, e.target.value === 'custom' ? defaultHours : null)} className={`${field} w-full`}>
                  <option value="closed">Tutup sepanjang hari</option>
                  <option value="custom">Jam layanan khusus</option>
                </select>
                {hours && <HoursInputs hours={hours} label={fmtTgl(date)} onChange={next => editDate(date, next)} />}
              </li>)}
            </ul>}
        </section>
      </fieldset>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {saved && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Kalender layanan tersimpan.{affected.length === 0 && ' Tidak ada jadwal yang terdampak.'}</p>}
      {stale && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        <p>Kalender diubah oleh petugas lain.</p>
        <button type="button" onClick={() => edit(current)} className="min-h-11 rounded-lg border border-amber-300 px-3">Muat pengaturan terbaru</button>
      </div>}
      <div className="flex justify-end">
        <button type="submit" disabled={busy || stale || !dirty} className="sip-button">
          <Check aria-hidden="true" className="size-4 shrink-0" />
          {busy ? 'Menyimpan…' : 'Simpan kalender layanan'}
        </button>
      </div>
    </form>
  </section>;
}
