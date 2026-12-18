# Audit kesiapan SIPINJAM — 14 November 2026

## Keputusan

**Belum direkomendasikan untuk penggunaan operasional penuh.** Fondasi aplikasi dan alur normal sudah cukup baik untuk dilanjutkan ke uji penerimaan terbatas dengan data simulasi. Hambatan utama adalah pengelolaan identitas pengguna, ketelitian stok/pengembalian, kelengkapan penanganan transaksi, rekam audit, dan kesiapan operasional.

Audit ini tidak mengubah kode aplikasi atau data bisnis. Ada perubahan lokal milik pengguna sebelum audit; perubahan tersebut dipertahankan. Dua dokumen audit/prompt ditambahkan sebagai hasil review.

## Cakupan dan bukti pengujian

- Menelusuri struktur frontend React/TypeScript, komponen peminjam/TU, API Express, skema dan migrasi MySQL, perhitungan ketersediaan/tanggal, autentikasi, sinkronisasi, surat, inventaris, serta pengujian yang ada.
- `npm run lint`: lulus; perintah ini menjalankan pemeriksaan TypeScript, bukan seluruh pemeriksaan kualitas kode/security.
- `npm run build`: lulus; JavaScript utama sekitar 442,46 kB sebelum gzip, 114,81 kB setelah gzip.
- `npm test`: lulus. 3 tes waktu, 4 tes regresi frontend, dan 12 hasil tes backend termasuk subtes integrasi MySQL. Database integrasi dibuat sementara oleh test runner, terpisah dari database aplikasi.
- Integrasi meliputi sesi/otorisasi, registrasi, stok bersamaan, retry pengajuan, konflik versi, transisi, rollback pengembalian, penomoran surat, koreksi pengambilan, dan organisasi.
- Halaman login lokal berhasil dibuka dan dilihat melalui Chrome desktop. Browser terintegrasi mengalami timeout; pemeriksaan tampilan kemudian dilakukan melalui Chrome. Halaman login terlihat rapi dan memiliki hierarki yang jelas.
- **Belum dilakukan**: penelusuran visual seluruh halaman setelah login, pengujian mobile 375 px/landscape, uji pengguna nyata siswa/guru/TU, pemeriksaan hasil cetak semua kasus, load test, audit dependency menyeluruh, atau verifikasi konfigurasi server produksi/backup nyata. Temuan halaman internal di bawah berasal dari kode, bukan klaim hasil klik seluruh alur.
- PDF dokumentasi dan arsip diagram tidak dijadikan bukti bahwa implementasi telah memenuhi SOP. Kode aktual menjadi dasar review.

## Yang sudah baik

1. Peran siswa, guru, dan admin TU, dengan pengecekan otorisasi API dan kepemilikan transaksi.
2. Password baru di-hash dengan scrypt; sesi memakai cookie HttpOnly, SameSite, expiry; asal request penulisan dibatasi.
3. Katalog, pencarian/kategori, kalender ketersediaan, keranjang, formulir dua langkah, dan riwayat.
4. Alur surat fisik: menunggu surat → verifikasi TU → disetujui → diserahkan → dikembalikan.
5. Persetujuan tidak langsung dianggap pengambilan fisik; stok fisik dan reservasi jadwal dibedakan dalam backend.
6. Lock transaksi database, rollback, version conflict, dan idempotensi pembuatan pengajuan sudah tersedia.
7. Barang terlambat tetap menahan ketersediaan; ada koreksi pengambilan untuk pengajuan disetujui yang melewati jadwal.
8. Snapshot nama/kode barang dan organisasi menjaga sebagian informasi historis.
9. Cetak surat, nomor unik melalui transaksi, inventaris, organisasi/kelas/ekskul, penanggung jawab, dan ekspor CSV sudah tersedia.
10. Banyak dialog sudah memakai focus trap, Escape, pengembalian fokus, label kontrol, dan feedback loading/error.

## Alur yang sudah berjalan

Daftar/login → katalog → daftar pinjam → isi jadwal dan kegiatan → review → kirim → menunggu surat fisik → cetak dan urus tanda tangan → serahkan surat ke TU → TU konfirmasi surat → TU setujui/tolak → barang siap diambil → TU mencatat penyerahan → dipinjam/terlambat → TU memeriksa pengembalian → selesai.

