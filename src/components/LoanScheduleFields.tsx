import { schoolClock, serviceHours, serviceTimeOptions } from '../../shared/loan-time.js';
import { suggestPickupTime, type LoanSchedule } from '../dateAvailability';
import { getServiceCalendar } from '../data/db';
import LoanDateInput from './LoanDateInput';
import SchoolTimePicker from './SchoolTimePicker';

export default function LoanScheduleFields({ schedule, onChange, idPrefix = '', compact = false, issue }: {
  schedule: LoanSchedule;
  onChange: (schedule: LoanSchedule) => void;
  idPrefix?: string;
  compact?: boolean;
  issue?: { id: string; message: string } | null;
}) {
  const now = new Date();
  const clock = schoolClock(now);
  const calendar = getServiceCalendar();
  const minDate = clock.date;
  const { tglMulai, tglKembali, jamAmbil, jamKembali } = schedule;
  const pickupOptions = (date: string) => serviceTimeOptions(calendar, date, 'pickup')
    .filter(time => date >= minDate && (date !== clock.date || time > clock.time));
  const returnOptions = (date: string, start = tglMulai, pickup = jamAmbil) => serviceTimeOptions(calendar, date, 'return')
    .filter(time => date > start || (date === start && time > pickup));
  const pickupTimes = pickupOptions(tglMulai);
  const returnTimes = returnOptions(tglKembali);
  const pickupDateIssue = (date: string) => !serviceHours(calendar, date)
    ? 'TU tutup pada tanggal pengambilan tersebut.'
    : date === clock.date && !pickupOptions(date).length ? 'Tidak ada lagi jam pengambilan yang tersedia hari ini.' : null;
  const returnDateIssue = (date: string) => !serviceHours(calendar, date)
    ? 'TU tutup pada tanggal pengembalian tersebut.'
    : date === tglMulai && !returnOptions(date).length ? 'Tanggal ini tidak memiliki jam pengembalian setelah jadwal pengambilan.' : null;
  const dateClass = 'min-h-11 w-full rounded-[7px] border border-[var(--sip-border)] bg-white px-2 text-sm text-[var(--sip-ink)] sm:px-3';
  const labelClass = 'mb-1.5 block text-xs font-medium text-[var(--sip-muted)]';
  const errorFor = (id: string) => issue?.id === id ? issue.message : undefined;

  return (
    <div className={`grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 ${compact ? '' : 'md:grid-cols-4'}`}>
      <div className="min-w-0">
        <label htmlFor={idPrefix + 'tgl_mulai'} className={labelClass}>Tanggal pengambilan</label>
        <LoanDateInput id={idPrefix + 'tgl_mulai'} min={minDate} value={tglMulai} className={dateClass} error={errorFor('tgl_mulai')}
          calendarLabel="Kalender pengambilan" disabledDateReason={pickupDateIssue}
          onChange={value => {
            const pickup = pickupOptions(value).includes(jamAmbil) ? jamAmbil : suggestPickupTime(value, now, calendar);
            const backDate = tglKembali < value ? '' : tglKembali;
            const back = returnOptions(backDate, value, pickup).includes(jamKembali) ? jamKembali : '';
            onChange({ tglMulai: value, jamAmbil: pickup, tglKembali: backDate, jamKembali: back });
          }} />
      </div>
      <SchoolTimePicker id={idPrefix + 'jam_ambil'} label="Jam pengambilan (WIB)" value={jamAmbil} allowed={pickupTimes} error={errorFor('jam_ambil')}
        onChange={value => onChange({ ...schedule, jamAmbil: value, jamKembali: returnOptions(tglKembali, tglMulai, value).includes(jamKembali) ? jamKembali : '' })} />
      <div className="min-w-0">
        <label htmlFor={idPrefix + 'tgl_kembali'} className={labelClass}>Tanggal pengembalian</label>
        <LoanDateInput id={idPrefix + 'tgl_kembali'} min={tglMulai > minDate ? tglMulai : minDate} value={tglKembali} className={dateClass} error={errorFor('tgl_kembali')}
          calendarLabel="Kalender pengembalian" disabledDateReason={returnDateIssue}
          onChange={value => onChange({ ...schedule, tglKembali: value, jamKembali: returnOptions(value).includes(jamKembali) ? jamKembali : '' })} />
      </div>
      <SchoolTimePicker id={idPrefix + 'jam_kembali'} label="Jam pengembalian (WIB)" value={jamKembali} allowed={returnTimes} error={errorFor('jam_kembali')}
        onChange={value => onChange({ ...schedule, jamKembali: value })} />
    </div>
  );
}
