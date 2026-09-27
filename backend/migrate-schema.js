import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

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
  if (await hasColumn('peminjaman', 'user_id') && !await hasColumn('peminjaman', 'peminjam_id')) {
    await connection.query('ALTER TABLE peminjaman CHANGE user_id peminjam_id VARCHAR(50) NOT NULL');
  }
  await addColumn('peminjaman', 'peminjam_nama', "VARCHAR(100) NOT NULL DEFAULT ''");
  await addColumn('peminjaman', 'peminjam_role', "ENUM('admin', 'guru', 'siswa') NOT NULL DEFAULT 'siswa'");
  await addColumn('peminjaman', 'peminjam_kelas', 'VARCHAR(100)');
  await addColumn('peminjaman', 'approver_id', 'VARCHAR(50)');
  await addColumn('peminjaman', 'surat_nama_kegiatan', 'VARCHAR(200)');
  await addColumn('peminjaman', 'surat_hari', 'VARCHAR(30)');
  await addColumn('peminjaman', 'surat_tanggal_kegiatan', 'VARCHAR(50)');
  await addColumn('peminjaman', 'surat_waktu_mulai', 'VARCHAR(20)');
  await addColumn('peminjaman', 'surat_waktu_selesai', 'VARCHAR(20)');
  await addColumn('peminjaman', 'surat_tempat', 'VARCHAR(200)');
  await addColumn('peminjaman', 'surat_ketua_panitia', 'VARCHAR(100)');
  await addColumn('peminjaman', 'surat_nis_ketua', 'VARCHAR(50)');
  await addColumn('peminjaman', 'surat_nomor', 'VARCHAR(100)');
  await connection.query('ALTER TABLE users MODIFY password VARCHAR(255)');
  await connection.query("ALTER TABLE peminjaman MODIFY status ENUM('menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui', 'dipinjam', 'selesai', 'terlambat', 'ditolak', 'dibatalkan') DEFAULT 'menunggu_surat'");
  await addColumn('peminjaman_items', 'kondisi_kembali', "ENUM('baik', 'rusak_ringan', 'rusak_berat', 'hilang')");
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
  console.log('Migrasi skema SIPINJAM selesai.');
} finally {
  await connection.end();
}
