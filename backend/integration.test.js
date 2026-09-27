import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { randomUUID } from 'node:crypto';
import { createApp } from './app.js';
import { peakReserved, today } from './loan-rules.js';
dotenv.config();

test('stock counts simultaneous reservations and holds overdue physical loans', () => {
  const loan = (id, start, end, qty, status = 'disetujui') => ({ id, status, tgl_mulai: start, tgl_kembali_rencana: end, items: [{ barang_id: 'B', jumlah: qty }] });
  assert.equal(peakReserved('B', '2030-01-01', '2030-01-03', [loan('a', '2030-01-01', '2030-01-01', 6), loan('b', '2030-01-03', '2030-01-03', 6)]), 6);
  assert.equal(peakReserved('B', '2030-01-03', '2030-01-04', [loan('a', '2030-01-01', '2030-01-02', 10, 'terlambat')], undefined, '2030-01-03'), 10);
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
    server = createApp(pool).listen(0, '127.0.0.1');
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
    const body = (jumlah = 3) => ({ id: randomUUID(), tgl_mulai: today(), tgl_kembali_rencana: today(), kategori_kegiatan: 'kelas', keperluan: 'Kegiatan uji', items: [{ barang_id: barang.id, jumlah }] });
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
      const approved = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'approve', version: active.version });
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'deliver', version: active.version }, 409);
      const delivered = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'deliver', version: approved.loan.version });
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'return', version: delivered.loan.version, items: [{ barang_id: barang.id, kondisi_kembali: 'invalid' }] }, 400);
      const [[before]] = await pool.query('SELECT stok_total FROM barang WHERE id = ?', [barang.id]); assert.equal(before.stok_total, 5);
      const returned = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'return', version: delivered.loan.version, items: [{ barang_id: barang.id, kondisi_kembali: 'hilang', catatan_kondisi: 'Dicatat' }] });
      assert.equal(returned.loan.status, 'selesai');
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
      const approved = (await request('admin', `/peminjaman/${created.id}/action`, 'POST', { action: 'approve', version: created.version })).loan;
      const delivered = (await request('admin', `/peminjaman/${created.id}/action`, 'POST', { action: 'deliver', version: approved.version })).loan;
      const conditions = delivered.items.map((i, n) => ({ barang_id: i.barang_id, kondisi_kembali: n ? 'invalid' : 'hilang' }));
      await request('admin', `/peminjaman/${created.id}/action`, 'POST', { action: 'return', version: delivered.version, items: conditions }, 400);
      const [goods] = await pool.query('SELECT stok_total FROM barang WHERE id IN (?, ?)', [one.id, two.id]);
      assert.deepEqual(goods.map(g => g.stok_total), [2, 2]);
      const [items] = await pool.query('SELECT kondisi_kembali FROM peminjaman_items WHERE peminjaman_id = ?', [created.id]);
      assert.ok(items.every(i => i.kondisi_kembali === null));
      const [[loan]] = await pool.query('SELECT status FROM peminjaman WHERE id = ?', [created.id]);
      assert.equal(loan.status, 'dipinjam');
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (pool) await pool.end();
    // Only the test database created by this exact run is removed.
    await setup.query(`DROP DATABASE IF EXISTS \`${name}\``);
    await setup.end();
  }
});
