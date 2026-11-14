import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { randomUUID } from 'node:crypto';
import { createApp } from './app.js';
import { peakReserved, today, validateRequest, physicalAvailable } from './loan-rules.js';
dotenv.config();

test('stock counts simultaneous reservations and holds overdue physical loans', () => {
  const loan = (id, start, end, qty, status = 'disetujui') => ({ id, status, tgl_mulai: start, tgl_kembali_rencana: end, items: [{ barang_id: 'B', jumlah: qty }] });
  assert.equal(peakReserved('B', '2030-01-01', '2030-01-03', [loan('a', '2030-01-01', '2030-01-01', 6), loan('b', '2030-01-03', '2030-01-03', 6)]), 6);
  assert.equal(peakReserved('B', '2030-01-03', '2030-01-04', [loan('a', '2030-01-01', '2030-01-02', 10, 'terlambat')], undefined, '2030-01-03'), 10);
  assert.equal(physicalAvailable({ id: 'B', stok_total: 10 }, [loan('a', '2020-01-01', '2020-01-02', 3, 'terlambat')]), 7);
  assert.equal(physicalAvailable({ id: 'B', stok_total: 10 }, [loan('a', '2020-01-01', '2020-01-02', 3, 'selesai')]), 10);
});

test('loan hours, category and extracurricular selection are validated', () => {
  const base = { tgl_mulai: today(), tgl_kembali_rencana: today(), surat_waktu_mulai: '06:00', surat_waktu_selesai: '15:30', kategori_kegiatan: 'kelas', keperluan: 'Kegiatan kelas', items: [{ barang_id: 'B', jumlah: 1 }], surat_nama_kegiatan: 'Belajar', surat_tempat: 'Sekolah', surat_ketua_panitia: 'Ketua', surat_nis_ketua: '123', surat_tanggal_kegiatan: today() };
  const user = { role: 'siswa' };
  const now = new Date(today() + 'T05:00:00+07:00');
  assert.doesNotThrow(() => validateRequest(base, user, now));
  assert.doesNotThrow(() => validateRequest({ ...base, surat_identitas_jenis: 'nip', surat_nis_ketua: '198001011234567890' }, user, now));
  assert.throws(() => validateRequest({ ...base, surat_identitas_jenis: 'nip', surat_nis_ketua: '123' }, user, now), /18 digit/);
  assert.doesNotThrow(() => validateRequest({ ...base, surat_identitas_jenis: 'lainnya', surat_nis_ketua: '' }, user, now));
  assert.doesNotThrow(() => validateRequest({ ...base, surat_identitas_jenis: 'nis' }, { role: 'guru' }, now));
  assert.throws(() => validateRequest(base, user, new Date(today() + 'T21:00:00+07:00')), /sudah tutup/);
  assert.throws(() => validateRequest({ ...base, surat_waktu_mulai: '07:00' }, user, new Date(today() + 'T08:00:00+07:00')), /sudah lewat/);
  assert.throws(() => validateRequest({ ...base, surat_waktu_mulai: '05:59' }, user), /06.00/);
  assert.throws(() => validateRequest({ ...base, surat_waktu_selesai: '15:31' }, user), /15.30/);
  assert.throws(() => validateRequest({ ...base, kategori_kegiatan: 'pribadi' }, user, now), /Kategori/);
  assert.throws(() => validateRequest({ ...base, kategori_kegiatan: 'ekskul', ekstra_nama: 'Tidak Ada' }, user, now), /ekstrakurikuler/);
});

