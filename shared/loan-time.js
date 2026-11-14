export function schoolClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const value = type => parts.find(p => p.type === type).value;
  return { date: `${value('year')}-${value('month')}-${value('day')}`, time: `${value('hour')}:${value('minute')}` };
}

export const LOAN_TIME_OPTIONS = Array.from({ length: 571 }, (_, i) => {
  const minutes = 360 + i;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
});

export function earliestLoanDate(now = new Date()) {
  const clock = schoolClock(now);
  if (clock.time < '15:29') return clock.date;
  const next = new Date(clock.date + 'T12:00:00Z');
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

export function loanTimeError(startDate, start, end, now = new Date()) {
  const clock = schoolClock(now);
  if (!start) return 'Pilih waktu mulai peminjaman.';
  if (!end) return 'Pilih waktu selesai peminjaman.';
  if (!LOAN_TIME_OPTIONS.includes(start)) return `Waktu mulai ${start} di luar jam layanan. Pilih antara 06.00–15.30 WIB.`;
  if (!LOAN_TIME_OPTIONS.includes(end)) return `Waktu selesai ${end} di luar jam layanan. Pilih antara 06.00–15.30 WIB.`;
  if (end <= start) return `Waktu selesai (${end}) harus setelah waktu mulai (${start}).`;
  if (startDate < clock.date) return 'Tanggal mulai sudah lewat. Pilih hari ini atau tanggal berikutnya.';
  if (startDate === clock.date && clock.time >= '15:30') return 'Layanan peminjaman hari ini sudah tutup (15.30 WIB). Pilih tanggal mulai berikutnya.';
  if (startDate === clock.date && start <= clock.time) return `Waktu mulai ${start} WIB sudah lewat. Sekarang ${clock.time} WIB; pilih waktu setelahnya atau tanggal berikutnya.`;
  return null;
}
