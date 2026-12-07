import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';

interface Props {
  id: string;
  label: string;
  value: string;
  allowed: string[];
  onChange: (value: string) => void;
  error?: string;
}

export default function SchoolTimePicker({ id, label, value, allowed, onChange, error }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const hourControl = useRef<HTMLSelectElement>(null);
  const validValue = allowed.includes(value);
  const selected = validValue ? value : allowed[0] || '';
  const [hour, minute] = selected.split(':');
  const hours = [...new Set(allowed.map(time => time.slice(0, 2)))];
  const minutes = allowed.filter(time => time.startsWith(hour + ':')).map(time => time.slice(3));
  useEffect(() => {
    if (!open) return;
    hourControl.current?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  return <div ref={root} className="min-w-0 relative" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false); }}>
    <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-[var(--sip-muted)]">{label}</label>
    <button ref={trigger} id={id} type="button" disabled={!allowed.length} aria-expanded={open} aria-controls={`${id}-picker`} aria-invalid={error ? true : undefined} aria-describedby={error ? id + '-issue' : undefined} onClick={() => setOpen(v => !v)} className="flex min-h-11 w-full items-center justify-between gap-1 rounded-[7px] border border-[var(--sip-border)] bg-white px-2 text-sm text-[var(--sip-ink)] disabled:opacity-50 sm:px-3">
      <span>{validValue ? value : 'Pilih waktu'}</span><Clock aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--sip-blue)]" />
    </button>
    {error && <p id={id + '-issue'} className="mt-1 text-sm text-red-700">{error}</p>}
    {open && allowed.length > 0 && <div id={`${id}-picker`} role="group" aria-label={`Pilih ${label}`} className="absolute top-full left-0 mt-1 z-30 w-56 max-w-full rounded-[7px] border border-[var(--sip-border)] bg-white p-3 shadow-lg">
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-medium text-gray-600">Jam<select ref={hourControl} size={5} value={hour} aria-label={`Jam ${label}`} className="mt-1 w-full rounded border border-gray-200 bg-white p-1 text-sm text-gray-900 focus:outline-2 focus:outline-slate-600" onChange={event => {
          const next = `${event.target.value}:${minute}`;
          const available = allowed.includes(next) ? next : allowed.find(time => time.startsWith(event.target.value + ':'));
          if (available) onChange(available);
        }}>{hours.map(h => <option key={h} value={h} className="py-2">{h}</option>)}</select></label>
        <label className="text-xs font-medium text-gray-600">Menit<select size={5} value={minute} aria-label={`Menit ${label}`} className="mt-1 w-full rounded border border-gray-200 bg-white p-1 text-sm text-gray-900 focus:outline-2 focus:outline-slate-600" onChange={event => onChange(`${hour}:${event.target.value}`)}>{minutes.map(m => <option key={m} value={m} className="py-2">{m}</option>)}</select></label>
      </div>
      <button type="button" onClick={() => { if (!validValue && selected) onChange(selected); setOpen(false); trigger.current?.focus(); }} className="sip-button mt-2 w-full">Selesai</button>
    </div>}
  </div>;
}
