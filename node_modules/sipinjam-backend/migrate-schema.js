import { ensureIdentity } from './identity-schema.js';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { ensureOrganisasi } from './organisasi.js';
import { ensurePenanggungJawab } from './penanggung-jawab.js';
import { ensureLoanExtras } from './loan-extras.js';
import { ensureServiceCalendar } from './service-calendar.js';
import { ensureLoanForeignKeys } from './loan-foreign-keys.js';

dotenv.config();

const connection = await mysql.createConnection({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'sipinjam',
});

async function hasColumn(table, column) {
  const [rows] = await connection.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column],
  );
  return rows.length > 0;
}

async function addColumn(table, column, definition) {
  if (!await hasColumn(table, column)) await connection.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

try {
  await ensureIdentity(connection);
  await ensureOrganisasi(connection);
  await ensurePenanggungJawab(connection);
  await addColumn('peminjaman', 'penanggung_jawab_id', 'VARCHAR(50)');
  await addColumn('organisasi_peminjam', 'pj_nama', 'VARCHAR(100)');
  await addColumn('organisasi_peminjam', 'pj_identitas', 'VARCHAR(50)');
  await addColumn('organisasi_peminjam', 'pj_jenis', "VARCHAR(10) NOT NULL DEFAULT 'nis'");
  await connection.query('CREATE TABLE IF NOT EXISTS migrasi_data (kode VARCHAR(100) PRIMARY KEY)');
  const [[peopleMigrated]] = await connection.query("SELECT kode FROM migrasi_data WHERE kode = 'penanggung_jawab_mandiri_v1'");
  if (!peopleMigrated) {
  await connection.beginTransaction();
  try {
  await connection.query(`INSERT IGNORE INTO penanggung_jawab (id,jenis,nama,nip)
    SELECT UUID(),'guru',TRIM(pj_nama),TRIM(pj_identitas) FROM organisasi_peminjam
    WHERE jenis = 'kelas' AND TRIM(COALESCE(pj_nama,'')) <> '' AND TRIM(pj_identitas) REGEXP '^[0-9]{18}$'`);
  await connection.query(`INSERT INTO penanggung_jawab (id,jenis,nama,nip)
    SELECT UUID(),'pelatih',s.nama,NULL FROM
    (SELECT DISTINCT TRIM(pj_nama) AS nama FROM organisasi_peminjam WHERE jenis = 'ekskul' AND TRIM(COALESCE(pj_nama,'')) <> '') s
    WHERE NOT EXISTS (SELECT 1 FROM penanggung_jawab p WHERE p.jenis = 'pelatih' AND p.nama = s.nama)`);
  await connection.query("INSERT INTO migrasi_data (kode) VALUES ('penanggung_jawab_mandiri_v1')");
  await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  }
  await addColumn('peminjaman', 'surat_identitas_jenis', 'VARCHAR(10)');
  await addColumn('peminjaman', 'organisasi_id', 'VARCHAR(50)');
  await addColumn('peminjaman', 'organisasi_kode', 'VARCHAR(30)');
  await addColumn('peminjaman', 'organisasi_nama', 'VARCHAR(100)');
  if (await hasColumn('peminjaman', 'user_id') && !await hasColumn('peminjaman', 'peminjam_id')) {
    await connection.query('ALTER TABLE peminjaman CHANGE user_id peminjam_id VARCHAR(50) NOT NULL');
  }
  await addColumn('peminjaman', 'peminjam_nama', "VARCHAR(100) NOT NULL DEFAULT ''");
  await addColumn('peminjaman', 'peminjam_role', "ENUM('admin', 'guru', 'siswa') NOT NULL DEFAULT 'siswa'");
  await addColumn('peminjaman', 'peminjam_kelas', 'VARCHAR(100)');
  await addColumn('peminjaman', 'approver_id', 'VARCHAR(50)');
  await addColumn('peminjaman', 'surat_nama_kegiatan', 'VARCHAR(200)');
  await addColumn('peminjaman', 'ekstra_nama', 'VARCHAR(100)');
  await addColumn('peminjaman', 'kelas_nama', 'VARCHAR(100)');
  await addColumn('peminjaman', 'tgl_ambil_aktual', 'VARCHAR(50)');
  await addColumn('peminjaman', 'koreksi_pengambilan', 'LONGTEXT');
  await addColumn('peminjaman', 'alur_harian', 'JSON');
  await addColumn('peminjaman', 'jam_ambil', 'CHAR(5)');
  await addColumn('peminjaman', 'jam_kembali', 'CHAR(5)');
  await addColumn('peminjaman', 'surat_hari', 'VARCHAR(30)');
  await addColumn('peminjaman', 'surat_tanggal_kegiatan', 'VARCHAR(50)');
  await addColumn('peminjaman', 'surat_waktu_mulai', 'VARCHAR(20)');
  await addColumn('peminjaman', 'surat_waktu_selesai', 'VARCHAR(20)');
  await addColumn('peminjaman', 'surat_tempat', 'VARCHAR(200)');
  await addColumn('peminjaman', 'surat_ketua_panitia', 'VARCHAR(100)');
  await addColumn('peminjaman', 'surat_nis_ketua', 'VARCHAR(50)');
  await addColumn('peminjaman', 'surat_nomor', 'VARCHAR(100)');
  await addColumn('peminjaman', 'surat_snapshot', 'JSON');
  await connection.query('ALTER TABLE users MODIFY password VARCHAR(255)');
  await connection.query("ALTER TABLE peminjaman MODIFY status ENUM('menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui', 'dipinjam', 'selesai', 'terlambat', 'ditolak', 'dibatalkan', 'tidak_diambil') DEFAULT 'menunggu_surat'");
  await addColumn('peminjaman_items', 'kondisi_kembali', "ENUM('baik', 'rusak_ringan', 'rusak_berat', 'hilang')");
  await addColumn('peminjaman_items', 'jumlah_kondisi_kembali', 'JSON');
  await addColumn('peminjaman_items', 'catatan_kondisi', 'TEXT');
  await addColumn('peminjaman_items', 'barang_nama', 'VARCHAR(150)');
  await addColumn('peminjaman_items', 'barang_kode', 'VARCHAR(50)');
  for (const table of ['barang', 'peminjaman', 'pengaturan_surat']) {
    await addColumn(table, 'version', 'INT NOT NULL DEFAULT 1');
  }
  await connection.query(`UPDATE peminjaman_items i JOIN barang b ON b.id = i.barang_id
    SET i.barang_nama = COALESCE(i.barang_nama, b.nama), i.barang_kode = COALESCE(i.barang_kode, b.kode)
    WHERE i.barang_nama IS NULL OR i.barang_kode IS NULL`);
  await connection.query(`CREATE TABLE IF NOT EXISTS permintaan_reset_password (
    id INT PRIMARY KEY AUTO_INCREMENT,
    nis_nip VARCHAR(50) NOT NULL,
    dibuat_pada DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status ENUM('baru', 'diproses', 'selesai') NOT NULL DEFAULT 'baru'
  )`);
  await ensureLoanExtras(connection);
  await ensureServiceCalendar(connection);
  await ensureLoanForeignKeys(connection);
  console.log('Migrasi skema SIPINJAM selesai.');
} finally {
  await connection.end();
}
