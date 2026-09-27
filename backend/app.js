import express from 'express';
import cors from 'cors';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { fail, pending, reserving, today, peakReserved, validateRequest } from './loan-rules.js';

const publicUser = ({ password, ...user }) => user;
const hash = v => createHash('sha256').update(v).digest('hex');
const passwordHash = password => {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
};
const verify = (password, stored) => {
  if (!stored || typeof password !== 'string') return false;
  if (!stored.startsWith('scrypt$')) return stored === password;
  const [, salt, hex] = stored.split('$');
  if (!salt || !hex) return false;
  const actual = scryptSync(password, salt, 64), expected = Buffer.from(hex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
};
const parseJson = v => typeof v === 'string' ? JSON.parse(v) : v;
const cookieName = 'sipinjam_session';
const cookieToken = req => (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
const text = (v, max, required = false) => {
  if (v === undefined || v === null) { if (required) fail('Field wajib belum diisi.'); return null; }
  if (typeof v !== 'string' || v.length > max || (required && !v.trim())) fail('Isi field tidak valid atau terlalu panjang.');
  return v.trim() || null;
};
const isAdmin = req => { if (req.user.role !== 'admin') fail('Akses khusus Tata Usaha.', 403); };
const owns = (req, loan) => { if (req.user.role !== 'admin' && loan.peminjam_id !== req.user.id) fail('Pengajuan ini bukan milik Anda.', 403); };

export function createApp(pool) {
  const app = express();
  const sessions = new Map(), attempts = new Map();
  const origins = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000').split(',').map(x => x.trim());
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true', path: '/api', maxAge: 8 * 60 * 60 * 1000 };
  app.disable('x-powered-by');
  app.use(cors({ credentials: true, origin(origin, cb) { cb(null, !origin || origins.includes(origin)); } }));
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && (req.get('X-Sipinjam-Request') !== '1' || (req.get('Origin') && !origins.includes(req.get('Origin'))))) return res.status(403).json({ error: 'Asal permintaan tidak diizinkan.' });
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
    const [rows] = await db.query('SELECT * FROM peminjaman ORDER BY tgl_pengajuan DESC');
    const [items] = await db.query('SELECT * FROM peminjaman_items');
    return rows.map(l => ({ ...l, status: l.status === 'dipinjam' && l.tgl_kembali_rencana < today() ? 'terlambat' : l.status, items: items.filter(i => i.peminjaman_id === l.id) }));
  }
  async function findLoan(db, id) {
    const loan = (await loans(db)).find(l => l.id === id);
    if (!loan) fail('Pengajuan tidak ditemukan.', 404);
    return loan;
  }
  async function checkAvailability(db, loan, ignoreId) {
    const [goods] = await db.query('SELECT * FROM barang');
    const all = await loans(db);
    for (const item of loan.items) {
      const b = goods.find(b => b.id === item.barang_id);
      if (!b || b.status !== 'aktif') fail('Barang sudah tidak tersedia.', 409);
      const available = b.stok_total - peakReserved(b.id, loan.tgl_mulai, loan.tgl_kembali_rencana, all, ignoreId);
      if (item.jumlah > available) fail(`Stok ${b.nama} tidak mencukupi. Tersedia ${Math.max(0, available)} unit.`, 409);
    }
    return goods;
  }
  function rateLimit(req) {
    const now = Date.now();
    for (const [key, value] of attempts) if (value.until < now) attempts.delete(key);
    const key = `${req.ip}:${req.path}:${String(req.body?.nis_nip || '').slice(0, 50)}`;
    const entry = attempts.get(key) || { count: 0, until: now + 15 * 60 * 1000 };
    if (++entry.count > 30) fail('Terlalu banyak percobaan. Coba kembali dalam 15 menit.', 429);
    attempts.set(key, entry);
  }
  app.get('/api/health', (req, res) => res.json({ ok: true }));
  function startSession(req, res, user) {
    for (const [key, session] of sessions) if (session.expires < Date.now()) sessions.delete(key);
    sessions.delete(hash(cookieToken(req) || ''));
    const token = randomBytes(32).toString('hex');
    sessions.set(hash(token), { userId: user.id, expires: Date.now() + cookieOptions.maxAge });
    res.cookie(cookieName, token, cookieOptions);
  }
  app.post('/api/login', route(async (req, res) => {
    rateLimit(req);
    const nis = text(req.body.nis_nip, 50, true), password = req.body.password;
    if (typeof password !== 'string' || !password || password.length > 256) fail('Password tidak valid.');
    const [[user]] = await pool.query('SELECT * FROM users WHERE nis_nip = ?', [nis]);
    if (!user || !verify(password, user.password)) fail('NIS/NIP atau password salah.', 401);
    if (!user.password.startsWith('scrypt$')) await pool.query('UPDATE users SET password = ? WHERE id = ?', [passwordHash(password), user.id]);
    startSession(req, res, user);
    res.json({ user: publicUser(user) });
  }));
  app.post('/api/logout', (req, res) => {
    sessions.delete(hash(cookieToken(req) || ''));
    res.clearCookie(cookieName, { httpOnly: true, sameSite: 'lax', secure: cookieOptions.secure, path: '/api' }).json({ success: true });
  });
  app.post('/api/register', route(async (req, res) => {
    rateLimit(req);
    const b = req.body, nis = text(b.nis_nip, 50, true), password = b.password;
    if (!/^\d+$/.test(nis) || typeof password !== 'string' || password.length < 6 || password.length > 256) fail('NIS harus angka dan password harus 6–256 karakter.');
    const user = { id: randomUUID(), nis_nip: nis, nama: text(b.nama, 100, true), email: text(b.email, 100), role: 'siswa', kelas_jabatan: text(b.kelas_jabatan, 50, true), organisasi: text(b.organisasi, 100) };
    await pool.query('INSERT INTO users SET ?', { ...user, password: passwordHash(password) });
    startSession(req, res, user);
    res.status(201).json({ user });
  }));
  app.post('/api/password-reset-requests', route(async (req, res) => {
    rateLimit(req);
    const nis = text(req.body.nis_nip, 50, true);
    const [[u]] = await pool.query('SELECT id FROM users WHERE nis_nip = ?', [nis]);
    if (u) await pool.query("INSERT INTO permintaan_reset_password (nis_nip) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM permintaan_reset_password WHERE nis_nip = ? AND status <> 'selesai')", [nis, nis]);
    res.json({ message: 'Jika akun terdaftar, permintaan reset telah dicatat untuk Tata Usaha.' });
  }));
  app.use('/api', (req, res, next) => {
    const key = hash(cookieToken(req) || ''), session = sessions.get(key);
    if (!session || session.expires < Date.now()) { sessions.delete(key); return res.status(401).json({ error: 'Sesi berakhir. Silakan masuk kembali.' }); }
    pool.query('SELECT id, nis_nip, nama, email, role, kelas_jabatan, organisasi FROM users WHERE id = ?', [session.userId]).then(([[user]]) => {
      if (!user) return res.status(401).json({ error: 'Sesi tidak valid.' });
      req.user = user; next();
    }).catch(next);
  });
  app.get('/api/session', (req, res) => res.json({ user: req.user }));
  app.get('/api/bootstrap', route(async (req, res) => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const all = await loans(conn);
      const [barang] = await conn.query('SELECT * FROM barang');
      const [kategori] = await conn.query('SELECT * FROM kategori');
      const [[pengaturan]] = await conn.query('SELECT * FROM pengaturan_surat WHERE id = 1');
      await conn.commit();
      const visible = req.user.role === 'admin' ? all : all.map(l => l.peminjam_id === req.user.id ? l : {
        id: l.id, kode: '', peminjam_id: '', peminjam_nama: '', peminjam_role: '', peminjam_kelas: '', keperluan: '',
        status: l.status, tgl_mulai: l.tgl_mulai, tgl_kembali_rencana: l.tgl_kembali_rencana,
        items: l.items.map(i => ({ barang_id: i.barang_id, jumlah: i.jumlah })),
      }).filter(l => l.peminjam_id === req.user.id || reserving.includes(l.status));
      res.json({ users: [req.user], barang: barang.map(b => ({ ...b, spesifikasi: parseJson(b.spesifikasi) })), kategori, peminjaman: visible, pengaturan: pengaturan || null });
    } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
  }));
  app.patch('/api/users/:id', route(async (req, res) => {
    if (req.params.id !== req.user.id) fail('Anda hanya dapat mengubah profil sendiri.', 403);
    const result = await transaction(async conn => {
      const [[user]] = await conn.query('SELECT * FROM users WHERE id = ? FOR UPDATE', [req.user.id]);
      const b = req.body, updates = {};
      for (const [key, max] of Object.entries({ nama: 100, email: 100, kelas_jabatan: 50, organisasi: 100 })) if (b[key] !== undefined) updates[key] = text(b[key], max, key === 'nama' || key === 'kelas_jabatan');
      if (b.password_baru) {
        if (!verify(b.password_lama, user.password)) fail('Password lama salah.');
        if (typeof b.password_baru !== 'string' || b.password_baru.length < 6 || b.password_baru.length > 256) fail('Password baru harus 6–256 karakter.');
        updates.password = passwordHash(b.password_baru);
      }
      if (!Object.keys(updates).length) fail('Tidak ada perubahan profil.');
      await conn.query('UPDATE users SET ? WHERE id = ?', [updates, user.id]);
      if (updates.password) for (const [key, session] of sessions) if (session.userId === user.id && key !== hash(cookieToken(req) || '')) sessions.delete(key);
      return publicUser({ ...user, ...updates });
    });
    res.json({ user: result });
  }));
  app.post('/api/peminjaman', route(async (req, res) => {
    const b = req.body;
    if (typeof b.id !== 'string' || !/^[\w-]{16,50}$/.test(b.id)) fail('ID permintaan tidak valid.');
    const loan = await transaction(async conn => {
      const existing = (await loans(conn)).find(l => l.id === b.id);
      if (existing) { owns(req, existing); return existing; }
      validateRequest(b, req.user);
      const goods = await checkAvailability(conn, b);
      let code;
      do {
        code = `PJM-${today().slice(0, 4)}-${randomBytes(6).toString('hex').toUpperCase()}`;
        const [[existingCode]] = await conn.query('SELECT id FROM peminjaman WHERE kode = ? LIMIT 1', [code]);
        if (!existingCode) break;
      } while (true);
      const row = {
        id: b.id, kode: code,
        peminjam_id: req.user.id, peminjam_nama: req.user.nama, peminjam_role: req.user.role, peminjam_kelas: req.user.kelas_jabatan,
        status: ['osis', 'ekskul'].includes(b.kategori_kegiatan) ? 'menunggu_surat' : 'menunggu_verifikasi',
        tgl_pengajuan: today(), tgl_mulai: b.tgl_mulai, tgl_kembali_rencana: b.tgl_kembali_rencana,
        keperluan: b.keperluan.trim(), kategori_kegiatan: b.kategori_kegiatan, catatan_peminjam: text(b.catatan_peminjam, 2000),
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
  app.post('/api/peminjaman/:id/action', route(async (req, res) => {
    const result = await transaction(async conn => {
      const loan = await findLoan(conn, req.params.id), b = req.body;
      owns(req, loan);
      if (Number(b.version) !== Number(loan.version)) fail('Transaksi telah berubah. Muat ulang data sebelum melanjutkan.', 409);
      const transitions = { confirm_letter: ['menunggu_surat'], approve: ['menunggu_verifikasi', 'menunggu'], reject: pending, cancel: pending, deliver: ['disetujui'], return: ['dipinjam', 'terlambat'] };
      if (!transitions[b.action]?.includes(loan.status)) fail('Tindakan tidak sesuai status transaksi saat ini.', 409);
      if (b.action !== 'cancel') isAdmin(req);
      else if (loan.peminjam_id !== req.user.id) fail('Hanya peminjam yang dapat membatalkan.', 403);
      const notes = text(b.note, 2000);
      if (b.action === 'reject' && !notes) fail('Alasan penolakan wajib diisi.');
      if (b.action === 'approve' || b.action === 'deliver') {
        if (loan.tgl_kembali_rencana < today()) fail('Periode pengajuan sudah berlalu.', 409);
        await checkAvailability(conn, loan, loan.id);
      }
      if (b.action === 'deliver') {
        if (today() < loan.tgl_mulai) fail('Barang dapat diambil mulai tanggal peminjaman.', 409);
        const all = await loans(conn);
        const [goods] = await conn.query('SELECT * FROM barang');
        for (const i of loan.items) {
          const out = all.filter(l => l.id !== loan.id && ['dipinjam', 'terlambat'].includes(l.status)).reduce((n, l) => n + l.items.filter(x => x.barang_id === i.barang_id).reduce((q, x) => q + x.jumlah, 0), 0);
          if (i.jumlah > goods.find(g => g.id === i.barang_id).stok_total - out) fail('Stok fisik belum cukup untuk diserahkan.', 409);
        }
      }
      let returnNote = '';
      if (b.action === 'return') {
        if (!Array.isArray(b.items) || b.items.length !== loan.items.length || new Set(b.items.map(i => i.barang_id)).size !== loan.items.length) fail('Isi kondisi semua barang.');
        for (const i of loan.items) {
          const state = b.items.find(x => x.barang_id === i.barang_id);
          if (!state || !['baik', 'rusak_ringan', 'rusak_berat', 'hilang'].includes(state.kondisi_kembali)) fail('Kondisi barang tidak valid.');
          const note = text(state.catatan_kondisi, 1000);
          await conn.query('UPDATE peminjaman_items SET kondisi_kembali = ?, catatan_kondisi = ? WHERE peminjaman_id = ? AND barang_id = ?', [state.kondisi_kembali, note, loan.id, i.barang_id]);
          if (['rusak_berat', 'hilang'].includes(state.kondisi_kembali)) await conn.query('UPDATE barang SET stok_tersedia = LEAST(stok_tersedia, GREATEST(0, stok_total - ?)), stok_total = GREATEST(0, stok_total - ?), version = version + 1 WHERE id = ?', [i.jumlah, i.jumlah, i.barang_id]);
          returnNote += `${i.barang_nama || i.barang_id}: ${state.kondisi_kembali}${note ? ` (${note})` : ''}; `;
        }
      }
      const target = { confirm_letter: 'menunggu_verifikasi', approve: 'disetujui', reject: 'ditolak', cancel: 'dibatalkan', deliver: 'dipinjam', return: 'selesai' }[b.action];
      await conn.query('UPDATE peminjaman SET status = ?, version = version + 1, catatan_admin = ?, approver_id = ?, tgl_kembali_aktual = ? WHERE id = ?', [target, returnNote || notes || ({ confirm_letter: 'Surat fisik diterima.', approve: 'Disetujui Tata Usaha.', cancel: 'Dibatalkan peminjam.' }[b.action]) || loan.catatan_admin || null, req.user.role === 'admin' ? req.user.id : loan.approver_id || null, b.action === 'return' ? today() : loan.tgl_kembali_aktual || null, loan.id]);
      return findLoan(conn, loan.id);
    });
    res.json({ loan: result });
  }));
  app.post('/api/peminjaman/:id/nomor-surat', route(async (req, res) => {
    const number = await transaction(async conn => {
      const loan = await findLoan(conn, req.params.id); owns(req, loan);
      if (loan.surat_nomor) return loan.surat_nomor;
      if (!['osis', 'ekskul'].includes(loan.kategori_kegiatan) || ['ditolak', 'dibatalkan'].includes(loan.status)) fail('Pengajuan ini tidak memerlukan surat.');
      await conn.query('INSERT IGNORE INTO pengaturan_surat (id, surat_counter, surat_tahun) VALUES (1, 1, ?)', [Number(today().slice(0, 4))]);
      const [[s]] = await conn.query('SELECT * FROM pengaturan_surat WHERE id = 1 FOR UPDATE');
      let counter = Number(s.surat_counter || 1), value;
      do {
        value = `${counter++}/XI/${loan.kategori_kegiatan.toUpperCase()}/SMAN 1 SENTOLO/${s.surat_tahun}`;
        const [[duplicate]] = await conn.query('SELECT id FROM peminjaman WHERE surat_nomor = ? LIMIT 1', [value]);
        if (!duplicate) break;
      } while (true);
      await conn.query('UPDATE peminjaman SET surat_nomor = ?, version = version + 1 WHERE id = ?', [value, loan.id]);
      await conn.query('UPDATE pengaturan_surat SET surat_counter = ?, version = version + 1 WHERE id = 1', [counter]);
      return value;
    });
    res.json({ surat_nomor: number });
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
      if (!Number.isSafeInteger(b.stok_total) || b.stok_total < 0 || !['aktif', 'nonaktif', 'perawatan'].includes(b.status)) fail('Stok atau status barang tidak valid.');
      const [[category]] = await conn.query('SELECT id FROM kategori WHERE id = ?', [b.kategori_id]);
      if (!category) fail('Kategori tidak ditemukan.');
      const relevant = (await loans(conn)).filter(l => reserving.includes(l.status));
      const last = relevant.reduce((end, l) => l.tgl_kembali_rencana > end ? l.tgl_kembali_rencana : end, today());
      const peak = peakReserved(id, today(), last, relevant);
      if (b.stok_total < peak) fail(`Stok minimal ${peak} unit karena masih dialokasikan.`, 409);
      if (old && b.status !== 'aktif' && relevant.some(l => l.items.some(i => i.barang_id === id))) fail('Selesaikan transaksi aktif sebelum menonaktifkan barang.', 409);
      const row = { id, kode: text(b.kode, 50, true), nama: text(b.nama, 150, true), kategori_id: category.id, foto: text(b.foto, 3000000), stok_total: b.stok_total, stok_tersedia: b.stok_total, status: b.status, lokasi: text(b.lokasi, 100, true), deskripsi: text(b.deskripsi, 10000, true), spesifikasi: JSON.stringify(b.spesifikasi || {}), version: old ? Number(old.version) + 1 : 1 };
      const [[duplicate]] = await conn.query('SELECT id FROM barang WHERE kode = ? AND id <> ?', [row.kode, id]);
      if (duplicate) fail('Kode barang sudah digunakan.', 409);
      if (old) await conn.query('UPDATE barang SET ? WHERE id = ?', [row, id]); else await conn.query('INSERT INTO barang SET ?', row);
      return { ...row, spesifikasi: parseJson(row.spesifikasi) };
    });
    res.json({ barang });
  });
  app.post('/api/barang', saveItem);
  app.patch('/api/barang/:id', saveItem);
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
