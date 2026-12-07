import { User, Kategori, Barang, Peminjaman, DetailPeminjaman, OrganisasiPeminjam, SuratSnapshot } from '../types';
import { apiBootstrap, apiRequest, AffectedServiceLoan, BootstrapData, pickupProofPath } from './api';
import { DEFAULT_SERVICE_CALENDAR, type ServiceCalendar } from '../../shared/loan-time.js';
import type { VerifikasiBuktiPengambilan } from '../types';

export interface PengaturanSurat {
  version?: number;
  waka_kesiswaan_nama: string; waka_kesiswaan_nip: string;
  waka_sarpras_nama: string; waka_sarpras_nip: string;
  surat_counter: number; surat_tahun: number; logo_sekolah: string;
}
const defaults = (): PengaturanSurat => ({ waka_kesiswaan_nama: '', waka_kesiswaan_nip: '', waka_sarpras_nama: '', waka_sarpras_nip: '', surat_counter: 1, surat_tahun: new Date().getFullYear(), logo_sekolah: '' });
let user: User | null = null;
let data: BootstrapData = { users: [], kategori: [], barang: [], peminjaman: [], pengaturan: null };
let generation = 0;
let refreshing: Promise<boolean> | null = null;
let writing = 0;
const notify = () => window.dispatchEvent(new Event('sipinjam-data-updated'));
export const reportSyncError = (error: unknown) => window.dispatchEvent(new CustomEvent('sipinjam-sync-error', { detail: { message: error instanceof Error ? error.message : 'Data belum dapat disinkronkan.' } }));

