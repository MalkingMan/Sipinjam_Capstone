import { DEFAULT_SERVICE_CALENDAR, reservationPeak, schoolClock, serviceIssue, serviceTimeOptions, type ServiceCalendar } from '../shared/loan-time.js';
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
  const { tglMulai, tglKembali, jamAmbil, jamKembali } = schedule;
  if (!tglMulai || !tglKembali || !jamAmbil || !jamKembali) return 'Lengkapi tanggal dan jam pengambilan serta pengembalian.';
  const serviceError = serviceIssue(calendar, tglMulai, jamAmbil, 'pickup') || serviceIssue(calendar, tglKembali, jamKembali, 'return');
  if (serviceError) return serviceError;
  const clock = schoolClock(now);
  const pickup = `${tglMulai}T${jamAmbil}`;
  if (pickup <= `${clock.date}T${clock.time}`) return 'Pilih tanggal dan jam pengambilan yang belum lewat.';
  if (`${tglKembali}T${jamKembali}` <= pickup) return 'Jadwal pengembalian harus setelah jadwal pengambilan.';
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
