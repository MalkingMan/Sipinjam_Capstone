import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';

interface Props {
  id: string;
  label: string;
  value: string;
  allowed: string[];
  onChange: (value: string) => void;
}

export default function SchoolTimePicker({ id, label, value, allowed, onChange }: Props) {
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
    <label htmlFor={id} className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
    <button ref={trigger} id={id} type="button" disabled={!allowed.length} aria-expanded={open} aria-controls={`${id}-picker`} onClick={() => setOpen(v => !v)} className="w-full h-11 px-3 bg-gray-50 border border-gray-300 rounded-md text-sm text-gray-900 flex items-center justify-between focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-600 disabled:opacity-50">
      <span>{validValue ? value : 'Pilih waktu'}</span><Clock aria-hidden="true" className="w-4 h-4" />
    </button>
    {open && allowed.length > 0 && <div id={`${id}-picker`} role="group" aria-label={`Pilih ${label}`} className="absolute top-full left-0 mt-1 z-30 w-56 max-w-full rounded-lg border border-gray-300 bg-white p-3 shadow-lg">
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-medium text-gray-600">Jam<select ref={hourControl} size={5} value={hour} aria-label={`Jam ${label}`} className="mt-1 w-full rounded border border-gray-200 bg-white p-1 text-sm text-gray-900 focus:outline-2 focus:outline-slate-600" onChange={event => {
          const next = `${event.target.value}:${minute}`;
          const available = allowed.includes(next) ? next : allowed.find(time => time.startsWith(event.target.value + ':'));
          if (available) onChange(available);
        }}>{hours.map(h => <option key={h} value={h} className="py-2">{h}</option>)}</select></label>
        <label className="text-xs font-medium text-gray-600">Menit<select size={5} value={minute} aria-label={`Menit ${label}`} className="mt-1 w-full rounded border border-gray-200 bg-white p-1 text-sm text-gray-900 focus:outline-2 focus:outline-slate-600" onChange={event => onChange(`${hour}:${event.target.value}`)}>{minutes.map(m => <option key={m} value={m} className="py-2">{m}</option>)}</select></label>
      </div>
      <button type="button" onClick={() => { if (!validValue && selected) onChange(selected); setOpen(false); trigger.current?.focus(); }} className="mt-2 min-h-10 w-full rounded bg-slate-700 px-3 text-sm text-white">Selesai</button>
    </div>}
  </div>;
}
