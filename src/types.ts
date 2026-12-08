/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'siswa' | 'guru' | 'admin';

export interface User {
  id: string; // matches nis_nip (for simplicity in prototype login)
  nis_nip: string;
  nama: string;
  email: string;
  role: UserRole;
  kelas_jabatan: string;
  organisasi?: string;
  password?: string;
}

export interface Kategori {
  id: string;
  nama: string;
  ikon: string; // lucide icon name
}

export type BarangStatus = 'aktif' | 'perawatan' | 'nonaktif';

export interface Barang {
  version?: number;
  id: string; // e.g., 'BRG-1'
  kode: string; // e.g., 'PRJ-001', 'MIC-002'
  nama: string;
  kategori_id: string;
  foto: string; // image placeholder/url
  stok_total: number;
  stok_tersedia: number;
  lokasi: string;
  status: BarangStatus;
  deskripsi: string;
  spesifikasi?: {
    merk?: string;
    tipe?: string;
    [key: string]: string | undefined;
  };
}

// `menunggu` dipertahankan untuk data lama. Pengajuan baru memakai
// `menunggu_verifikasi` setelah surat fisik diterima petugas.
export type PeminjamanStatus = 'menunggu_surat' | 'menunggu_verifikasi' | 'menunggu' | 'disetujui' | 'ditolak' | 'dibatalkan' | 'dipinjam' | 'selesai' | 'terlambat' | 'tidak_diambil' | 'kedaluwarsa';

export interface VerifikasiPembina {
  bukti: string;
  petugas_id: string;
  petugas_nama: string;
  waktu: string;
}

export interface Perpanjangan {
  status: 'menunggu' | 'disetujui' | 'ditolak' | 'ditutup';
  tanggal_lama: string;
  tanggal_baru: string;
  jam_baru?: string | null;
  alasan: string;
  catatan?: string;
  diajukan_pada: string;
}

export interface KoreksiPengambilan {
  hasil: 'belum_kembali' | 'sudah_kembali' | 'tidak_diambil';
  alasan: string;
  petugas_id: string;
  petugas_nama: string;
  dicatat_pada: string;
  status_sebelum: string;
  status_sesudah: string;
  tgl_ambil_aktual: string | null;
  tgl_kembali_aktual: string | null;
}
export type KategoriKegiatan = 'osis' | 'ekskul' | 'kelas' | 'pribadi';
export interface OrganisasiPeminjam {
  id: string;
  kode: string;
  nama: string;
  jenis: 'osis' | 'ekskul' | 'kelas';
  induk_id: string | null;
  pj_nama?: string;
  pj_identitas?: string;
  pj_jenis?: 'nis' | 'nip' | 'lainnya';
  aktif: number;
  version: number;
}
export interface PenanggungJawab {
  id: string;
  jenis: 'guru' | 'pelatih';
  nama: string;
  nip: string | null;
  aktif: number;
  version: number;
}

export type KondisiBarang = 'baik' | 'rusak_ringan' | 'rusak_berat' | 'hilang';
export type JumlahKondisi = Record<KondisiBarang, number>;

export interface DetailPeminjaman {
  barang_nama?: string;
  barang_kode?: string;
  barang_id: string;
  jumlah: number;
  kondisi_kembali?: KondisiBarang | null;
  jumlah_kondisi_kembali?: JumlahKondisi | null;
  catatan_kondisi?: string;
}

export type StockAdjustmentInput = { alasan: string } & (
  | { jenis: 'kurangi_jumlah'; barang_id: string; jumlah: number }
  | { jenis: 'barang_pengganti'; barang_id: string; barang_pengganti_id: string }
  | { jenis: 'jadwal_alternatif'; tgl_mulai: string; tgl_kembali_rencana: string; jam_ambil: string; jam_kembali: string }
);

export type StockAdjustmentProposal = StockAdjustmentInput & {
  waktu: string;
  barang_nama?: string;
  barang_pengganti_nama?: string;
  jumlah?: number;
  bersyarat_stok?: boolean;
};

