import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { peakReserved } from '../backend/loan-rules.js';

const compile = file => ts.transpileModule(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
test('loan dates display day/month/two-digit year without timezone shifts', async () => {
  const { fmtShortDate } = await import(url(compile('../src/utils.ts')));
  assert.equal(fmtShortDate('2026-11-15'), '15/11/26');
  assert.equal(fmtShortDate('2027-01-02'), '02/01/27');
  assert.equal(fmtShortDate(''), '—');
});
test('frontend and backend agree on disjoint, overlapping, cancelled and overdue stock', async () => {
  const { getReservedQuantityForPeriod, getLocalDateString } = await import(url(compile('../src/dateAvailability.ts').replace('../shared/loan-time.js', new URL('../shared/loan-time.js', import.meta.url).href)));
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
test('pickup autofill respects the service window and the future-minute requirement in WIB', async () => {
  const { suggestPickupTime, getLoanScheduleError, getLoanScheduleFieldIssue } = await import(url(compile('../src/dateAvailability.ts').replace('../shared/loan-time.js', new URL('../shared/loan-time.js', import.meta.url).href)));
  const duringService = new Date('2026-12-01T14:27:41+07:00');
  assert.equal(suggestPickupTime('2026-12-01', duringService), '14:28');
  assert.equal(suggestPickupTime('2026-12-02', duringService), '14:27');
  assert.equal(suggestPickupTime('2026-12-02', new Date('2026-12-01T23:00:00+07:00')), '06:00');
  assert.equal(suggestPickupTime('2026-12-01', new Date('2026-12-01T15:29:00+07:00')), '');
  assert.equal(getLoanScheduleError({ tglMulai: '2026-12-01', tglKembali: '2026-12-01', jamAmbil: '14:28', jamKembali: '14:30' }, duringService), null);
  const calendar = { version: 1, weekly: Array(7).fill({ open: '06:00', close: '15:30' }),
    overrides: { '2026-12-02': null, '2026-12-03': { open: '16:00', close: '18:00' } } };
  assert.equal(suggestPickupTime('2026-12-02', duringService, calendar), '');
  assert.equal(suggestPickupTime('2026-12-03', duringService, calendar), '16:00');
  assert.match(getLoanScheduleError({ tglMulai: '2026-12-01', tglKembali: '2026-12-02', jamAmbil: '14:28', jamKembali: '14:30' }, duringService, calendar), /TU tutup/);
  assert.equal(getLoanScheduleError({ tglMulai: '2026-12-03', tglKembali: '2026-12-03', jamAmbil: '16:30', jamKembali: '18:00' }, duringService, calendar), null);
  const schedule = { tglMulai: '2026-12-01', tglKembali: '2026-12-01', jamAmbil: '14:28', jamKembali: '14:30' };
  assert.equal(getLoanScheduleFieldIssue({ ...schedule, tglMulai: '' }, duringService, calendar)?.id, 'tgl_mulai');
  assert.equal(getLoanScheduleFieldIssue({ ...schedule, jamAmbil: '' }, duringService, calendar)?.id, 'jam_ambil');
  assert.equal(getLoanScheduleFieldIssue({ ...schedule, tglKembali: '2026-12-02' }, duringService, calendar)?.id, 'tgl_kembali');
  assert.equal(getLoanScheduleFieldIssue({ ...schedule, jamKembali: '' }, duringService, calendar)?.id, 'jam_kembali');
  assert.equal(getLoanScheduleFieldIssue(schedule, new Date('2026-12-01T15:29:00+07:00'), calendar)?.id, 'tgl_mulai');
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
test('dashboard prioritizes an overdue return and never offers pickup on a closed service day', async () => {
  const code = compile('../src/borrowerDashboard.ts')
    .replace('../shared/loan-time.js', new URL('../shared/loan-time.js', import.meta.url).href);
  const { getDashboardTask } = await import(url(code));
  const clock = { date: '2026-12-08', time: '09:30' };
  const weekly = Array(7).fill({ open: '06:00', close: '15:30' });
  const open = { version: 1, weekly, overrides: {} };
  const closed = { version: 2, weekly, overrides: { '2026-12-08': null } };
  const base = { tgl_mulai: '2026-12-08', jam_ambil: '09:00', tgl_kembali_rencana: '2026-12-09', jam_kembali: '13:00' };
  const approved = { ...base, id: 'pickup', status: 'disetujui' };
  const uploaded = { ...approved, bukti_pengambilan: 'application/pdf', verifikasi_bukti: { status: 'menunggu_verifikasi' } };
  const pickup = { ...uploaded, verifikasi_bukti: { status: 'terverifikasi' } };
  const overdue = { ...base, id: 'overdue', status: 'terlambat', tgl_kembali_rencana: '2026-12-07' };
  assert.deepEqual(getDashboardTask([pickup, overdue], clock, open), { loan: overdue, kind: 'return' });
  assert.deepEqual(getDashboardTask([pickup], clock, open), { loan: pickup, kind: 'pickup' });
  assert.deepEqual(getDashboardTask([approved], clock, open), { loan: approved, kind: 'proof' });
  assert.deepEqual(getDashboardTask([uploaded], clock, open), { loan: uploaded, kind: 'review' });
  assert.deepEqual(getDashboardTask([pickup], clock, closed), { loan: pickup, kind: 'review' });
  const legacy = { ...pickup, jam_ambil: null, surat_waktu_mulai: '09:00' };
  const laterOpening = { ...open, overrides: { '2026-12-08': { open: '07:00', close: '15:30' } } };
  assert.deepEqual(getDashboardTask([legacy], clock, laterOpening), { loan: legacy, kind: 'pickup' });
});
test('browser cache only accepts server writes; account isolation and refresh races', async () => {
  const storage = new Map([['sipinjam_users', '[{"password":"legacy"}]']]);
  globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
  globalThis.window = new EventTarget();
  window.setTimeout = setTimeout; window.clearTimeout = clearTimeout;
  const apiUrl = url(compile('../src/data/api.ts'));
  const db = await import(url(compile('../src/data/db.ts')
    .replace(/from ['"]\.\/api['"]/g, `from '${apiUrl}'`)
    .replace('../../shared/loan-time.js', new URL('../shared/loan-time.js', import.meta.url).href)));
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

test('loan draft survives reload per account and preserves a pending submission ID', async () => {
  const storage = new Map();
  globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
  const source = compile('../src/loanDraft.ts');
  const draft = await import(url(source));
  const fields = {
    tglMulai: '2026-12-01', tglKembali: '2026-12-02', keperluan: 'Rapat kelas', organisasiId: 'kelas', ekstraNama: '',
    kelasId: 'XI-A', catatan: '', suratNamaKegiatan: 'Rapat', suratWaktuMulai: '08:00', suratWaktuSelesai: '10:00',
    suratTempat: 'Sekolah', suratKetua: '', personId: 'guru-1', hasPembinaApproval: false,
  };
  assert.equal(draft.writeLoanDraft('a', fields, { id: 'retry-submission-1', peminjam_id: 'a', items: [{ barang_id: 'B', jumlah: 2 }], surat_nis_ketua: 'private-id' }), true);
  const reloaded = await import(url(source + '\n// Simulate a new form instance'));
  assert.deepEqual(reloaded.readLoanDraft('a').fields, fields);
  assert.equal(reloaded.readLoanDraft('a').pending.id, 'retry-submission-1');
  assert.equal(reloaded.readLoanDraft('a').pending.surat_nis_ketua, '');
  assert.equal(reloaded.readLoanDraft('b'), null);
  reloaded.clearLoanDraft('a');
  assert.equal(reloaded.readLoanDraft('a'), null);
});

test('CSV neutralizes formula prefixes and preserves normal text', async () => {
  const { spreadsheetText } = await import(url(compile('../src/csvSafety.ts')));
  for(const v of ['=1+1','+SUM(A1:A2)','-1+2','@SUM(A1)',' \t=1','\r=1','\n=1'])assert.ok(spreadsheetText(v).startsWith("'"));
  assert.equal(spreadsheetText('Siswa A'),'Siswa A');assert.equal(spreadsheetText(5),'5');
});