Alur ini masuk akal **apabila SOP sekolah memang mewajibkan surat fisik untuk setiap peminjaman**. Surat fisik bukan kesalahan desain. Yang perlu dilengkapi adalah jalan keluar ketika kegiatan batal, surat salah, barang rusak sebagian, peminjam lupa password, atau petugas berganti.

## Temuan prioritas tinggi — selesaikan sebelum operasional penuh

### F01 — Pendaftaran belum membuktikan keanggotaan sekolah

`backend/app.js:111–118`: NIS numerik, nama, kelas, dan password cukup untuk memperoleh akun siswa sekaligus sesi. Tidak ada pencocokan daftar siswa, undangan, atau status menunggu aktivasi. Orang luar yang mengetahui URL bisa mendaftar; NIS siswa asli dapat lebih dahulu diklaim. Profil nama/kelas juga dapat diubah sendiri (`app.js:155–170`).

**Perbaikan:** gunakan data induk/undangan atau verifikasi TU; akun yang belum aktif tidak boleh meminjam. Pisahkan identitas resmi dari kontak yang boleh diedit sendiri. Sediakan penonaktifan alumni/pegawai keluar dan pencabutan sesi.

### F02 — Lupa password berhenti pada pencatatan permintaan

`backend/app.js:120–126` hanya mencatat permintaan. Tidak ditemukan API atau panel TU untuk melihat, memverifikasi, dan menyelesaikannya. Endpoint profil hanya mengizinkan pemilik akun sendiri. UI registrasi menyuruh menghubungi TU untuk akun guru, tetapi panel pembuatan akun guru/TU juga belum tersedia.

**Perbaikan:** kelola akun siswa/guru/TU sesuai kewenangan; antrian reset, verifikasi identitas, kredensial sementara sekali pakai/berkedaluwarsa, wajib ganti password, dan rekam audit. Jangan menyelesaikan operasi harian dengan edit SQL manual.

### F03 — Satu kondisi pengembalian berlaku untuk semua unit dalam satu jenis

`backend/app.js:301–310`, `backend/schema.sql` tabel `peminjaman_items`, dan `AdminDashboard.tsx:83`: satu `kondisi_kembali` per `barang_id`. Jika meminjam 5 kursi, sistem tidak dapat menyimpan 4 baik dan 1 rusak. Memilih rusak berat mengurangi stok sebanyak `i.jumlah`, yaitu seluruh 5 unit. Proses koreksi pengambilan mempunyai pola serupa.

**Perbaikan:** kuantitas per kondisi dan transaksi pengembalian bertahap. Validasi jumlah yang diproses tidak melebihi sisa pinjaman. Simpan outstanding; jangan menyelesaikan pinjaman yang belum seluruhnya dituntaskan.

### F04 — Kerusakan dicampur dengan pengurangan aset

Rusak berat dan hilang sama-sama langsung mengurangi `stok_total`. Rusak ringan langsung kembali menjadi stok fisik tersedia; tidak ada jumlah perawatan per jenis. Status `perawatan` berlaku pada seluruh jenis barang, dan perubahan status diblokir bila ada reservasi aktif.

**Dampak:** jumlah aset, jumlah layak pinjam, dan jumlah dalam perawatan sulit direkonsiliasi; perbaikan satu unit tidak mempunyai riwayat pemulihan yang jelas. Pengurangan akibat rusak juga dapat membuat reservasi mendatang tidak lagi terpenuhi tanpa daftar konflik khusus.

**Perbaikan:** pisahkan total aset, layak pakai, dipinjam, perawatan, hilang, dan penghapusan resmi. Catat mutasi beserta alasan/petugas. Sediakan antrian konflik reservasi setelah kerusakan; jangan membatalkan otomatis tanpa penanganan TU.

### F05 — Pembatalan setelah disetujui belum tersedia

`backend/app.js:283–287`: cancel/reject hanya berlaku pada status pending. Untuk status disetujui yang belum diambil, peminjam tidak bisa membatalkan dan TU tidak punya pencabutan biasa. Koreksi `tidak_diambil` baru dibuka setelah tanggal akhir terlewati.

**Perbaikan:** pembatalan sebelum penyerahan atau permintaan pembatalan ke TU, lengkap dengan alasan, konfirmasi, pelepasan reservasi, dan audit. Setelah barang keluar, gunakan pengembalian; jangan memakai pembatalan untuk menghilangkan barang yang masih di tangan peminjam.

