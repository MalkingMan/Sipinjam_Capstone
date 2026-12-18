# Jev Ultrafast untuk SIPINJAM

Jev terpasang sebagai alat pengujian browser lokal di `.local-tools/jev-ultrafast`, terpisah dari aplikasi React/Express. Folder tersebut diabaikan Git. Jev bukan fitur yang dijalankan pengunjung website.

## Konfigurasi sekali

1. Isi `.local-tools/jev-ultrafast/.env` dengan `TYPESAFE_API_KEY` dan `TEXT_MODEL_API_KEY` milik sendiri. Jangan mengunggah file tersebut. Contoh konfigurasi model teks menggunakan OpenRouter; sesuaikan endpoint dan model jika memakai penyedia lain.
2. Jalankan SIPINJAM dan pastikan halaman login bisa dibuka.
3. Jalankan `jalankan_jev.bat`. Tujuan bawaan hanya memeriksa formulir login tanpa mengubah data.
4. Jika Chrome belum terhubung, dari folder agent jalankan `uv run browser-harness --doctor` dan ikuti petunjuk koneksi remote debugging Chrome.

Pemanggilan model memakai API eksternal dan dapat memakai kredit layanan. Teks halaman dan instruksi tugas dikirim ke penyedia model. Pakai akun dan data simulasi.

## Tujuan sendiri

Di PowerShell dari folder proyek:

```powershell
.\jalankan_jev.ps1 -Url 'http://localhost:3000' -Goal 'Periksa apakah halaman login SIPINJAM menampilkan kolom NIS/NIP dan kata sandi. Jangan mengubah data.'
```

Jika SIPINJAM berjalan melalui skrip tunnel yang memakai secure cookie, gunakan link HTTPS tunnel terbaru sebagai `-Url`, khususnya untuk tugas login.

Untuk tugas CRUD, gunakan akun simulasi dan instruksi yang jelas membatasi perubahan pada data uji. Hasil `DONE` dari agent harus diperiksa lagi di aplikasi atau database; itu bukan bukti bahwa seluruh skenario berhasil.

## Sumber

- https://github.com/browser-use/jev-ultrafast
- https://docs.typesafe.ai/
- https://openrouter.ai/
