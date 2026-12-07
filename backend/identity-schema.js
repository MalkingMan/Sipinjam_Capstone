import { passwordHash } from './identity.js';
export async function ensureIdentity(db) {
  const [columns] = await db.query("SHOW COLUMNS FROM users LIKE 'account_status'");
  if (!columns.length) {
    await db.query("ALTER TABLE users ADD account_status VARCHAR(16) NOT NULL DEFAULT 'pending', ADD identity_type VARCHAR(16) NOT NULL DEFAULT 'internal', ADD account_version INT NOT NULL DEFAULT 1");
    // Existing TU accounts retain access for reviewing legacy accounts. Other accounts need verification.
    await db.query("UPDATE users SET account_status = 'active' WHERE role = 'admin'");
  }
  const [registration] = await db.query("SHOW COLUMNS FROM users LIKE 'registration_submitted'");
  if (!registration.length) {
    await db.query('ALTER TABLE users ADD registration_submitted TINYINT NOT NULL DEFAULT 0');
    await db.query("UPDATE users SET registration_submitted=1 WHERE account_status='active'");
  }
  await db.query('ALTER TABLE users MODIFY password VARCHAR(255)');
  const [legacy] = await db.query("SELECT id,password FROM users WHERE password IS NOT NULL AND password NOT LIKE 'scrypt$%'");
  for (const u of legacy) await db.query('UPDATE users SET password=? WHERE id=?',[passwordHash(u.password),u.id]);
  await db.query(`CREATE TABLE IF NOT EXISTS account_sessions (
    token_hash CHAR(64) PRIMARY KEY, user_id VARCHAR(50) NOT NULL, expires_at DATETIME NOT NULL,
    INDEX (user_id), INDEX (expires_at), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`);
  await db.query(`CREATE TABLE IF NOT EXISTS account_codes (
    user_id VARCHAR(50) PRIMARY KEY, token_hash CHAR(64) NOT NULL, purpose VARCHAR(16) NOT NULL,
    expires_at DATETIME NOT NULL, FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`);
  await db.query(`CREATE TABLE IF NOT EXISTS account_rate_limits (
    bucket CHAR(64) PRIMARY KEY, attempts INT NOT NULL, expires_at DATETIME NOT NULL, INDEX (expires_at))`);
  await db.query(`CREATE TABLE IF NOT EXISTS account_audit (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, actor_id VARCHAR(50), target_id VARCHAR(50) NOT NULL,
    action VARCHAR(40) NOT NULL, detail TEXT NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
}