### F06 — Pengajuan tanpa surat dapat memblokir stok sepanjang jadwal

`backend/loan-rules.js:2`: status menunggu surat/verifikasi ikut mereservasi. Belum ada batas penyerahan surat, batas durasi maksimum yang tegas, jumlah pengajuan aktif per akun, atau proses kedaluwarsa pending. Untuk durasi >7 hari, checkbox persetujuan cukup agar validasi lolos; tidak ditemukan snapshot persetujuan itu di row transaksi.

**Dampak:** pengajuan yang ditinggalkan dapat menutup ketersediaan pada rentang panjang. Setelah rentangnya selesai ia tidak otomatis memblokir semua tanggal masa depan, tetapi tetap menumpuk di antrean.

**Perbaikan:** tentukan kapan reservasi dimulai, tenggat surat, kuota, batas durasi, dan persetujuan pengecualian oleh TU berdasarkan surat. Simpan bukti verifikasi, bukan sekadar klaim checkbox.

### F07 — Identitas approver dan catatan tertimpa

`backend/app.js:315` memperbarui `approver_id` pada setiap tindakan admin, termasuk serah terima/pengembalian, serta mengganti `catatan_admin`. Petugas yang menyetujui dapat berubah menjadi petugas yang menerima barang. Audit koreksi pengambilan sudah ada, tetapi bukan audit lengkap semua transisi.

**Perbaikan:** event log append-only: aktor, waktu, aksi, status sebelum/sesudah, alasan, dan perubahan kuantitas. Pisahkan penerima surat, penyetuju, petugas serah terima, serta petugas pengembalian.

### F08 — Cetak ulang surat tidak mempertahankan isi asli

`CetakSuratView.tsx:21,255–286` menggunakan pengaturan pejabat saat ini dan tanggal hari cetak. Surat bernomor sama yang dicetak ulang setelah pergantian pejabat/hari akan berbeda. `backend/app.js:338` juga memakai segmen tetap `/XI/` dan tahun dari pengaturan, tanpa rollover otomatis.

**Perbaikan:** simpan snapshot tanggal terbit, pejabat, template, dan data surat ketika diterbitkan; revisi harus eksplisit. Konfirmasi arti `XI`: jika kode bulan, harus mengikuti tanggal terbit; jika kode klasifikasi resmi, jangan otomatis mengubahnya. Tentukan aturan penomoran lintas tahun bersama TU.

### F09 — Ekspor belum menetralkan formula spreadsheet

`AdminRiwayatPeminjaman.tsx:157–165` hanya meng-escape tanda kutip, koma, dan newline. Nama/kelas dari input pengguna dapat diawali penanda formula; quoting CSV bukan perlindungan formula.

