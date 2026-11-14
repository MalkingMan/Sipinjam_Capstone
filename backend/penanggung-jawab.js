export async function ensurePenanggungJawab(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS penanggung_jawab (
    id VARCHAR(50) PRIMARY KEY,
    jenis ENUM('guru','pelatih') NOT NULL,
    nama VARCHAR(100) NOT NULL,
    nip VARCHAR(18) NULL UNIQUE,
    aktif TINYINT NOT NULL DEFAULT 1,
    version INT NOT NULL DEFAULT 1
  )`);
}
