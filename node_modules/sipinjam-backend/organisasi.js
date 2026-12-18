export async function ensureOrganisasi(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS organisasi_peminjam (
    id VARCHAR(50) PRIMARY KEY, kode VARCHAR(30) NOT NULL UNIQUE, nama VARCHAR(100) NOT NULL,
    jenis ENUM('osis','ekskul','kelas') NOT NULL, induk_id VARCHAR(50) NULL,
    aktif TINYINT NOT NULL DEFAULT 1, version INT NOT NULL DEFAULT 1,
    pj_nama VARCHAR(100), pj_identitas VARCHAR(50), pj_jenis VARCHAR(10) NOT NULL DEFAULT 'nis',
    FOREIGN KEY (induk_id) REFERENCES organisasi_peminjam(id)
  )`);
  const roots = [['osis','OSIS','OSIS (Siswa)','osis'], ['ekskul','EKSKUL','Ekstrakurikuler','ekskul'], ['kelas','KELAS','Kebutuhan Kelas','kelas']];
  for (const [id, kode, nama, jenis] of roots) await db.query('INSERT IGNORE INTO organisasi_peminjam (id,kode,nama,jenis) VALUES (?,?,?,?)', [id,kode,nama,jenis]);
  const extras = ['Pramuka','Bola Basket','Bola Voli','Tata Boga','Seni Tari','Karate','Pecinta Alam','PMR','Paduan Suara','Futsal','English Conversation'];
  for (const [index, nama] of extras.entries()) await db.query('INSERT IGNORE INTO organisasi_peminjam (id,kode,nama,jenis,induk_id) VALUES (?,?,?,?,?)', [`ekstra_${index+1}`, `EKS${String(index+1).padStart(2,'0')}`, nama, 'ekskul', 'ekskul']);
}
