import { passwordHash } from './identity.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { randomUUID } from 'node:crypto';
import { createApp } from './app.js';
import { peakReserved, today, validateRequest, physicalAvailable } from './loan-rules.js';
import { pickupProofType } from './pickup-proof.js';
import { reservationPeak } from '../shared/loan-time.js';
dotenv.config();

const pdfHeaderOnly = Buffer.from('%PDF-1.7\n%%EOF\n');
const pngProof = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
const jpegProof = Buffer.from('/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAEAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AI8AZiL/2Q==', 'base64');

function samplePdf(pageCount = 1, scan = null) {
  const content = scan ? 'q\n100 0 0 100 0 0 cm\n/Scan Do\nQ\n' : '0.2 w\n10 10 80 20 re S\n';
  const resources = scan ? ` /Resources << /XObject << /Scan ${pageCount + 4} 0 R >> >>` : '';
  const pages = Array.from({ length: pageCount }, () => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 3 0 R${resources} >>`);
  const kids = pages.map((_, index) => `${index + 4} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`,
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    ...pages,
  ];
  if (scan) {
    objects.push(`<< /Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${scan.length} >>\nstream\n${scan.toString('latin1')}\nendstream`);
  }
  let pdf = '%PDF-1.7\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

test('pickup proof validation rejects header-only and unreadable attachments', async () => {
  assert.equal(await pickupProofType(pdfHeaderOnly), null, 'a PDF signature and EOF marker alone do not define a page');
  assert.equal(await pickupProofType(samplePdf(0)), null, 'a PDF requires at least one page');
  assert.equal(await pickupProofType(samplePdf(21)), null, 'oversized page sets are rejected');
  assert.equal(await pickupProofType(pngProof.subarray(0, 33)), null, 'PNG metadata alone does not contain pixels');
  assert.equal(await pickupProofType(Buffer.from('ffd8ff', 'hex')), null, 'a JPEG magic number alone does not contain pixels');
  assert.equal(await pickupProofType(jpegProof.subarray(0, -2)), null, 'JPEG must have its ending marker');
  assert.equal(await pickupProofType(samplePdf(1, Buffer.from('ffd8ff', 'hex'))), null, 'a corrupt sole scan inside a PDF does not make the document readable');
  assert.equal(await pickupProofType(samplePdf()), 'application/pdf');
  assert.equal(await pickupProofType(samplePdf(2, jpegProof)), 'application/pdf');
  assert.equal(await pickupProofType(pngProof), 'image/png');
  assert.equal(await pickupProofType(jpegProof), 'image/jpeg');
});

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
  assert.doesNotThrow(() => validateRequest({ ...base, kategori_kegiatan: 'osis', surat_nis_ketua: undefined }, user, now));
  assert.throws(() => validateRequest({ ...base, kategori_kegiatan: 'osis', surat_ketua_panitia: '' }, user, now), /Data surat/);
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
    await setup.query("INSERT INTO users (id,nis_nip,nama,role,password) VALUES ('legacyadmin','900','TU lama','admin','legacy-password'),('legacystudent','901','Siswa lama','siswa','legacy-password')");
    // Exercise additive migration against old tables and re-run it for idempotency.
    for (const table of ['barang', 'peminjaman', 'pengaturan_surat']) await setup.query(`ALTER TABLE ${table} DROP COLUMN version`);
    await setup.query('ALTER TABLE peminjaman DROP COLUMN surat_snapshot');
    await setup.query('ALTER TABLE peminjaman_items DROP COLUMN barang_nama, DROP COLUMN barang_kode, DROP COLUMN jumlah_kondisi_kembali');
    const [oldKeys] = await setup.query(`SELECT TABLE_NAME, CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IN ('kategori', 'users', 'barang')
      AND TABLE_NAME IN ('barang', 'peminjaman', 'peminjaman_items')`);
    for (const key of oldKeys) await setup.query('ALTER TABLE ?? DROP FOREIGN KEY ??', [key.TABLE_NAME, key.CONSTRAINT_NAME]);
    await setup.query('ALTER TABLE peminjaman ADD FOREIGN KEY (peminjam_id) REFERENCES users(id) ON DELETE CASCADE');
    await setup.query("INSERT INTO kategori (id, nama) VALUES ('legacy-category', 'Kategori lama')");
    await setup.query("INSERT INTO barang (id, nama, kode, kategori_id) VALUES ('legacy-good', 'Barang lama', 'LEGACY', 'legacy-category')");
    await setup.query(`INSERT INTO peminjaman
      (id, peminjam_id, peminjam_nama, peminjam_role, approver_id, tgl_pengajuan, tgl_mulai, tgl_kembali_rencana, keperluan, kode)
      VALUES ('legacy-loan', 'legacystudent', 'Siswa lama', 'siswa', 'legacyadmin', '2025-01-01', '2025-01-01', '2025-01-01', 'Uji riwayat', 'LEGACY')`);
    await setup.query("INSERT INTO peminjaman_items (peminjaman_id, barang_id, jumlah) VALUES ('legacy-loan', 'legacy-good', 2)");
    const previousDb = process.env.DB_NAME;
    process.env.DB_NAME = name;
    try { await import('./migrate-schema.js?first'); await import('./migrate-schema.js?second'); }
    finally { if (previousDb === undefined) delete process.env.DB_NAME; else process.env.DB_NAME = previousDb; }
    const [legacyUsers]=await setup.query('SELECT * FROM users ORDER BY id');
    assert.equal(legacyUsers.find(u=>u.id==='legacyadmin').account_status,'active');
    assert.equal(legacyUsers.find(u=>u.id==='legacystudent').account_status,'pending');
    assert.ok(legacyUsers.every(u=>u.password.startsWith('scrypt$')));
    const [[preserved]] = await setup.query(`SELECT p.peminjam_id, p.approver_id, i.barang_id, i.jumlah,
      i.jumlah_kondisi_kembali, p.surat_snapshot
      FROM peminjaman p JOIN peminjaman_items i ON i.peminjaman_id = p.id WHERE p.id = 'legacy-loan'`);
    assert.deepEqual(preserved, { peminjam_id: 'legacystudent', approver_id: 'legacyadmin', barang_id: 'legacy-good', jumlah: 2,
      jumlah_kondisi_kembali: null, surat_snapshot: null });
    await assert.rejects(setup.query("DELETE FROM users WHERE id = 'legacystudent'"), { code: 'ER_ROW_IS_REFERENCED_2' });
    await setup.query("DELETE FROM peminjaman WHERE id = 'legacy-loan'");
    await setup.query("DELETE FROM barang WHERE id = 'legacy-good'");
    await setup.query("DELETE FROM kategori WHERE id = 'legacy-category'");
    await setup.query('DELETE FROM users');
    pool = mysql.createPool({ ...options, database: name });
    await pool.query("INSERT INTO users (id,nis_nip,nama,role,kelas_jabatan,email,organisasi,password) VALUES ('admin','1','TU','admin','TU','tu@example.test','TU','test-password'), ('a','2','Siswa A','siswa','XI','a@example.test','OSIS','test-password'), ('b','3','Siswa B','siswa','XI',NULL,NULL,'test-password')");
    await pool.query("UPDATE users SET password=?,registration_submitted=1,account_status='active'",[passwordHash('test-password')]);
    let loanClock = new Date(today() + 'T06:00:00+07:00');
    server = createApp(pool, { now: () => loanClock }).listen(0, '127.0.0.1');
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
    await t.test('pending teacher registration and recovery preserve access controls', async () => {
      const identity={nis_nip:'987654321',nama:'Siswa Baru',kelas_jabatan:'X IPA 1',role:'guru',identity_type:'nis'};
      await request('guest','/register','POST',{nis_nip:'unknown',password:'new-student-password'},409);
      await request('a','/admin/accounts','GET',undefined,403);
      const id=(await request('admin','/admin/accounts','POST',identity,201)).users[0].id;
      await request('admin',`/admin/accounts/${id}/code`,'POST',{identity_verified:true,reason:'Coba aktivasi lama'},400);
      await request('admin',`/admin/accounts/${id}`,'PATCH',{account_status:'active',account_version:1},400);
      const registered=await request('new','/register','POST',{nis_nip:identity.nis_nip,password:'new-student-password',role:'admin',nama:'FORGED'},201);
      assert.match(registered.message,/TU/);
      await request('new','/session','GET',undefined,401);
      await request('new','/login','POST',{nis_nip:identity.nis_nip,password:'new-student-password'},403);
      await request('new','/register','POST',{nis_nip:identity.nis_nip,password:'overwrite-password'},409);
      const u=(await request('admin','/admin/accounts')).users.find(u=>u.id===id);
      assert.equal(u.nama,identity.nama);assert.equal(u.role,'guru');
      await request('a',`/admin/accounts/${id}`,'PATCH',{account_status:'active',account_version:u.account_version},403);
      const approved=await request('admin',`/admin/accounts/${id}`,'PATCH',{account_status:'active',account_version:u.account_version});
      assert.equal(approved.user.nama,identity.nama);assert.equal(approved.user.role,'guru');
      await request('admin',`/admin/accounts/${id}`,'PATCH',{account_status:'inactive',account_version:u.account_version},409);
      await request('new','/login','POST',{nis_nip:identity.nis_nip,password:'new-student-password'});
      await request('new',`/users/${id}`,'PATCH',{nama:'FORGED'},403);
      await request('new',`/users/${id}`,'PATCH',{email:'a@example.test',organisasi:'OSIS'});
      const cleared=await request('new',`/users/${id}`,'PATCH',{email:'',organisasi:''});assert.equal(cleared.user.email,null);
      const second=createApp(pool).listen(0,'127.0.0.1');await new Promise(r=>second.once('listening',r));
      try{const r=await fetch(`http://127.0.0.1:${second.address().port}/api/session`,{headers:{Cookie:cookies.new}});assert.equal(r.status,200);}finally{await new Promise(r=>second.close(r));}
      const reset=await request('admin',`/admin/accounts/${id}/code`,'POST',{identity_verified:true,reason:'Pemilik lupa password'});
      await request('new','/session','GET',undefined,401);
      await request('new','/register','POST',{nis_nip:identity.nis_nip,password:'attacker-password'},409);
      await request('new','/complete-password-reset','POST',{nis_nip:identity.nis_nip,password:'replacement-password',activation_code:reset.code},201);
      const current=(await request('admin','/admin/accounts')).users.find(u=>u.id===id);
      await request('admin',`/admin/accounts/${id}`,'PATCH',{...current,account_status:'inactive'});
      await request('new','/session','GET',undefined,401);
      const before=(await request('admin','/admin/accounts')).users.length;
      await request('admin','/admin/accounts','POST',{rows:[{...identity,nis_nip:'123123'},identity]},409);
      assert.equal((await request('admin','/admin/accounts')).users.length,before);
    });
    await t.test('student activation and TU reset require distinct one-use codes and a personal password', async () => {
      const student={nis_nip:'880001',nama:'Siswa Impor',kelas_jabatan:'X A',role:'siswa',identity_type:'nis'};
      const added=await request('admin','/admin/accounts','POST',student,201);
      assert.equal(added.users[0].account_status,'pending');assert.equal(added.users[0].registration_submitted,0);assert.equal(added.users[0].password,undefined);
      const id=added.users[0].id;
      const accountPath=`/admin/accounts/${id}`;
      const activate=(actor,nis_nip,activation_code,password='643219',status=201)=>request(actor,'/complete-password-reset','POST',{nis_nip,activation_code,password},status);
      assert.deepEqual(added.codes.map(({user_id,nis_nip,nama,purpose,expires_in_hours})=>({user_id,nis_nip,nama,purpose,expires_in_hours})),[{user_id:id,nis_nip:student.nis_nip,nama:student.nama,purpose:'activate',expires_in_hours:72}]);
      await request('imported','/login','POST',{nis_nip:student.nis_nip,password:'123456'},401);
      await request('imported','/login','POST',{nis_nip:student.nis_nip,password:added.codes[0].code},401);
      await request('attacker','/register','POST',{nis_nip:student.nis_nip,password:'overwrite'},409);
      await request('admin',accountPath,'PATCH',{account_status:'active',account_version:1},400);
      await request('admin',`${accountPath}/code`,'POST',{account_version:1,reason:'Kode hilang'},400);
      const reissued=await request('admin',`${accountPath}/code`,'POST',{account_version:1,identity_verified:true,reason:'Verifikasi siswa'});
      assert.equal(reissued.purpose,'activate');
      await activate('old',student.nis_nip,added.codes[0].code,'643219',400);
      await activate('imported',student.nis_nip,reissued.code,'123456',400);
      await request('imported','/session','GET',undefined,401);
      const activated=await activate('imported',student.nis_nip,reissued.code);
      assert.equal(activated.user.account_status,'active');assert.equal(activated.user.registration_submitted,1);
      await activate('old',student.nis_nip,reissued.code,'643219',400);
      await request('imported',`/users/${id}`,'PATCH',{password_lama:'643219',password_baru:'12345'},400);
      const longPassword='panjang'.repeat(150);
      await request('imported',`/users/${id}`,'PATCH',{password_lama:'643219',password_baru:longPassword});
      await request('imported','/login','POST',{nis_nip:student.nis_nip,password:longPassword});
      const batch=await request('admin','/admin/accounts','POST',{rows:[{...student,nis_nip:'880002'},{...student,nis_nip:'880003'},{...student,nis_nip:'GURU-IMPORT',role:'guru',identity_type:'internal'}]},201);
      assert.deepEqual(batch.users.map(u=>u.account_status),['pending','pending','pending']);
      assert.deepEqual(batch.codes.map(code=>code.nis_nip),['880002','880003']);
      assert.equal(new Set(batch.codes.map(code=>code.code)).size,2);
      const [stored]=await pool.query('SELECT u.password,c.token_hash FROM users u JOIN account_codes c ON c.user_id=u.id WHERE u.id IN (?,?)',[batch.users[0].id,batch.users[1].id]);
      assert.equal(stored.length,2);assert.ok(stored.every(u=>u.password===null));
      assert.ok(stored.every(c=>!batch.codes.some(issued=>issued.code===c.token_hash)));
      await activate('imported2','880002',batch.codes[1].code,'643219',400);
      await activate('imported2','880002',batch.codes[0].code);
      const listing=await request('admin','/admin/accounts');
      assert.ok(batch.codes.every(({code})=>!JSON.stringify(listing).includes(code)));
      await request('admin','/admin/accounts','POST',{rows:[{...student,nis_nip:'880004'},student]},409);
      const [[partial]]=await pool.query('SELECT COUNT(*) AS n FROM users WHERE nis_nip=?',['880004']);assert.equal(partial.n,0);
      await request('imported','/login','POST',{nis_nip:student.nis_nip,password:longPassword});
      await request('imported','/register','POST',{nis_nip:student.nis_nip,password:'overwrite'},409);
      const forgot=await request('guest','/password-reset-requests','POST',{nis_nip:student.nis_nip});
      assert.match(forgot.message,/kode/i);assert.doesNotMatch(forgot.message,/123456/);
      const resetInput={account_version:activated.user.account_version,identity_verified:true,reason:'Pemilik lupa password'};
      await request('a',`${accountPath}/reset-password`,'POST',resetInput,403);
      await request('admin',`${accountPath}/reset-password`,'POST',{...resetInput,identity_verified:false},400);
      const reset=await request('admin',`${accountPath}/reset-password`,'POST',resetInput);
      assert.equal(reset.purpose,'reset');assert.equal(reset.expires_in_hours,1);
      await request('imported','/session','GET',undefined,401);
      await request('imported','/login','POST',{nis_nip:student.nis_nip,password:longPassword},401);
      await request('imported','/login','POST',{nis_nip:student.nis_nip,password:'123456'},401);
      await request('attacker','/register','POST',{nis_nip:student.nis_nip,password:'overwrite'},409);
      const [[pending]]=await pool.query('SELECT status FROM permintaan_reset_password WHERE nis_nip=?',[student.nis_nip]);assert.equal(pending.status,'diproses');
      const afterReset=(await request('admin','/admin/accounts')).users.find(u=>u.id===id);
      const resetAgain=await request('admin',`${accountPath}/code`,'POST',{...resetInput,account_version:afterReset.account_version});
      assert.equal(resetAgain.purpose,'reset');
      await activate('old',student.nis_nip,reset.code,'password-reset',400);
      const recovered=await activate('imported',student.nis_nip,resetAgain.code,'password-reset');
      const [[codes]]=await pool.query('SELECT COUNT(*) AS n FROM account_codes WHERE user_id=?',[id]);assert.equal(codes.n,0);
      const [[open]]=await pool.query("SELECT COUNT(*) AS n FROM permintaan_reset_password WHERE nis_nip=? AND status<>'selesai'",[student.nis_nip]);assert.equal(open.n,0);
      const [audit]=await pool.query("SELECT actor_id FROM account_audit WHERE target_id=? AND action='password_reset_by_tu'",[id]);assert.equal(audit[0].actor_id,'admin');
      await request('admin',`${accountPath}/reset-password`,'POST',resetInput,409);
      await request('admin','/admin/accounts/admin/reset-password','POST',{...resetInput,account_version:1},400);
      await request('admin',accountPath,'PATCH',{account_status:'inactive',account_version:recovered.user.account_version});
      await request('admin',`${accountPath}/reset-password`,'POST',{...resetInput,account_version:recovered.user.account_version+1},400);
      await request('imported','/session','GET',undefined,401);
    });
    await t.test('changing the official number keeps the pending reset on the same account', async () => {
      const student = { nis_nip: '881010', nama: 'Siswa Ganti NIS', kelas_jabatan: 'XI', role: 'siswa', identity_type: 'nis' };
      const initial = await request('admin', '/admin/accounts', 'POST', student, 201);
      const [{ id }] = initial.users;
      const accountPath = `/admin/accounts/${id}`;
      const activated = await request('changed', '/complete-password-reset', 'POST',
        { nis_nip: student.nis_nip, activation_code: initial.codes[0].code, password: 'Password-ganti' }, 201);
      await request('guest', '/password-reset-requests', 'POST', { nis_nip: student.nis_nip });
      await request('admin', `${accountPath}/reset-password`, 'POST',
        { account_version: activated.user.account_version, identity_verified: true, reason: 'Reset sebelum koreksi NIS' });
      const current = (await request('admin', '/admin/accounts')).users.find(user => user.id === id);
      await request('admin', accountPath, 'PATCH', { nis_nip: '881011', account_version: current.account_version });
      const listing = await request('admin', '/admin/accounts');
      const pending = listing.requests.find(reset => reset.user_id === id);
      assert.equal(pending?.nis_nip, '881011');
      assert.equal(pending?.status, 'baru');
      assert.ok(!listing.requests.some(reset => reset.nis_nip === student.nis_nip));
    });
    await t.test('expired and replaced codes fail, activation is atomic, limits survive a new process', async () => {
      const identity={nis_nip:'SCHOOL-X',nama:'Guru Non ASN',kelas_jabatan:'Guru',role:'guru',identity_type:'internal'};
      const id=(await request('admin','/admin/accounts','POST',identity,201)).users[0].id;
      await request('pending','/register','POST',{nis_nip:identity.nis_nip,password:'first-school-password'},201);
      const issue=()=>request('admin',`/admin/accounts/${id}/code`,'POST',{reason:'Data pegawai diverifikasi',identity_verified:true});
      const first=await issue();
      await pool.query('UPDATE account_codes SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE user_id=?',[id]);
      const payload=code=>({nis_nip:identity.nis_nip,activation_code:code,password:'secure-school-password'});
      await request('expired','/complete-password-reset','POST',payload(first.code),400);
      const second=await issue();const third=await issue();
      await request('expired','/complete-password-reset','POST',payload(second.code),400);
      const results=await Promise.all([1,2].map(()=>fetch(base+'/api/complete-password-reset',{method:'POST',headers:{'Content-Type':'application/json','X-Sipinjam-Request':'1'},body:JSON.stringify(payload(third.code))})));
      assert.deepEqual(results.map(r=>r.status).sort(),[201,400]);
      const person=await request('admin','/penanggung-jawab','POST',{jenis:'guru',nama:'Guru tanpa NIP',nip:'',aktif:1},201);
      assert.equal(person.person.nip,null);
      const {digest}=await import('./identity.js');
      await pool.query('REPLACE INTO account_rate_limits SET ?',{bucket:digest('ip:127.0.0.1'),attempts:Number(process.env.AUTH_IP_LIMIT||300),expires_at:new Date(Date.now()+60000)});
      const secondApp=createApp(pool).listen(0,'127.0.0.1');await new Promise(r=>secondApp.once('listening',r));
      try {const r=await fetch(`http://127.0.0.1:${secondApp.address().port}/api/login`,{method:'POST',headers:{'Content-Type':'application/json','X-Sipinjam-Request':'1'},body:JSON.stringify({nis_nip:'random-new-name',password:'fake'})});assert.equal(r.status,429);}finally{await new Promise(r=>secondApp.close(r));await pool.query('DELETE FROM account_rate_limits');}
    });
    await t.test('TU deletes unused accounts, revokes access and keeps an audit entry', async () => {
      const identity = { nis_nip: '700004', nama: 'Akun Uji Hapus', kelas_jabatan: 'XI', role: 'siswa', identity_type: 'nis' };
      const { users: [account], codes: [activation] } = await request('admin', '/admin/accounts', 'POST', identity, 201);
      const path = `/admin/accounts/${account.id}`;
      const { user: active } = await request('delete-me', '/complete-password-reset', 'POST', { nis_nip: identity.nis_nip, activation_code: activation.code, password: 'password-owner' }, 201);
      await request('guest', '/password-reset-requests', 'POST', { nis_nip: identity.nis_nip });
      await pool.query("INSERT INTO account_codes (user_id, token_hash, purpose, expires_at) VALUES (?, ?, 'reset', DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 HOUR))", [account.id, 'b'.repeat(64)]);
      await request('a', path, 'DELETE', { account_version: active.account_version }, 403);
      await request('admin', '/admin/accounts/admin', 'DELETE', { account_version: 1 }, 409);
      await request('admin', path, 'DELETE', { account_version: 1 }, 409);
      await request('admin', path, 'DELETE', { account_version: active.account_version });
      await request('delete-me', '/session', 'GET', undefined, 401);
      const result = await request('admin', '/admin/accounts');
      assert.ok(!result.users.some(u => u.id === account.id));
      assert.ok(!result.requests.some(r => r.nis_nip === identity.nis_nip));
      assert.ok(result.events.some(e => e.target_id === account.id && e.actor_id === 'admin' && e.action === 'account_deleted'));
      const [[{ remaining }]] = await pool.query('SELECT COUNT(*) AS remaining FROM account_codes WHERE user_id = ?', [account.id]);
      assert.equal(remaining, 0);
      await request('admin', '/admin/accounts', 'POST', identity, 201);
    });
    const { kategori } = await request('admin', '/kategori', 'POST', { nama: 'Elektronik' }, 201);
    const { barang } = await request('admin', '/barang', 'POST', { kode: 'TEST-1', nama: 'Proyektor', kategori_id: kategori.id, foto: '', stok_total: 5, status: 'aktif', lokasi: 'Gudang', deskripsi: 'Unit uji' });
    const classChoice = (await request('admin', '/organisasi-peminjam', 'POST', { kode: 'XI-A', nama: 'XI A', jenis: 'kelas', induk_id: 'kelas', aktif: 1 }, 201)).organisasi;
    const teacherMaster = (await request('admin', '/penanggung-jawab', 'POST', { jenis: 'guru', nama: 'Bu Ayu', nip: '198001011234567890', aktif: 1 },201)).person;
    const trainerMaster = (await request('admin', '/penanggung-jawab', 'POST', { jenis: 'pelatih', nama: 'Pelatih luar sekolah', aktif: 1 },201)).person;
    const body = (jumlah = 3) => ({ id: randomUUID(), penanggung_jawab_id: teacherMaster.id, kelas_id: classChoice.id, tgl_mulai: today(), tgl_kembali_rencana: today(), surat_waktu_mulai: '07:00', surat_waktu_selesai: '15:30', kategori_kegiatan: 'kelas', keperluan: 'Kegiatan uji', items: [{ barang_id: barang.id, jumlah }], surat_nama_kegiatan: 'Belajar', surat_tempat: 'Sekolah', surat_ketua_panitia: 'Ketua', surat_nis_ketua: '123', surat_tanggal_kegiatan: today() });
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
    await t.test('accounts linked to a loan or approval are preserved', async () => {
      const history = await request('admin', '/admin/accounts');
      const borrower = history.users.find(u => u.id === active.peminjam_id);
      assert.equal(borrower.has_loan_history, true);
      await request('admin', `/admin/accounts/${borrower.id}`, 'DELETE', { account_version: borrower.account_version }, 409);
      const reviewer = history.users.find(u => ['a', 'b'].includes(u.id) && u.id !== borrower.id);
      await pool.query('UPDATE peminjaman SET approver_id = ? WHERE id = ?', [reviewer.id, active.id]);
      try {
        await request('admin', `/admin/accounts/${reviewer.id}`, 'DELETE', { account_version: reviewer.account_version }, 409);
      } finally {
        await pool.query('UPDATE peminjaman SET approver_id = NULL WHERE id = ?', [active.id]);
      }
      assert.ok((await request('admin', '/bootstrap')).peminjaman.some(loan => loan.id === active.id));
    });
    await t.test('unit codes are unique and retained when inventory changes', async () => {
      const payload = { ...barang, kode: 'UNIT-TEST', stok_total: 3 };
      const created = (await request('admin', '/barang', 'POST', payload)).barang;
      const path = `/barang/${created.id}/unit`;
      const { codes } = await request('admin', path);
      assert.equal(codes.length, 3);
      assert.equal(new Set(codes).size, 3);
      await request('a', path, 'GET', undefined, 403);
      const reduced = (await request('admin', `/barang/${created.id}`, 'PATCH', { ...created, stok_total: 2 })).barang;
      assert.deepEqual((await request('admin', path)).codes, codes.slice(0, 2));
      const expanded = (await request('admin', `/barang/${created.id}`, 'PATCH', { ...reduced, kode: 'UNIT-NEW', stok_total: 3 })).barang;
      const currentCodes = (await request('admin', path)).codes;
      assert.deepEqual(currentCodes.slice(0, 2), codes.slice(0, 2));
      assert.match(currentCodes[2], /^UNIT-NEW-/);
      assert.ok(!codes.includes(currentCodes[2]));
      await request('admin', `/barang/${created.id}`, 'DELETE', { version: expanded.version });
    });
    const sendProof = (actor, method, bytes, loanId = active.id) => fetch(base + '/api/peminjaman/' + loanId + '/bukti-pengambilan', {
      method,
      headers: { 'Content-Type': 'application/octet-stream', 'X-Sipinjam-Request': '1', Cookie: cookies[actor] },
      body: bytes,
    });
    const pdfProof = samplePdf();
    async function verifyForPickup(loan) {
      const response = await sendProof(loan.peminjam_id, 'PUT', pngProof, loan.id);
      const uploaded = await response.json();
      assert.equal(response.status, 200, JSON.stringify(uploaded));
      return request('admin', '/peminjaman/' + loan.id + '/bukti-pengambilan/verifikasi', 'POST', { aksi: 'terima', versi: uploaded.verifikasi_bukti.versi });
    }
    await t.test('the borrower cannot upload a pickup proof before TU approves the request', async () => {
      const owner = active.peminjam_id;
      const other = owner === 'a' ? 'b' : 'a';
      assert.equal((await sendProof(owner, 'PUT', Buffer.from('<html>'))).status, 400);
      assert.equal((await sendProof(other, 'PUT', pdfProof)).status, 403);
      assert.equal((await sendProof(owner, 'PUT', pdfProof)).status, 409);
      assert.equal((await sendProof(other, 'GET')).status, 403);
      assert.equal((await sendProof('admin', 'GET')).status, 404);
    });
    await t.test('valid transitions and atomic return; failed condition update rolls back', async () => {
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'return', version: active.version, items: [] }, 409);
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'approve', version: active.version }, 409);
      const received = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'confirm_letter', version: active.version });
      const approved = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'approve', version: received.loan.version });
      const owner = active.peminjam_id;
      const other = owner === 'a' ? 'b' : 'a';
      assert.equal((await sendProof(other, 'PUT', pdfProof)).status, 403);
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'deliver', version: active.version }, 409);
      const blocked = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'deliver', version: approved.loan.version }, 409);
      assert.match(blocked.error, /verifikasi surat/i);
      assert.equal((await sendProof(owner, 'PUT', pdfHeaderOnly)).status, 400);
      assert.equal((await sendProof('admin', 'GET')).status, 404);
      const uploadedProof = await sendProof(owner, 'PUT', pdfProof);
      assert.equal(uploadedProof.status, 200);
      assert.equal((await uploadedProof.json()).verifikasi_bukti?.status, 'menunggu_verifikasi');
      assert.equal((await request(owner, '/bootstrap')).peminjaman.find(l => l.id === active.id).bukti_pengambilan, 'application/pdf');
      assert.equal((await request(other, '/bootstrap')).peminjaman.find(l => l.id === active.id).bukti_pengambilan, undefined);
      assert.match((await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'deliver', version: approved.loan.version }, 409)).error, /verifikasi surat/i);
      const reviewPath = `/peminjaman/${active.id}/bukti-pengambilan/verifikasi`;
      const previewUrl = base + '/api' + reviewPath.replace('/verifikasi', '?versi=1&tinjau=1');
      assert.equal((await fetch(previewUrl, { headers: { Cookie: cookies[owner] } })).status, 403);
      const preview = await fetch(previewUrl, { headers: { Cookie: cookies.admin } });
      assert.equal(preview.status, 200);
      assert.deepEqual(Buffer.from(await preview.arrayBuffer()), pdfProof);
      await request(owner, reviewPath, 'POST', { aksi: 'terima', versi: 1 }, 403);
      await request('admin', reviewPath, 'POST', { aksi: 'tolak', versi: 1 }, 400);
      // Reproduce a malformed attachment saved before content validation existed.
      await pool.query('UPDATE surat_bukti_pengambilan SET isi = ? WHERE peminjaman_id = ?', [pdfHeaderOnly, active.id]);
      assert.equal((await fetch(previewUrl, { headers: { Cookie: cookies.admin } })).status, 422);
      await request('admin', reviewPath, 'POST', { aksi: 'terima', versi: 1 }, 422);
      const denied = await request('admin', reviewPath, 'POST', { aksi: 'tolak', versi: 1, catatan: 'Berkas tidak dapat dibuka.' });
      assert.equal(denied.verifikasi_bukti.status, 'perlu_perbaikan');
      assert.match((await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'deliver', version: approved.loan.version }, 409)).error, /verifikasi surat/i);
      assert.equal((await sendProof(owner, 'PUT', pdfHeaderOnly)).status, 400);
      const resubmitted = await sendProof(owner, 'PUT', pngProof);
      assert.equal(resubmitted.status, 200);
      assert.equal((await resubmitted.json()).verifikasi_bukti.versi, 3);
      const staleDownload = await fetch(base + '/api' + reviewPath.replace('/verifikasi', '?versi=1'), { headers: { Cookie: cookies.admin } });
      assert.equal(staleDownload.status, 409);
      await request('admin', reviewPath, 'POST', { aksi: 'terima', versi: 1 }, 409);
      const verified = await request('admin', reviewPath, 'POST', { aksi: 'terima', versi: 3 });
      assert.equal(verified.verifikasi_bukti.status, 'terverifikasi');
      assert.deepEqual(verified.verifikasi_bukti.riwayat.map(event => event.aksi), ['unggah', 'tolak', 'ganti', 'terima']);
      assert.ok(verified.verifikasi_bukti.riwayat[2].hash);
      assert.equal((await sendProof(owner, 'PUT', pdfProof)).status, 409);
      const waitingPickup = (await request(owner, '/bootstrap')).peminjaman.find(l => l.id === active.id);
      assert.equal(waitingPickup.status, 'disetujui');
      assert.equal(waitingPickup.tgl_ambil_aktual, null);
      const delivered = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'deliver', version: approved.loan.version });
      const stockOut = (await request('admin', '/bootstrap')).barang.find(b => b.id === barang.id);
      assert.equal(stockOut.stok_tersedia, 2, 'three delivered units reduce physical stock');
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'return', version: delivered.loan.version, items: [{ barang_id: barang.id, kondisi_kembali: 'invalid' }] }, 400);
      const [[before]] = await pool.query('SELECT stok_total FROM barang WHERE id = ?', [barang.id]); assert.equal(before.stok_total, 5);
      await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'return', version: delivered.loan.version, items: [{ barang_id: barang.id, kondisi_kembali: 'hilang' }] }, 400);
      const returned = await request('admin', `/peminjaman/${active.id}/action`, 'POST', { action: 'return', version: delivered.loan.version, items: [{ barang_id: barang.id, jumlah_kondisi_kembali: { hilang: 3 }, catatan_kondisi: 'Dicatat' }] });
      assert.equal(returned.loan.status, 'selesai');
      assert.equal(returned.loan.tgl_kembali_aktual, today());
      const archived = await sendProof('admin', 'GET');
      assert.equal(archived.status, 200);
      assert.match(archived.headers.get('content-disposition'), /^attachment/);
      assert.deepEqual(Buffer.from(await archived.arrayBuffer()), pngProof);
      assert.equal((await sendProof(other, 'GET')).status, 403);
      const borrower = (await request(owner, '/bootstrap')).peminjaman.find(l => l.id === active.id);
      assert.equal(borrower.status, 'selesai');
      assert.equal(borrower.verifikasi_bukti.status, 'terverifikasi');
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
      await verifyForPickup(approved);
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
      assert.equal((await sendProof(open.peminjam_id, 'PUT', pngProof, open.id)).status, 409);
      const corrected = (await request('admin', endpoint, 'POST', payload)).loan;
      assert.equal(corrected.status, 'terlambat');
      assert.equal(corrected.tgl_ambil_aktual, oldDate);
      assert.equal(corrected.tgl_kembali_rencana, oldDate);
      assert.equal(corrected.koreksi_pengambilan.petugas_id, 'admin');
      assert.equal(corrected.koreksi_pengambilan.alasan, payload.alasan);
      assert.ok(corrected.koreksi_pengambilan.dicatat_pada);
      assert.equal((await verifyForPickup(corrected)).verifikasi_bukti.status, 'terverifikasi');
      assert.equal((await request('admin', '/bootstrap')).barang.find(b => b.id === good.id).stok_tersedia, 4);
      await request('admin', endpoint, 'POST', payload, 409);

      const closed = await expired([{ barang_id: good.id, jumlah: 1 }, { barang_id: second.id, jumlah: 2 }]);
      const closePath = `/peminjaman/${closed.id}/koreksi-pengambilan`;
      const closePayload = { ...payload, version: closed.version, hasil: 'sudah_kembali', tgl_kembali_aktual: oldDate, items: [{ barang_id: good.id, kondisi_kembali: 'hilang' }, { barang_id: second.id, kondisi_kembali: 'invalid' }] };
      await request('admin', closePath, 'POST', { ...closePayload, tgl_ambil_aktual: null, tgl_kembali_aktual: null, items: [
        { barang_id: good.id, kondisi_kembali: 'baik' },
        { barang_id: second.id, jumlah_kondisi_kembali: { baik: 1, hilang: 1 } },
      ] }, 400);
      await request('admin', closePath, 'POST', closePayload, 400);
      const [[unchanged]] = await pool.query('SELECT stok_total FROM barang WHERE id = ?', [good.id]);
      assert.equal(unchanged.stok_total, 5, 'failure on second condition rolls back first loss');
      const completed = (await request('admin', closePath, 'POST', { ...closePayload, items: [
        { barang_id: good.id, kondisi_kembali: 'baik' },
        { barang_id: second.id, jumlah_kondisi_kembali: { baik: 1, hilang: 1 } },
      ] })).loan;
      assert.equal(completed.status, 'selesai');
      assert.equal(completed.tgl_kembali_aktual, oldDate);
      assert.equal(completed.items.find(item => item.barang_id === second.id).jumlah_kondisi_kembali.hilang, 1);
      assert.equal((await request('admin', '/bootstrap')).barang.find(b => b.id === second.id).stok_total, 4);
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
      const letter = { ...body(1), organisasi_id: org.id, kategori_kegiatan: 'kelas', items: [{ barang_id: good.id, jumlah: 1 }], surat_nama_kegiatan: 'Rapat MPK', surat_tanggal_kegiatan: '2000-01-01', surat_tempat: 'Sekolah', surat_ketua_panitia: 'Ketua', surat_nis_ketua: undefined };
      const loan = (await request('a', '/peminjaman', 'POST', letter, 201)).loan;
      assert.equal(loan.kategori_kegiatan, 'osis', 'server derives workflow from registry');
      assert.equal(loan.surat_nis_ketua, '', 'OSIS does not store a responsible student number');
      assert.equal(loan.surat_identitas_jenis, 'nis');
      assert.equal(loan.surat_tanggal_kegiatan, loan.tgl_mulai, 'event date follows the start date, even for an outdated client');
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
    await t.test('expired letters free stock while unconfirmed pickup keeps it until TU checks', async () => {
      const day = today();
      const clockAt = time => new Date(`${day}T${time}:00+07:00`);
      try {
        const good = (await request('admin', '/barang', 'POST', { ...barang, kode: 'DEADLINE-1', stok_total: 1 })).barang;
        const payload = { ...body(1), kategori_kegiatan: 'osis', surat_waktu_mulai: '07:00', surat_waktu_selesai: '08:00', items: [{ barang_id: good.id, jumlah: 1 }] };
        const first = (await request('a', '/peminjaman', 'POST', payload, 201)).loan;
        await request('b', '/peminjaman', 'POST', { ...payload, id: randomUUID() }, 409);
        loanClock = clockAt('07:00');
        const snapshot = (await request('a', '/bootstrap')).peminjaman.find(l => l.id === first.id);
        assert.equal(snapshot.status, 'kedaluwarsa');
        assert.equal(snapshot.alasan_kedaluwarsa, 'surat');
        await request('admin', `/peminjaman/${first.id}/action`, 'POST', { action: 'confirm_letter', version: first.version }, 409);
        const second = (await request('b', '/peminjaman', 'POST', { ...payload, id: randomUUID(), surat_waktu_mulai: '07:30' }, 201)).loan;
        const action = `/peminjaman/${second.id}/action`;
        const received = (await request('admin', action, 'POST', { action: 'confirm_letter', version: second.version })).loan;
        const approved = (await request('admin', action, 'POST', { action: 'approve', version: received.version })).loan;
        loanClock = clockAt('08:00');
        const tomorrow = new Date(`${day}T12:00:00Z`);
        tomorrow.setUTCDate(tomorrow.getUTCDate()+1);
        const future = tomorrow.toISOString().slice(0,10);
        const futurePayload = { ...payload, id: randomUUID(), tgl_mulai: future, tgl_kembali_rencana: future };
        const unchecked = (await request('admin', '/bootstrap')).peminjaman.find(l => l.id === approved.id);
        assert.equal(unchecked.pengambilan_perlu_diperiksa, true);
        await request('b', action, 'POST', { action: 'cancel', version: approved.version }, 409);
        await request('admin', action, 'POST', { action: 'deliver', version: approved.version }, 409);
        await request('a', '/peminjaman', 'POST', futurePayload, 409);
        await request('admin', `/peminjaman/${approved.id}/koreksi-pengambilan`, 'POST', { version: approved.version, hasil: 'tidak_diambil', alasan: 'Petugas memastikan barang belum pernah diserahkan.' });
        await request('a', '/peminjaman', 'POST', futurePayload, 201);
      } finally { loanClock = clockAt('06:00'); }
    });
    await t.test('approved loans show shortages and tentative TU proposals until revision or pickup', async () => {
      const previousClock = loanClock;
      const firstDay = '2030-01-07';
      const nextDay = '2030-01-08';
      const later = '2030-01-09';
      const good = (await request('admin', '/barang', 'POST', { ...barang, kode: 'SHORTAGE', stok_total: 3 })).barang;
      const substitute = (await request('admin', '/barang', 'POST', { ...barang, kode: 'SHORTAGE-ALT', stok_total: 3 })).barang;
      const schedule = date => ({ tgl_mulai: date, tgl_kembali_rencana: date, jam_ambil: '08:00', jam_kembali: '12:00' });
      const action = async (loan, name, extra = {}, actor = 'admin', expected = 200) =>
        (await request(actor, `/peminjaman/${loan.id}/action`, 'POST', { action: name, version: loan.version, ...extra }, expected));
      const bootstrapLoan = async (actor, id) => (await request(actor, '/bootstrap')).peminjaman.find(l => l.id === id);
      try {
        loanClock = new Date(`${firstDay}T06:30:00+07:00`);
        const approve = async (actor, date) => {
          const submitted = (await request(actor, '/peminjaman', 'POST', {
            ...body(2), ...schedule(date), kategori_kegiatan: 'osis', surat_tanggal_kegiatan: date, surat_waktu_mulai: '09:00', surat_waktu_selesai: '11:00',
            items: [{ barang_id: good.id, jumlah: 2 }],
          }, 201)).loan;
          return (await action((await action(submitted, 'confirm_letter')).loan, 'approve')).loan;
        };
        const previous = await approve('a', firstDay);
        const approved = await approve('b', nextDay);
        const laterBooking = await approve('b', later);
        assert.equal((await bootstrapLoan('b', approved.id)).penyesuaian_stok, null);
        loanClock = new Date(`${firstDay}T08:00:00+07:00`);
        await verifyForPickup(previous);
        const delivered = (await action(previous, 'deliver')).loan;
        loanClock = new Date(`${nextDay}T08:00:00+07:00`);
        const shortage = await bootstrapLoan('b', approved.id);
        assert.equal(shortage.status, 'disetujui');
        assert.equal(shortage.penyesuaian_stok.status, 'perlu_penyesuaian');
        assert.equal(shortage.penyesuaian_stok.items[0].tersedia, 1);
        assert.equal((await bootstrapLoan('a', approved.id)).penyesuaian_stok, undefined);
        assert.match((await action(approved, 'deliver', {}, 'admin', 409)).error, /Perlu penyesuaian stok/);

        const path = `/peminjaman/${approved.id}/penyesuaian-stok`;
        const lower = { version: approved.version, jenis: 'kurangi_jumlah', barang_id: good.id, jumlah: 1, alasan: 'Satu unit tersedia.' };
        await request('b', path, 'POST', lower, 403);
        await request('admin', path, 'POST', { ...lower, jumlah: 2 }, 400);
        await request('admin', path, 'POST', { ...lower, alasan: ' ' }, 400);
        const lowerLoan = (await request('admin', path, 'POST', lower)).loan;
        assert.equal(lowerLoan.items[0].jumlah, 2);
        assert.equal(lowerLoan.penyesuaian_stok.usulan.jumlah, 1);
        await request('admin', path, 'POST', lower, 409);
        const replacementLoan = (await request('admin', path, 'POST', {
          version: lowerLoan.version, jenis: 'barang_pengganti', barang_id: good.id, barang_pengganti_id: substitute.id, alasan: 'Gunakan cadangan.',
        })).loan;
        assert.equal(replacementLoan.penyesuaian_stok.usulan.barang_pengganti_id, substitute.id);
        assert.equal((await bootstrapLoan('a', approved.id)).alur_harian, undefined);
        const competingReplacement = (await request('a', '/peminjaman', 'POST', {
          ...body(3), ...schedule(nextDay), jam_ambil: '09:00', kategori_kegiatan: 'osis', surat_tanggal_kegiatan: nextDay, surat_waktu_mulai: '09:30', surat_waktu_selesai: '11:00',
          items: [{ barang_id: substitute.id, jumlah: 3 }],
        }, 201)).loan;
        assert.equal((await bootstrapLoan('b', approved.id)).penyesuaian_stok.usulan, null);
        await action(competingReplacement, 'cancel', {}, 'a');
        const alternate = {
          version: replacementLoan.version, jenis: 'jadwal_alternatif', ...schedule(later), alasan: 'Coba jadwal berikutnya.',
        };
        await request('admin', path, 'POST', alternate, 400);
        const laterProposal = (await request('admin', `/peminjaman/${laterBooking.id}/penyesuaian-stok`, 'POST', { ...lower, version: laterBooking.version })).loan;
        const cancelled = (await action(laterProposal, 'cancel', {}, 'b')).loan;
        assert.equal(cancelled.alur_harian.penyesuaian_stok, undefined);
        const alternateLoan = (await request('admin', path, 'POST', alternate)).loan;
        assert.equal(alternateLoan.tgl_mulai, nextDay);
        assert.equal(alternateLoan.penyesuaian_stok.usulan.bersyarat_stok, true);
        assert.equal((await bootstrapLoan('b', approved.id)).penyesuaian_stok.usulan.tgl_mulai, later);

        await action(delivered, 'return', { items: [{ barang_id: good.id, kondisi_kembali: 'baik' }] });
        const restored = await bootstrapLoan('b', approved.id);
        assert.equal(restored.penyesuaian_stok.status, 'stok_kembali');
        assert.equal(restored.penyesuaian_stok.usulan, null);
        await request('admin', path, 'POST', { ...lower, version: restored.version }, 409);
        const revised = (await request('b', `/peminjaman/${approved.id}/revisi`, 'PATCH', {
          version: restored.version, ...schedule(later), surat_tanggal_kegiatan: later, surat_waktu_mulai: '09:00', surat_waktu_selesai: '11:00',
          keperluan: approved.keperluan, items: approved.items,
        })).loan;
        assert.equal(revised.status, 'menunggu_surat');
        assert.equal(revised.alur_harian.penyesuaian_stok, undefined);
      } finally { loanClock = previousClock; }
    });
    await t.test('replacement proposal revises the reserved loan atomically and accepts retries once', async () => {
      const previousClock = loanClock;
      const firstDay = '2030-02-04', day = '2030-02-05';
      const addGood = async (code, name, stock) => (await request('admin', '/barang', 'POST', { ...barang, kode: code, nama: name, stok_total: stock })).barang;
      const original = await addGood('REPLACE-ORIGINAL', 'Barang awal', 3);
      const replacement = await addGood('REPLACE-OFFER', 'Barang pengganti', 2);
      const unchanged = await addGood('REPLACE-UNCHANGED', 'Barang lain', 1);
      const teacher = (await request('admin', '/penanggung-jawab', 'POST', { jenis: 'guru', nama: 'Guru Uji Pengganti', nip: '198901011234567890', aktif: 1 }, 201)).person;
      const schedule = date => ({ tgl_mulai: date, tgl_kembali_rencana: date, jam_ambil: '10:00', jam_kembali: '14:00', surat_tanggal_kegiatan: date, surat_waktu_mulai: '11:00', surat_waktu_selesai: '13:00' });
      const item = (good, jumlah) => ({ barang_id: good.id, jumlah });
      const create = async (actor, date, items, expected = 201) => (await request(actor, '/peminjaman', 'POST', { ...body(), ...schedule(date), items, penanggung_jawab_id: teacher.id, catatan_peminjam: 'Catatan yang dipertahankan' }, expected)).loan;
      const action = async (loan, name, actor = 'admin') => (await request(actor, `/peminjaman/${loan.id}/action`, 'POST', { action: name, version: loan.version })).loan;
      const approve = async loan => action(await action(loan, 'confirm_letter'), 'approve');
      const find = async (actor, id) => (await request(actor, '/bootstrap')).peminjaman.find(loan => loan.id === id);
      try {
        loanClock = new Date(`${firstDay}T06:30:00+07:00`);
        const earlier = await approve(await create('a', firstDay, [item(original, 2)]));
        const pending = await create('b', day, [item(original, 2), item(unchanged, 1)]);
        const numberPath = `/peminjaman/${pending.id}/nomor-surat`;
        const printed = await request('b', numberPath, 'POST', {});
        const approved = await approve(await find('b', pending.id));
        loanClock = new Date(`${firstDay}T10:00:00+07:00`);
        await verifyForPickup(earlier);
        await action(earlier, 'deliver');
        loanClock = new Date(`${day}T07:00:00+07:00`);
        const proposalPath = `/peminjaman/${approved.id}/penyesuaian-stok`;
        const proposal = { version: approved.version, jenis: 'barang_pengganti', barang_id: original.id, barang_pengganti_id: replacement.id, alasan: 'Barang awal belum kembali.' };
        const firstOffer = (await request('admin', proposalPath, 'POST', proposal)).loan;
        const offer = (await request('admin', proposalPath, 'POST', { ...proposal, version: firstOffer.version, alasan: 'Gunakan unit cadangan.' })).loan;
        const path = `/peminjaman/${approved.id}/revisi`;
        const payload = { ...schedule(day), version: offer.version, penggantian_stok_id: randomUUID(), keperluan: approved.keperluan, persetujuan_pembina: false };
        await request('a', path, 'PATCH', payload, 403);
        await request('b', path, 'PATCH', { ...payload, version: firstOffer.version }, 409);
        await request('b', path, 'PATCH', { ...payload, jam_ambil: '06:59' }, 400);
        const calendar = (await request('admin', '/bootstrap')).kalender_layanan;
        const closed = { ...calendar, overrides: { ...calendar.overrides, [day]: null } };
        const { calendar: changed } = await request('admin', '/kalender-layanan', 'PUT', closed);
        try { await request('b', path, 'PATCH', payload, 400); }
        finally { await request('admin', '/kalender-layanan', 'PUT', { ...calendar, version: changed.version }); }

        const competing = await create('a', day, [item(replacement, 2)]);
        await request('b', path, 'PATCH', payload, 409);
        const retained = await find('b', approved.id);
        assert.equal(retained.status, 'disetujui');
        assert.equal(retained.version, offer.version);
        assert.equal(retained.surat_nomor, printed.surat_nomor);
        assert.ok(retained.items.some(row => row.barang_id === original.id && row.jumlah === 2));
        await create('a', day, [item(unchanged, 1)], 409);
        await action(competing, 'cancel', 'a');

        const [{ loan: revised }, { loan: retried }] = await Promise.all([
          request('b', path, 'PATCH', payload), request('b', path, 'PATCH', payload),
        ]);
        assert.equal(revised.id, approved.id);
        assert.equal(retried.version, revised.version);
        assert.equal(revised.version, offer.version + 1);
        assert.equal(revised.status, 'menunggu_surat');
        for (const key of ['surat_nomor', 'surat_snapshot', 'approver_id']) assert.equal(revised[key], null);
        for (const key of ['organisasi_id', 'catatan_peminjam', 'penanggung_jawab_id', 'surat_nama_kegiatan', 'surat_tempat', 'keperluan', 'tgl_mulai', 'jam_ambil']) assert.equal(revised[key], approved[key]);
        assert.deepEqual(revised.items.map(({ barang_id, jumlah }) => ({ barang_id, jumlah })).sort((a, b) => a.barang_id.localeCompare(b.barang_id)), [item(replacement, 2), item(unchanged, 1)].sort((a, b) => a.barang_id.localeCompare(b.barang_id)));
        assert.equal(revised.alur_harian.penyesuaian_stok, undefined);
        assert.equal(revised.alur_harian.revisi.length, 1);
        assert.equal(revised.alur_harian.revisi[0].nomor_surat, printed.surat_nomor);
        await request('b', path, 'PATCH', { ...payload, penggantian_stok_id: randomUUID() }, 409);
        await create('a', day, [item(original, 1)]);
        await create('a', day, [item(unchanged, 1)], 409);
        const confirmPath = `/peminjaman/${approved.id}/action`;
        await request('admin', confirmPath, 'POST', { action: 'confirm_letter', version: revised.version }, 409);
        const updatedLetter = await request('b', numberPath, 'POST', {});
        assert.notEqual(updatedLetter.surat_nomor, printed.surat_nomor);
        assert.ok(updatedLetter.surat_snapshot.isi.items.some(row => row.barang_id === replacement.id && row.jumlah === 2));
        const approvedAgain = await approve(await find('b', revised.id));
        assert.equal(approvedAgain.status, 'disetujui');
        assert.equal(approvedAgain.surat_nomor, updatedLetter.surat_nomor);
      } finally { loanClock = previousClock; }
    });
    await t.test('schedule changes enforce ownership, stock conflicts and recorded supervisor approval', async () => {
      const good = (await request('admin', '/barang', 'POST', { ...barang, kode: 'DAILY-1', stok_total: 1 })).barang;
      const plusDays = n => { const d = new Date(today()+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); };
      const payload = { ...body(1), kategori_kegiatan: 'osis', items: [{ barang_id: good.id, jumlah: 1 }] };
      const create = async (actor, extra = {}) => (await request(actor, '/peminjaman', 'POST', { ...payload, id: randomUUID(), ...extra }, 201)).loan;
      const action = async (loan, action, extra = {}, actor = 'admin', expected = 200) => (await request(actor, `/peminjaman/${loan.id}/action`, 'POST', { action, version: loan.version, ...extra }, expected)).loan;
      const first = await create('a', { tgl_kembali_rencana: plusDays(7), persetujuan_pembina: true });
      const number = (await request('a', `/peminjaman/${first.id}/nomor-surat`, 'POST', {})).surat_nomor;
      const numbered = (await request('a', '/bootstrap')).peminjaman.find(l => l.id === first.id);
      const received = await action(numbered, 'confirm_letter');
      await action(received, 'approve', {}, 'admin', 400);
      const approved = await action(received, 'approve', { verifikasi_pembina: 'Persetujuan wali kelas pada surat kegiatan.' });
      assert.equal(approved.alur_harian.verifikasi_pembina.petugas_id, 'admin');
      const revision = { version: approved.version, tgl_mulai: today(), tgl_kembali_rencana: today(), surat_waktu_mulai: '07:30', surat_waktu_selesai: '15:30', keperluan: 'Kegiatan diperbarui', items: payload.items };
      const revisionPath = `/peminjaman/${approved.id}/revisi`;
      await request('b', revisionPath, 'PATCH', revision, 403);
      await request('a', revisionPath, 'PATCH', { ...revision, items: [{ barang_id: good.id, jumlah: 2 }] }, 409);
      await verifyForPickup(approved);
      const revised = (await request('a', revisionPath, 'PATCH', revision)).loan;
      assert.equal(revised.verifikasi_bukti?.status, 'perlu_perbaikan');
      assert.equal(revised.status, 'menunggu_surat');
      assert.equal(revised.surat_nomor, null);
      assert.equal(revised.alur_harian.revisi[0].nomor_surat, number);
      assert.equal(revised.alur_harian.verifikasi_pembina, null);
      const again = await action(await action(revised, 'confirm_letter'), 'approve');
      const cancelled = await action(again, 'cancel', {}, 'a');
      assert.equal(cancelled.status, 'dibatalkan');
      const beforePickup = await action(await action(await create('a'), 'confirm_letter'), 'approve');
      await verifyForPickup(beforePickup);
      const borrowed = await action(beforePickup, 'deliver');
      const extensionPath = `/peminjaman/${borrowed.id}/perpanjangan`;
      const input = { action: 'request', version: borrowed.version, tgl_kembali: plusDays(8), note: 'Kegiatan belum selesai.' };
      await request('b', extensionPath, 'POST', input, 403);
      const asked = (await request('a', extensionPath, 'POST', input)).loan;
      assert.equal(asked.tgl_kembali_rencana, today());
      const conflict = await create('b', { tgl_mulai: plusDays(1), tgl_kembali_rencana: plusDays(1) });
      const decision = { action: 'approve', version: asked.version, verifikasi_pembina: 'Wali kelas menyetujui tanggal baru.' };
      await request('admin', extensionPath, 'POST', decision, 409);
      await action(conflict, 'cancel', {}, 'b');
      await request('admin', extensionPath, 'POST', { ...decision, verifikasi_pembina: '' }, 400);
      const extended = (await request('admin', extensionPath, 'POST', decision)).loan;
      assert.equal(extended.tgl_kembali_rencana, plusDays(8));
      assert.equal(extended.alur_harian.perpanjangan[0].status, 'disetujui');
      assert.equal(extended.alur_harian.perpanjangan[0].tanggal_lama, today());
      await action(extended, 'cancel', {}, 'a', 409);
    });
    await t.test('early pickup is independent of the event and reserves the exact time window', async () => {
      const start = today();
      const next = new Date(`${start}T12:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      const eventDate = next.toISOString().slice(0, 10);
      const originalClock = loanClock;
      const at = (date, time) => new Date(`${date}T${time}:00+07:00`);
      try {
        loanClock = at(start, '06:30');
        const asset = (await request('admin', '/barang', 'POST', { ...barang, kode: 'PREP-1', stok_total: 1 })).barang;
        const payload = { ...body(1), kategori_kegiatan: 'osis', items: [{ barang_id: asset.id, jumlah: 1 }],
          tgl_mulai: start, jam_ambil: '13:00', tgl_kembali_rencana: eventDate, jam_kembali: '14:00',
          surat_tanggal_kegiatan: eventDate, surat_waktu_mulai: '08:00', surat_waktu_selesai: '10:00' };
        await request('a', '/peminjaman', 'POST', { ...payload, surat_tanggal_kegiatan: start }, 400);
        await request('a', '/peminjaman', 'POST', { ...payload, jam_kembali: '09:00' }, 400);
        const loan = (await request('a', '/peminjaman', 'POST', payload, 201)).loan;
        assert.equal(loan.surat_tanggal_kegiatan, eventDate);
        assert.equal(loan.jam_ambil, '13:00');
        assert.equal(loan.jam_kembali, '14:00');
        const morning = { ...payload, id: randomUUID(), tgl_kembali_rencana: start, jam_ambil: '09:00', jam_kembali: '13:00',
          surat_tanggal_kegiatan: start, surat_waktu_mulai: '10:00', surat_waktu_selesai: '11:00' };
        const morningLoan = (await request('b', '/peminjaman', 'POST', morning, 201)).loan;
        await request('b', '/peminjaman', 'POST', { ...morning, id: randomUUID(), jam_kembali: '13:01' }, 409);
        const action = `/peminjaman/${loan.id}/action`;
        const received = (await request('admin', action, 'POST', { action: 'confirm_letter', version: loan.version })).loan;
        const approved = (await request('admin', action, 'POST', { action: 'approve', version: received.version })).loan;
        const morningPath = `/peminjaman/${morningLoan.id}/action`;
        const morningReceived = (await request('admin', morningPath, 'POST', { action: 'confirm_letter', version: morningLoan.version })).loan;
        loanClock = new Date(at(start, '12:00').getTime() - 86400000);
        await verifyForPickup(approved);
        await request('admin', action, 'POST', { action: 'deliver', version: approved.version }, 409);
        loanClock = at(start, '05:59');
        await request('admin', action, 'POST', { action: 'deliver', version: approved.version }, 409);
        loanClock = at(start, '12:00');
        await request('admin', action, 'POST', { action: 'deliver', version: approved.version }, 409);
        await request('b', morningPath, 'POST', { action: 'cancel', version: morningReceived.version });
        const delivered = (await request('admin', action, 'POST', { action: 'deliver', version: approved.version })).loan;
        assert.equal(delivered.tgl_ambil_aktual, start);
        assert.equal(delivered.jam_ambil, '13:00');
        assert.equal(delivered.jam_ambil_aktual, '12:00');
        const reserved = (await request('b', '/bootstrap')).peminjaman.find(item => item.id === loan.id);
        assert.equal(reservationPeak(asset.id, { tgl_mulai: start, jam_ambil: '12:15', tgl_kembali_rencana: start, jam_kembali: '12:45' }, [reserved]), 1);
        await request('b', '/peminjaman', 'POST', { ...morning, id: randomUUID(), jam_ambil: '12:10', jam_kembali: '12:50',
          surat_waktu_mulai: '12:20', surat_waktu_selesai: '12:30' }, 409);
        loanClock = at(eventDate, '10:01');
        const current = (await request('a', '/bootstrap')).peminjaman.find(item => item.id === loan.id);
        assert.equal(current.status, 'dipinjam', 'event end is not the return deadline');
        loanClock = at(eventDate, '14:00');
        const overdue = (await request('a', '/bootstrap')).peminjaman.find(item => item.id === loan.id);
        assert.equal(overdue.status, 'terlambat');
      } finally { loanClock = originalClock; }
    });
    await t.test('TU calendar validates service visits and preserves approved schedules', async () => {
      const path = '/kalender-layanan';
      const start = today();
      const dateAt = days => new Date(Date.parse(start + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10);
      const eventDate = dateAt(1);
      const end = dateAt(2);
      const at = (date, time) => new Date(`${date}T${time}:00+07:00`);
      const originalClock = loanClock;
      loanClock = at(start, '06:00');
      try {
        const original = (await request('admin', '/bootstrap')).kalender_layanan;
        assert.equal(original?.weekly.length, 7);
        assert.deepEqual(original.weekly[0], { open: '06:00', close: '15:30' });
        const asset = (await request('admin', '/barang', 'POST', { ...barang, kode: 'KAL-TU-1', stok_total: 2 })).barang;
        const payload = { ...body(1), kategori_kegiatan: 'osis', items: [{ barang_id: asset.id, jumlah: 1 }],
          tgl_mulai: start, jam_ambil: '10:00', tgl_kembali_rencana: end, jam_kembali: '14:00',
          surat_tanggal_kegiatan: eventDate, surat_waktu_mulai: '10:00', surat_waktu_selesai: '16:00' };
        const first = (await request('a', '/peminjaman', 'POST', { ...payload, surat_waktu_selesai: '15:30' }, 201)).loan;
        const action = (loan, type, status = 200, options = {}) => request('admin', `/peminjaman/${loan.id}/action`, 'POST', { action: type, version: loan.version, ...options }, status);
        const approved = (await action((await action(first, 'confirm_letter')).loan, 'approve')).loan;
        const closed = { ...original, overrides: { [start]: null, [eventDate]: null } };
        await request('a', path, 'PUT', closed, 403);
        const { calendar, affected } = await request('admin', path, 'PUT', closed);
        assert.deepEqual(affected.find(loan => loan.id === approved.id).issues.map(issue => issue.kind), ['pickup']);
        await request('admin', path, 'PUT', closed, 409);
        const unchanged = (await request('a', '/bootstrap')).peminjaman.find(l => l.id === approved.id);
        assert.equal(unchanged.version, approved.version);
        assert.equal(unchanged.tgl_mulai, start);
        assert.equal(unchanged.status, 'disetujui');
        await action(approved, 'deliver', 409);
        await request('a', '/peminjaman', 'POST', { ...payload, id: randomUUID() }, 400);
        await request('a', `/peminjaman/${approved.id}/revisi`, 'PATCH', { ...payload, version: approved.version }, 400);
        const open = await request('admin', path, 'PUT', { ...calendar, overrides: {
          [start]: { open: '08:00', close: '12:00' }, [eventDate]: null, [end]: { open: '09:00', close: '14:00' },
          [dateAt(3)]: null, [dateAt(4)]: { open: '08:00', close: '12:00' },
        } });
        assert.equal(open.affected.some(loan => loan.id === approved.id), false);
        const boot = (await request('b', '/bootstrap')).kalender_layanan;
        assert.equal(boot.overrides[eventDate], null);
        await request('a', '/peminjaman', 'POST', { ...payload, id: randomUUID(), jam_kembali: '14:01' }, 400);
        const created = (await request('a', '/peminjaman', 'POST', { ...payload, id: randomUUID() }, 201)).loan;
        assert.equal(created.surat_waktu_selesai, '16:00');
        const weeklyClose = dateAt(5);
        const closedWeekday = new Date(weeklyClose + 'T00:00:00Z').getUTCDay();
        const weekly = open.calendar.weekly.map((hours, day) => day === closedWeekday ? null : hours);
        const weeklyEdit = await request('admin', path, 'PUT', { ...open.calendar, weekly });
        const legacy = { ...payload, id: randomUUID(), tgl_mulai: weeklyClose, tgl_kembali_rencana: weeklyClose,
          jam_ambil: null, jam_kembali: null, surat_waktu_mulai: '16:00', surat_waktu_selesai: '19:00' };
        await request('a', '/peminjaman', 'POST', legacy, 400);
        const reopened = await request('admin', path, 'PUT', { ...weeklyEdit.calendar, overrides: {
          ...weeklyEdit.calendar.overrides, [weeklyClose]: { open: '15:00', close: '19:00' },
        } });
        const legacyLoan = (await request('a', '/peminjaman', 'POST', legacy, 201)).loan;
        assert.equal(legacyLoan.surat_waktu_selesai, '19:00');
        loanClock = at(start, '07:59');
        await action(approved, 'deliver', 409);
        loanClock = at(start, '08:00');
        await verifyForPickup(approved);
        const delivered = (await action(approved, 'deliver')).loan;
        assert.equal(delivered.jam_ambil_aktual, '08:00');
        const extensionPath = `/peminjaman/${delivered.id}/perpanjangan`;
        const extension = { action: 'request', version: delivered.version, note: 'Kegiatan berlanjut.' };
        await request('a', extensionPath, 'POST', { ...extension, tgl_kembali: dateAt(3) }, 400);
        await request('a', extensionPath, 'POST', { ...extension, tgl_kembali: dateAt(4) }, 400);
        const asked = (await request('a', extensionPath, 'POST', { ...extension, tgl_kembali: dateAt(4), jam_kembali: '12:00' })).loan;
        const changed = await request('admin', path, 'PUT', { ...reopened.calendar, overrides: { ...reopened.calendar.overrides, [dateAt(4)]: null } });
        await request('admin', extensionPath, 'POST', { action: 'approve', version: asked.version }, 409);
        await request('admin', path, 'PUT', { ...changed.calendar, overrides: open.calendar.overrides });
        const extended = (await request('admin', extensionPath, 'POST', { action: 'approve', version: asked.version })).loan;
        assert.equal(extended.jam_kembali, '12:00');
        loanClock = at(eventDate, '09:00');
        const returned = (await action(extended, 'return', 200, { items: [{ barang_id: asset.id, kondisi_kembali: 'baik' }] })).loan;
        assert.equal(returned.tgl_kembali_aktual, eventDate);
      } finally {
        loanClock = originalClock;
        const active = (await request('admin', '/bootstrap')).kalender_layanan;
        if (active) await request('admin', path, 'PUT', { ...active, weekly: Array(7).fill({ open: '06:00', close: '15:30' }), overrides: {} });
      }
    });
    await t.test('migration restores missing foreign keys while preserving loan history', async () => {
      const [relations] = await pool.query(`SELECT k.COLUMN_NAME, r.DELETE_RULE
        FROM information_schema.KEY_COLUMN_USAGE k
        JOIN information_schema.REFERENTIAL_CONSTRAINTS r
          ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
        WHERE k.CONSTRAINT_SCHEMA = DATABASE()
          AND k.TABLE_NAME IN ('barang', 'peminjaman', 'peminjaman_items')
          AND k.COLUMN_NAME IN ('kategori_id', 'peminjam_id', 'approver_id', 'barang_id')`);
      assert.deepEqual(Object.fromEntries(relations.map(r => [r.COLUMN_NAME, r.DELETE_RULE])), {
        kategori_id: 'SET NULL', peminjam_id: 'RESTRICT', approver_id: 'RESTRICT', barang_id: 'RESTRICT',
      });
      await assert.rejects(pool.query('DELETE FROM users WHERE id = ?', ['a']), { code: 'ER_ROW_IS_REFERENCED_2' });
      await assert.rejects(pool.query('DELETE FROM barang WHERE id = ?', [barang.id]), { code: 'ER_ROW_IS_REFERENCED_2' });
    });
    await t.test('mixed returns remove only heavily damaged or missing units', async () => {
      const good = (await request('admin', '/barang', 'POST', { ...barang, id: undefined, kode: 'MIXED-RETURN', stok_total: 5 })).barang;
      const created = (await request('a', '/peminjaman', 'POST', { ...body(1), kategori_kegiatan: 'osis', items: [{ barang_id: good.id, jumlah: 5 }] }, 201)).loan;
      const path = `/peminjaman/${created.id}/action`;
      const received = (await request('admin', path, 'POST', { action: 'confirm_letter', version: created.version })).loan;
      const approved = (await request('admin', path, 'POST', { action: 'approve', version: received.version })).loan;
      await verifyForPickup(approved);
      const delivered = (await request('admin', path, 'POST', { action: 'deliver', version: approved.version })).loan;
      const payload = { action: 'return', version: delivered.version };
      await request('admin', path, 'POST', { ...payload, items: [{ barang_id: good.id, jumlah_kondisi_kembali: { baik: 5, hilang: 1 } }] }, 400);
      const counts = { baik: 3, rusak_ringan: 1, rusak_berat: 1, hilang: 0 };
      const returned = (await request('admin', path, 'POST', { ...payload, items: [{ barang_id: good.id, jumlah_kondisi_kembali: counts }] })).loan;
      assert.equal(returned.status, 'selesai');
      assert.deepEqual(returned.items[0].jumlah_kondisi_kembali, counts);
      assert.equal(returned.items[0].kondisi_kembali, null);
      const [[stock]] = await pool.query('SELECT stok_total, stok_tersedia FROM barang WHERE id = ?', [good.id]);
      assert.deepEqual(stock, { stok_total: 4, stok_tersedia: 4 });
      assert.equal((await request('admin', `/barang/${good.id}/unit`)).codes.length, 4);
    });
    await t.test('the numbered letter keeps issued content and signatories after settings change', async () => {
      const good = (await request('admin', '/barang', 'POST', { ...barang, id: undefined, kode: 'SNAPSHOT', stok_total: 3 })).barang;
      const original = (await request('admin', '/bootstrap')).pengaturan;
      await request('admin', '/pengaturan-surat', 'PUT', { ...original, waka_kesiswaan_nama: 'Pejabat Awal', waka_kesiswaan_nip: '101' });
      const loan = (await request('a', '/peminjaman', 'POST', { ...body(1), kategori_kegiatan: 'osis', items: [{ barang_id: good.id, jumlah: 1 }] }, 201)).loan;
      const path = `/peminjaman/${loan.id}/nomor-surat`;
      const issued = await request('a', path, 'POST', {});
      assert.equal(issued.surat_snapshot.penandatangan.waka_kesiswaan_nama, 'Pejabat Awal');
      assert.equal(issued.surat_snapshot.penandatangan.waka_kesiswaan_nip, '101');
      assert.equal(issued.surat_snapshot.tanggal_terbit, today());
      assert.equal(issued.surat_snapshot.isi.items[0].barang_nama, good.nama);
      const current = (await request('admin', '/bootstrap')).pengaturan;
      await request('admin', '/pengaturan-surat', 'PUT', { ...current, waka_kesiswaan_nama: 'Pejabat Baru', waka_kesiswaan_nip: '202' });
      await pool.query('UPDATE peminjaman SET tgl_kembali_rencana = ? WHERE id = ?', ['2099-01-01', loan.id]);
      assert.deepEqual(await request('a', path, 'POST', {}), issued);
      const repeat = (await request('a', '/bootstrap')).peminjaman.find(item => item.id === loan.id);
      assert.equal(repeat.tgl_kembali_rencana, '2099-01-01');
      assert.deepEqual(repeat.surat_snapshot, issued.surat_snapshot);
      await pool.query('UPDATE peminjaman SET surat_snapshot = NULL WHERE id = ?', [loan.id]);
      const reconstructed = await request('a', path, 'POST', {});
      assert.equal(reconstructed.surat_nomor, issued.surat_nomor);
      assert.equal(reconstructed.surat_snapshot.tanggal_terbit, null);
      assert.equal(reconstructed.surat_snapshot.tanggal_dicatat, today());
      assert.equal(reconstructed.surat_snapshot.penandatangan.waka_kesiswaan_nama, '');
      assert.equal(reconstructed.surat_snapshot.penandatangan.waka_kesiswaan_nip, '');
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (pool) await pool.end();
    // Only the test database created by this exact run is removed.
    await setup.query(`DROP DATABASE IF EXISTS \`${name}\``);
    await setup.end();
  }
});
