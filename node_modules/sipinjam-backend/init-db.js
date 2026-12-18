import { ensureIdentity } from './identity-schema.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { ensureOrganisasi } from './organisasi.js';
import { ensurePenanggungJawab } from './penanggung-jawab.js';
import { ensureLoanExtras } from './loan-extras.js';
import { ensureServiceCalendar } from './service-calendar.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function initDB() {
  // Connect without database first to create it
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true // allow executing multiple queries at once
  });

  try {
    console.log('Connecting to MySQL...');
    const dbName = process.env.DB_NAME || 'sipinjam';
    if (!/^[A-Za-z0-9_]+$/.test(dbName)) throw new Error('DB_NAME tidak valid.');
    await connection.query('CREATE DATABASE IF NOT EXISTS `' + dbName + '`');
    await connection.query('USE `' + dbName + '`');
    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf-8').replace(/^CREATE DATABASE[^;]+;\s*USE[^;]+;/, '');
    
    console.log('Executing schema.sql...');
    await connection.query(schemaSql);
    await ensureIdentity(connection);
    await ensureOrganisasi(connection);
    await ensurePenanggungJawab(connection);
    await ensureLoanExtras(connection);
    await ensureServiceCalendar(connection);
    
    console.log('Database and tables created successfully!');
  } catch (err) {
    console.error('Error initializing database:', err);
    process.exitCode = 1;
  } finally {
    await connection.end();
  }
}

initDB();
