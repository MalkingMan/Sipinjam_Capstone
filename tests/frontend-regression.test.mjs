import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { peakReserved } from '../backend/loan-rules.js';

const compile = file => ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
test('frontend and backend agree on disjoint, overlapping, cancelled and overdue stock', async () => {
  const { getReservedQuantityForPeriod, getLocalDateString } = await import(url(compile('../src/dateAvailability.ts')));
  const now = getLocalDateString();
  const loan = (id, start, end, jumlah, status = 'disetujui') => ({ id, status, tgl_mulai: start, tgl_kembali_rencana: end, items: [{ barang_id: 'B', jumlah }] });
  const scenarios = [
    ['2030-01-01', '2030-01-03', [loan('1', '2030-01-01', '2030-01-01', 6), loan('2', '2030-01-03', '2030-01-03', 6)], 6],
    ['2030-01-01', '2030-01-03', [loan('1', '2030-01-01', '2030-01-02', 6), loan('2', '2030-01-02', '2030-01-03', 4)], 10],
    ['2030-01-01', '2030-01-03', [loan('1', '2030-01-01', '2030-01-02', 6, 'dibatalkan')], 0],
    [now, now, [loan('1', '2020-01-01', '2020-01-02', 10, 'terlambat')], 10],
  ];
  for (const [start, end, loans, expected] of scenarios) {
    assert.equal(getReservedQuantityForPeriod('B', start, end, loans), expected);
    assert.equal(peakReserved('B', start, end, loans), expected);
  }
});
test('navigation preserves valid deep links and rejects invalid/admin-only pages', async () => {
  const { normalizeTab } = await import(url(compile('../src/navigation.ts')));
  assert.equal(normalizeTab('katalog', 'siswa'), 'katalog');
  assert.equal(normalizeTab('cetak_surat_PJM-123', 'siswa'), 'cetak_surat_PJM-123');
  assert.equal(normalizeTab('main-content', 'siswa'), 'dashboard');
  assert.equal(normalizeTab('unknown', 'admin'), 'dashboard');
  assert.equal(normalizeTab('admin_inventaris', 'siswa'), 'dashboard');
  assert.equal(normalizeTab('admin_inventaris', 'admin'), 'admin_inventaris');
});
test('browser cache only accepts server writes; account isolation and refresh races', async () => {
  const storage = new Map([['sipinjam_users', '[{"password":"legacy"}]']]);
  globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
  globalThis.window = new EventTarget();
  window.setTimeout = setTimeout; window.clearTimeout = clearTimeout;
  const apiUrl = url(compile('../src/data/api.ts'));
  const db = await import(url(compile('../src/data/db.ts').replace(/from ['"]\.\/api['"]/g, `from '${apiUrl}'`)));
  assert.equal(storage.has('sipinjam_users'), false);
  storage.set('sipinjam_current_user', '{"id":"forged","role":"admin"}');
  assert.equal(db.getCurrentUser(), null);
  db.saveDaftarPinjam([{ barang_id: 'B', jumlah: 2 }], 'a');
  db.saveDaftarPinjam([{ barang_id: 'C', jumlah: 1 }], 'b');
  assert.equal(db.getDaftarPinjam('a')[0].barang_id, 'B');
  assert.equal(db.getDaftarPinjam('b')[0].barang_id, 'C');
  db.setCurrentUser({ id: 'a', role: 'siswa' });
  const response = data => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const bootstrap = { users: [], kategori: [], barang: [], peminjaman: [], pengaturan: null };
  globalThis.fetch = async () => response(bootstrap);
  assert.equal(await db.hydrateFromBackend(), true);
  globalThis.fetch = async () => { throw new Error('offline'); };
  await assert.rejects(db.createLoan({ id: 'failed', items: [] }));
  assert.equal(db.getPeminjaman().length, 0, 'failed write must not create local reservations');
  const loan = { id: 'confirmed', kode: 'PJM-1', items: [] };
  globalThis.fetch = async (path, init) => {
    assert.equal(init.credentials, 'include');
    if (init.method === 'POST') return response({ loan });
    throw new Error('refresh offline');
  };
  assert.equal((await db.createLoan(loan)).loan.id, 'confirmed');
  assert.equal(db.getPeminjaman()[0].id, 'confirmed', 'acknowledged save survives failed refetch');
  let release;
  globalThis.fetch = () => new Promise(resolve => { release = resolve; });
  const stale = db.hydrateFromBackend();
  db.clearSessionData(); db.setCurrentUser({ id: 'b', role: 'siswa' });
  release(response({ ...bootstrap, peminjaman: [loan] }));
  assert.equal(await stale, false);
  assert.equal(db.getPeminjaman().length, 0, 'in-flight account A response cannot populate account B');
  assert.equal(db.getDaftarPinjam('a')[0].jumlah, 2);
});