test('real MySQL: sessions, concurrent stock, transitions, rollback, history and letters', async t => {
  // An exclusively generated disposable database. Never runs writes against DB_NAME.
  const name = `sipinjam_test_${randomUUID().replaceAll('-', '')}`;
  assert.match(name, /^sipinjam_test_[a-f0-9]{32}$/);
  const options = { host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', dateStrings: true };
  const setup = await mysql.createConnection({ ...options, multipleStatements: true });
  let pool, server;
  try {
    await setup.query(`CREATE DATABASE \`${name}\``);
    await setup.query(`USE \`${name}\``);
    const schema = (await readFile(new URL('./schema.sql', import.meta.url), 'utf8')).replace(/^CREATE DATABASE[^;]+;\s*USE[^;]+;/, '');
    await setup.query(schema);
    // Exercise additive migration against old tables and re-run it for idempotency.
    for (const table of ['barang', 'peminjaman', 'pengaturan_surat']) await setup.query(`ALTER TABLE ${table} DROP COLUMN version`);
    await setup.query('ALTER TABLE peminjaman_items DROP COLUMN barang_nama, DROP COLUMN barang_kode');
    const previousDb = process.env.DB_NAME;
    process.env.DB_NAME = name;
    try { await import('./migrate-schema.js?first'); await import('./migrate-schema.js?second'); }
    finally { if (previousDb === undefined) delete process.env.DB_NAME; else process.env.DB_NAME = previousDb; }
    pool = mysql.createPool({ ...options, database: name });
    await pool.query("INSERT INTO users (id,nis_nip,nama,role,kelas_jabatan,email,organisasi,password) VALUES ('admin','1','TU','admin','TU','tu@example.test','TU','test-password'), ('a','2','Siswa A','siswa','XI','a@example.test','OSIS','test-password'), ('b','3','Siswa B','siswa','XI',NULL,NULL,'test-password')");
    server = createApp(pool, { now: () => new Date(today() + 'T05:00:00+07:00') }).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const cookies = {};
    async function request(actor, path, method = 'GET', body, expected = 200) {
      const response = await fetch(base + '/api' + path, { method, headers: { 'Content-Type': 'application/json', 'X-Sipinjam-Request': '1', ...(cookies[actor] ? { Cookie: cookies[actor] } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      const result = await response.json();
      assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`);
      if (response.headers.get('set-cookie')) cookies[actor] = response.headers.get('set-cookie').split(';')[0];
      return result;
    }
    await t.test('anonymous and role enforcement; cookies and logout', async () => {
      await request('guest', '/bootstrap', 'GET', undefined, 401);
      await request('guest', '/users', 'PUT', [], 401);
      for (const [actor, nis_nip] of [['admin', '1'], ['a', '2'], ['b', '3']]) await request(actor, '/login', 'POST', { nis_nip, password: 'test-password' });
      await request('a', '/barang', 'POST', {}, 403);
      await request('a', '/users/b', 'PATCH', { nama: 'Changed' }, 403);
      await request('admin', '/peminjaman', 'PUT', [], 404);
      const blocked = await fetch(base + '/api/logout', { method: 'POST', headers: { Cookie: cookies.a, Origin: 'https://untrusted.example' } });
      assert.equal(blocked.status, 403);
    });
    await t.test('registration immediately authenticates the new student without another login', async () => {
      const payload = { nis_nip: '987654321', nama: 'Siswa Baru', kelas_jabatan: 'X IPA 1', password: 'new-student-password', role: 'admin' };
      const registered = await request('new', '/register', 'POST', payload, 201);
      assert.ok(cookies.new?.startsWith('sipinjam_session='));
      assert.equal(registered.user.role, 'siswa');
      assert.equal(registered.user.password, undefined);
      const session = await request('new', '/session');
      assert.equal(session.user.id, registered.user.id);
      const bootstrap = await request('new', '/bootstrap');
      assert.equal(bootstrap.users[0].id, registered.user.id);
      assert.deepEqual(bootstrap.peminjaman, []);
      await request('new', '/barang', 'POST', {}, 403);
      await request('duplicate', '/register', 'POST', payload, 409);
      await request('duplicate', '/session', 'GET', undefined, 401);
      const [[row]] = await pool.query('SELECT COUNT(*) AS total FROM users WHERE nis_nip = ?', [payload.nis_nip]);
      assert.equal(row.total, 1);
      // Cookie remains usable for the same session when the browser reloads.
      assert.equal((await request('new', '/session')).user.id, registered.user.id);
      await request('new', '/logout', 'POST', {});
      await request('new', '/session', 'GET', undefined, 401);
    });
    const { kategori } = await request('admin', '/kategori', 'POST', { nama: 'Elektronik' }, 201);
    const { barang } = await request('admin', '/barang', 'POST', { kode: 'TEST-1', nama: 'Proyektor', kategori_id: kategori.id, foto: '', stok_total: 5, status: 'aktif', lokasi: 'Gudang', deskripsi: 'Unit uji' });
    const classChoice = (await request('admin', '/organisasi-peminjam', 'POST', { kode: 'XI-A', nama: 'XI A', jenis: 'kelas', induk_id: 'kelas', aktif: 1 }, 201)).organisasi;
    const teacherMaster = (await request('admin', '/penanggung-jawab', 'POST', { jenis: 'guru', nama: 'Bu Ayu', nip: '198001011234567890', aktif: 1 },201)).person;
    const trainerMaster = (await request('admin', '/penanggung-jawab', 'POST', { jenis: 'pelatih', nama: 'Pelatih luar sekolah', aktif: 1 },201)).person;
    const body = (jumlah = 3) => ({ id: randomUUID(), penanggung_jawab_id: teacherMaster.id, kelas_id: classChoice.id, tgl_mulai: today(), tgl_kembali_rencana: today(), surat_waktu_mulai: '06:00', surat_waktu_selesai: '15:30', kategori_kegiatan: 'kelas', keperluan: 'Kegiatan uji', items: [{ barang_id: barang.id, jumlah }], surat_nama_kegiatan: 'Belajar', surat_tempat: 'Sekolah', surat_ketua_panitia: 'Ketua', surat_nis_ketua: '123', surat_tanggal_kegiatan: today() });
    let active;
    await t.test('parallel requests cannot overbook or erase each other; retries idempotent', async () => {
      const a = body(), b = body();
      const raw = await Promise.all([['a', a], ['b', b]].map(async ([actor, payload]) => {
        const response = await fetch(base + '/api/peminjaman', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sipinjam-Request': '1', Cookie: cookies[actor] }, body: JSON.stringify(payload) });
        return { actor, payload, status: response.status, result: await response.json() };
      }));
      assert.deepEqual(raw.map(r => r.status).sort(), [201, 409]);
      const winner = raw.find(r => r.status === 201); active = winner.result.loan;
      await request(winner.actor, '/peminjaman', 'POST', winner.payload, 201);
      const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM peminjaman'); assert.equal(count, 1);
      const other = winner.actor === 'a' ? 'b' : 'a';
      const { peminjaman } = await request(other, '/bootstrap');
      assert.equal(peminjaman[0].peminjam_nama, ''); assert.equal(peminjaman[0].surat_nis_ketua, undefined);
      await request(other, `/peminjaman/${active.id}/nomor-surat`, 'POST', {}, 403);
      await request(winner.actor, `/peminjaman/${active.id}/action`, 'POST', { action: 'approve', version: active.version }, 403);
      await request('a', '/peminjaman', 'POST', { ...body(), items: [{ barang_id: barang.id, jumlah: -1 }] }, 400);
    });
    await t.test('inventory edit preserves category and loan items; stale updates rejected', async () => {
      await request('admin', '/kategori', 'POST', { nama: 'Lainnya' }, 201);
      await request('admin', `/barang/${barang.id}`, 'PATCH', { ...barang, nama: 'Nama Baru' });
      await request('admin', `/barang/${barang.id}`, 'PATCH', { ...barang, nama: 'Stale' }, 409);
      const [[row]] = await pool.query('SELECT barang_nama FROM peminjaman_items'); assert.equal(row.barang_nama, 'Proyektor');
      const [[stored]] = await pool.query('SELECT kategori_id FROM barang WHERE id = ?', [barang.id]); assert.equal(stored.kategori_id, kategori.id);
    });
    await t.test('valid transitions and atomic return; failed condition update rolls back', async () => {
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'return', version: active.version, items: [] }, 409);
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'approve', version: active.version }, 409);
      const received = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'confirm_letter', version: active.version });
      const approved = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'approve', version: received.loan.version });
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'deliver', version: active.version }, 409);
      const delivered = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'deliver', version: approved.loan.version });
      const stockOut = (await request('admin', '/bootstrap')).barang.find(b => b.id === barang.id);
      assert.equal(stockOut.stok_tersedia, 2, 'three delivered units reduce physical stock');
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'return', version: delivered.loan.version, items: [{ barang_id: barang.id, kondisi_kembali: 'invalid' }] }, 400);
      const [[before]] = await pool.query('SELECT stok_total FROM barang WHERE id = ?', [barang.id]); assert.equal(before.stok_total, 5);
      const returned = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'return', version: delivered.loan.version, items: [{ barang_id: barang.id, kondisi_kembali: 'hilang', catatan_kondisi: 'Dicatat' }] });
      assert.equal(returned.loan.status, 'selesai');
      assert.equal(returned.loan.tgl_kembali_aktual, today());
      assert.equal((await request('admin', '/bootstrap')).barang.find(b => b.id === barang.id).stok_tersedia, 2, 'lost units are not added back');
      const [[after]] = await pool.query('SELECT stok_total,version FROM barang WHERE id = ?', [barang.id]); assert.equal(after.stok_total, 2);
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'return', version: delivered.loan.version, items: [] }, 409);
      await request('admin', `/barang/${barang.id}`, 'DELETE', { version: after.version }, 409);
    });
    await t.test('letter allocation is unique and repeatable; password preserves profile', async () => {
      const letter = { ...body(1), kategori_kegiatan: 'osis', surat_nama_kegiatan: 'Rapat', surat_tanggal_kegiatan: today(), surat_waktu_mulai: '07:00', surat_waktu_selesai: '08:00', surat_tempat: 'Sekolah', surat_ketua_panitia: 'Ketua', surat_nis_ketua: '123' };
      const first = await request('a', '/peminjaman', 'POST', letter, 201);
      const second = await request('b', '/peminjaman', 'POST', { ...letter, id: randomUUID() }, 201);
      const numbers = await Promise.all([request('a', `/peminjaman/${first.loan.id}/nomor-surat`, 'POST', {}), request('b', `/peminjaman/${second.loan.id}/nomor-surat`, 'POST', {})]);
      assert.notEqual(numbers[0].surat_nomor, numbers[1].surat_nomor);
      assert.equal((await request('a', `/peminjaman/${first.loan.id}/nomor-surat`, 'POST', {})).surat_nomor, numbers[0].surat_nomor);
      await request('admin', `/peminjaman/${first.loan.id}/action`, 'POST', { action: 'approve', version: first.loan.version }, 409);
      const snapshot = (await request('admin', '/bootstrap')).peminjaman.find(l => l.id === first.loan.id);
      const confirmed = await request('admin', `/peminjaman/${first.loan.id}/action`, 'POST', { action: 'confirm_letter', version: snapshot.version });
      const approved = await request('admin', `/peminjaman/${first.loan.id}/action`, 'POST', { action: 'approve', version: confirmed.loan.version });
      assert.equal(approved.loan.status, 'disetujui');
      const other = (await request('b', '/bootstrap')).peminjaman.find(l => l.id === second.loan.id);
      await request('b', `/peminjaman/${second.loan.id}/action`, 'POST', { action: 'cancel', version: other.version });
      await request('admin', `/peminjaman/${second.loan.id}/action`, 'POST', { action: 'approve', version: other.version }, 409);
      const settings = (await request('admin', '/bootstrap')).pengaturan;
      await request('admin', '/pengaturan-surat', 'PUT', { ...settings, version: settings.version - 1 }, 409);
      await request('admin', '/pengaturan-surat', 'PUT', { ...settings, surat_counter: 1 }, 400);
      const updated = await request('a', '/users/a', 'PATCH', { password_lama: 'test-password', password_baru: 'changed-password' });
      assert.equal(updated.user.email, 'a@example.test'); assert.equal(updated.user.organisasi, 'OSIS');
      await request('a', '/logout', 'POST', {});
      await request('a', '/bootstrap', 'GET', undefined, 401);
    });
    await t.test('return failure after updating the first item rolls back every write', async () => {
      await request('a', '/login', 'POST', { nis_nip: '2', password: 'changed-password' });
      const one = (await request('admin', '/barang', 'POST', { ...barang, id: undefined, kode: 'ROLL-1', stok_total: 2 })).barang;
      const two = (await request('admin', '/barang', 'POST', { ...barang, id: undefined, kode: 'ROLL-2', stok_total: 2 })).barang;
      const created = (await request('a', '/peminjaman', 'POST', { ...body(1), items: [{ barang_id: one.id, jumlah: 1 }, { barang_id: two.id, jumlah: 1 }] }, 201)).loan;
      const received = (await request('admin', `/peminjaman/${created.id}/action`, 'POST', { action: 'confirm_letter', version: created.version })).loan;
      const approved = (await request('admin', `/peminjaman/${created.id}/action`, 'POST', { action: 'approve', version: received.version })).loan;
      const delivered = (await request('admin', `/peminjaman/${created.id}/action`, 'POST', { action: 'deliver', version: approved.version })).loan;
      const conditions = delivered.items.map((i, n) => ({ barang_id: i.barang_id, kondisi_kembali: n ? 'invalid' : 'hilang' }));
      await request('admin', `/peminjaman/${created.id}/action`, 'POST', { action: 'return', version: delivered.version, items: conditions }, 400);
      const [goods] = await pool.query('SELECT stok_total FROM barang WHERE id IN (?, ?)', [one.id, two.id]);
      assert.deepEqual(goods.map(g => g.stok_total), [2, 2]);
      const [items] = await pool.query('SELECT kondisi_kembali FROM peminjaman_items WHERE peminjaman_id = ?', [created.id]);
      assert.ok(items.every(i => i.kondisi_kembali === null));
      const [[loan]] = await pool.query('SELECT status FROM peminjaman WHERE id = ?', [created.id]);
      assert.equal(loan.status, 'dipinjam');
      await request('admin', `/peminjaman/${created.id}/action`, 'POST', { action: 'return', version: delivered.version, items: delivered.items.map(i => ({ barang_id: i.barang_id, kondisi_kembali: 'baik' })) });
      const refreshed = (await request('admin', '/bootstrap')).barang;
      assert.equal(refreshed.find(b => b.id === one.id).stok_tersedia, 2);
      assert.equal(refreshed.find(b => b.id === two.id).stok_tersedia, 2);
      const [[restored]] = await pool.query('SELECT stok_tersedia FROM barang WHERE id = ?', [one.id]);
      assert.equal(restored.stok_tersedia, 2, 'received units restore persisted physical stock');
    });
    await t.test('admin corrects expired pickup with dates, audit and atomic stock effects', async () => {
      const yesterday = new Date(today() + 'T12:00:00Z'); yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const oldDate = yesterday.toISOString().slice(0, 10);
      const good = (await request('admin', '/barang', 'POST', { ...barang, id: undefined, kode: 'CORRECT-1', stok_total: 5 })).barang;
      const second = (await request('admin', '/barang', 'POST', { ...barang, id: undefined, kode: 'CORRECT-2', stok_total: 5 })).barang;
      async function expired(items = [{ barang_id: good.id, jumlah: 1 }]) {
        const created = (await request('a', '/peminjaman', 'POST', { ...body(1), items }, 201)).loan;
        const received = (await request('admin', `/peminjaman/${created.id}/action`, 'POST', { action: 'confirm_letter', version: created.version })).loan;
        const approved = (await request('admin', `/peminjaman/${created.id}/action`, 'POST', { action: 'approve', version: received.version })).loan;
        await pool.query('UPDATE peminjaman SET tgl_mulai = ?, tgl_kembali_rencana = ? WHERE id = ?', [oldDate, oldDate, created.id]);
        return approved;
      }
      const open = await expired();
      const endpoint = `/peminjaman/${open.id}/koreksi-pengambilan`;
      const payload = { version: open.version, hasil: 'belum_kembali', alasan: 'Petugas lupa mencatat penyerahan.', tgl_ambil_aktual: oldDate };
      await request('a', endpoint, 'POST', payload, 403);
      await request('admin', endpoint, 'POST', { ...payload, version: 0 }, 409);
      await request('admin', endpoint, 'POST', { ...payload, alasan: '' }, 400);
      await request('admin', endpoint, 'POST', { ...payload, tgl_ambil_aktual: '2099-01-01' }, 400);
      await request('admin', `/peminjaman/${open.id}/action`, 'POST', { action: 'deliver', version: open.version }, 409);
      const corrected = (await request('admin', endpoint, 'POST', payload)).loan;
      assert.equal(corrected.status, 'terlambat');
      assert.equal(corrected.tgl_ambil_aktual, oldDate);
      assert.equal(corrected.tgl_kembali_rencana, oldDate);
      assert.equal(corrected.koreksi_pengambilan.petugas_id, 'admin');
      assert.equal(corrected.koreksi_pengambilan.alasan, payload.alasan);
      assert.ok(corrected.koreksi_pengambilan.dicatat_pada);
      assert.equal((await request('admin', '/bootstrap')).barang.find(b => b.id === good.id).stok_tersedia, 4);
      await request('admin', endpoint, 'POST', payload, 409);

      const closed = await expired([{ barang_id: good.id, jumlah: 1 }, { barang_id: second.id, jumlah: 1 }]);
      const closePath = `/peminjaman/${closed.id}/koreksi-pengambilan`;
      const closePayload = { ...payload, version: closed.version, hasil: 'sudah_kembali', tgl_kembali_aktual: oldDate, items: [{ barang_id: good.id, kondisi_kembali: 'hilang' }, { barang_id: second.id, kondisi_kembali: 'invalid' }] };
      await request('admin', closePath, 'POST', closePayload, 400);
      const [[unchanged]] = await pool.query('SELECT stok_total FROM barang WHERE id = ?', [good.id]);
      assert.equal(unchanged.stok_total, 5, 'failure on second condition rolls back first loss');
      const completed = (await request('admin', closePath, 'POST', { ...closePayload, items: closed.items.map(i => ({ barang_id: i.barang_id, kondisi_kembali: 'baik' })) })).loan;
      assert.equal(completed.status, 'selesai');
      assert.equal(completed.tgl_kembali_aktual, oldDate);
      assert.equal((await request('admin', '/bootstrap')).barang.find(b => b.id === good.id).stok_tersedia, 4);

      const never = await expired();
      const neverPath = `/peminjaman/${never.id}/koreksi-pengambilan`;
      const notPicked = (await request('admin', neverPath, 'POST', { version: never.version, hasil: 'tidak_diambil', alasan: 'Peminjam membatalkan kegiatan dan tidak mengambil barang.' })).loan;
      assert.equal(notPicked.status, 'tidak_diambil');
      assert.equal(notPicked.tgl_ambil_aktual, null);
      assert.equal(notPicked.tgl_kembali_aktual, null);
      assert.equal((await request('admin', '/bootstrap')).barang.find(b => b.id === good.id).stok_tersedia, 4);
      await request('admin', neverPath, 'POST', { version: notPicked.version, hasil: 'belum_kembali', alasan: 'Ulang' }, 409);
    });
    await t.test('organization registry controls dropdowns and preserves historical borrower codes', async () => {
      await request('a', '/peminjaman', 'POST', { ...body(1), kelas_id: '' }, 400);
      await request('admin', `/organisasi-peminjam/${classChoice.id}`, 'DELETE', { version: classChoice.version }, 409);
      const unused = (await request('admin', '/organisasi-peminjam', 'POST', { kode: 'X-B', nama: 'X B', jenis: 'kelas', induk_id: 'kelas', aktif: 1 }, 201)).organisasi;
      await request('a', `/organisasi-peminjam/${unused.id}`, 'DELETE', { version: unused.version }, 403);
      await request('admin', `/organisasi-peminjam/${unused.id}`, 'DELETE', { version: unused.version });
      assert.equal((await request('admin', '/bootstrap')).organisasi.some(o => o.id === unused.id), false);
      const path = '/organisasi-peminjam';
      const input = { kode: 'MPK', nama: 'Majelis Perwakilan Kelas', jenis: 'osis', induk_id: null, aktif: 1 };
      await request('a', path, 'POST', input, 403);
      const org = (await request('admin', path, 'POST', input, 201)).organisasi;
      await request('admin', path, 'POST', input, 409);
      await request('admin', path, 'POST', { ...input, kode: 'bad/code' }, 400);
      const good = (await request('admin', '/barang', 'POST', { ...barang, id: undefined, kode: 'ORG-TEST', stok_total: 5 })).barang;
      const letter = { ...body(1), organisasi_id: org.id, kategori_kegiatan: 'kelas', items: [{ barang_id: good.id, jumlah: 1 }], surat_nama_kegiatan: 'Rapat MPK', surat_tanggal_kegiatan: today(), surat_tempat: 'Sekolah', surat_ketua_panitia: 'Ketua', surat_nis_ketua: '123' };
      const loan = (await request('a', '/peminjaman', 'POST', letter, 201)).loan;
      assert.equal(loan.kategori_kegiatan, 'osis', 'server derives workflow from registry');
      assert.equal(loan.organisasi_kode, 'MPK');
      assert.equal(loan.organisasi_nama, input.nama);
      await request('admin', `${path}/${org.id}`, 'PATCH', { ...org, kode: 'MPK2', nama: 'Nama baru', aktif: 0 });
      await request('admin', `${path}/${org.id}`, 'PATCH', { ...org, kode: 'STALE' }, 409);
      const number = await request('a', `/peminjaman/${loan.id}/nomor-surat`, 'POST', {});
      assert.match(number.surat_nomor, /\/MPK\//);
      await request('a', '/peminjaman', 'POST', { ...letter, id: randomUUID() }, 400);
      const extra = (await request('admin', path, 'POST', { kode: 'ROBOT', nama: 'Robotika', jenis: 'ekskul', induk_id: 'ekskul', aktif: 1 }, 201)).organisasi;
      const childLoan = (await request('a', '/peminjaman', 'POST', { ...letter, id: randomUUID(), organisasi_id: 'ekskul', ekstra_id: extra.id, penanggung_jawab_id: trainerMaster.id }, 201)).loan;
      assert.equal(childLoan.ekstra_nama, 'Robotika');
      assert.equal(childLoan.organisasi_kode, 'ROBOT');
      const teacher = { ...classChoice, pj_nama: 'Bu Ayu', pj_identitas: '198001011234567890', pj_jenis: 'nip' };
      const savedClass = (await request('admin', `/organisasi-peminjam/${classChoice.id}`, 'PATCH', teacher)).organisasi;
      assert.equal(savedClass.pj_nama, 'Bu Ayu');
      assert.equal(savedClass.pj_jenis, 'nip');
      const teacherLoan = (await request('a', '/peminjaman', 'POST', { ...letter, id: randomUUID(), organisasi_id: 'kelas', kelas_id: classChoice.id, surat_ketua_panitia: teacher.pj_nama, surat_nis_ketua: teacher.pj_identitas, surat_identitas_jenis: 'nip' }, 201)).loan;
      assert.equal(teacherLoan.peminjam_role, 'siswa');
      assert.equal(teacherLoan.surat_identitas_jenis, 'nip');
      await request('admin', `/organisasi-peminjam/${classChoice.id}`, 'PATCH', { ...savedClass, pj_nama: 'Guru baru' });
      const historyTeacher = (await request('a', '/bootstrap')).peminjaman.find(l => l.id === teacherLoan.id);
      assert.equal(historyTeacher.surat_ketua_panitia, 'Bu Ayu');
      const trainerLoan = (await request('a', '/peminjaman', 'POST', { ...letter, id: randomUUID(), organisasi_id: 'ekskul', ekstra_id: extra.id, penanggung_jawab_id: trainerMaster.id, surat_ketua_panitia: 'Nama palsu', surat_nis_ketua: '123', surat_identitas_jenis: 'nip' }, 201)).loan;
      assert.equal(trainerLoan.surat_nis_ketua, '');
      assert.equal(trainerLoan.surat_identitas_jenis, 'lainnya');
      assert.equal(trainerLoan.surat_ketua_panitia, trainerMaster.nama);
      await request('a', '/penanggung-jawab', 'POST', { jenis:'guru',nama:'Tidak boleh',nip:'198001011234567891',aktif:1 },403);
      await request('admin','/penanggung-jawab','POST',{ jenis:'guru',nama:'Guru salah',nip:'123',aktif:1 },400);
      await request('admin',`/penanggung-jawab/${teacherMaster.id}`,'DELETE',{ version:teacherMaster.version },409);
      const updatedPerson = (await request('admin',`/penanggung-jawab/${teacherMaster.id}`,'PATCH',{ ...teacherMaster,nama:'Guru berubah',aktif:0 })).person;
      await request('admin',`/penanggung-jawab/${teacherMaster.id}`,'PATCH',{ ...teacherMaster,nama:'Usang' },409);
      await request('a','/peminjaman','POST',{ ...body(1),id:randomUUID() },400);
      assert.equal((await request('a','/bootstrap')).penanggung_jawab.some(p=>p.id===updatedPerson.id),false);
      assert.equal((await request('a','/bootstrap')).peminjaman.find(l=>l.id===teacherLoan.id).surat_ketua_panitia,'Bu Ayu');
      const unusedPerson = (await request('admin','/penanggung-jawab','POST',{ jenis:'pelatih',nama:'Belum dipakai',nip:'diabaikan',aktif:1 },201)).person;
      assert.equal(unusedPerson.nip,null);
      await request('admin',`/penanggung-jawab/${unusedPerson.id}`,'DELETE',{ version:unusedPerson.version });
      assert.equal((await request('a', '/bootstrap')).organisasi.some(o => o.id === org.id), false);
      assert.equal((await request('admin', '/bootstrap')).organisasi.some(o => o.id === org.id), true);
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (pool) await pool.end();
    // Only the test database created by this exact run is removed.
    await setup.query(`DROP DATABASE IF EXISTS \`${name}\``);
    await setup.end();
  }
});
