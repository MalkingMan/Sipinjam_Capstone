import type { Peminjaman } from './types';
import type { LoanSchedule } from './dateAvailability';

export interface DraftFields {
  tglMulai: string;
  tglKembali: string;
  jamAmbil?: string;
  jamKembali?: string;
  suratTanggal?: string;
  keperluan: string;
  organisasiId: string;
  ekstraNama: string;
  kelasId: string;
  catatan: string;
  suratNamaKegiatan: string;
  suratWaktuMulai: string;
  suratWaktuSelesai: string;
  suratTempat: string;
  suratKetua: string;
  personId: string;
  hasPembinaApproval: boolean;
}

type PendingLoan = Peminjaman & { persetujuan_pembina: boolean };
interface LoanDraft { fields: DraftFields; pending?: PendingLoan; }

const key = (userId: string) => `sipinjam_draft_peminjaman_v1_${userId}`;
const scheduleKey = (userId: string) => `sipinjam_jadwal_pinjam_v1_${userId}`;

export function readLoanSchedule(userId?: string): LoanSchedule {
  const empty = { tglMulai: '', tglKembali: '', jamAmbil: '', jamKembali: '' };
  if (!userId) return empty;
  try {
    const raw = localStorage.getItem(scheduleKey(userId));
    const saved = raw ? JSON.parse(raw) : null;
    if (saved && Object.keys(empty).every(field => typeof saved[field] === 'string')) return saved;
  } catch { /* Fall back to the existing form draft. */ }
  const fields = readLoanDraft(userId)?.fields;
  if (!fields) return empty;
  return {
    tglMulai: fields.tglMulai,
    tglKembali: fields.tglKembali,
    jamAmbil: fields.jamAmbil ?? fields.suratWaktuMulai,
    jamKembali: fields.jamKembali ?? fields.suratWaktuSelesai,
  };
}

export function writeLoanSchedule(userId: string, schedule: LoanSchedule) {
  try { localStorage.setItem(scheduleKey(userId), JSON.stringify(schedule)); } catch { /* Continue without browser storage. */ }
}

export function readLoanDraft(userId: string): LoanDraft | null {
  try {
    const raw = localStorage.getItem(key(userId));
    if (!raw) return null;
    const draft = JSON.parse(raw) as LoanDraft;
    const stringFields = ['tglMulai', 'tglKembali', 'keperluan', 'organisasiId', 'ekstraNama', 'kelasId', 'catatan', 'suratNamaKegiatan', 'suratWaktuMulai', 'suratWaktuSelesai', 'suratTempat', 'suratKetua', 'personId'] as const;
    if (!draft.fields || !stringFields.every(field => typeof draft.fields[field] === 'string') || typeof draft.fields.hasPembinaApproval !== 'boolean') return null;
    for (const field of ['jamAmbil', 'jamKembali', 'suratTanggal'] as const) {
      if (draft.fields[field] !== undefined && typeof draft.fields[field] !== 'string') return null;
    }
    if (draft.pending && (draft.pending.peminjam_id !== userId || typeof draft.pending.id !== 'string' || !Array.isArray(draft.pending.items))) return null;
    return draft;
  } catch { return null; }
}

export function writeLoanDraft(userId: string, fields: DraftFields, pending?: PendingLoan | null) {
  try {
    // The server resolves the official identity from the responsible person's ID.
    const safePending = pending ? { ...pending, surat_nis_ketua: '' } : undefined;
    localStorage.setItem(key(userId), JSON.stringify({ fields, pending: safePending }));
    return true;
  } catch { return false; }
}

export function clearLoanDraft(userId: string) {
  try { localStorage.removeItem(key(userId)); } catch { /* Storage is unavailable. */ }
}
