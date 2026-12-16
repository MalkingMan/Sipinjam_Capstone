# Deployment SiPinjam di Vercel

Vercel menyajikan frontend Vite dan menjalankan API Express dari `api/[...path].js`. MySQL harus berada di host yang dapat menerima koneksi TLS dari Vercel Functions.

## Pengaturan proyek

- Framework Preset: Vite
- Node.js: 24.x
- Install Command: `npm install`
- Build Command: `npm run build`
- Output Directory: `dist`

## Environment Variables

Simpan koneksi untuk setiap environment secara terpisah. **Preview harus memakai database staging**; jangan hubungkan preview ke database operasional. Isi **Production** dengan koneksi database operasional setelah preview lolos pemeriksaan. Jangan simpan nilainya di Git.

| Key | Nilai |
| --- | --- |
| `DB_HOST` | Host MySQL publik dari provider |
| `DB_PORT` | Port MySQL dari provider |
| `DB_NAME` | Nama database SiPinjam |
| `DB_USER` | User database dengan izin yang diperlukan |
| `DB_PASSWORD` | Password database; tandai sebagai secret |
| `DB_CONNECTION_LIMIT` | Opsional; default `5` |
| `APP_URL` | Opsional; origin HTTPS domain SiPinjam jika memakai custom domain |

Di Vercel, backend mengaktifkan TLS, cookie `Secure`, dan pool database otomatis. MySQL provider harus menerima koneksi dari Vercel dan mendukung TLS dengan sertifikat valid. Batasi hak user database ke database SiPinjam saja.

## Pemeriksaan

- `GET /api/health` memeriksa API.
- `GET /api/ready` memeriksa API dan koneksi database.
- Login dan sesi memakai cookie HttpOnly pada origin Vercel yang sama.

Jalankan migrasi hanya setelah membuat backup database dan memeriksa target database. Jangan mengarahkannya ke database produksi yang berisi data lain.
