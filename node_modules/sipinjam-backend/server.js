import dotenv from 'dotenv';
import pool from './db.js';
import { createApp } from './app.js';
dotenv.config();
const port = Number(process.env.PORT || 3001);
createApp(pool).listen(port, () => console.log(`SIPINJAM API berjalan pada port ${port}`));
