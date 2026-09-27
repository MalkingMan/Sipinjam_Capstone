import { Barang, Peminjaman } from './types';

/** Tanggal lokal, agar WIB tidak mundur sehari seperti saat memakai toISOString(). */
export function getLocalDateString(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export const RESERVING_LOAN_STATUSES: Peminjaman['status'][] = ['menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui', 'dipinjam', 'terlambat'];

export function dateRangesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  return startA <= endB && startB <= endA;
}

/** Jumlah unit barang yang telah dialokasikan pada rentang tanggal tertentu. */
export function getReservedQuantityForPeriod(barangId: string, startDate: string, endDate: string, loans: Peminjaman[], ignoreLoanId?: string): number {
  const events = new Map<string, number>();
  for (const loan of loans) {
    if (loan.id === ignoreLoanId || !RESERVING_LOAN_STATUSES.includes(loan.status)) continue;
    const overdue = ['dipinjam', 'terlambat'].includes(loan.status) && loan.tgl_kembali_rencana < getLocalDateString();
    const start = loan.tgl_mulai > startDate ? loan.tgl_mulai : startDate;
    const end = overdue || loan.tgl_kembali_rencana > endDate ? endDate : loan.tgl_kembali_rencana;
    if (start > end) continue;
    const quantity = loan.items.filter(i => i.barang_id === barangId).reduce((sum, i) => sum + i.jumlah, 0);
    events.set(start, (events.get(start) || 0) + quantity);
    const next = new Date(end + 'T12:00:00Z'); next.setUTCDate(next.getUTCDate() + 1);
    const after = next.toISOString().slice(0, 10);
    events.set(after, (events.get(after) || 0) - quantity);
  }
  let running = 0, peak = 0;
  for (const day of [...events.keys()].sort()) { running += events.get(day) || 0; peak = Math.max(peak, running); }
  return peak;
}

export function getAvailableQuantityForPeriod(barang: Barang, startDate: string, endDate: string, loans: Peminjaman[]): number {
  if (barang.status !== 'aktif') return 0;
  return Math.max(0, barang.stok_total - getReservedQuantityForPeriod(barang.id, startDate, endDate, loans));
}

/** Batas aman stok total: jumlah terbesar yang dialokasikan bersamaan. */
export function getMaxReservedQuantity(barangId: string, loans: Peminjaman[]): number {
  const today = getLocalDateString();
  const last = loans.reduce((end, loan) => loan.tgl_kembali_rencana > end ? loan.tgl_kembali_rencana : end, today);
  return getReservedQuantityForPeriod(barangId, today, last, loans);
}