// Remove legacy shared mirrors (including demo passwords). Business data stays in memory.
for (const key of ['users', 'kategori', 'barang', 'peminjaman', 'pengaturan_surat', 'current_user', 'daftar_pinjam']) {
  try { localStorage.removeItem('sipinjam_' + key); } catch { /* Storage can be unavailable. */ }
}
export function clearSessionData() {
  generation++; user = null;
  data = { users: [], kategori: [], barang: [], peminjaman: [], pengaturan: null };
  refreshing = null; notify();
}
export function setCurrentUser(value: User | null) { if (!value) clearSessionData(); else user = value; }
export const getCurrentUser = () => user;
export async function restoreSession() {
  clearSessionData();
  try {
    const response = await apiRequest<{ user: User }>('/api/session');
    user = response.user;
    if (!await hydrateFromBackend()) clearSessionData();
  } catch { clearSessionData(); }
}
export async function hydrateFromBackend(): Promise<boolean> {
  if (!user || writing) return false;
  if (refreshing) return refreshing;
  const started = generation;
  const request = (async () => {
    try {
      const response = await apiBootstrap();
      if (started !== generation) return false;
      data = response;
      if (data.pengaturan) {
        const normalized = { ...defaults(), ...data.pengaturan };
        for (const key of ['waka_kesiswaan_nama', 'waka_kesiswaan_nip', 'waka_sarpras_nama', 'waka_sarpras_nip', 'logo_sekolah'] as const) normalized[key] ||= '';
        data.pengaturan = normalized;
      }
      window.dispatchEvent(new Event('sipinjam-sync-success'));
      notify(); return true;
    } catch (error) { if (started === generation) reportSyncError(error); return false; }
  })();
  refreshing = request;
  try { return await request; } finally { if (refreshing === request) refreshing = null; }
}
async function mutate<T>(path: string, method: string, body: unknown, apply?: (response: T) => void): Promise<T> {
  const owner = user?.id;
  generation++; refreshing = null; writing++;
  let result: T;
  try {
    result = await apiRequest<T>(path, method, body);
    if (user?.id === owner) { apply?.(result); notify(); }
  } catch (error) { reportSyncError(error); throw error; }
  finally { writing--; generation++; }
  // A refresh failure does not turn an acknowledged write into a failed submission.
  if (user?.id === owner) await hydrateFromBackend();
  return result;
}
export const getUsers = () => data.users;
export const getKategori = () => data.kategori;
export const getOrganisasi = () => data.organisasi || [];
export const getPenanggungJawab = () => data.penanggung_jawab || [];
export const savePenanggungJawab = (person: Omit<import('../types').PenanggungJawab, 'id' | 'version'> & { id?: string; version?: number }) => mutate<{ person: import('../types').PenanggungJawab }>(person.id ? `/api/penanggung-jawab/${encodeURIComponent(person.id)}` : '/api/penanggung-jawab', person.id ? 'PATCH' : 'POST', person, r => { data.penanggung_jawab = [...getPenanggungJawab().filter(p => p.id !== r.person.id),r.person]; });
export const deletePenanggungJawab = (person: import('../types').PenanggungJawab) => mutate(`/api/penanggung-jawab/${encodeURIComponent(person.id)}`,'DELETE',{ version: person.version },() => { data.penanggung_jawab = getPenanggungJawab().filter(p => p.id !== person.id); });
export const deleteOrganisasi = (organisasi: OrganisasiPeminjam) => mutate(`/api/organisasi-peminjam/${encodeURIComponent(organisasi.id)}`, 'DELETE', { version: organisasi.version }, () => { data.organisasi = getOrganisasi().filter(o => o.id !== organisasi.id); });
export const saveOrganisasi = (organisasi: Omit<OrganisasiPeminjam, 'id' | 'version'> & { id?: string; version?: number }) => mutate<{ organisasi: OrganisasiPeminjam }>(organisasi.id ? `/api/organisasi-peminjam/${encodeURIComponent(organisasi.id)}` : '/api/organisasi-peminjam', organisasi.id ? 'PATCH' : 'POST', organisasi, r => { data.organisasi = [...getOrganisasi().filter(o => o.id !== r.organisasi.id), r.organisasi]; });
export const getBarang = () => data.barang;
export const getPeminjaman = () => data.peminjaman;
export const getPengaturanSurat = () => data.pengaturan || defaults();
export const getServiceCalendar = () => data.kalender_layanan || DEFAULT_SERVICE_CALENDAR;
export const getAffectedServiceLoans = () => data.jadwal_layanan_terdampak || [];
export const updateServiceCalendar = (calendar: ServiceCalendar) => mutate<{ calendar: ServiceCalendar; affected: AffectedServiceLoan[] }>('/api/kalender-layanan', 'PUT', calendar, response => {
  data.kalender_layanan = response.calendar;
  data.jadwal_layanan_terdampak = response.affected;
});
export const createKategori = (kategori: Kategori) => mutate<{ kategori: Kategori }>('/api/kategori', 'POST', kategori, r => { data.kategori = [...data.kategori, r.kategori]; });
export const saveItem = (barang: Barang, existing: boolean) => mutate<{ barang: Barang }>(existing ? `/api/barang/${encodeURIComponent(barang.id)}` : '/api/barang', existing ? 'PATCH' : 'POST', barang, r => { data.barang = [...data.barang.filter(b => b.id !== r.barang.id), r.barang]; });
export const deleteItem = (barang: Barang) => mutate(`/api/barang/${encodeURIComponent(barang.id)}`, 'DELETE', { version: barang.version }, () => { data.barang = data.barang.filter(b => b.id !== barang.id); });
const mergeLoan = (r: { loan: Peminjaman }) => { data.peminjaman = [r.loan, ...data.peminjaman.filter(l => l.id !== r.loan.id)]; };
export const createLoan = (loan: Peminjaman & { persetujuan_pembina: boolean }) => mutate<{ loan: Peminjaman }>('/api/peminjaman', 'POST', loan, mergeLoan);
type PickupProofResult = { jenis?: string; verifikasi_bukti: VerifikasiBuktiPengambilan };
function applyPickupProof(id: string, { jenis, verifikasi_bukti }: PickupProofResult) {
  data.peminjaman = data.peminjaman.map(loan => loan.id === id
    ? { ...loan, bukti_pengambilan: jenis ?? loan.bukti_pengambilan, verifikasi_bukti }
    : loan);
}
export const uploadPickupProof = (id: string, file: File) =>
  mutate<PickupProofResult>(pickupProofPath(id), 'PUT', file, result => applyPickupProof(id, result));
export const reviewPickupProof = (id: string, aksi: 'terima' | 'tolak', versi: number, catatan: string) =>
  mutate<PickupProofResult>(pickupProofPath(id) + '/verifikasi', 'POST', { aksi, versi, catatan }, result => applyPickupProof(id, result));
