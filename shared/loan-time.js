export function schoolClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const value = type => parts.find(p => p.type === type).value;
  return { date: `${value('year')}-${value('month')}-${value('day')}`, time: `${value('hour')}:${value('minute')}` };
}

export function loanDays(start, end) {
  return (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
}

/** @typedef {{ open: string, close: string }} ServiceHours */
/** @typedef {{ version: number, weekly: (ServiceHours | null)[], overrides: Record<string, ServiceHours | null> }} ServiceCalendar */
/** @typedef {'pickup' | 'return'} ServiceVisit */

/** @type {ServiceCalendar} */
export const DEFAULT_SERVICE_CALENDAR = {
  version: 0,
  weekly: Array.from({ length: 7 }, () => ({ open: '06:00', close: '15:30' })),
  overrides: {},
};

export function validSchoolTime(time) {
  return typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
}

// Dates are Jakarta school dates. The UTC weekday of that date label is timezone-independent.
/** @param {ServiceCalendar} calendar @param {string} date */
export function serviceHours(calendar, date) {
  if (Object.hasOwn(calendar.overrides, date)) return calendar.overrides[date];
  return calendar.weekly[new Date(date + 'T00:00:00Z').getUTCDay()] ?? null;
}

/** @param {ServiceCalendar} calendar @param {string} date @param {string} time @param {ServiceVisit} kind */
export function serviceIssue(calendar, date, time, kind) {
  const hours = serviceHours(calendar, date);
  const visit = kind === 'pickup' ? 'pengambilan' : 'pengembalian';
  if (!hours) return `TU tutup pada tanggal ${visit} yang dipilih. Pilih tanggal layanan lain.`;
  const inHours = time >= hours.open && (kind === 'pickup' ? time < hours.close : time <= hours.close);
  if (!validSchoolTime(time) || !inHours) return `Pilih jam ${visit} dalam jam layanan TU (${hours.open.replace(':', '.')}–${hours.close.replace(':', '.')} WIB).`;
  return null;
}

/** @param {ServiceCalendar} calendar @param {string} date @param {ServiceVisit} kind */
export function serviceTimeOptions(calendar, date, kind) {
  const hours = serviceHours(calendar, date);
  return hours ? CIVIL_TIME_OPTIONS.filter(time => time >= hours.open && (kind === 'pickup' ? time < hours.close : time <= hours.close)) : [];
}

export function shiftDate(date, days) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

export function canUploadPickupProof(loan, clock = schoolClock()) {
  if (loan.status === 'disetujui') return !loan.pengambilan_perlu_diperiksa && !loanDeadlines(loan, clock).pickupClosed;
  return Boolean(loan.tgl_ambil_aktual) && ['dipinjam', 'terlambat', 'selesai'].includes(loan.status);
}

export function hasVerifiedPickupProof(loan) {
  return Boolean(loan.bukti_pengambilan) && loan.verifikasi_bukti?.status === 'terverifikasi';
}

export function loanDeadlines(loan, clock = schoolClock(), calendar = DEFAULT_SERVICE_CALENDAR) {
  const instant = `${clock.date}T${clock.time}`;
  const pickupStart = `${loan.tgl_mulai}T${loan.jam_ambil || '06:00'}`;
  const letter = `${loan.tgl_mulai}T${loan.jam_ambil || (validSchoolTime(loan.surat_waktu_mulai) ? loan.surat_waktu_mulai : '15:30')}`;
  const pickupEnd = `${loan.tgl_kembali_rencana}T${loan.jam_kembali || (validSchoolTime(loan.surat_waktu_selesai) ? loan.surat_waktu_selesai : '15:30')}`;
  return {
    letter,
    pickupStart,
    pickupStarted: instant >= pickupStart,
    pickupEnd,
    letterClosed: instant >= letter,
    pickupClosed: instant >= pickupEnd,
    pickupOpen: clock.date >= loan.tgl_mulai && instant < pickupEnd && !serviceIssue(calendar, clock.date, clock.time, 'pickup'),
  };
}

export function scheduleError(loan, now = new Date(), calendar = DEFAULT_SERVICE_CALENDAR) {
  const { tgl_mulai: start, tgl_kembali_rencana: end, jam_ambil: pickup, jam_kembali: back } = loan;
  const serviceError = serviceIssue(calendar, start, pickup, 'pickup') || serviceIssue(calendar, end, back, 'return');
  if (serviceError) return serviceError;
  const clock = schoolClock(now);
  const from = `${start}T${pickup}`, until = `${end}T${back}`;
  if (from <= `${clock.date}T${clock.time}`) return 'Pilih tanggal dan jam pengambilan yang belum lewat.';
  if (until <= from) return 'Jadwal pengembalian harus setelah jadwal pengambilan.';
  return activityScheduleIssue(loan)?.message ?? null;
}

export function activityScheduleIssue(loan) {
  const { tgl_mulai: start, tgl_kembali_rencana: end, jam_ambil: pickup, jam_kembali: back, surat_tanggal_kegiatan: date, surat_waktu_mulai: begins, surat_waktu_selesai: ends } = loan;
  const outsideLoan = 'Jadwal kegiatan harus berada di antara jadwal pengambilan dan pengembalian.';
  if (!date || date < start || date > end) return { id: 'surat_tanggal', message: outsideLoan };
  if (!validSchoolTime(begins)) return { id: 'surat_waktu_mulai', message: 'Pilih jam mulai kegiatan yang valid.' };
  if (`${date}T${begins}` < `${start}T${pickup}` || `${date}T${begins}` >= `${end}T${back}`) return { id: 'surat_waktu_mulai', message: outsideLoan };
  if (!validSchoolTime(ends) || ends <= begins) return { id: 'surat_waktu_selesai', message: 'Pilih jam kegiatan yang valid. Jam selesai harus setelah jam mulai.' };
  if (`${date}T${ends}` > `${end}T${back}`) return { id: 'surat_waktu_selesai', message: outsideLoan };
  return null;
}

const reservingStatuses = ['menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui', 'dipinjam', 'terlambat'];
const dayMs = 86400000;
function reservationWindow(loan) {
  return [Date.parse(`${loan.tgl_mulai}T${loan.jam_ambil || '00:00'}:00Z`),
    loan.jam_kembali ? Date.parse(`${loan.tgl_kembali_rencana}T${loan.jam_kembali}:00Z`) : Date.parse(loan.tgl_kembali_rencana) + dayMs];
}

// Intervals are half-open. Old loans without pickup/return times still reserve whole dates.
export function reservationPeak(id, period, loans, ignoreId, currentDate = schoolClock().date) {
  const [from, until] = reservationWindow(period);
  const events = new Map();
  for (const loan of loans) {
    if (loan.id === ignoreId || !reservingStatuses.includes(loan.status)) continue;
    const planned = loan.jam_ambil;
    const actual = loan.tgl_ambil_aktual === loan.tgl_mulai ? loan.jam_ambil_aktual : null;
    const [start, end] = reservationWindow(planned && actual && actual < planned ? { ...loan, jam_ambil: actual } : loan);
    const hold = loan.tahan_stok || (['dipinjam', 'terlambat'].includes(loan.status) && loan.tgl_kembali_rencana < currentDate);
    const a = Math.max(from, start), b = hold ? until : Math.min(until, end);
    if (!(a < b)) continue;
    const quantity = loan.items.reduce((sum, i) => i.barang_id === id ? sum + Number(i.jumlah) : sum, 0);
    if (!quantity) continue;
    events.set(a, (events.get(a) || 0) + quantity);
    events.set(b, (events.get(b) || 0) - quantity);
  }
  let running = 0, peak = 0;
  for (const point of [...events.keys()].sort((a, b) => a - b)) {
    running += events.get(point);
    peak = Math.max(peak, running);
  }
  return peak;
}

export const CIVIL_TIME_OPTIONS = Array.from({ length: 1440 }, (_, minutes) => {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
});
export const LOAN_TIME_OPTIONS = CIVIL_TIME_OPTIONS.slice(360, 931);

export function earliestLoanDate(now = new Date(), calendar = DEFAULT_SERVICE_CALENDAR) {
  const clock = schoolClock(now);
  const lastPickup = serviceTimeOptions(calendar, clock.date, 'pickup').at(-1);
  return lastPickup && lastPickup > clock.time ? clock.date : shiftDate(clock.date, 1);
}

export function loanTimeError(startDate, start, end, now = new Date(), calendar = DEFAULT_SERVICE_CALENDAR, endDate = startDate) {
  const clock = schoolClock(now);
  if (!start) return 'Pilih waktu mulai peminjaman.';
  if (!end) return 'Pilih waktu selesai peminjaman.';
  const opening = serviceHours(calendar, startDate);
  const closing = serviceHours(calendar, endDate);
  if (!opening || !closing) return serviceIssue(calendar, startDate, start, 'pickup') || serviceIssue(calendar, endDate, end, 'return');
  if (!validSchoolTime(start) || start < opening.open || start > opening.close) {
    return `Waktu mulai ${start} di luar jam layanan. Pilih antara ${opening.open.replace(':', '.')}–${opening.close.replace(':', '.')} WIB.`;
  }
  if (!validSchoolTime(end) || end < closing.open || end > closing.close) {
    return `Waktu selesai ${end} di luar jam layanan. Pilih antara ${closing.open.replace(':', '.')}–${closing.close.replace(':', '.')} WIB.`;
  }
  if (end <= start) return `Waktu selesai (${end}) harus setelah waktu mulai (${start}).`;
  if (startDate < clock.date) return 'Tanggal mulai sudah lewat. Pilih hari ini atau tanggal berikutnya.';
  if (startDate === clock.date && clock.time >= opening.close) return `Layanan peminjaman hari ini sudah tutup (${opening.close.replace(':', '.')} WIB). Pilih tanggal mulai berikutnya.`;
  if (startDate === clock.date && start <= clock.time) return `Waktu mulai ${start} WIB sudah lewat. Sekarang ${clock.time} WIB; pilih waktu setelahnya atau tanggal berikutnya.`;
  return serviceIssue(calendar, startDate, start, 'pickup');
}
