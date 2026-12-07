import { DEFAULT_SERVICE_CALENDAR, serviceIssue, validSchoolTime } from '../shared/loan-time.js';
import { fail, validDate } from './loan-rules.js';

export async function ensureServiceCalendar(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS kalender_layanan (
    id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    version INT UNSIGNED NOT NULL,
    pengaturan LONGTEXT NOT NULL
  )`);
}

export async function readServiceCalendar(db) {
  const [[row]] = await db.query('SELECT version, pengaturan FROM kalender_layanan WHERE id = 1');
  return row ? { ...JSON.parse(row.pengaturan), version: row.version } : DEFAULT_SERVICE_CALENDAR;
}

function validateHours(hours) {
  if (hours === null) return null;
  if (!hours || !validSchoolTime(hours.open) || !validSchoolTime(hours.close) || hours.open >= hours.close) {
    fail('Jam tutup harus setelah jam buka. Isi jam dalam format 24 jam.');
  }
  return { open: hours.open, close: hours.close };
}

export async function saveServiceCalendar(db, body) {
  const current = await readServiceCalendar(db);
  if (!Number.isSafeInteger(body?.version) || body.version !== current.version) fail('Kalender layanan telah berubah. Muat ulang sebelum menyimpan.', 409);
  if (!Array.isArray(body.weekly) || body.weekly.length !== 7) fail('Isi jam layanan untuk ketujuh hari.');
  const weekly = body.weekly.map(validateHours);
  if (!body.overrides || typeof body.overrides !== 'object' || Array.isArray(body.overrides)) fail('Pengecualian kalender tidak valid.');
  const overrides = Object.fromEntries(Object.entries(body.overrides).map(([date, hours]) => {
    if (!validDate(date)) fail('Tanggal pengecualian tidak valid.');
    return [date, validateHours(hours)];
  }));
  const version = current.version + 1;
  await db.query(`INSERT INTO kalender_layanan (id, version, pengaturan) VALUES (1, ?, ?)
    ON DUPLICATE KEY UPDATE version = VALUES(version), pengaturan = VALUES(pengaturan)`, [version, JSON.stringify({ weekly, overrides })]);
  return { weekly, overrides, version };
}

export const plannedPickupTime = loan => loan.jam_ambil || (validSchoolTime(loan.surat_waktu_mulai) ? loan.surat_waktu_mulai : '06:00');
export const plannedReturnTime = loan => loan.jam_kembali || (validSchoolTime(loan.surat_waktu_selesai) ? loan.surat_waktu_selesai : '15:30');

export function affectedServiceLoans(loans, calendar, clock) {
  return loans.flatMap(loan => {
    if (!['disetujui', 'dipinjam'].includes(loan.status)) return [];
    const visits = [{ kind: 'return', date: loan.tgl_kembali_rencana, time: plannedReturnTime(loan) }];
    if (loan.status === 'disetujui' && !loan.pengambilan_perlu_diperiksa) {
      visits.unshift({ kind: 'pickup', date: loan.tgl_mulai, time: plannedPickupTime(loan) });
    }
    const issues = visits.flatMap(visit => {
      if (visit.date < clock.date) return [];
      const reason = serviceIssue(calendar, visit.date, visit.time, visit.kind);
      return reason ? [{ ...visit, reason }] : [];
    });
    return issues.length ? [{ id: loan.id, kode: loan.kode, nama: loan.peminjam_nama, issues }] : [];
  });
}