export interface PickupCorrectionPayload {
  hasil: 'belum_kembali' | 'sudah_kembali' | 'tidak_diambil';
  alasan: string;
  tgl_ambil_aktual?: string;
  tgl_kembali_aktual?: string;
  items?: DetailPeminjaman[];
}
export const correctPickup = (loan: Peminjaman, payload: PickupCorrectionPayload) => mutate<{ loan: Peminjaman }>(`/api/peminjaman/${encodeURIComponent(loan.id)}/koreksi-pengambilan`, 'POST', { ...payload, version: loan.version }, mergeLoan);
export type LoanAction = 'confirm_letter' | 'approve' | 'reject' | 'cancel' | 'deliver' | 'return';
export const actOnLoan = (loan: Peminjaman, action: LoanAction, note?: string, items?: DetailPeminjaman[], verifikasi_pembina?: string) => mutate<{ loan: Peminjaman }>(`/api/peminjaman/${encodeURIComponent(loan.id)}/action`, 'POST', { action, version: loan.version, note, items, verifikasi_pembina }, mergeLoan);
export const proposeStockAdjustment = (loan: Peminjaman, proposal: import('../types').StockAdjustmentInput) => mutate<{ loan: Peminjaman }>(`/api/peminjaman/${encodeURIComponent(loan.id)}/penyesuaian-stok`, 'POST', { ...proposal, version: loan.version }, mergeLoan);
export interface LoanRevision {
  tgl_mulai: string;
  tgl_kembali_rencana: string;
  jam_ambil: string;
  jam_kembali: string;
  surat_tanggal_kegiatan: string;
  surat_waktu_mulai: string;
  surat_waktu_selesai: string;
  keperluan: string;
  items: DetailPeminjaman[];
  persetujuan_pembina: boolean;
}
export const reviseLoan = (loan: Peminjaman, revision: LoanRevision) => mutate<{ loan: Peminjaman }>(`/api/peminjaman/${encodeURIComponent(loan.id)}/revisi`, 'PATCH', { ...revision, version: loan.version }, mergeLoan);
export const submitLoanReplacement = (loan: Peminjaman, revision: Omit<LoanRevision, 'items'>, requestId: string) =>
  mutate<{ loan: Peminjaman }>(`/api/peminjaman/${encodeURIComponent(loan.id)}/revisi`, 'PATCH', { ...revision, version: loan.version, penggantian_stok_id: requestId }, mergeLoan);
export const extendLoan = (loan: Peminjaman, action: 'request' | 'approve' | 'reject', payload: { tgl_kembali?: string; jam_kembali?: string; note?: string; verifikasi_pembina?: string }) => mutate<{ loan: Peminjaman }>(`/api/peminjaman/${encodeURIComponent(loan.id)}/perpanjangan`, 'POST', { ...payload, action, version: loan.version }, mergeLoan);
export const reserveLetterNumber = (id: string) => mutate<{ surat_nomor: string; surat_snapshot: SuratSnapshot }>(`/api/peminjaman/${encodeURIComponent(id)}/nomor-surat`, 'POST', {}, r => {
  data.peminjaman = data.peminjaman.map(l => l.id === id ? { ...l, ...r } : l);
});
export const savePengaturanSurat = (settings: PengaturanSurat) => mutate('/api/pengaturan-surat', 'PUT', settings);
const cartKey = (id?: string) => `sipinjam_daftar_pinjam_${id || 'guest'}`;
export function getDaftarPinjam(id?: string): DetailPeminjaman[] {
  if (!id) return [];
  try {
    const value = JSON.parse(localStorage.getItem(cartKey(id)) || '[]');
    return Array.isArray(value) ? value.filter(i => typeof i.barang_id === 'string' && Number.isInteger(i.jumlah) && i.jumlah > 0) : [];
  } catch { return []; }
}
export function saveDaftarPinjam(items: DetailPeminjaman[], id?: string) {
  if (!id) return;
  try { localStorage.setItem(cartKey(id), JSON.stringify(items)); } catch { reportSyncError(new Error('Keranjang belum dapat disimpan di perangkat.')); }
}
export function clearDaftarPinjam(id?: string) { try { localStorage.removeItem(cartKey(id)); } catch { /* No persisted cart. */ } }
