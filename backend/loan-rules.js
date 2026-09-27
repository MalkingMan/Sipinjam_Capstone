export const reserving = ['menunggu_surat', 'menunggu_verifikasi', 'menunggu', 'disetujui', 'dipinjam', 'terlambat'];
export const pending = ['menunggu_surat', 'menunggu_verifikasi', 'menunggu'];
export function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
export function validDate(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
}
export function peakReserved(id, start, end, loans, ignoreId, currentDate = today()) {
  const events = new Map();
  for (const loan of loans) {
    if (loan.id === ignoreId || !reserving.includes(loan.status)) continue;
    const overdue = ['dipinjam', 'terlambat'].includes(loan.status) && loan.tgl_kembali_rencana < currentDate;
    const a = loan.tgl_mulai > start ? loan.tgl_mulai : start;
    const b = overdue || loan.tgl_kembali_rencana > end ? end : loan.tgl_kembali_rencana;
    if (a > b) continue;
    const qty = loan.items.filter(i => i.barang_id === id).reduce((sum, i) => sum + Number(i.jumlah), 0);
    events.set(a, (events.get(a) || 0) + qty);
    const next = new Date(b + 'T12:00:00Z'); next.setUTCDate(next.getUTCDate() + 1);
    const after = next.toISOString().slice(0, 10);
    events.set(after, (events.get(after) || 0) - qty);
  }
  let running = 0, peak = 0;
  for (const date of [...events.keys()].sort()) { running += events.get(date); peak = Math.max(peak, running); }
  return peak;
}
export function validateRequest(b, user) {
  if (!validDate(b.tgl_mulai) || !validDate(b.tgl_kembali_rencana) || b.tgl_mulai < today() || b.tgl_kembali_rencana < b.tgl_mulai) fail('Periode peminjaman tidak valid.');
  if (!['osis', 'ekskul', 'kelas', 'pribadi'].includes(b.kategori_kegiatan)) fail('Kategori kegiatan tidak valid.');
  if (typeof b.keperluan !== 'string' || !b.keperluan.trim() || b.keperluan.length > 200) fail('Keperluan wajib diisi, maksimal 200 karakter.');
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100) fail('Pilih barang yang akan dipinjam.');
  const ids = new Set();
  for (const i of b.items) {
    if (typeof i.barang_id !== 'string' || !Number.isSafeInteger(i.jumlah) || i.jumlah < 1 || ids.has(i.barang_id)) fail('Jumlah atau daftar barang tidak valid.');
    ids.add(i.barang_id);
  }
  if ((Date.parse(b.tgl_kembali_rencana) - Date.parse(b.tgl_mulai)) / 86400000 + 1 > 7 && b.persetujuan_pembina !== true) fail('Konfirmasi persetujuan pembina untuk peminjaman lebih dari tujuh hari.');
  if (['osis', 'ekskul'].includes(b.kategori_kegiatan)) {
    for (const f of ['surat_nama_kegiatan', 'surat_tempat', 'surat_ketua_panitia', 'surat_nis_ketua']) {
      if (typeof b[f] !== 'string' || !b[f].trim() || b[f].length > (f === 'surat_nis_ketua' ? 50 : f === 'surat_ketua_panitia' ? 100 : 200)) fail('Data surat belum lengkap atau terlalu panjang.');
    }
    if (!validDate(b.surat_tanggal_kegiatan) || b.surat_tanggal_kegiatan < b.tgl_mulai || b.surat_tanggal_kegiatan > b.tgl_kembali_rencana) fail('Tanggal kegiatan harus berada dalam periode peminjaman.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.surat_waktu_mulai) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.surat_waktu_selesai) || b.surat_waktu_mulai >= b.surat_waktu_selesai) fail('Waktu kegiatan tidak valid.');
    if (!/^\d+$/.test(b.surat_nis_ketua) || (user.role === 'guru' && b.surat_nis_ketua.length !== 18)) fail('NIS/NIP pada surat tidak valid.');
  }
}
