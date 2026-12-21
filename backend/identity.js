import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { fail } from './loan-rules.js';

export const digest = value => createHash('sha256').update(value).digest('hex');
export function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`;
}
function verify(password, stored) {
  if (typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  const [, salt, hex] = stored.split('$');
  if (!salt || !hex) return false;
  const actual = scryptSync(password, salt, 64), expected = Buffer.from(hex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
const safeUser = u => Object.fromEntries(['id','nis_nip','nama','email','role','kelas_jabatan','organisasi','account_status','identity_type','account_version','registration_submitted'].map(k => [k,u[k]]));
function validPassword(value) {
  if (typeof value !== 'string' || value.length < 6) fail('Password minimal 6 karakter.');
  if (value === '123456') fail('Pilih password pribadi selain password awal sekolah.');
}

export function mountIdentity(app, pool, { transaction, route, text, isAdmin, cookieOptions, cookieName, cookieToken }) {
  async function currentAdmin(db, req) {
    const [[u]]=await db.query("SELECT role,account_status FROM users WHERE id=?",[req.user.id]);
    if(!u || u.role!=='admin' || u.account_status!=='active') fail('Akses TU tidak lagi aktif.',403);
  }
  const audit = (db, actor, target, action, detail) => db.query('INSERT INTO account_audit SET ?, created_at=UTC_TIMESTAMP()', { actor_id: actor, target_id: target, action, detail });
  const ipLimit=Number(process.env.AUTH_IP_LIMIT || 300);
  if(!Number.isSafeInteger(ipLimit)||ipLimit<1)throw new Error('AUTH_IP_LIMIT harus bilangan bulat positif.');
  async function rateLimit(req) {
    // Shared atomic buckets: changing the username cannot bypass the IP bucket.
    for (const [key, limit] of [[`ip:${req.ip}`,ipLimit],[`account:${req.path}:${String(req.body?.nis_nip || '').slice(0,50)}`,30]]) {
      const bucket = digest(key);
      await pool.query(`INSERT INTO account_rate_limits (bucket,attempts,expires_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE))
        ON DUPLICATE KEY UPDATE attempts=IF(expires_at<=UTC_TIMESTAMP(),1,attempts+1), expires_at=IF(expires_at<=UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 15 MINUTE),expires_at)`, [bucket]);
      const [[row]] = await pool.query('SELECT attempts FROM account_rate_limits WHERE bucket=?', [bucket]);
      if (row.attempts > limit) fail('Terlalu banyak percobaan. Coba kembali dalam 15 menit.',429);
    }
    await pool.query('DELETE FROM account_rate_limits WHERE expires_at < UTC_TIMESTAMP() LIMIT 100');
  }
  async function startSession(db, req, user) {
    await db.query('DELETE FROM account_sessions WHERE token_hash=? OR expires_at<=UTC_TIMESTAMP()', [digest(cookieToken(req) || '')]);
    const token = randomBytes(32).toString('hex');
    await db.query('INSERT INTO account_sessions (token_hash,user_id,expires_at) VALUES (?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 8 HOUR))', [digest(token),user.id]);
    return token;
  }
  async function issueCode(db, user, purpose, fixedCode = null) {
    const code = fixedCode ?? randomBytes(18).toString('hex');
    const expires_in_hours = purpose === 'reset' ? 1 : 72;
    await db.query('REPLACE INTO account_codes (user_id,token_hash,purpose,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? HOUR))', [user.id,digest(code),purpose,expires_in_hours]);
    return { user_id: user.id, nis_nip: user.nis_nip, nama: user.nama, code, purpose, expires_in_hours };
  }
  app.get('/api/health', (req,res) => res.json({ok:true}));
  app.get('/api/ready', route(async (req,res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'ok' });
  }));
  app.post('/api/login', route(async (req,res) => {
    await rateLimit(req);
    const nis=text(req.body.nis_nip,50,true), password=req.body.password;
    if (typeof password!=='string' || !password) fail('Password tidak valid.');
    const result=await transaction(async db => {
      const [[user]]=await db.query('SELECT * FROM users WHERE nis_nip=? FOR UPDATE',[nis]);
      if (!user || !verify(password,user.password)) fail('Nomor induk atau password salah.',401);
      if (user.account_status!=='active') fail('Akun belum aktif atau dinonaktifkan. Hubungi TU.',403);
      return { user:safeUser(user), token:await startSession(db,req,user) };
    });
    res.cookie(cookieName,result.token,cookieOptions).json({user:result.user});
  }));
  app.post('/api/logout',route(async(req,res)=>{
    await pool.query('DELETE FROM account_sessions WHERE token_hash=?',[digest(cookieToken(req)||'')]);
    res.clearCookie(cookieName,{...cookieOptions,maxAge:undefined}).json({success:true});
  }));
  app.post('/api/register',route(async(req,res)=>{
    await rateLimit(req); validPassword(req.body.password);
    const nis=text(req.body.nis_nip,50,true);
    await transaction(async db=>{
      const [[user]]=await db.query('SELECT * FROM users WHERE nis_nip=? FOR UPDATE',[nis]);
      if(!user || user.role==='siswa' || user.account_status!=='pending' || user.registration_submitted)fail('Pendaftaran tidak dapat diproses. Hubungi TU untuk pengaktifan atau pemulihan akun.',409);
      const [[issued]]=await db.query('SELECT user_id FROM account_codes WHERE user_id=?',[user.id]);
      if(issued)fail('Gunakan kode dari TU untuk menetapkan password.',409);
      await db.query('UPDATE users SET password=?,registration_submitted=1,account_version=account_version+1 WHERE id=?',[passwordHash(req.body.password),user.id]);
      await audit(db,user.id,user.id,'registration_submitted','Password dibuat. Menunggu verifikasi langsung dan pengaktifan oleh TU.');
    });
    res.status(201).json({message:'Password berhasil dibuat. Datang ke Tata Usaha (TU) dengan identitas Anda untuk mengaktifkan akun.'});
  }));
  // Both activation and password recovery end by setting a new password with a one-use code.
  app.post('/api/complete-password-reset',route(async(req,res)=>{
    await rateLimit(req); validPassword(req.body.password);
    const nis=text(req.body.nis_nip,50,true), code=text(req.body.activation_code,100,true);
    const result=await transaction(async db=>{
      const [[user]]=await db.query('SELECT * FROM users WHERE nis_nip=? FOR UPDATE',[nis]);
      const [[entry]]=await db.query('SELECT * FROM account_codes WHERE user_id=? AND expires_at>UTC_TIMESTAMP()',[user?.id||'']);
      const canActivate = entry?.purpose==='activate' && ['siswa','admin'].includes(user?.role);
      if (!user || user.account_status!=='pending' || !entry || (!canActivate && entry.purpose!=='reset') || entry.token_hash!==digest(code)) fail('Nomor induk atau kode tidak valid/kedaluwarsa.',400);
      await db.query("UPDATE users SET password=?,registration_submitted=1,account_status='active',account_version=account_version+1 WHERE id=?",[passwordHash(req.body.password),user.id]);
      await db.query('DELETE FROM account_codes WHERE user_id=?',[user.id]);
      await db.query('DELETE FROM account_sessions WHERE user_id=?',[user.id]);
      await db.query("UPDATE permintaan_reset_password SET status='selesai' WHERE nis_nip=?",[nis]);
      await audit(db,user.id,user.id,entry.purpose==='reset'?'password_reset_completed':'activated','Kode sekali pakai digunakan; password baru ditetapkan.');
      return {user:safeUser({...user,registration_submitted:1,account_status:'active',account_version:user.account_version+1}),token:await startSession(db,req,user)};
    });
    res.cookie(cookieName,result.token,cookieOptions).status(201).json({user:result.user});
  }));
  app.post('/api/password-reset-requests',route(async(req,res)=>{
    await rateLimit(req); const nis=text(req.body.nis_nip,50,true);
    await transaction(async db=>{
      const [[u]]=await db.query('SELECT id FROM users WHERE nis_nip=?',[nis]);
      if(u) await db.query("INSERT INTO permintaan_reset_password (nis_nip) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM permintaan_reset_password WHERE nis_nip=? AND status<>'selesai')",[nis,nis]);
    });
    res.json({message:'Jika akun terdaftar, permintaan reset telah dicatat. Bawa identitas Anda ke TU untuk mendapat kode, lalu pilih Gunakan kode dari TU untuk membuat password baru.'});
  }));
  app.use('/api',(req,res,next)=>{
    pool.query(`SELECT u.* FROM account_sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=? AND s.expires_at>UTC_TIMESTAMP() AND u.account_status='active'`,[digest(cookieToken(req)||'')])
      .then(([[u]])=>{if(!u)return res.status(401).json({error:'Sesi berakhir atau akun tidak aktif. Silakan masuk kembali.'}); req.user=safeUser(u); next();}).catch(next);
  });
  app.get('/api/session',(req,res)=>res.json({user:req.user}));
  app.patch('/api/users/:id',route(async(req,res)=>{
    if(req.params.id!==req.user.id)fail('Anda hanya dapat mengubah profil sendiri.',403);
    const user=await transaction(async db=>{
      const [[u]]=await db.query('SELECT * FROM users WHERE id=? FOR UPDATE',[req.user.id]);
      if(u?.account_status!=='active')fail('Akun tidak aktif.',403);
      const b=req.body, updates={};
      for(const k of ['nama','kelas_jabatan'])if(b[k]!==undefined && b[k]!==u[k])fail('Identitas resmi hanya dapat diubah TU.',403);
      if(b.role!==undefined || b.nis_nip!==undefined || b.account_status!==undefined)fail('Perubahan identitas/peran tidak diizinkan.',403);
      for(const k of ['email','organisasi'])if(b[k]!==undefined)updates[k]=text(b[k],100);
      if(b.password_baru){validPassword(b.password_baru);if(!verify(b.password_lama,u.password))fail('Password lama salah.');updates.password=passwordHash(b.password_baru);}
      if(!Object.keys(updates).length)fail('Tidak ada perubahan profil.');
      await db.query('UPDATE users SET ? WHERE id=?',[updates,u.id]);
      if(updates.password)await db.query('DELETE FROM account_sessions WHERE user_id=? AND token_hash<>?',[u.id,digest(cookieToken(req)||'')]);
      await audit(db,u.id,u.id,updates.password?'password_changed':'contact_updated','Profil diperbarui.');
      return safeUser({...u,...updates});
    });res.json({user});
  }));
  app.get('/api/admin/accounts',route(async(req,res)=>{
    isAdmin(req);
    const [users]=await pool.query('SELECT u.*, c.purpose AS credential_code_purpose FROM users u LEFT JOIN account_codes c ON c.user_id=u.id ORDER BY u.nama');
    const [references] = await pool.query('SELECT peminjam_id AS id FROM peminjaman UNION SELECT approver_id FROM peminjaman WHERE approver_id IS NOT NULL');
    const accountsWithHistory = new Set(references.map(({ id }) => id));
    const [requests]=await pool.query("SELECT r.*,u.id AS user_id,u.nama FROM permintaan_reset_password r JOIN users u ON u.nis_nip=r.nis_nip WHERE r.status<>'selesai' ORDER BY r.dibuat_pada");
    const [events]=await pool.query('SELECT id,actor_id,target_id,action,detail,created_at FROM account_audit ORDER BY id DESC LIMIT 100');
    res.json({users:users.map(u => ({ ...safeUser(u), credential_code_purpose: u.credential_code_purpose, has_loan_history: accountsWithHistory.has(u.id) })),requests,events});
  }));
  function official(b){
    const role=b.role, identity=b.identity_type;
    if(!['siswa','guru','admin'].includes(role)||!['nis','nip','internal'].includes(identity))fail('Peran atau jenis identitas tidak valid.');
    const nis=text(b.nis_nip,50,true);
    if(!/^[A-Za-z0-9_-]+$/.test(nis) || (identity==='nis'&&!/^\d+$/.test(nis)) || (identity==='nip'&&!/^\d{18}$/.test(nis)))fail('Nomor induk tidak sesuai jenis identitas. NIP harus 18 digit.');
    return {nis_nip:nis,nama:text(b.nama,100,true),kelas_jabatan:text(b.kelas_jabatan,50,true),role,identity_type:identity};
  }
  app.post('/api/admin/accounts',route(async(req,res)=>{
    isAdmin(req);
    const rows=Array.isArray(req.body.rows)?req.body.rows:[req.body];
    if(!rows.length||rows.length>200)fail('Impor harus berisi 1–200 akun.');
    const result=await transaction(async db=>{
      await currentAdmin(db,req);
      const users=[], codes=[];
      for(const b of rows){
        const identity=official(b), student=identity.role==='siswa';
        const u={id:randomUUID(),...identity,account_version:1,account_status:'pending',registration_submitted:0,password:null};
        await db.query('INSERT INTO users SET ?',u);
        if (student) codes.push(await issueCode(db,u,'activate','123456'));
        await audit(db,req.user.id,u.id,'created',student?'Identitas siswa dimasukkan TU dan kode aktivasi diterbitkan.':'Identitas resmi dimasukkan TU.');
        users.push(safeUser(u));
      }
      return {users,codes};
    });res.status(201).json(result);
  }));
  app.patch('/api/admin/accounts/:id',route(async(req,res)=>{
    isAdmin(req);
    const user=await transaction(async db=>{
      await currentAdmin(db,req);
      const [[u]]=await db.query('SELECT * FROM users WHERE id=? FOR UPDATE',[req.params.id]);
      if(!u)fail('Akun tidak ditemukan.',404);
      if(Number(req.body.account_version)!==u.account_version)fail('Data berubah. Muat ulang.',409);
      const changes=official({...u,...req.body}), status=req.body.account_status||u.account_status;
      if(!['pending','active','inactive'].includes(status))fail('Status akun tidak valid.');
      if(status==='active' && u.account_status!=='active'){
        if(!u.password?.startsWith('scrypt$') || !u.registration_submitted)fail('Pemilik harus mendaftar dan membuat password terlebih dahulu.');
      }
      if(u.id===req.user.id && (changes.role!=='admin'||status!=='active'))fail('Anda tidak dapat menonaktifkan atau menurunkan peran sendiri.');
      await db.query('UPDATE users SET ? WHERE id=?',[{...changes,account_status:status,account_version:u.account_version+1},u.id]);
      await db.query('DELETE FROM account_sessions WHERE user_id=?',[u.id]);
      if (status!==u.account_status || changes.nis_nip!==u.nis_nip || changes.identity_type!==u.identity_type || changes.role!==u.role) {
        await db.query('DELETE FROM account_codes WHERE user_id=?',[u.id]);
        await db.query("UPDATE permintaan_reset_password SET nis_nip=?, status='baru' WHERE nis_nip=? AND status<>'selesai'", [changes.nis_nip, u.nis_nip]);
      }
      await audit(db,req.user.id,u.id,'account_updated',JSON.stringify({before:safeUser(u),after:{...changes,account_status:status},reason:req.body.reason||''}));
      return safeUser({...u,...changes,account_status:status,account_version:u.account_version+1});
    });res.json({user});
  }));
  app.delete('/api/admin/accounts/:id', route(async (req, res) => {
    isAdmin(req);
    await transaction(async db => {
      await currentAdmin(db, req);
      const [[account]] = await db.query('SELECT id, nis_nip, nama, account_version FROM users WHERE id = ? FOR UPDATE', [req.params.id]);
      if (!account) fail('Akun tidak ditemukan.', 404);
      if (account.id === req.user.id) fail('Akun yang sedang Anda gunakan tidak dapat dihapus.', 409);
      if (Number(req.body?.account_version) !== account.account_version) fail('Data akun telah berubah. Periksa kembali sebelum menghapus.', 409);
      const [[reference]] = await db.query('SELECT id FROM peminjaman WHERE peminjam_id = ? OR approver_id = ? LIMIT 1', [account.id, account.id]);
      if (reference) fail('Akun memiliki riwayat peminjaman atau persetujuan. Ubah status menjadi Nonaktif untuk mencabut akses dan menyimpan riwayat.', 409);
      await db.query('DELETE FROM account_sessions WHERE user_id = ?', [account.id]);
      await db.query('DELETE FROM account_codes WHERE user_id = ?', [account.id]);
      await db.query('DELETE FROM permintaan_reset_password WHERE nis_nip = ?', [account.nis_nip]);
      await audit(db, req.user.id, account.id, 'account_deleted', `Akun ${account.nama} dihapus permanen oleh TU.`);
      await db.query('DELETE FROM users WHERE id = ?', [account.id]);
    });
    res.json({ success: true });
  }));
  function issueByTu(activeOnly) {
    return route(async (req, res) => {
      isAdmin(req);
      if (req.body.identity_verified !== true) fail('Verifikasi identitas wajib dikonfirmasi.');
      const reason = text(req.body.reason, 500, true);
      const result = await transaction(async db => {
        await currentAdmin(db, req);
        const [[user]] = await db.query('SELECT * FROM users WHERE id=? FOR UPDATE', [req.params.id]);
        if (!user) fail('Akun tidak ditemukan.', 404);
        if (user.id === req.user.id) fail('Gunakan Ganti Password di profil untuk akun sendiri.');
        if (user.account_status === 'inactive') fail('Ubah status akun sebelum menerbitkan kode.');
        if (activeOnly && user.account_status !== 'active') fail('Reset ini hanya untuk akun aktif. Terbitkan ulang kode untuk akun yang menunggu aktivasi.');
        if ((activeOnly || req.body.account_version !== undefined) && Number(req.body.account_version) !== user.account_version) fail('Data berubah. Muat ulang sebelum menerbitkan kode.', 409);

        let purpose = 'reset';
        if (user.account_status !== 'active' && !user.registration_submitted) {
          const [[issued]] = await db.query('SELECT purpose FROM account_codes WHERE user_id=?', [user.id]);
          if (user.role !== 'siswa' && !(user.role === 'admin' && issued?.purpose === 'activate')) fail('Pemilik harus membuat password melalui pengaturan akun terlebih dahulu.');
          purpose = 'activate';
        }
        const issued = await issueCode(db, user, purpose);
        await db.query("UPDATE users SET password=NULL,account_status='pending',registration_submitted=?,account_version=account_version+1 WHERE id=?", [purpose === 'reset' ? 1 : 0, user.id]);
        await db.query('DELETE FROM account_sessions WHERE user_id=?', [user.id]);
        await db.query("UPDATE permintaan_reset_password SET status='diproses' WHERE nis_nip=? AND status<>'selesai'", [user.nis_nip]);
        await audit(db, req.user.id, user.id, activeOnly ? 'password_reset_by_tu' : 'code_issued', reason);
        return issued;
      });
      res.json(result);
    });
  }
  app.post('/api/admin/accounts/:id/reset-password',issueByTu(true));
  app.post('/api/admin/accounts/:id/code',issueByTu(false));
}
