/** Keep a stable asset code for every unit of a SKU. Retired codes are never issued again. */
export async function syncInventoryUnits(db, barang) {
  const [[{ total }]] = await db.query('SELECT COUNT(*) AS total FROM barang_unit WHERE barang_id = ? AND aktif = 1', [barang.id]);
  let delta = barang.stok_total - Number(total);
  if (delta < 0) {
    await db.query('UPDATE barang_unit SET aktif = 0 WHERE barang_id = ? AND aktif = 1 ORDER BY id DESC LIMIT ?', [barang.id, -delta]);
    return;
  }
  // A renamed SKU keeps its existing unit codes and uses its new prefix for added units.
  while (delta > 0) {
    const count = Math.min(delta, 500);
    await db.query('INSERT INTO barang_unit (barang_id, prefix) VALUES ?', [
      Array.from({ length: count }, () => [barang.id, barang.kode]),
    ]);
    delta -= count;
  }
}

export async function ensureLoanExtras(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS barang_unit (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    barang_id VARCHAR(50) NOT NULL,
    prefix VARCHAR(60) NOT NULL,
    aktif TINYINT(1) NOT NULL DEFAULT 1,
    INDEX (barang_id, aktif),
    FOREIGN KEY (barang_id) REFERENCES barang(id) ON DELETE CASCADE
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS surat_bukti_pengambilan (
    peminjaman_id VARCHAR(50) PRIMARY KEY,
    jenis VARCHAR(24) NOT NULL,
    isi MEDIUMBLOB NOT NULL,
    verifikasi JSON,
    FOREIGN KEY (peminjaman_id) REFERENCES peminjaman(id) ON DELETE CASCADE
  )`);
  const [[lock]] = await db.query("SELECT GET_LOCK(CONCAT(DATABASE(), ':sipinjam-write'), 10) AS acquired");
  if (Number(lock.acquired) !== 1) throw new Error('Inventaris sedang diproses. Jalankan migrasi kembali.');
  try {
    const [proofColumns] = await db.query("SHOW COLUMNS FROM surat_bukti_pengambilan LIKE 'verifikasi'");
    if (!proofColumns.length) await db.query('ALTER TABLE surat_bukti_pengambilan ADD COLUMN verifikasi JSON');
    await db.beginTransaction();
    const [barang] = await db.query('SELECT id, kode, stok_total FROM barang ORDER BY kode, id');
    for (const item of barang) await syncInventoryUnits(db, item);
    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    await db.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(), ':sipinjam-write'))");
  }
}

export async function inventoryUnitCodes(db, id) {
  const [units] = await db.query('SELECT id, prefix FROM barang_unit WHERE barang_id = ? AND aktif = 1 ORDER BY id', [id]);
  return units.map(unit => `${unit.prefix}-${String(unit.id).padStart(5, '0')}`);
}