**Perbaikan:** ekspor teks dengan penanganan formula yang diuji di aplikasi spreadsheet target, atau XLSX dengan sel teks eksplisit. Sertakan pengujian string berawalan `=`, `+`, `-`, `@`, tab/CR/LF. Mekanisme risikonya dijelaskan dalam [OWASP CSV Injection](https://github.com/OWASP/www-community/blob/master/pages/attacks/CSV_Injection.md).

### F10 — Kesiapan produksi dan pemulihan belum dibuktikan

`backend/app.js:33` menyimpan sesi dan rate limit dalam Map proses; restart menghapus sesi, beberapa instance tidak berbagi sesi. Skrip utama menjalankan development server. `/api/health` tidak memeriksa koneksi DB. Belum tersedia runbook produksi yang memadai, bootstrap admin pertama, serta bukti backup dan restore berhasil. Contoh env memakai user DB root dan cookie non-secure untuk lokal; ini **bukan bukti bahwa server produksi menggunakan konfigurasi tersebut**.

**Perbaikan:** konfigurasi produksi HTTPS/same-origin, cookie secure, user DB terbatas, sesi/rate limit yang sesuai deployment, security headers, readiness database, log tanpa rahasia, restart terkelola, backup terjadwal dan latihan restore. Lihat [panduan keamanan produksi Express](https://expressjs.com/en/advanced/best-practice-security/). Jangan menganggap mengganti satu variabel env cukup untuk siap produksi.

## Temuan lanjutan dan kebutuhan kebijakan

### F11 — Cakupan warga sekolah belum lengkap

Role hanya siswa/guru/admin; kategori hanya OSIS/ekskul/kelas (`types.ts`, `loan-rules.js:38`). Guru bisa meminjam melalui kategori yang ada, tetapi belum ada alur eksplisit kebutuhan mengajar pribadi atau kegiatan staf/unit kerja. Tidak semua guru mempunyai NIP 18 digit; master penanggung jawab guru mewajibkannya (`app.js`, `savePerson`).

**Keputusan sekolah:** siapa yang berhak meminjam, kebutuhan yang diperbolehkan, identitas guru non-ASN, dan kapan surat wajib. Jangan menambah peminjaman pribadi/nonsekolah tanpa persetujuan kebijakan.

### F12 — Jadwal masih harian meskipun formulir memiliki jam

`peakReserved` memakai rentang tanggal inklusif; terlambat ditentukan tanggal, bukan jam. Jam dalam surat tidak membuat peminjaman pagi dan siang dapat berbagi barang pada hari sama. Kalender hari libur, lead time verifikasi, dan perpanjangan belum ada.

**Keputusan sekolah:** reservasi per hari atau per jam, jam kembali yang mengikat, hari layanan, pengajuan mendadak, prioritas guru versus urutan reservasi. Bila memilih per hari, jelaskan eksplisit di UI. Kalender libur sekolah harus dapat dikelola TU.

### F13 — Navigasi dan informasi stok belum konsisten

- `PeminjamanSaya.tsx:21–44` tidak menyediakan filter Disetujui/Siap Diambil, walaupun status ini memiliki tindakan penting.
- `DaftarPinjamSheet.tsx:74` menamai `stok_total` sebagai “Stok fisik”, berbeda dengan katalog yang memakai `stok_tersedia`.
- `KatalogBarang.tsx:569` menampilkan total penambahan berdasarkan `stok_tersedia`, sedangkan handler baris 86 membatasi ke `stok_total`; angka konfirmasi bisa berbeda dengan hasil.
- `App.tsx` belum memetakan label `tidak_diambil` dalam modal umum.
- KPI “Menunggu Approval” mencampur pengajuan yang masih harus menyerahkan surat; tindakan berikutnya sebaiknya lebih jelas.

**Perbaikan:** istilah status/stok tunggal dan tampilkan langkah berikutnya, tempat pengambilan, jam layanan, serta tenggat pada setiap transaksi.

### F14 — Formulir dan aksesibilitas perlu penyelesaian

Form sudah berlabel dan memiliki ringkasan error `role=alert`, tetapi umumnya belum menautkan error per field, menandai `aria-invalid`, atau memindahkan fokus ke ringkasan error. Toast katalog dibuat lewat DOM dan hilang setelah dua detik tanpa live region. Banyak teks bantuan/label 10–12 px; `index.css` belum menangani `prefers-reduced-motion`.

**Perbaikan:** error per field + ringkasan berlink/fokus, status yang diumumkan pembaca layar, ukuran teks/kontrol nyaman, reduced motion, dan uji keyboard, 375/768/1440 px, landscape, serta zoom 200%. Ini review kode; jangan menyatakan kontras atau seluruh breakpoint sudah lulus tanpa pengukuran.

### F15 — Pelaporan dan sinkronisasi akan membesar

Bootstrap memuat seluruh barang termasuk gambar base64, seluruh riwayat untuk TU, serta reservasi untuk peminjam; frontend polling tiap 15 detik (`App.tsx:86`, `app.js:61,137`). Tidak ada pagination server. Ekspor CSV sudah ada, tetapi filter tanggal/status/organisasi, rincian rusak/hilang, dan ringkasan semester belum lengkap. Pencarian riwayat menurunkan huruf query, tetapi tidak semua field sebelum `includes` (`AdminRiwayatPeminjaman.tsx:38`).

**Perbaikan:** endpoint ringkasan/list/detail, pagination, filter server, media URL terpisah, dan pengukuran beban realistis. Tidak perlu langsung menambah arsitektur rumit.

### F16 — Draft, revisi, dan notifikasi

Keranjang disimpan per akun, tetapi isi kegiatan/jadwal formulir hanya di state React; pindah halaman/reload dapat menghilangkannya. Tidak ada revisi terstruktur yang diminta TU, perpanjangan, ataupun pengingat jatuh tempo terjadwal. Polling data bukan notifikasi aktif.

**Saran:** draft per akun dan pemulihan, revisi sebelum approval atau ajukan ulang dengan salinan data, perpanjangan yang memeriksa bentrok, notifikasi internal untuk tindakan penting. WhatsApp/email dan QR dapat menyusul; tidak wajib untuk versi pertama.

### F17 — Instalasi/migrasi perlu dirapikan

- `backend/init-db.js` mengeksekusi `schema.sql` yang hardcode database `sipinjam`, sedangkan migrasi/server membaca `DB_NAME`.
- `ensureOrganisasi` melakukan INSERT IGNORE seed default pada setiap init/migrate; pilihan default yang dihapus dapat muncul lagi pada startup berikutnya.
- `backend/migrate-from-browser.js` masih merujuk port 5000, endpoint/payload lama, dan localStorage yang sekarang dibersihkan aplikasi. Jangan menjalankannya sebagai prosedur migrasi saat ini.
- `src/data/seedData.ts` masih memuat kredensial demo; tidak ditemukan sebagai sumber autentikasi runtime aktif. Keberadaan akun demo tersebut di database produksi belum diperiksa.

**Perbaikan:** inisialisasi dan migrasi menghormati DB_NAME, seed satu kali yang terlacak, bootstrap admin aman, pisahkan data demo, dokumentasikan migrasi dan rollback. Hindari penghapusan user yang menghapus riwayat melalui FK CASCADE; gunakan penonaktifan.

### F18 — Mengosongkan profil opsional tidak tersimpan

`EditAkunView.tsx:71` mengirim email/organisasi kosong sebagai `undefined`; JSON menghilangkan key, sedangkan backend hanya memperbarui key yang hadir. Pengguna mendapat hasil simpan, tetapi data sebelumnya bisa tetap ada. Kirim nilai pengosongan eksplisit dan uji perilakunya.

## Flow target yang disarankan

1. Akun terverifikasi dan aktif.
2. Pilih periode → lihat ketersediaan → pilih barang dan jumlah.
3. Isi kegiatan/PJ → review aturan dan ringkasan → kirim.
4. Jika surat wajib: terbitkan snapshot surat → tanda tangan sesuai SOP → serahkan sebelum tenggat → TU verifikasi kelengkapan.
5. TU menyetujui, menolak dengan alasan, atau meminta revisi.
6. Siap diambil; dapat dibatalkan sesuai kebijakan sebelum penyerahan.
7. TU mencatat jumlah/kondisi awal, penerima, petugas, dan waktu serah terima.
8. Sistem memantau outstanding, jatuh tempo, dan perpanjangan yang disetujui.
9. Pengembalian dapat bertahap, dengan jumlah tiap kondisi; rusak masuk perawatan, kehilangan ditangani sebagai kasus tersendiri.
10. Selesai setelah seluruh unit dipertanggungjawabkan; riwayat, dokumen, dan audit tetap dapat ditelusuri.

## Kriteria layak digunakan

- F01–F10 ditangani dan diverifikasi; ruang lingkup pengguna/jadwal F11–F12 disepakati.
- Akun siswa, guru termasuk non-ASN bila digunakan, serta TU dapat dikelola tanpa SQL manual.
- Kasus 5 unit: 3 baik, 1 rusak, 1 belum kembali dicatat benar; penerimaan ulang tidak menggandakan stok.
- Dua orang berebut unit terakhir tidak overbook; transaksi gagal tidak meninggalkan perubahan parsial.
- Batal sebelum pengambilan melepaskan reservasi; barang yang benar-benar keluar tidak hilang dari outstanding.
- TU berbeda dapat menyetujui/menyerahkan/menerima tanpa menimpa identitas petugas sebelumnya.
- Cetak ulang surat tetap sama setelah tanggal/pejabat berubah.
- UI tiap peran diuji browser desktop/mobile, keyboard, error koneksi, sesi habis, dan printer/PDF.
- Restore backup ke database terpisah berhasil dan terdokumentasi.
- Uji penerimaan bersama minimal perwakilan siswa, guru, dan TU menggunakan skenario harian serta pengecualian.

QR/barcode, WhatsApp, tanda tangan elektronik, dashboard analitik lanjutan, dan aplikasi mobile merupakan tambahan; jangan mendahulukannya daripada ketepatan stok dan kelengkapan alur.
