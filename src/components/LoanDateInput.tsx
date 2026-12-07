import { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { shiftDate } from '../../shared/loan-time.js';
import { fmtShortDate } from '../utils';

interface DateInputProps {
  id: string;
  value: string;
  min: string;
  max?: string;
  onChange: (value: string) => void;
  className: string;
  disabledDateReason?: (date: string) => string | null;
  calendarLabel?: string;
  error?: string;
}

const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeZone: 'UTC' });
const dayOffsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function ServiceDateCalendar({ id, value, min, onChange, className, disabledDateReason, calendarLabel, error }: DateInputProps) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(min.slice(0, 7));
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const days = useRef<HTMLDivElement>(null);
  const first = month + '-01';
  const firstWeekday = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const previous = shiftDate(first, -1).slice(0, 7);
  const next = shiftDate(first, 32).slice(0, 7);
  const dates = Array.from({ length: Number(shiftDate(next + '-01', -1).slice(-2)) }, (_, i) => shiftDate(first, i));
  const issue = error || (value && (disabledDateReason?.(value) || (value < min ? 'Tanggal yang dipilih sudah tidak tersedia.' : null)));

  useEffect(() => {
    if (!open) return;
    const preferred = days.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)')
      || days.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    preferred?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return <div ref={root} className="relative min-w-0" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
  }} onKeyDown={event => {
    if (open && event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }
  }}>
    <button ref={trigger} type="button" id={id} aria-expanded={open} aria-controls={open ? id + '-calendar' : undefined}
      aria-invalid={issue ? true : undefined} aria-describedby={issue ? id + '-issue' : undefined}
      onClick={() => { if (!open) setMonth((value && value >= min ? value : min).slice(0, 7)); setOpen(!open); }}
      className={`flex items-center justify-between gap-1 ${className}`}>
      <span>{value ? fmtShortDate(value) : 'dd/mm/yy'}</span><Calendar aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--sip-blue)]" />
    </button>
    {issue && <p id={id + '-issue'} className="mt-1 text-xs text-red-700">{issue}</p>}
    {open && <div id={id + '-calendar'} role="group" aria-label={calendarLabel}
      className="absolute left-0 top-full z-40 mt-1 w-64 max-w-[calc(100vw-4.5rem)] rounded-[7px] border border-[var(--sip-border)] bg-white p-2 shadow-lg">
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Bulan sebelumnya" disabled={previous < min.slice(0, 7)} onClick={() => setMonth(previous)}
          className="grid size-9 place-items-center rounded hover:bg-[var(--sip-tint)] disabled:opacity-35"><ChevronLeft size={18} aria-hidden="true" /></button>
        <p aria-live="polite" className="text-sm font-semibold text-[var(--sip-navy)]">{monthLabel.format(new Date(first + 'T00:00:00Z'))}</p>
        <button type="button" aria-label="Bulan berikutnya" onClick={() => setMonth(next)}
          className="grid size-9 place-items-center rounded hover:bg-[var(--sip-tint)]"><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
      <div ref={days} className="grid grid-cols-7 gap-0.5 text-center text-xs" onKeyDown={event => {
        const offset = dayOffsets[event.key as keyof typeof dayOffsets];
        const from = (event.target as HTMLButtonElement).dataset.date;
        if (!offset || !from) return;
        event.preventDefault();
        for (let date = shiftDate(from, offset); date.startsWith(month); date = shiftDate(date, offset)) {
          const button = days.current?.querySelector<HTMLButtonElement>(`button[data-date="${date}"]:not(:disabled)`);
          if (button) { button.focus(); break; }
        }
      }}>
        {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map(day => <span key={day} aria-hidden="true" className="py-2 text-gray-600">{day}</span>)}
        {Array.from({ length: firstWeekday }, (_, i) => <span key={i} aria-hidden="true" />)}
        {dates.map(date => {
          const reason = date < min ? 'Tanggal belum tersedia.' : disabledDateReason?.(date);
          const selected = date === value;
          return <button key={date} type="button" data-date={date} disabled={Boolean(reason)} aria-pressed={selected}
            aria-label={dayLabel.format(new Date(date + 'T00:00:00Z')) + (reason ? '. ' + reason : '')} title={reason || undefined}
            onClick={() => { onChange(date); setOpen(false); trigger.current?.focus(); }}
            className={`min-h-9 rounded ${selected ? 'bg-[var(--sip-blue)] font-semibold text-white' : 'text-[var(--sip-navy)] hover:bg-[var(--sip-tint)]'} disabled:bg-slate-50 disabled:text-slate-500 disabled:line-through`}>
            {Number(date.slice(-2))}
          </button>;
        })}
      </div>
      <p className="mt-2 px-1 text-xs text-gray-600">Tanggal tercoret berada di luar jadwal layanan TU atau periode yang tersedia.</p>
    </div>}
  </div>;
}

/** Keep the native picker for dates without individually restricted days. */
export default function LoanDateInput(props: DateInputProps) {
  if (props.disabledDateReason) return <ServiceDateCalendar {...props} />;
  const { id, value, min, max, onChange, className, error } = props;
  return (
    <>
      <div className={`relative flex items-center justify-between focus-within:ring-2 focus-within:ring-[var(--sip-blue)] ${className}`}>
        <span aria-hidden="true">{value ? fmtShortDate(value) : 'dd/mm/yy'}</span>
        <Calendar aria-hidden="true" className="h-4 w-4" />
        <input id={id} type="date" value={value} min={min} max={max} required
          aria-invalid={error ? true : undefined} aria-describedby={error ? id + '-issue' : undefined}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          onChange={e => onChange(e.target.value)}
          onClick={e => { try { e.currentTarget.showPicker?.(); } catch { /* Native control remains available. */ } }} />
      </div>
      {error && <p id={id + '-issue'} className="mt-1 text-sm text-red-700">{error}</p>}
    </>
  );
}
