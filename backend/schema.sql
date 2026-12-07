CREATE DATABASE IF NOT EXISTS sipinjam;
USE sipinjam;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(50) PRIMARY KEY,
  nis_nip VARCHAR(50) UNIQUE NOT NULL,
  password VARCHAR(255),
  nama VARCHAR(100) NOT NULL,
  email VARCHAR(100),
  role ENUM('admin', 'guru', 'siswa') NOT NULL,
  kelas_jabatan VARCHAR(50),
  organisasi VARCHAR(100)
);

CREATE TABLE IF NOT EXISTS organisasi_peminjam (
  id VARCHAR(50) PRIMARY KEY,
  kode VARCHAR(30) NOT NULL UNIQUE,
  nama VARCHAR(100) NOT NULL,
  jenis ENUM('osis','ekskul','kelas') NOT NULL,
  induk_id VARCHAR(50) NULL,
  pj_nama VARCHAR(100),
  pj_identitas VARCHAR(50),
  pj_jenis VARCHAR(10) NOT NULL DEFAULT 'nis',
  aktif TINYINT NOT NULL DEFAULT 1,
  version INT NOT NULL DEFAULT 1,
  FOREIGN KEY (induk_id) REFERENCES organisasi_peminjam(id)
);

CREATE TABLE IF NOT EXISTS kategori (
  id VARCHAR(50) PRIMARY KEY,
  nama VARCHAR(100) NOT NULL,
  ikon VARCHAR(50)
);

CREATE TABLE IF NOT EXISTS penanggung_jawab (
  id VARCHAR(50) PRIMARY KEY,
  jenis ENUM('guru','pelatih') NOT NULL,
  nama VARCHAR(100) NOT NULL,
  nip VARCHAR(18) NULL UNIQUE,
  aktif TINYINT NOT NULL DEFAULT 1,
  version INT NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS barang (
  version INT NOT NULL DEFAULT 1,
  id VARCHAR(50) PRIMARY KEY,
  kategori_id VARCHAR(50),
  nama VARCHAR(150) NOT NULL,
  foto LONGTEXT,
  kode VARCHAR(50) NOT NULL,
  deskripsi TEXT,
  lokasi VARCHAR(100),
  stok_total INT DEFAULT 0,
  stok_tersedia INT DEFAULT 0,
  status ENUM('aktif', 'perawatan', 'nonaktif') DEFAULT 'aktif',
  spesifikasi JSON,
  CONSTRAINT fk_barang_kategori FOREIGN KEY (kategori_id) REFERENCES kategori(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS peminjaman (
  version INT NOT NULL DEFAULT 1,
  id VARCHAR(50) PRIMARY KEY,
  peminjam_id VARCHAR(50) NOT NULL,
  peminjam_nama VARCHAR(100) NOT NULL,
  peminjam_role ENUM('admin', 'guru', 'siswa') NOT NULL,
  peminjam_kelas VARCHAR(100),
  approver_id VARCHAR(50),
  status ENUM('menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui', 'dipinjam', 'selesai', 'terlambat', 'ditolak', 'dibatalkan', 'tidak_diambil') DEFAULT 'menunggu_surat',
  tgl_ambil_aktual VARCHAR(50),
  koreksi_pengambilan LONGTEXT,
  alur_harian JSON,
  tgl_pengajuan VARCHAR(50) NOT NULL,
  tgl_mulai VARCHAR(50) NOT NULL,
  tgl_kembali_rencana VARCHAR(50) NOT NULL,
  jam_ambil CHAR(5),
  jam_kembali CHAR(5),
  tgl_kembali_aktual VARCHAR(50),
  keperluan VARCHAR(200) NOT NULL,
  kategori_kegiatan VARCHAR(50),
  ekstra_nama VARCHAR(100),
  kelas_nama VARCHAR(100),
  organisasi_id VARCHAR(50),
  organisasi_kode VARCHAR(30),
  organisasi_nama VARCHAR(100),
  catatan_peminjam TEXT,
  catatan_admin TEXT,
  kode VARCHAR(50) NOT NULL,
  surat_nama_kegiatan VARCHAR(200),
  surat_hari VARCHAR(30),
  surat_tanggal_kegiatan VARCHAR(50),
  surat_waktu_mulai VARCHAR(20),
  surat_waktu_selesai VARCHAR(20),
  surat_tempat VARCHAR(200),
  surat_ketua_panitia VARCHAR(100),
  surat_nis_ketua VARCHAR(50),
  surat_identitas_jenis VARCHAR(10),
  penanggung_jawab_id VARCHAR(50),
  surat_nomor VARCHAR(100),
  surat_snapshot JSON,
  CONSTRAINT fk_peminjaman_peminjam FOREIGN KEY (peminjam_id) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_peminjaman_approver FOREIGN KEY (approver_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS peminjaman_items (
  barang_nama VARCHAR(150),
  barang_kode VARCHAR(50),
  peminjaman_id VARCHAR(50) NOT NULL,
  barang_id VARCHAR(50) NOT NULL,
  jumlah INT NOT NULL DEFAULT 1,
  kondisi_kembali ENUM('baik', 'rusak_ringan', 'rusak_berat', 'hilang'),
  jumlah_kondisi_kembali JSON,
  catatan_kondisi TEXT,
  PRIMARY KEY (peminjaman_id, barang_id),
  FOREIGN KEY (peminjaman_id) REFERENCES peminjaman(id) ON DELETE CASCADE,
  CONSTRAINT fk_items_barang FOREIGN KEY (barang_id) REFERENCES barang(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS permintaan_reset_password (
  id INT PRIMARY KEY AUTO_INCREMENT,
  nis_nip VARCHAR(50) NOT NULL,
  dibuat_pada DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status ENUM('baru', 'diproses', 'selesai') NOT NULL DEFAULT 'baru'
);

CREATE TABLE IF NOT EXISTS pengaturan_surat (
  version INT NOT NULL DEFAULT 1,
  id INT PRIMARY KEY AUTO_INCREMENT,
  waka_kesiswaan_nama VARCHAR(100),
  waka_kesiswaan_nip VARCHAR(50),
  waka_sarpras_nama VARCHAR(100),
  waka_sarpras_nip VARCHAR(50),
  surat_counter INT DEFAULT 1,
  surat_tahun INT,
  logo_sekolah LONGTEXT
);
