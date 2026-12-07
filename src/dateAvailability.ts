import { DEFAULT_SERVICE_CALENDAR, reservationPeak, schoolClock, serviceHours, serviceIssue, serviceTimeOptions, type ServiceCalendar } from '../shared/loan-time.js';
import { Barang, Peminjaman } from './types';

export interface LoanSchedule {
  tglMulai: string;
  tglKembali: string;
  jamAmbil: string;
  jamKembali: string;
}

export type ScheduleAvailability = (barang: Barang) => number | null;

export function suggestPickupTime(date: string, now = new Date(), calendar = DEFAULT_SERVICE_CALENDAR): string {
  const clock = schoolClock(now);
  if (!date || date < clock.date) return '';
  const serviceTimes = serviceTimeOptions(calendar, date, 'pickup');
  if (date === clock.date) return serviceTimes.find(time => time > clock.time) ?? '';
  return serviceTimes.includes(clock.time) ? clock.time : serviceTimes[0] ?? '';
}

export function getLoanScheduleError(schedule: LoanSchedule, now = new Date(), calendar: ServiceCalendar = DEFAULT_SERVICE_CALENDAR): string | null {
  return getLoanScheduleFieldIssue(schedule, now, calendar)?.message ?? null;
}

export function getLoanScheduleFieldIssue(schedule: LoanSchedule, now = new Date(), calendar: ServiceCalendar = DEFAULT_SERVICE_CALENDAR) {
  const { tglMulai, tglKembali, jamAmbil, jamKembali } = schedule;
  if (!tglMulai) return { id: 'tgl_mulai', message: 'Pilih tanggal pengambilan.' };
  const clock = schoolClock(now);
  const pickup = `${tglMulai}T${jamAmbil}`;
  const pickupError = serviceIssue(calendar, tglMulai, jamAmbil, 'pickup');
  if (tglMulai < clock.date || (tglMulai === clock.date && !serviceTimeOptions(calendar, tglMulai, 'pickup').some(time => time > clock.time))) {
    return { id: 'tgl_mulai', message: 'Pilih tanggal pengambilan yang masih memiliki jam layanan TU.' };
  }
  if (pickupError) return { id: serviceHours(calendar, tglMulai) ? 'jam_ambil' : 'tgl_mulai', message: pickupError };
  if (pickup <= `${clock.date}T${clock.time}`) return { id: 'jam_ambil', message: 'Pilih jam pengambilan yang belum lewat.' };
  if (!tglKembali) return { id: 'tgl_kembali', message: 'Pilih tanggal pengembalian.' };
  const returnError = serviceIssue(calendar, tglKembali, jamKembali, 'return');
  if (returnError && !serviceHours(calendar, tglKembali)) return { id: 'tgl_kembali', message: returnError };
  if (!serviceTimeOptions(calendar, tglKembali, 'return').some(time => `${tglKembali}T${time}` > pickup)) {
    return { id: 'tgl_kembali', message: 'Pilih tanggal layanan dengan jam pengembalian setelah pengambilan.' };
  }
  if (returnError) return { id: 'jam_kembali', message: returnError };
  if (`${tglKembali}T${jamKembali}` <= pickup) return { id: 'jam_kembali', message: 'Jadwal pengembalian harus setelah jadwal pengambilan.' };
  return null;
}

/** Tanggal lokal, agar WIB tidak mundur sehari seperti saat memakai toISOString(). */
export function getLocalDateString(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export const RESERVING_LOAN_STATUSES: Peminjaman['status'][] = ['menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui', 'dipinjam', 'terlambat'];

export function dateRangesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  return startA <= endB && startB <= endA;
}

/** Jumlah unit barang yang telah dialokasikan pada rentang tanggal tertentu. */
export function getReservedQuantityForPeriod(barangId: string, startDate: string, endDate: string, loans: Peminjaman[], ignoreLoanId?: string, startTime?: string, endTime?: string): number {
  return reservationPeak(barangId, { tgl_mulai: startDate, tgl_kembali_rencana: endDate, jam_ambil: startTime, jam_kembali: endTime }, loans, ignoreLoanId);
}

export function getAvailableQuantityForPeriod(barang: Barang, startDate: string, endDate: string, loans: Peminjaman[], ignoreLoanId?: string, startTime?: string, endTime?: string): number {
  if (barang.status !== 'aktif') return 0;
  return Math.max(0, barang.stok_total - getReservedQuantityForPeriod(barang.id, startDate, endDate, loans, ignoreLoanId, startTime, endTime));
}

/** Batas aman stok total: jumlah terbesar yang dialokasikan bersamaan. */
export function getMaxReservedQuantity(barangId: string, loans: Peminjaman[]): number {
  const today = getLocalDateString();
  const last = loans.reduce((end, loan) => loan.tgl_kembali_rencana > end ? loan.tgl_kembali_rencana : end, today);
  return getReservedQuantityForPeriod(barangId, today, last, loans);
}
