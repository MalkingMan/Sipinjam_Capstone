import { mountIdentity } from './identity.js';
import { affectedServiceLoans, plannedPickupTime, plannedReturnTime, readServiceCalendar, saveServiceCalendar } from './service-calendar.js';
import express from 'express';
import cors from 'cors';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fail, pending, reserving, today, peakReserved, validateRequest, physicalAvailable, validDate } from './loan-rules.js';
import { canUploadPickupProof, hasVerifiedPickupProof, loanDays, loanDeadlines, reservationPeak, schoolClock, serviceIssue } from '../shared/loan-time.js';
import { inventoryUnitCodes, syncInventoryUnits } from './loan-extras.js';
import { pickupProofSignature, pickupProofType } from './pickup-proof.js';

const parseJson = v => typeof v === 'string' ? JSON.parse(v) : v;
const proofReview = value => parseJson(value) || { status: 'menunggu_verifikasi', versi: 0, riwayat: [] };
const cookieName = 'sipinjam_session';
const cookieToken = req => (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
const text = (v, max, required = false) => {
  if (v === undefined || v === null) { if (required) fail('Field wajib belum diisi.'); return null; }
  if (typeof v !== 'string' || v.length > max || (required && !v.trim())) fail('Isi field tidak valid atau terlalu panjang.');
  return v.trim() || null;
};
const isAdmin = req => { if (req.user.role !== 'admin') fail('Akses khusus Tata Usaha.', 403); };
const owns = (req, loan) => { if (req.user.role !== 'admin' && loan.peminjam_id !== req.user.id) fail('Pengajuan ini bukan milik Anda.', 403); };
const returnConditions = ['baik', 'rusak_ringan', 'rusak_berat', 'hilang'];
const letterFields = [
  'organisasi_nama', 'kategori_kegiatan', 'ekstra_nama', 'peminjam_role', 'peminjam_kelas',
  'peminjam_nama', 'tgl_mulai', 'tgl_kembali_rencana', 'jam_ambil', 'jam_kembali', 'keperluan',
  'surat_nama_kegiatan', 'surat_tanggal_kegiatan', 'surat_waktu_mulai', 'surat_waktu_selesai',
  'surat_tempat', 'surat_ketua_panitia', 'surat_identitas_jenis', 'surat_nis_ketua',
];
const letterSignatoryFields = ['waka_kesiswaan_nama', 'waka_kesiswaan_nip', 'waka_sarpras_nama', 'waka_sarpras_nip'];

export function createApp(pool, { now = () => new Date() } = {}) {
  const app = express();

  const originValues = [
    ...(process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000').split(','),
    process.env.APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
    process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null,
  ].filter(Boolean);
  const origins = new Set(originValues.map(value => {
    try { return new URL(value.trim()).origin; } catch { return null; }
  }).filter(Boolean));
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true' || process.env.VERCEL === '1', path: '/api', maxAge: 8 * 60 * 60 * 1000 };
  app.disable('x-powered-by');
  app.use(cors({ credentials: true, origin(origin, cb) { cb(null, !origin || origins.has(origin)); } }));
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && (req.get('X-Sipinjam-Request') !== '1' || (req.get('Origin') && !origins.has(req.get('Origin'))))) return res.status(403).json({ error: 'Asal permintaan tidak diizinkan.' });
    next();
  });
  const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  async function transaction(fn) {
    const conn = await pool.getConnection();
    let locked = false;
    try {
      // Serialize writers across connections/processes, then read current stock in this transaction.
      const [[row]] = await conn.query("SELECT GET_LOCK(CONCAT(DATABASE(), ':sipinjam-write'), 10) AS acquired");
      if (Number(row.acquired) !== 1) fail('Server sedang memproses transaksi lain. Coba lagi.', 503);
      locked = true;
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (e) { await conn.rollback(); throw e; }
    finally { try { if (locked) await conn.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(), ':sipinjam-write'))"); } finally { conn.release(); } }
  }
  async function loans(db) {
    const [rows] = await db.query(`SELECT p.*, s.jenis AS bukti_pengambilan, s.verifikasi AS verifikasi_bukti
      FROM peminjaman p LEFT JOIN surat_bukti_pengambilan s ON s.peminjaman_id = p.id
      ORDER BY p.tgl_pengajuan DESC`);
    const [items] = await db.query('SELECT * FROM peminjaman_items');
    const clock = schoolClock(now());
    return rows.map(({ surat_html, ...l }) => {
      const deadlines = loanDeadlines(l, clock);
      const workflow = parseJson(l.alur_harian) || {};
      const expiry = l.status === 'menunggu_surat' && deadlines.letterClosed ? 'surat'
        : ['menunggu_verifikasi', 'menunggu'].includes(l.status) && deadlines.pickupClosed ? 'verifikasi' : null;
      const pickupUnconfirmed = l.status === 'disetujui' && deadlines.pickupClosed;
      const overdue = l.status === 'dipinjam' && deadlines.pickupClosed;
      return {
        ...l, alur_harian: workflow, jam_ambil_aktual: workflow.jam_ambil_aktual || null,
        verifikasi_bukti: l.bukti_pengambilan ? proofReview(l.verifikasi_bukti) : null,
        surat_snapshot: parseJson(l.surat_snapshot) || null,
        koreksi_pengambilan: parseJson(l.koreksi_pengambilan) || null,
        status: expiry ? 'kedaluwarsa' : overdue ? 'terlambat' : l.status,
        alasan_kedaluwarsa: expiry,
        pengambilan_perlu_diperiksa: pickupUnconfirmed,
        tahan_stok: pickupUnconfirmed || overdue || l.status === 'terlambat',
        items: items.filter(i => i.peminjaman_id === l.id).map(i => ({
          ...i, jumlah_kondisi_kembali: parseJson(i.jumlah_kondisi_kembali) || null,
        })),
      };
    });
  }
  async function findLoan(db, id) {
    const loan = (await loans(db)).find(l => l.id === id);
    if (!loan) fail('Pengajuan tidak ditemukan.', 404);
    return loan;
  }
  function stockShortages(goods, period, all, clock, physical = false) {
    return period.items.flatMap(item => {
      const b = goods.find(b => b.id === item.barang_id);
      const active = b?.status === 'aktif';
      const scheduled = active ? Math.max(0, b.stok_total - reservationPeak(b.id, period, all, period.id, clock.date)) : 0;
      const inHand = physical && active ? physicalAvailable(b, all) : scheduled;
      const tersedia = Math.min(scheduled, inHand);
      return tersedia < item.jumlah ? [{
        barang_id: item.barang_id, barang_nama: b?.nama || item.barang_nama || item.barang_id,
        jumlah: item.jumlah, tersedia, alasan: !active ? 'nonaktif' : inHand < scheduled ? 'fisik' : 'jadwal',
      }] : [];
    });
  }
  function assessStockAlternative(loan, proposal, goods, all, clock, calendar) {
    const { tgl_mulai, tgl_kembali_rencana, jam_ambil, jam_kembali } = proposal;
    if (!validDate(tgl_mulai) || !validDate(tgl_kembali_rencana)) return { issue: 'Pilih tanggal pengambilan dan pengembalian yang valid.' };
    const issue = serviceIssue(calendar, tgl_mulai, jam_ambil, 'pickup') || serviceIssue(calendar, tgl_kembali_rencana, jam_kembali, 'return');
    if (issue) return { issue };
    const start = `${tgl_mulai}T${jam_ambil}`, end = `${tgl_kembali_rencana}T${jam_kembali}`;
    if (start <= `${clock.date}T${clock.time}` || end <= start) return { issue: 'Pilih jadwal pengambilan yang masih akan datang dan pengembalian setelahnya.' };
    if (start === `${loan.tgl_mulai}T${plannedPickupTime(loan)}` && end === `${loan.tgl_kembali_rencana}T${plannedReturnTime(loan)}`) return { issue: 'Pilih jadwal yang berbeda dari jadwal yang disetujui.' };
    const period = { ...loan, tgl_mulai, tgl_kembali_rencana, jam_ambil, jam_kembali };
    if (!stockShortages(goods, period, all, clock).length) return { bersyarat_stok: false };
    // A future slot may fit once overdue units and past unconfirmed pickups are resolved.
    if (!stockShortages(goods, period, all.filter(l => !l.tahan_stok), clock).length) return { bersyarat_stok: true };
    return { issue: 'Stok tidak mencukupi pada jadwal alternatif ini, meski stok tertahan sudah dilepas.' };
  }
  function withStockAdjustment(loan, goods, all, clock, calendar) {
    if (loan.status !== 'disetujui' || loan.pengambilan_perlu_diperiksa) return loan;
    const { pickupStarted } = loanDeadlines(loan, clock);
    const items = stockShortages(goods, loan, all, clock, pickupStarted);
    const saved = loan.alur_harian.penyesuaian_stok;
    let usulan = null;
    if (items.length && saved?.jenis === 'jadwal_alternatif') {
      const condition = assessStockAlternative(loan, saved, goods, all, clock, calendar);
      if (!condition.issue) usulan = { ...saved, ...condition };
    }
    const affected = items.find(item => item.barang_id === saved?.barang_id);
    if (affected && saved.jenis === 'kurangi_jumlah' && saved.jumlah <= affected.tersedia) usulan = saved;
    if (affected && saved.jenis === 'barang_pengganti') {
      const replacement = { ...loan, items: [{ barang_id: saved.barang_pengganti_id, jumlah: affected.jumlah }] };
      if (!stockShortages(goods, replacement, all, clock, pickupStarted).length) usulan = saved;
    }
    const penyesuaian_stok = items.length
      ? { status: 'perlu_penyesuaian', items, usulan }
      : saved ? { status: 'stok_kembali', items: [], usulan: null } : null;
    return { ...loan, penyesuaian_stok };
  }
  async function checkAvailability(db, loan, ignoreId) {
    const [goods] = await db.query('SELECT * FROM barang');
    const all = await loans(db);
    const [shortage] = stockShortages(goods, { ...loan, id: ignoreId }, all, schoolClock(now()));
    if (shortage?.alasan === 'nonaktif') fail('Barang sudah tidak tersedia.', 409);
    if (shortage) fail(`Stok ${shortage.barang_nama} tidak mencukupi. Tersedia ${shortage.tersedia} unit.`, 409);
    return goods;
  }
  async function recordReturn(conn, loan, items, physicalStock) {
    if (!Array.isArray(items) || items.length !== loan.items.length) fail('Isi kondisi semua barang.');
    const submitted = new Map(items.map(item => [item?.barang_id, item]));
    if (submitted.size !== loan.items.length) fail('Isi kondisi semua barang.');
    const entries = loan.items.map(item => {
      const state = submitted.get(item.barang_id);
      if (!state) fail('Isi kondisi semua barang.');
      const amounts = state.jumlah_kondisi_kembali;
      let breakdown;
      if (amounts === undefined) {
        if (!returnConditions.includes(state.kondisi_kembali)) fail('Kondisi barang tidak valid.');
        if (item.jumlah > 1 && ['rusak_berat', 'hilang'].includes(state.kondisi_kembali)) {
          fail('Masukkan jumlah per kondisi sebelum mencatat barang rusak berat atau hilang.');
        }
        breakdown = Object.fromEntries(returnConditions.map(key => [key, key === state.kondisi_kembali ? item.jumlah : 0]));
      } else {
        if (!amounts || typeof amounts !== 'object' || Array.isArray(amounts) ||
            Object.entries(amounts).some(([key, value]) => !returnConditions.includes(key) || !Number.isSafeInteger(value) || value < 0 || value > item.jumlah)) {
          fail('Jumlah per kondisi barang harus berupa bilangan bulat yang valid.');
        }
        breakdown = Object.fromEntries(returnConditions.map(key => [key, amounts[key] ?? 0]));
        if (Object.values(breakdown).reduce((sum, count) => sum + count, 0) !== item.jumlah) {
          fail(`Jumlah kondisi ${item.barang_nama || item.barang_id} harus sama dengan ${item.jumlah} unit yang dipinjam.`);
        }
      }
      const note = text(state.catatan_kondisi, 1000);
      const removed = breakdown.rusak_berat + breakdown.hilang;
      if (removed && physicalStock && removed > physicalStock(item.barang_id)) {
        fail('Stok tidak cukup untuk mencatat kerusakan atau kehilangan. Periksa inventaris.', 409);
      }
      return { item, breakdown, note, removed };
    });

    for (const { item, breakdown, note, removed } of entries) {
      const singleCondition = returnConditions.find(key => breakdown[key] === item.jumlah);
      await conn.query(
        'UPDATE peminjaman_items SET kondisi_kembali = ?, jumlah_kondisi_kembali = ?, catatan_kondisi = ? WHERE peminjaman_id = ? AND barang_id = ?',
        [singleCondition || null, JSON.stringify(breakdown), note, loan.id, item.barang_id],
      );
      if (removed) {
        const [changed] = await conn.query(`UPDATE barang SET stok_tersedia = LEAST(stok_tersedia, stok_total - ?),
          stok_total = stok_total - ?, version = version + 1 WHERE id = ? AND stok_total >= ?`,
          [removed, removed, item.barang_id, removed]);
        if (!changed.affectedRows) fail('Stok tidak cukup untuk mencatat kerusakan atau kehilangan. Periksa inventaris.', 409);
        const [[barang]] = await conn.query('SELECT id, kode, stok_total FROM barang WHERE id = ?', [item.barang_id]);
        await syncInventoryUnits(conn, barang);
      }
    }
    return entries.map(({ item, breakdown, note }) => {
      const conditions = returnConditions.filter(key => breakdown[key]).map(key => `${breakdown[key]} ${key.replace('_', ' ')}`);
      return `${item.barang_nama || item.barang_id}: ${conditions.join(', ')}${note ? ` (${note})` : ''}`;
    }).join('; ');
  }
  mountIdentity(app, pool, { transaction, route, text, isAdmin, cookieOptions, cookieName, cookieToken });
  app.put('/api/kalender-layanan', route(async (req, res) => {
    isAdmin(req);
    const result = await transaction(async conn => {
      const calendar = await saveServiceCalendar(conn, req.body);
      const affected = affectedServiceLoans(await loans(conn), calendar, schoolClock(now()));
      return { calendar, affected };
    });
    res.json(result);
  }));
  app.get('/api/bootstrap', route(async (req, res) => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const all = await loans(conn);
      const [barang] = await conn.query('SELECT * FROM barang');
      const [kategori] = await conn.query('SELECT * FROM kategori');
      const [organisasi] = await conn.query('SELECT * FROM organisasi_peminjam ORDER BY induk_id, nama');
      const [people] = await conn.query('SELECT * FROM penanggung_jawab ORDER BY jenis,nama');
      const [[pengaturan]] = await conn.query('SELECT * FROM pengaturan_surat WHERE id = 1');
      const kalender_layanan = await readServiceCalendar(conn);
      await conn.commit();
      const clock = schoolClock(now());
      const visible = all.map(l => req.user.role === 'admin' || l.peminjam_id === req.user.id ? withStockAdjustment(l, barang, all, clock, kalender_layanan) : {
        id: l.id, kode: '', peminjam_id: '', peminjam_nama: '', peminjam_role: '', peminjam_kelas: '', keperluan: '',
        status: l.status, tgl_mulai: l.tgl_mulai, tgl_kembali_rencana: l.tgl_kembali_rencana, tahan_stok: l.tahan_stok, jam_ambil: l.jam_ambil, jam_kembali: l.jam_kembali,
        ...(l.tgl_ambil_aktual === l.tgl_mulai && l.jam_ambil_aktual && l.jam_ambil && l.jam_ambil_aktual < l.jam_ambil
          ? { tgl_ambil_aktual: l.tgl_ambil_aktual, jam_ambil_aktual: l.jam_ambil_aktual } : {}),
        items: l.items.map(i => ({ barang_id: i.barang_id, jumlah: i.jumlah })),
      }).filter(l => req.user.role === 'admin' || l.peminjam_id === req.user.id || reserving.includes(l.status));
      const jadwal_layanan_terdampak = req.user.role === 'admin' ? affectedServiceLoans(all, kalender_layanan, schoolClock(now())) : undefined;
      res.json({ users: [req.user], barang: barang.map(b => ({ ...b, stok_tersedia: physicalAvailable(b, all), spesifikasi: parseJson(b.spesifikasi) })), kategori, penanggung_jawab: req.user.role === 'admin' ? people : people.filter(p => p.aktif), organisasi: req.user.role === 'admin' ? organisasi : organisasi.filter(o => o.aktif), peminjaman: visible, pengaturan: pengaturan || null, kalender_layanan, jadwal_layanan_terdampak });
    } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
  }));
  app.post('/api/peminjaman', route(async (req, res) => {
    let b = req.body;
    if (typeof b.id !== 'string' || !/^[\w-]{16,50}$/.test(b.id)) fail('ID permintaan tidak valid.');
    const loan = await transaction(async conn => {
      const [[borrower]] = await conn.query("SELECT id FROM users WHERE id = ? AND account_status = 'active'", [req.user.id]);
      if (!borrower) fail('Akun tidak aktif. Silakan masuk kembali.', 401);
      const existing = (await loans(conn)).find(l => l.id === b.id);
      if (existing) { owns(req, existing); return existing; }
      const [[org]] = await conn.query('SELECT * FROM organisasi_peminjam WHERE id = ? AND induk_id IS NULL AND aktif = 1', [b.organisasi_id || b.kategori_kegiatan]);
      if (!org) fail('Organisasi tidak tersedia. Pilih ulang organisasi pada formulir.');
      let extra;
      let selectedClass;
      if (org.jenis === 'kelas') {
        const [[choice]] = await conn.query('SELECT * FROM organisasi_peminjam WHERE id = ? AND induk_id = ? AND aktif = 1', [b.kelas_id || '', org.id]);
        if (!choice) fail('Pilih kelas aktif yang tersedia.');
        selectedClass = choice;
      }
      if (org.jenis === 'ekskul') {
        const [choices] = await conn.query('SELECT * FROM organisasi_peminjam WHERE induk_id = ? AND aktif = 1', [org.id]);
        extra = choices.find(o => b.ekstra_id ? o.id === b.ekstra_id : o.nama === b.ekstra_nama);
        if (!extra) fail('Pilih ekstrakurikuler aktif sesuai organisasi.');
      }
      b = { ...b, kategori_kegiatan: org.jenis, ekstra_nama: extra?.nama, surat_tanggal_kegiatan: b.jam_ambil != null || b.jam_kembali != null ? b.surat_tanggal_kegiatan : b.tgl_mulai };
      let person;
      if (org.jenis === 'osis') {
        b = { ...b, surat_nis_ketua: '', surat_identitas_jenis: 'nis' };
      }
      if (['kelas','ekskul'].includes(org.jenis)) {
        const [[choice]] = await conn.query('SELECT * FROM penanggung_jawab WHERE id = ? AND jenis = ? AND aktif = 1', [b.penanggung_jawab_id || '', org.jenis === 'kelas' ? 'guru' : 'pelatih']);
        if (!choice) fail(org.jenis === 'kelas' ? 'Pilih guru penanggung jawab aktif.' : 'Pilih pelatih ekstrakurikuler aktif.');
        person = choice;
        b = { ...b, surat_ketua_panitia: person.nama, surat_nis_ketua: person.nip || '', surat_identitas_jenis: person.jenis === 'guru' && person.nip ? 'nip' : 'lainnya' };
      }
      validateRequest(b, req.user, now(), extra ? [extra.nama] : [], await readServiceCalendar(conn));
      const goods = await checkAvailability(conn, b);
      let code;
      do {
        code = `PJM-${today().slice(0, 4)}-${randomBytes(6).toString('hex').toUpperCase()}`;
        const [[existingCode]] = await conn.query('SELECT id FROM peminjaman WHERE kode = ? LIMIT 1', [code]);
        if (!existingCode) break;
      } while (true);
      const row = {
        id: b.id, kode: code, organisasi_id: selectedClass?.id || extra?.id || org.id, organisasi_kode: selectedClass?.kode || extra?.kode || org.kode, organisasi_nama: selectedClass?.nama || extra?.nama || org.nama, kelas_nama: selectedClass?.nama || null,
        peminjam_id: req.user.id, peminjam_nama: req.user.nama, peminjam_role: req.user.role, peminjam_kelas: req.user.kelas_jabatan,
        status: 'menunggu_surat', penanggung_jawab_id: person?.id || null, surat_identitas_jenis: b.surat_identitas_jenis || (req.user.role === 'guru' ? 'nip' : 'nis'),
        tgl_pengajuan: today(), tgl_mulai: b.tgl_mulai, tgl_kembali_rencana: b.tgl_kembali_rencana,
        jam_ambil: b.jam_ambil ?? null, jam_kembali: b.jam_kembali ?? null,
        keperluan: b.keperluan.trim(), kategori_kegiatan: b.kategori_kegiatan, ekstra_nama: b.kategori_kegiatan === 'ekskul' ? b.ekstra_nama : null, catatan_peminjam: text(b.catatan_peminjam, 2000), surat_waktu_mulai: b.surat_waktu_mulai, surat_waktu_selesai: b.surat_waktu_selesai,
        alur_harian: JSON.stringify({ klaim_pembina: b.persetujuan_pembina === true }),
      };
      if (row.status === 'menunggu_surat') {
        for (const f of ['surat_nama_kegiatan', 'surat_tanggal_kegiatan', 'surat_waktu_mulai', 'surat_waktu_selesai', 'surat_tempat', 'surat_ketua_panitia', 'surat_nis_ketua']) row[f] = b[f].trim();
        row.surat_hari = new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' }).format(new Date(b.surat_tanggal_kegiatan + 'T12:00:00Z'));
      }
      await conn.query('INSERT INTO peminjaman SET ?', row);
      for (const i of b.items) {
        const item = goods.find(g => g.id === i.barang_id);
        await conn.query('INSERT INTO peminjaman_items SET ?', { peminjaman_id: row.id, barang_id: i.barang_id, jumlah: i.jumlah, barang_nama: item.nama, barang_kode: item.kode });
      }
      return findLoan(conn, row.id);
    });
    res.status(201).json({ loan });
  }));
  const pickupProofPath = '/api/peminjaman/:id/bukti-pengambilan';
  const invalidProofMessage = 'Lampiran harus berupa PDF yang dapat dibuka (maksimal 20 halaman), atau JPG/PNG yang dapat dibaca (maksimal 36 megapiksel).';
  const proofLoanFields = 'p.status, p.tgl_ambil_aktual, p.tgl_mulai, p.jam_ambil, p.tgl_kembali_rencana, p.jam_kembali, p.surat_waktu_mulai, p.surat_waktu_selesai';
  async function checkProofUpload(db, req) {
    const [[loan]] = await db.query(`SELECT p.peminjam_id, ${proofLoanFields} FROM peminjaman p WHERE p.id = ?`, [req.params.id]);
    if (!loan) fail('Pengajuan tidak ditemukan.', 404);
    if (!['guru', 'siswa'].includes(req.user.role) || req.user.id !== loan.peminjam_id) fail('Hanya peminjam yang dapat mengunggah lampiran.', 403);
    if (!canUploadPickupProof(loan, schoolClock(now()))) fail('Surat dapat diunggah setelah pengajuan disetujui dan sebelum batas pengambilan. Hubungi TU jika jadwal sudah lewat.', 409);
  }
  function checkProofReview(proof, version) {
    if (!proof) fail('Belum ada surat bukti pengambilan.', 404);
    if (!canUploadPickupProof(proof, schoolClock(now()))) fail('Surat belum dapat diperiksa pada tahap peminjaman ini.', 409);
    const review = proofReview(proof.verifikasi);
    if (review.versi !== version || review.status !== 'menunggu_verifikasi') {
      fail('Bukti pengambilan berubah. Muat ulang dan periksa versi terbaru.', 409);
    }
    return review;
  }
  async function checkProofContents(proof) {
    if (await pickupProofType(proof.isi) !== proof.jenis) {
      fail('Lampiran tidak dapat dibuka. Minta peminjam mengunggah surat yang dapat dibaca.', 422);
    }
  }
  app.put(pickupProofPath, express.raw({ type: 'application/octet-stream', limit: '2mb', inflate: false }), route(async (req, res) => {
    if (!pickupProofSignature(req.body)) fail(invalidProofMessage);
    await checkProofUpload(pool, req);
    const jenis = await pickupProofType(req.body);
    if (!jenis) fail(invalidProofMessage);
    const review = await transaction(async conn => {
      await checkProofUpload(conn, req);
      const [[previous]] = await conn.query('SELECT verifikasi, SHA2(isi, 256) AS hash FROM surat_bukti_pengambilan WHERE peminjaman_id = ? FOR UPDATE', [req.params.id]);
      const current = proofReview(previous?.verifikasi);
      if (current.status === 'terverifikasi') fail('Surat sudah diverifikasi TU dan tersimpan sebagai arsip.', 409);
      const next = {
        status: 'menunggu_verifikasi', versi: current.versi + 1,
        riwayat: [...current.riwayat, {
          aksi: previous ? 'ganti' : 'unggah', waktu: now().toISOString(),
          petugas: req.user.nama, hash: createHash('sha256').update(req.body).digest('hex'),
          ...(previous ? { hash_sebelumnya: previous.hash } : {}),
        }],
      };
      const serialized = JSON.stringify(next);
      await conn.query(`INSERT INTO surat_bukti_pengambilan (peminjaman_id, jenis, isi, verifikasi) VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE jenis = ?, isi = ?, verifikasi = ?`, [req.params.id, jenis, req.body, serialized, jenis, req.body, serialized]);
      return next;
    });
    res.json({ jenis, verifikasi_bukti: review });
  }));
  app.post(pickupProofPath + '/verifikasi', route(async (req, res) => {
    isAdmin(req);
    const { aksi, versi } = req.body;
    if (!['terima', 'tolak'].includes(aksi) || !Number.isSafeInteger(versi) || versi < 0) fail('Keputusan verifikasi tidak valid.');
    const catatan = text(req.body.catatan, 1000, aksi === 'tolak');
    let inspectedHash;
    if (aksi === 'terima') {
      const [[proof]] = await pool.query(`SELECT s.verifikasi, s.jenis, s.isi, ${proofLoanFields}
        FROM surat_bukti_pengambilan s JOIN peminjaman p ON p.id = s.peminjaman_id
        WHERE s.peminjaman_id = ?`, [req.params.id]);
      checkProofReview(proof, versi);
      await checkProofContents(proof);
      inspectedHash = createHash('sha256').update(proof.isi).digest('hex');
    }
    const review = await transaction(async conn => {
      const [[proof]] = await conn.query(`SELECT s.verifikasi, SHA2(s.isi, 256) AS hash, ${proofLoanFields}
        FROM surat_bukti_pengambilan s JOIN peminjaman p ON p.id = s.peminjaman_id
        WHERE s.peminjaman_id = ? FOR UPDATE`, [req.params.id]);
      const current = checkProofReview(proof, versi);
      if (aksi === 'terima' && inspectedHash !== proof.hash) {
        fail('Bukti pengambilan berubah. Muat ulang dan periksa versi terbaru.', 409);
      }
      const next = {
        status: aksi === 'terima' ? 'terverifikasi' : 'perlu_perbaikan',
        versi: current.versi + 1, catatan,
        riwayat: [...current.riwayat, { aksi, waktu: now().toISOString(), petugas: req.user.nama, catatan }],
      };
      await conn.query('UPDATE surat_bukti_pengambilan SET verifikasi = ? WHERE peminjaman_id = ?', [JSON.stringify(next), req.params.id]);
      return next;
    });
    res.json({ verifikasi_bukti: review });
  }));
  app.get(pickupProofPath, route(async (req, res) => {
    const preview = req.query.tinjau === '1';
    if (preview) {
      isAdmin(req);
      if (typeof req.query.versi !== 'string') fail('Pilih versi surat yang akan diperiksa.');
    }
    const [[loan]] = await pool.query('SELECT kode, peminjam_id FROM peminjaman WHERE id = ?', [req.params.id]);
    if (!loan) fail('Pengajuan tidak ditemukan.', 404);
    owns(req, loan);
    const [[proof]] = await pool.query('SELECT jenis, isi, verifikasi FROM surat_bukti_pengambilan WHERE peminjaman_id = ?', [req.params.id]);
    if (!proof) fail('Belum ada surat bukti pengambilan.', 404);
    if (req.query.versi !== undefined && req.query.versi !== String(proofReview(proof.verifikasi).versi)) {
      fail('Versi surat sudah berubah. Muat ulang dan unduh kembali.', 409);
    }
    if (preview) await checkProofContents(proof);
    const extension = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' }[proof.jenis];
    res.attachment(`bukti-pengambilan-${loan.kode.replace(/[^\w-]/g, '')}.${extension}`);
    res.set('X-Content-Type-Options', 'nosniff').type(proof.jenis).send(proof.isi);
  }));
  app.patch('/api/peminjaman/:id/revisi', route(async (req, res) => {
    const loan = await transaction(async conn => {
      const current = await findLoan(conn, req.params.id), b = req.body || {};
      if (current.peminjam_id !== req.user.id) fail('Hanya peminjam yang dapat merevisi pengajuannya.', 403);
      const replacementId = b.penggantian_stok_id;
      const history = current.alur_harian.revisi || [];
      if (replacementId !== undefined) {
        if (typeof replacementId !== 'string' || !/^[\w-]{16,50}$/.test(replacementId)) fail('ID permintaan penggantian tidak valid.');
        if (history.some(entry => entry.penggantian_stok?.id_permintaan === replacementId && entry.penggantian_stok.versi_usulan === Number(b.version))) return current;
      }
      if (Number(b.version) !== Number(current.version)) fail('Pengajuan berubah. Muat ulang sebelum menyimpan revisi.', 409);
      if (![...pending, 'disetujui', 'kedaluwarsa'].includes(current.status) || current.pengambilan_perlu_diperiksa) {
        fail('Pengajuan hanya dapat direvisi sebelum pengambilan dan selama pengambilan tidak perlu dikoreksi.', 409);
      }
      const instant = now();
      const calendar = await readServiceCalendar(conn);
      let replacement;
      if (replacementId !== undefined) {
        replacement = current.alur_harian.penyesuaian_stok;
        if (current.status !== 'disetujui' || current.tgl_ambil_aktual || replacement?.jenis !== 'barang_pengganti') {
          fail('Usulan barang pengganti sudah tidak berlaku. Buka kembali Peminjaman Saya.', 409);
        }
        const [goods] = await conn.query('SELECT * FROM barang');
        const all = await loans(conn);
        const clock = schoolClock(instant);
        const shortages = stockShortages(goods, current, all, clock, loanDeadlines(current, clock, calendar).pickupStarted);
        if (!shortages.some(item => item.barang_id === replacement.barang_id && item.jumlah === replacement.jumlah)) {
          fail('Usulan barang pengganti sudah tidak berlaku. Buka kembali Peminjaman Saya.', 409);
        }
      }
      const revised = {
        ...current, tgl_mulai: b.tgl_mulai, tgl_kembali_rencana: b.tgl_kembali_rencana,
        jam_ambil: b.jam_ambil ?? current.jam_ambil, jam_kembali: b.jam_kembali ?? current.jam_kembali,
        surat_tanggal_kegiatan: b.surat_tanggal_kegiatan ?? (current.jam_ambil ? current.surat_tanggal_kegiatan : b.tgl_mulai), surat_waktu_mulai: b.surat_waktu_mulai,
        surat_waktu_selesai: b.surat_waktu_selesai, keperluan: b.keperluan,
        persetujuan_pembina: b.persetujuan_pembina === true,
        items: replacement ? current.items.map(item => item.barang_id === replacement.barang_id
          ? { barang_id: replacement.barang_pengganti_id, jumlah: replacement.jumlah }
          : item) : b.items,
      };
      validateRequest(revised, req.user, instant, current.ekstra_nama ? [current.ekstra_nama] : [], calendar);
      if (!replacement && revised.items.some(i => !current.items.some(old => old.barang_id === i.barang_id))) fail('Revisi hanya dapat mengganti jumlah barang yang sudah ada.');
      const goods = await checkAvailability(conn, revised, current.id);
      const workflow = {
        ...current.alur_harian, klaim_pembina: revised.persetujuan_pembina, verifikasi_pembina: null,
        revisi: [...history, {
          waktu: instant.toISOString(), status: current.status, nomor_surat: current.surat_nomor,
          surat_snapshot: current.surat_snapshot,
          mulai: current.tgl_mulai, kembali: current.tgl_kembali_rencana,
          waktu_mulai: current.surat_waktu_mulai, waktu_selesai: current.surat_waktu_selesai,
          jam_ambil: current.jam_ambil, jam_kembali: current.jam_kembali, tanggal_kegiatan: current.surat_tanggal_kegiatan,
          keperluan: current.keperluan, items: current.items.map(({ barang_id, jumlah }) => ({ barang_id, jumlah })),
          verifikasi_pembina: current.alur_harian.verifikasi_pembina,
          ...(replacement && { penggantian_stok: { usulan: replacement, versi_usulan: current.version, id_permintaan: replacementId } }),
        }],
      };
      delete workflow.penyesuaian_stok;
      if (current.bukti_pengambilan) {
        const proof = current.verifikasi_bukti;
        const catatan = 'Pengajuan direvisi. Unggah surat bertanda tangan untuk pengajuan terbaru.';
        const next = {
          status: 'perlu_perbaikan', versi: proof.versi + 1, catatan,
          riwayat: [...proof.riwayat, { aksi: 'revisi', waktu: instant.toISOString(), petugas: req.user.nama, catatan }],
        };
        await conn.query('UPDATE surat_bukti_pengambilan SET verifikasi = ? WHERE peminjaman_id = ?', [JSON.stringify(next), current.id]);
      }
      await conn.query('UPDATE peminjaman SET ?, version=version+1 WHERE id=?', [{
        status: 'menunggu_surat', tgl_mulai: revised.tgl_mulai, tgl_kembali_rencana: revised.tgl_kembali_rencana,
        jam_ambil: revised.jam_ambil ?? null, jam_kembali: revised.jam_kembali ?? null,
        surat_tanggal_kegiatan: revised.surat_tanggal_kegiatan, surat_waktu_mulai: revised.surat_waktu_mulai,
        surat_waktu_selesai: revised.surat_waktu_selesai, keperluan: revised.keperluan.trim(),
        surat_hari: new Intl.DateTimeFormat('id-ID', { weekday: 'long', timeZone: 'Asia/Jakarta' }).format(new Date(`${revised.surat_tanggal_kegiatan}T12:00:00+07:00`)),
        surat_nomor: null, surat_snapshot: null, approver_id: null,
        catatan_admin: replacement ? 'Barang pengganti diajukan. Cetak dan serahkan surat versi terbaru.' : 'Pengajuan direvisi. Cetak dan serahkan surat versi terbaru.',
        alur_harian: JSON.stringify(workflow),
      }, current.id]);
      await conn.query('DELETE FROM peminjaman_items WHERE peminjaman_id=?', [current.id]);
      for (const i of revised.items) {
        const item = goods.find(g => g.id === i.barang_id);
        await conn.query('INSERT INTO peminjaman_items SET ?', { peminjaman_id: current.id, barang_id: item.id, jumlah: i.jumlah, barang_nama: item.nama, barang_kode: item.kode });
      }
      return findLoan(conn, current.id);
    });
    res.json({ loan });
  }));
  app.post('/api/peminjaman/:id/penyesuaian-stok', route(async (req, res) => {
    isAdmin(req);
    const loan = await transaction(async conn => {
      const current = await findLoan(conn, req.params.id);
      const b = req.body || {};
      if (Number(b.version) !== Number(current.version)) fail('Pengajuan berubah. Muat ulang sebelum mencatat usulan.', 409);
      const [goods] = await conn.query('SELECT * FROM barang');
      const all = await loans(conn);
      const clock = schoolClock(now());
      const calendar = await readServiceCalendar(conn);
      const adjustment = withStockAdjustment(current, goods, all, clock, calendar).penyesuaian_stok;
      if (adjustment?.status !== 'perlu_penyesuaian') fail('Pengajuan ini tidak sedang memerlukan penyesuaian stok.', 409);
      if (!['kurangi_jumlah', 'barang_pengganti', 'jadwal_alternatif'].includes(b.jenis)) fail('Pilih jenis usulan penyesuaian stok.');
      const proposal = { jenis: b.jenis, alasan: text(b.alasan, 1000, true), waktu: now().toISOString() };
      if (b.jenis === 'jadwal_alternatif') {
        const { tgl_mulai, tgl_kembali_rencana, jam_ambil, jam_kembali } = b;
        const condition = assessStockAlternative(current, b, goods, all, clock, calendar);
        if (condition.issue) fail(condition.issue);
        Object.assign(proposal, { tgl_mulai, tgl_kembali_rencana, jam_ambil, jam_kembali });
      } else {
        const item = adjustment.items.find(item => item.barang_id === b.barang_id);
        if (!item) fail('Pilih barang yang stoknya kurang.');
        proposal.barang_id = item.barang_id;
        proposal.barang_nama = item.barang_nama;
        if (b.jenis === 'kurangi_jumlah') {
          if (!Number.isSafeInteger(b.jumlah) || b.jumlah < 1 || b.jumlah > item.tersedia || b.jumlah >= item.jumlah) fail('Pilih jumlah yang lebih sedikit dan masih tersedia.');
          proposal.jumlah = b.jumlah;
        } else {
          const replacement = goods.find(g => g.id === b.barang_pengganti_id && g.status === 'aktif');
          if (!replacement || current.items.some(i => i.barang_id === replacement.id)) fail('Pilih barang pengganti aktif di luar pengajuan ini.');
          const checks = { ...current, items: [{ barang_id: replacement.id, jumlah: item.jumlah }] };
          if (stockShortages(goods, checks, all, clock, loanDeadlines(current, clock).pickupStarted).length) fail('Stok barang pengganti tidak mencukupi untuk jadwal dan jumlah ini.', 409);
          Object.assign(proposal, { barang_pengganti_id: replacement.id, barang_pengganti_nama: replacement.nama, jumlah: item.jumlah });
        }
      }
      const workflow = { ...current.alur_harian, penyesuaian_stok: proposal };
      await conn.query('UPDATE peminjaman SET alur_harian = ?, version = version + 1 WHERE id = ?', [JSON.stringify(workflow), current.id]);
      return withStockAdjustment(await findLoan(conn, current.id), goods, all, clock, calendar);
    });
    res.json({ loan });
  }));
  function extensionPeriod(loan, newEnd, newTime = loan.jam_kembali) {
    const after = new Date(`${loan.tgl_kembali_rencana}T12:00:00Z`);
    after.setUTCDate(after.getUTCDate() + 1);
    return { ...loan, tgl_mulai: loan.jam_kembali ? loan.tgl_kembali_rencana : after.toISOString().slice(0, 10), jam_ambil: loan.jam_kembali, tgl_kembali_rencana: newEnd, jam_kembali: newTime };
  }
  app.post('/api/peminjaman/:id/perpanjangan', route(async (req, res) => {
    const loan = await transaction(async conn => {
      const current = await findLoan(conn, req.params.id), b = req.body;
      if (Number(b.version) !== Number(current.version)) fail('Pengajuan berubah. Muat ulang sebelum melanjutkan.', 409);
      if (current.status !== 'dipinjam') fail('Perpanjangan hanya dapat diproses sebelum batas pengembalian. Hubungi TU jika sudah terlambat.', 409);
      const workflow = current.alur_harian;
      const history = workflow.perpanjangan || [];
      const existing = history.at(-1);
      const record = { waktu: now().toISOString(), petugas_id: req.user.id, petugas_nama: req.user.nama };
      if (b.action === 'request') {
        if (current.peminjam_id !== req.user.id) fail('Hanya peminjam yang dapat meminta perpanjangan.', 403);
        if (existing?.status === 'menunggu') fail('Permintaan perpanjangan masih menunggu keputusan TU.', 409);
        if (!validDate(b.tgl_kembali) || b.tgl_kembali <= current.tgl_kembali_rencana) fail('Pilih tanggal kembali yang lebih akhir.');
        const newTime = b.jam_kembali ?? current.jam_kembali;
        const serviceError = serviceIssue(await readServiceCalendar(conn), b.tgl_kembali, newTime ?? plannedReturnTime(current), 'return');
        if (serviceError) fail(serviceError);
        await checkAvailability(conn, extensionPeriod(current, b.tgl_kembali, newTime), current.id);
        history.push({ status: 'menunggu', tanggal_lama: current.tgl_kembali_rencana, tanggal_baru: b.tgl_kembali, jam_baru: newTime, alasan: text(b.note, 1000, true), diajukan_pada: record.waktu });
      } else {
        isAdmin(req);
        if (existing?.status !== 'menunggu' || !['approve', 'reject'].includes(b.action)) fail('Tidak ada permintaan perpanjangan yang dapat diproses.', 409);
        let proof;
        if (b.action === 'approve') {
          const newTime = existing.jam_baru ?? current.jam_kembali;
          const serviceError = serviceIssue(await readServiceCalendar(conn), existing.tanggal_baru, newTime ?? plannedReturnTime(current), 'return');
          if (serviceError) fail(serviceError, 409);
          await checkAvailability(conn, extensionPeriod(current, existing.tanggal_baru, newTime), current.id);
          proof = loanDays(current.tgl_mulai, existing.tanggal_baru) > 7 ? text(b.verifikasi_pembina, 1000, true) : null;
          if (proof) workflow.verifikasi_pembina = { ...record, bukti: proof };
        }
        Object.assign(existing, { status: b.action === 'approve' ? 'disetujui' : 'ditolak', keputusan: record, catatan: text(b.note, 1000, b.action === 'reject'), verifikasi_pembina: proof });
        if (b.action === 'approve') await conn.query('UPDATE peminjaman SET tgl_kembali_rencana=?, jam_kembali=? WHERE id=?', [existing.tanggal_baru, existing.jam_baru ?? current.jam_kembali, current.id]);
      }
      await conn.query('UPDATE peminjaman SET alur_harian=?,version=version+1 WHERE id=?', [JSON.stringify({ ...workflow, perpanjangan: history }), current.id]);
      return findLoan(conn, current.id);
    });
    res.json({ loan });
  }));
  app.post('/api/peminjaman/:id/koreksi-pengambilan', route(async (req, res) => {
    isAdmin(req);
    const loan = await transaction(async conn => {
      const current = await findLoan(conn, req.params.id), b = req.body;
      if (Number(b.version) !== Number(current.version)) fail('Transaksi telah berubah. Muat ulang sebelum melakukan koreksi.', 409);
      if (!current.pengambilan_perlu_diperiksa) fail('Koreksi ini hanya untuk pengajuan disetujui yang sudah melewati batas pengambilan.', 409);
      if (!['belum_kembali', 'sudah_kembali', 'tidak_diambil'].includes(b.hasil)) fail('Pilih kondisi pengambilan sebenarnya.');
      const reason = text(b.alasan, 2000, true);
      const pickup = b.hasil === 'tidak_diambil' ? null : b.tgl_ambil_aktual;
      const returned = b.hasil === 'sudah_kembali' ? b.tgl_kembali_aktual : null;
      if (b.hasil !== 'tidak_diambil' && (!validDate(pickup) || pickup < current.tgl_mulai || pickup > today())) fail('Tanggal pengambilan harus antara tanggal mulai peminjaman dan hari ini.');
      if (b.hasil === 'sudah_kembali' && (!validDate(returned) || returned < pickup || returned > today())) fail('Tanggal kembali harus antara tanggal pengambilan dan hari ini.');
      const [goods] = await conn.query('SELECT * FROM barang');
      const all = await loans(conn);
      if (b.hasil === 'belum_kembali') {
        for (const i of current.items) {
          const barang = goods.find(g => g.id === i.barang_id);
          if (!barang || i.jumlah > physicalAvailable(barang, all)) fail(`Stok fisik ${i.barang_nama || i.barang_id} tidak cukup untuk koreksi. Periksa transaksi atau inventaris terlebih dahulu.`, 409);
        }
      }
      if (b.hasil === 'sudah_kembali') {
        await recordReturn(conn, current, b.items, id => {
          const item = goods.find(barang => barang.id === id);
          return item ? physicalAvailable(item, all) : 0;
        });
      }
      const status = { belum_kembali: 'terlambat', sudah_kembali: 'selesai', tidak_diambil: 'tidak_diambil' }[b.hasil];
      const audit = { hasil: b.hasil, alasan: reason, petugas_id: req.user.id, petugas_nama: req.user.nama, dicatat_pada: new Date().toISOString(), status_sebelum: current.status, status_sesudah: status, tgl_ambil_aktual: pickup, tgl_kembali_aktual: returned };
      delete current.alur_harian.penyesuaian_stok;
      await conn.query('UPDATE peminjaman SET status = ?, tgl_ambil_aktual = ?, tgl_kembali_aktual = ?, koreksi_pengambilan = ?, catatan_admin = ?, alur_harian = ?, version = version + 1 WHERE id = ?', [status, pickup, returned, JSON.stringify(audit), `${current.catatan_admin || ''}\nKoreksi pengambilan (${b.hasil}): ${reason}`.trim(), JSON.stringify(current.alur_harian), current.id]);
      const updatedLoans = await loans(conn);
      const [updatedGoods] = await conn.query('SELECT * FROM barang');
      for (const i of current.items) {
        const barang = updatedGoods.find(g => g.id === i.barang_id);
        await conn.query('UPDATE barang SET stok_tersedia = ? WHERE id = ?', [physicalAvailable(barang, updatedLoans), barang.id]);
      }
      return findLoan(conn, current.id);
    });
    res.json({ loan });
  }));
  app.post('/api/peminjaman/:id/action', route(async (req, res) => {
    const result = await transaction(async conn => {
      const loan = await findLoan(conn, req.params.id), b = req.body;
      owns(req, loan);
      if (Number(b.version) !== Number(loan.version)) fail('Transaksi telah berubah. Muat ulang data sebelum melanjutkan.', 409);
      const transitions = { confirm_letter: ['menunggu_surat'], approve: ['menunggu_verifikasi', 'menunggu'], reject: pending, cancel: [...pending, 'disetujui'], deliver: ['disetujui'], return: ['dipinjam', 'terlambat'] };
      if (b.action !== 'cancel') isAdmin(req);
      else if (loan.peminjam_id !== req.user.id) fail('Hanya peminjam yang dapat membatalkan.', 403);
      if (!transitions[b.action]?.includes(loan.status)) fail('Tindakan tidak sesuai status transaksi saat ini.', 409);
      if (b.action === 'cancel' && (loan.pengambilan_perlu_diperiksa || loan.tgl_ambil_aktual)) fail('Pengambilan perlu diperiksa TU sebelum pengajuan ditutup.', 409);
      const notes = text(b.note, 2000);
      const workflow = loan.alur_harian;
      const clock = schoolClock(now());
      const deadlines = loanDeadlines(loan, clock);
      if (b.action === 'confirm_letter' && workflow.revisi?.some(entry => entry.penggantian_stok) && (!loan.surat_nomor || !loan.surat_snapshot)) {
        fail('Surat pengajuan pengganti terbaru harus dibuat sebelum TU mencatat penerimaan surat fisik.', 409);
      }
      if (b.action === 'reject' && !notes) fail('Alasan penolakan wajib diisi.');
      if (b.action === 'approve' || b.action === 'deliver') {
        if (deadlines.pickupClosed) fail('Batas pengambilan sudah lewat.', 409);
        if (b.action === 'approve') {
          const [[approver]] = await conn.query("SELECT id FROM users WHERE id = ? AND role = 'admin' AND account_status = 'active'", [req.user.id]);
          if (!approver) fail('Akses khusus Tata Usaha.', 403);
          const calendar = await readServiceCalendar(conn);
          const serviceError = serviceIssue(calendar, loan.tgl_mulai, plannedPickupTime(loan), 'pickup')
            || serviceIssue(calendar, loan.tgl_kembali_rencana, plannedReturnTime(loan), 'return');
          if (serviceError) fail(serviceError, 409);
        }
        if (b.action === 'approve' && loanDays(loan.tgl_mulai, loan.tgl_kembali_rencana) > 7) {
          const proof = text(b.verifikasi_pembina, 1000);
          if (!proof) fail('Catat bukti persetujuan wali kelas atau pembina untuk peminjaman lebih dari tujuh hari.');
          workflow.verifikasi_pembina = { bukti: proof, petugas_id: req.user.id, petugas_nama: req.user.nama, waktu: now().toISOString() };
        }
        if (b.action === 'approve') await checkAvailability(conn, loan, loan.id);
      }
      if (b.action === 'deliver') {
        const serviceError = serviceIssue(await readServiceCalendar(conn), clock.date, clock.time, 'pickup');
        if (clock.date < loan.tgl_mulai) fail('Pengambilan belum tersedia sebelum tanggal mulai peminjaman.', 409);
        if (serviceError) fail(serviceError, 409);
        const period = clock.date === loan.tgl_mulai && !deadlines.pickupStarted ? { ...loan, jam_ambil: clock.time } : loan;
        const [goods] = await conn.query('SELECT * FROM barang');
        const all = await loans(conn);
        const [shortage] = stockShortages(goods, period, all, clock, true);
        if (shortage && !deadlines.pickupStarted && !stockShortages(goods, loan, all, clock).length) {
          fail('Stok belum cukup untuk pengambilan lebih awal. Periksa kembali pada jadwal pengambilan.', 409);
        }
        if (shortage) fail(`Perlu penyesuaian stok. ${shortage.barang_nama} tersedia ${shortage.tersedia} dari ${shortage.jumlah} unit yang dibutuhkan saat ini.`, 409);
        if (!hasVerifiedPickupProof(loan)) fail('TU harus verifikasi surat bertanda tangan sebelum barang diserahkan.', 409);
        workflow.jam_ambil_aktual = clock.time;
      }
      if (['deliver', 'cancel'].includes(b.action)) delete workflow.penyesuaian_stok;
      let returnNote = '';
      if (b.action === 'return') {
        const extension = workflow.perpanjangan?.at(-1);
        if (extension?.status === 'menunggu') Object.assign(extension, {
          status: 'ditutup', catatan: 'Barang sudah dikembalikan.', keputusan: { petugas_id: req.user.id, petugas_nama: req.user.nama, waktu: now().toISOString() },
        });
        returnNote = await recordReturn(conn, loan, b.items);
      }
      const target = { confirm_letter: 'menunggu_verifikasi', approve: 'disetujui', reject: 'ditolak', cancel: 'dibatalkan', deliver: 'dipinjam', return: 'selesai' }[b.action];
      await conn.query('UPDATE peminjaman SET status = ?, version = version + 1, catatan_admin = ?, approver_id = ?, tgl_kembali_aktual = ?, alur_harian = ? WHERE id = ?', [target, returnNote || notes || ({ confirm_letter: 'Surat fisik diterima.', approve: 'Disetujui Tata Usaha.', cancel: 'Dibatalkan peminjam.' }[b.action]) || loan.catatan_admin || null, b.action === 'approve' ? req.user.id : loan.approver_id || null, b.action === 'return' ? clock.date : loan.tgl_kembali_aktual || null, JSON.stringify(workflow), loan.id]);
      if (b.action === 'deliver') await conn.query('UPDATE peminjaman SET tgl_ambil_aktual = ? WHERE id = ?', [clock.date, loan.id]);
      if (['deliver', 'return'].includes(b.action)) {
        const all = await loans(conn);
        const [goods] = await conn.query('SELECT * FROM barang');
        for (const item of loan.items) {
          const barang = goods.find(g => g.id === item.barang_id);
          await conn.query('UPDATE barang SET stok_tersedia = ? WHERE id = ?', [physicalAvailable(barang, all), barang.id]);
        }
      }
      return findLoan(conn, loan.id);
    });
    res.json({ loan: result });
  }));
  app.post('/api/peminjaman/:id/nomor-surat', route(async (req, res) => {
    const letter = await transaction(async conn => {
      const loan = await findLoan(conn, req.params.id); owns(req, loan);
      if (loan.surat_nomor && loan.surat_snapshot) return { surat_nomor: loan.surat_nomor, surat_snapshot: loan.surat_snapshot };
      if (!loan.surat_nomor && ['ditolak', 'dibatalkan', 'tidak_diambil', 'kedaluwarsa'].includes(loan.status)) fail('Surat tidak tersedia untuk pengajuan yang telah ditutup.');
      const issueDate = schoolClock(now()).date;
      await conn.query('INSERT IGNORE INTO pengaturan_surat (id, surat_counter, surat_tahun) VALUES (1, 1, ?)', [Number(issueDate.slice(0, 4))]);
      const [[s]] = await conn.query('SELECT * FROM pengaturan_surat WHERE id = 1 FOR UPDATE');
      let number = loan.surat_nomor;
      if (!number) {
        let counter = Number(s.surat_counter || 1);
        do {
          number = `${counter++}/XI/${loan.organisasi_kode || loan.kategori_kegiatan.toUpperCase()}/SMAN 1 SENTOLO/${s.surat_tahun}`;
          const [[duplicate]] = await conn.query('SELECT id FROM peminjaman WHERE surat_nomor = ? LIMIT 1', [number]);
          if (!duplicate) break;
        } while (true);
        await conn.query('UPDATE pengaturan_surat SET surat_counter = ?, version = version + 1 WHERE id = 1', [counter]);
      }
      const snapshot = {
        tanggal_terbit: loan.surat_nomor ? null : issueDate,
        tanggal_dicatat: issueDate,
        penandatangan: Object.fromEntries(letterSignatoryFields.map(key => [key, loan.surat_nomor ? '' : s[key] || ''])),
        isi: {
          ...Object.fromEntries(letterFields.map(key => [key, loan[key] ?? null])),
          items: loan.items.map(({ barang_id, barang_nama, barang_kode, jumlah }) => ({
            barang_id, barang_nama: barang_nama || 'Barang', barang_kode, jumlah,
          })),
        },
      };
      await conn.query('UPDATE peminjaman SET surat_nomor = ?, surat_snapshot = ?, version = version + 1 WHERE id = ?', [number, JSON.stringify(snapshot), loan.id]);
      return { surat_nomor: number, surat_snapshot: snapshot };
    });
    res.json(letter);
  }));
  app.post('/api/kategori', route(async (req, res) => {
    isAdmin(req);
    const kategori = { id: randomUUID(), nama: text(req.body.nama, 100, true), ikon: text(req.body.ikon, 50) || 'Package' };
    await transaction(conn => conn.query('INSERT INTO kategori SET ?', kategori));
    res.status(201).json({ kategori });
  }));
  const saveItem = route(async (req, res) => {
    isAdmin(req);
    const barang = await transaction(async conn => {
      const b = req.body, id = req.params.id || randomUUID();
      const [[old]] = await conn.query('SELECT * FROM barang WHERE id = ?', [id]);
      if (req.params.id && !old) fail('Barang tidak ditemukan.', 404);
      if (old && Number(old.version) !== Number(b.version)) fail('Barang telah berubah. Buka ulang formulir edit.', 409);
      if (!Number.isSafeInteger(b.stok_total) || b.stok_total < 0 || b.stok_total > 2147483647 || !['aktif', 'nonaktif', 'perawatan'].includes(b.status)) fail('Stok harus bilangan bulat 0–2147483647 dan status barang harus valid.');
      const [[category]] = await conn.query('SELECT id FROM kategori WHERE id = ?', [b.kategori_id]);
      if (!category) fail('Kategori tidak ditemukan.');
      const relevant = (await loans(conn)).filter(l => reserving.includes(l.status));
      const last = relevant.reduce((end, l) => l.tgl_kembali_rencana > end ? l.tgl_kembali_rencana : end, today());
      const peak = peakReserved(id, today(), last, relevant);
      if (b.stok_total < peak) fail(`Stok minimal ${peak} unit karena masih dialokasikan.`, 409);
      if (old && b.status !== 'aktif' && relevant.some(l => l.items.some(i => i.barang_id === id))) fail('Selesaikan transaksi aktif sebelum menonaktifkan barang.', 409);
      const row = { id, kode: text(b.kode, 50, true), nama: text(b.nama, 150, true), kategori_id: category.id, foto: text(b.foto, 3000000), stok_total: b.stok_total, stok_tersedia: b.stok_total, status: b.status, lokasi: text(b.lokasi, 100, true), deskripsi: text(b.deskripsi, 10000, true), spesifikasi: JSON.stringify(b.spesifikasi || {}), version: old ? Number(old.version) + 1 : 1 };
      row.stok_tersedia = physicalAvailable(row, await loans(conn));
      const [[duplicate]] = await conn.query('SELECT id FROM barang WHERE kode = ? AND id <> ?', [row.kode, id]);
      if (duplicate) fail('Kode barang sudah digunakan.', 409);
      if (old) await conn.query('UPDATE barang SET ? WHERE id = ?', [row, id]); else await conn.query('INSERT INTO barang SET ?', row);
      await syncInventoryUnits(conn, row);
      return { ...row, spesifikasi: parseJson(row.spesifikasi) };
    });
    res.json({ barang });
  });
  app.post('/api/barang', saveItem);
  app.patch('/api/barang/:id', saveItem);
  app.get('/api/barang/:id/unit', route(async (req, res) => {
    isAdmin(req);
    const [[item]] = await pool.query('SELECT id FROM barang WHERE id = ?', [req.params.id]);
    if (!item) fail('Barang tidak ditemukan.', 404);
    res.json({ codes: await inventoryUnitCodes(pool, item.id) });
  }));
  app.delete('/api/barang/:id', route(async (req, res) => {
    isAdmin(req);
    await transaction(async conn => {
      const [[item]] = await conn.query('SELECT * FROM barang WHERE id = ?', [req.params.id]);
      if (!item) fail('Barang tidak ditemukan.', 404);
      if (Number(item.version) !== Number(req.body.version)) fail('Barang telah berubah. Muat ulang data.', 409);
      const [[used]] = await conn.query('SELECT peminjaman_id FROM peminjaman_items WHERE barang_id = ? LIMIT 1', [item.id]);
      if (used) fail('Barang memiliki riwayat peminjaman. Ubah menjadi nonaktif untuk mengarsipkannya.', 409);
      await conn.query('DELETE FROM barang WHERE id = ?', [item.id]);
    });
    res.json({ success: true });
  }));
  const savePerson = route(async (req, res) => {
    isAdmin(req);
    const person = await transaction(async conn => {
      const b = req.body;
      const [[old]] = req.params.id ? await conn.query('SELECT * FROM penanggung_jawab WHERE id = ?', [req.params.id]) : [[]];
      if (req.params.id && !old) fail('Penanggung jawab tidak ditemukan.', 404);
      if (old && Number(old.version) !== Number(b.version)) fail('Data berubah. Muat ulang data penanggung jawab.', 409);
      const jenis = old?.jenis || b.jenis;
      if (!['guru','pelatih'].includes(jenis)) fail('Pilih Guru atau Pelatih.');
      const nama = text(b.nama,100,true);
      const nip = jenis === 'guru' ? text(b.nip,18) : null;
      if (jenis === 'guru' && nip && !/^\d{18}$/.test(nip)) fail('NIP yang diisi harus 18 digit angka.');
      if (![0,1,true,false].includes(b.aktif)) fail('Status aktif tidak valid.');
      const row = { id: old?.id || randomUUID(), jenis, nama, nip, aktif: Number(b.aktif), version: Number(old?.version || 0)+1 };
      if (old) await conn.query('UPDATE penanggung_jawab SET ? WHERE id = ?', [row,old.id]); else await conn.query('INSERT INTO penanggung_jawab SET ?', row);
      return row;
    });
    res.status(req.params.id ? 200 : 201).json({ person });
  });
  app.post('/api/penanggung-jawab', savePerson);
  app.patch('/api/penanggung-jawab/:id', savePerson);
  app.delete('/api/penanggung-jawab/:id', route(async (req,res) => {
    isAdmin(req);
    await transaction(async conn => {
      const [[row]] = await conn.query('SELECT * FROM penanggung_jawab WHERE id = ?', [req.params.id]);
      if (!row) fail('Penanggung jawab tidak ditemukan.',404);
      if (Number(row.version) !== Number(req.body.version)) fail('Data berubah. Muat ulang terlebih dahulu.',409);
      const [[used]] = await conn.query('SELECT id FROM peminjaman WHERE penanggung_jawab_id = ? LIMIT 1',[row.id]);
      if (used) fail('Sudah digunakan dalam pengajuan. Nonaktifkan untuk menjaga riwayat.',409);
      await conn.query('DELETE FROM penanggung_jawab WHERE id = ?',[row.id]);
    });
    res.json({ success: true });
  }));
  const saveOrganisasi = route(async (req, res) => {
    isAdmin(req);
    const organisasi = await transaction(async conn => {
      const b = req.body;
      const [[old]] = req.params.id ? await conn.query('SELECT * FROM organisasi_peminjam WHERE id = ?', [req.params.id]) : [[]];
      if (req.params.id && !old) fail('Organisasi tidak ditemukan.', 404);
      if (old && Number(b.version) !== Number(old.version)) fail('Organisasi telah berubah. Muat ulang data.', 409);
      const kode = text(b.kode, 30, true).toUpperCase(), nama = text(b.nama, 100, true);
      if (!/^[A-Z0-9_-]+$/.test(kode)) fail('Kode hanya boleh berisi huruf, angka, tanda hubung, dan garis bawah.');
      const induk = old ? old.induk_id : b.induk_id || null;
      let jenis = old ? old.jenis : b.jenis;
      if (induk) {
        const [[parent]] = await conn.query("SELECT * FROM organisasi_peminjam WHERE id = ? AND induk_id IS NULL AND jenis IN ('ekskul','kelas')", [induk]);
        if (!parent || parent.jenis !== jenis) fail('Induk harus sesuai kategori ekstrakurikuler atau kelas.');
        jenis = parent.jenis;
      }
      if (!['osis','ekskul','kelas'].includes(jenis)) fail('Pilih jenis alur peminjaman.');
      if (![0,1,true,false].includes(b.aktif)) fail('Status aktif tidak valid.');
      const row = { id: old?.id || randomUUID(), kode, nama, jenis, induk_id: induk, aktif: Number(b.aktif), version: Number(old?.version || 0)+1 };
      row.pj_nama = text(b.pj_nama ?? old?.pj_nama, 100);
      row.pj_identitas = text(b.pj_identitas ?? old?.pj_identitas, 50);
      row.pj_jenis = b.pj_jenis || old?.pj_jenis || (jenis === 'osis' ? 'nis' : 'nip');
      if (!['nis','nip','lainnya'].includes(row.pj_jenis)) fail('Jenis identitas penanggung jawab tidak valid.');
      if (row.pj_identitas && row.pj_jenis === 'nip' && !/^\d{18}$/.test(row.pj_identitas)) fail('NIP penanggung jawab harus 18 digit.');
      if (row.pj_identitas && row.pj_jenis === 'nis' && !/^\d+$/.test(row.pj_identitas)) fail('NIS penanggung jawab harus angka.');
      if (old) await conn.query('UPDATE organisasi_peminjam SET ? WHERE id = ?', [row, old.id]); else await conn.query('INSERT INTO organisasi_peminjam SET ?', row);
      return row;
    });
    res.status(req.params.id ? 200 : 201).json({ organisasi });
  });
  app.post('/api/organisasi-peminjam', saveOrganisasi);
  app.patch('/api/organisasi-peminjam/:id', saveOrganisasi);
  app.delete('/api/organisasi-peminjam/:id', route(async (req, res) => {
    isAdmin(req);
    await transaction(async conn => {
      const [[row]] = await conn.query('SELECT * FROM organisasi_peminjam WHERE id = ?', [req.params.id]);
      if (!row) fail('Pilihan tidak ditemukan.', 404);
      if (Number(row.version) !== Number(req.body.version)) fail('Data berubah. Muat ulang sebelum menghapus.', 409);
      if (!row.induk_id) fail('Kategori utama tidak dapat dihapus. Gunakan status nonaktif.', 409);
      const [[used]] = await conn.query('SELECT id FROM peminjaman WHERE organisasi_id = ? LIMIT 1', [row.id]);
      if (used) fail('Pilihan sudah digunakan dalam pengajuan. Nonaktifkan agar riwayat tetap tersimpan.', 409);
      await conn.query('DELETE FROM organisasi_peminjam WHERE id = ?', [row.id]);
    });
    res.json({ success: true });
  }));
  app.put('/api/pengaturan-surat', route(async (req, res) => {
    isAdmin(req);
    await transaction(async conn => {
      const [[old]] = await conn.query('SELECT * FROM pengaturan_surat WHERE id = 1');
      const b = req.body;
      if (old && Number(old.version) !== Number(b.version)) fail('Pengaturan atau nomor surat telah berubah. Muat ulang pengaturan.', 409);
      const row = { id: 1, version: Number(old?.version || 0) + 1 };
      for (const key of ['waka_kesiswaan_nama', 'waka_kesiswaan_nip', 'waka_sarpras_nama', 'waka_sarpras_nip']) row[key] = text(b[key], key.endsWith('nip') ? 50 : 100);
      row.logo_sekolah = text(b.logo_sekolah, 3000000);
      if (!Number.isInteger(b.surat_counter) || b.surat_counter < (old?.surat_counter || 1) || !Number.isInteger(b.surat_tahun) || b.surat_tahun < 2000 || b.surat_tahun > 9999) fail('Counter tidak boleh diturunkan; tahun surat harus valid.');
      row.surat_counter = b.surat_counter; row.surat_tahun = b.surat_tahun;
      if (old) await conn.query('UPDATE pengaturan_surat SET ? WHERE id = 1', row); else await conn.query('INSERT INTO pengaturan_surat SET ?', row);
    });
    res.json({ success: true });
  }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan. Muat ulang aplikasi.' }));
  app.use((error, req, res, next) => {
    const status = error.status || (error.code === 'ER_DUP_ENTRY' ? 409 : 500);
    if (status === 500) console.error('[SIPINJAM]', error.code || error.message);
    res.status(status).json({ error: error.status ? error.message : status === 409 ? 'Data tersebut sudah terdaftar.' : 'Perubahan belum dapat disimpan. Silakan coba lagi.' });
  });
  return app;
}