export interface StockAdjustment {
  status: 'perlu_penyesuaian' | 'stok_kembali';
  items: { barang_id: string; barang_nama: string; jumlah: number; tersedia: number; alasan: 'nonaktif' | 'jadwal' | 'fisik' }[];
  usulan: StockAdjustmentProposal | null;
}

export interface Peminjaman {
  version?: number;
  id: string; // e.g. 'PJM-2026-001'
  kode: string;
  peminjam_id: string; // references User.id
  peminjam_nama: string; // cached for easy rendering
  peminjam_role: UserRole; // cached
  peminjam_kelas: string; // cached
  approver_id?: string;
  tgl_pengajuan: string; // ISO Date YYYY-MM-DD
  tgl_mulai: string; // ISO Date YYYY-MM-DD
  tgl_kembali_rencana: string; // ISO Date YYYY-MM-DD
  jam_ambil?: string | null;
  jam_kembali?: string | null;
  tgl_kembali_aktual?: string; // ISO Date YYYY-MM-DD
  tgl_ambil_aktual?: string;
  jam_ambil_aktual?: string | null;
  bukti_pengambilan?: string | null;
  verifikasi_bukti?: VerifikasiBuktiPengambilan | null;
  koreksi_pengambilan?: KoreksiPengambilan;
  alasan_kedaluwarsa?: 'surat' | 'verifikasi' | null;
  pengambilan_perlu_diperiksa?: boolean;
  penyesuaian_stok?: StockAdjustment | null;
  tahan_stok?: boolean;
  alur_harian?: {
    klaim_pembina?: boolean;
    verifikasi_pembina?: VerifikasiPembina | null;
    perpanjangan?: Perpanjangan[];
    revisi?: { waktu: string; nomor_surat?: string }[];
  };
  status: PeminjamanStatus;
  keperluan: string; // brief descriptions
  kategori_kegiatan: KategoriKegiatan;
  ekstra_nama?: string;
  kelas_nama?: string;
  kelas_id?: string;
  organisasi_id?: string;
  organisasi_kode?: string;
  organisasi_nama?: string;
  catatan_peminjam?: string;
  catatan_admin?: string; // reasons for rejection/revisions
  items: DetailPeminjaman[];
  
  // Extension for Surat Permohonan
  surat_nama_kegiatan?: string;
  surat_hari?: string;
  surat_tanggal_kegiatan?: string;
  surat_waktu_mulai?: string;
  surat_waktu_selesai?: string;
  surat_tempat?: string;
  surat_ketua_panitia?: string;
  surat_nis_ketua?: string;
  surat_identitas_jenis?: 'nis' | 'nip' | 'lainnya';
  penanggung_jawab_id?: string;
  surat_nomor?: string;
  surat_snapshot?: SuratSnapshot | null;
}

export interface VerifikasiBuktiPengambilan {
  status: 'menunggu_verifikasi' | 'perlu_perbaikan' | 'terverifikasi';
  versi: number;
  catatan?: string | null;
  riwayat: Array<{ aksi: 'unggah' | 'ganti' | 'terima' | 'tolak' | 'revisi'; waktu: string; petugas: string; catatan?: string | null }>;
}

export interface SuratSnapshot {
  tanggal_terbit: string | null;
  tanggal_dicatat: string;
  penandatangan: Record<'waka_kesiswaan_nama' | 'waka_kesiswaan_nip' | 'waka_sarpras_nama' | 'waka_sarpras_nip', string>;
  isi: Pick<Peminjaman, 'organisasi_nama' | 'kategori_kegiatan' | 'ekstra_nama' | 'peminjam_role' | 'peminjam_kelas' |
    'peminjam_nama' | 'tgl_mulai' | 'tgl_kembali_rencana' | 'jam_ambil' | 'jam_kembali' | 'keperluan' |
    'surat_nama_kegiatan' | 'surat_tanggal_kegiatan' | 'surat_waktu_mulai' | 'surat_waktu_selesai' |
    'surat_tempat' | 'surat_ketua_panitia' | 'surat_identitas_jenis' | 'surat_nis_ketua' | 'items'>;
}
