import pool from './db.js';
import { ensureIdentity } from './identity-schema.js';
import { digest } from './identity.js';
import { randomUUID, randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

const prompt=createInterface({input:process.stdin,output:process.stdout});
try {
  await ensureIdentity(pool);
  const nis=(await prompt.question('ID admin sekolah: ')).trim();
  const nama=(await prompt.question('Nama petugas: ')).trim();
  if(!/^[A-Za-z0-9_-]{1,50}$/.test(nis)||!nama||nama.length>100)throw new Error('Identitas tidak valid.');
  const conn=await pool.getConnection();
  try {
    const [[lock]]=await conn.query("SELECT GET_LOCK(CONCAT(DATABASE(),':sipinjam-write'),10) AS acquired");
    if(Number(lock.acquired)!==1)throw new Error('Database sibuk.');
    try {
      await conn.beginTransaction();
      const [[existing]]=await conn.query("SELECT id FROM users WHERE role='admin' LIMIT 1");
      if(existing)throw new Error('Admin sudah ada. Gunakan panel TU.');
      const code=randomBytes(18).toString('hex'),id=randomUUID();
      await conn.query('INSERT INTO users SET ?',{id,nis_nip:nis,nama,role:'admin',kelas_jabatan:'Tata Usaha',identity_type:'internal',account_status:'pending',password:null});
      await conn.query("INSERT INTO account_codes (user_id,token_hash,purpose,expires_at) VALUES (?,?,'activate',DATE_ADD(UTC_TIMESTAMP(),INTERVAL 72 HOUR))",[id,digest(code)]);
      await conn.query('INSERT INTO account_audit SET ?',{actor_id:null,target_id:id,action:'bootstrap_admin',detail:'Admin pertama dibuat melalui terminal operator.'});
      await conn.commit();
      console.log('Kode aktivasi admin (72 jam, sekali pakai):',code);
    } catch(e){await conn.rollback();throw e;} finally {await conn.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(),':sipinjam-write'))");}
  } finally {conn.release();}
}catch(e){console.error(e.message);process.exitCode=1;}finally{prompt.close();await pool.end();}
