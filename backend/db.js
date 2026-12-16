import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { attachDatabasePool } from '@vercel/functions';

dotenv.config();

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'sipinjam',
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 5),
  queueLimit: 0,
  // Railway's MySQL TCP proxy encrypts the connection, but its MySQL server
  // certificate is self-signed and no CA bundle is provided to this function.
  // Keep TLS enabled while allowing that certificate in the Vercel runtime.
  ...(process.env.VERCEL === '1' ? { ssl: { rejectUnauthorized: false } } : {}),
  // Kembalikan kolom DATE/DATETIME sebagai string 'YYYY-MM-DD' (bukan objek Date),
  // agar sesuai dengan format yang dipakai frontend.
  dateStrings: true,
});

if (process.env.VERCEL === '1') attachDatabasePool(pool.pool);

export default pool;
