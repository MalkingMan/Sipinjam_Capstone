# Aktivasi akun siswa dan pemulihan password

## Akun siswa baru

1. TU menambahkan akun siswa atau mengimpor data resmi sekolah. Setiap akun baru berstatus **Menunggu aktivasi**, dengan kode unik yang berlaku selama 72 jam. Impor membatalkan seluruh batch jika ada baris yang gagal.
2. Kode tampil di **Kelola Akun** setelah penambahan atau impor. Verifikasi identitas setiap siswa, lalu berikan kode miliknya secara pribadi. Daftar kode hilang saat ditutup atau ketika halaman dimuat ulang. Jika perlu kode pengganti, pilih akun terkait, konfirmasi verifikasi identitas, isi alasan, lalu pilih **Terbitkan kode baru**.
3. Siswa membuka halaman login dan memilih **Gunakan kode dari TU**. Setelah memasukkan nomor induk, kode, dan password pribadi, siswa langsung masuk. Kode hanya berlaku sekali.

## Lupa password

1. Pengguna memasukkan nomor induk di halaman login, memilih **Lupa password?**, lalu membawa identitasnya ke TU.
2. TU memeriksa identitas pemilik, memilih akun aktif di **Kelola Akun**, mengisi alasan, lalu memilih **Terbitkan kode reset**. Langkah ini mencabut password dan sesi lama. Jika pengguna mengajukan permintaan, statusnya menjadi **Diproses TU** sampai kode digunakan.
3. Pengguna membuka **Gunakan kode dari TU**, memasukkan kode reset dalam waktu satu jam, lalu membuat password pribadi. Jika kode kedaluwarsa, TU dapat menerbitkan kode pengganti melalui akun yang menunggu aktivasi.

Kode hanya disimpan sebagai hash. Jaga kerahasiaan kode saat membagikannya. Password minimal enam karakter dan password awal sekolah `123456` ditolak untuk penetapan baru. Akun lama masih menggunakan password yang tersimpan. Untuk akun lama yang masih memakai password awal sekolah, TU dapat menanganinya satu per satu melalui prosedur reset.

Pendaftaran guru atau staf yang masih menunggu aktivasi tersedia melalui **Buat password akun guru / staf** di halaman pengaturan akun. Admin pertama tetap mengikuti proses bootstrap operator. Pembaruan ini menggunakan struktur tabel akun dan kode yang sudah ada.

---

## Catatan historis

# Pembaruan alur: pengaktifan langsung oleh TU

Ketentuan berikut menggantikan alur kode aktivasi siswa pada catatan versi awal di bawah.

1. TU memasukkan/mengimpor identitas resmi sekolah terlebih dahulu. NIS yang belum tercatat harus dibantu TU untuk ditambahkan.
2. Siswa membuka Daftar Akun, memasukkan NIS, password dan konfirmasi password. Nama/kelas mengikuti data resmi; siswa tidak memilih peran.
3. Setelah berhasil, tampil petunjuk datang ke TU dengan identitas siswa. Tidak ada sesi login dan tidak ada kode aktivasi awal.
4. TU membuka Kelola Akun, memilih siswa berlabel Sudah mendaftar, mengubah status menjadi Aktif. Status langsung tersimpan tanpa kolom alasan, checkbox, atau tombol simpan tambahan. Tombol Simpan akun hanya untuk perubahan identitas/peran.
5. Siswa login menggunakan password yang dibuatnya. Pendaftaran ulang ditolak agar tidak menimpa password. Untuk klaim NIS yang salah, TU memverifikasi pemilik dan memakai pemulihan password.
6. Kode hanya dipakai untuk pemulihan lupa password (berlaku 1 jam) dan bootstrap admin pertama melalui operator. Tombol pemulihan pada halaman daftar terpisah dari formulir pendaftaran biasa.
7. Migrasi menambah registration_submitted. Akun yang sudah aktif ditandai sudah terdaftar. Akun pending lama perlu mengisi pendaftaran terlebih dahulu. Identitas, status, barang dan riwayat tidak diubah oleh penambahan kolom ini.

Tes mencakup penolakan login sebelum persetujuan TU, larangan aktivasi tanpa verifikasi, pendaftaran ulang yang tidak menimpa password, serta pemulihan password dan pencabutan sesi.

---

## Catatan implementasi versi awal (historis)

# Akun warga sekolah — Fase 1

## Perilaku yang diterapkan

- Pendaftaran publik diganti aktivasi/reset menggunakan nomor induk dan kode TU. Nama, kelas, dan peran tidak diambil dari formulir publik.
- TU membuat satu akun atau mengimpor maksimum 200 baris TAB dari spreadsheet. Impor bersifat atomik: satu baris gagal membatalkan seluruh batch. Format tanpa header: `nomor_induk<TAB>nama<TAB>kelas_jabatan<TAB>role<TAB>identity_type`.
- Role: `siswa`, `guru` (termasuk staf peminjam), `admin` (TU). Jenis identitas `nis`, `nip`, atau `internal`. NIP harus 18 digit hanya bila memilih NIP. Master guru penanggung jawab juga boleh tanpa NIP.
- Status: `pending`, `active`, `inactive`. Akun pending/nonaktif tidak bisa login atau meminjam. Tidak ada penghapusan akun dari panel agar riwayat tetap terjaga.
- Kode aktivasi berlaku 72 jam; kode reset berlaku 1 jam. Penerbitan kode memerlukan konfirmasi verifikasi identitas dan alasan TU. Kode hanya tampil setelah penerbitan, disimpan sebagai hash, dan diganti saat menerbitkan ulang.
- Penerbitan kode mencabut sesi dan menonaktifkan password lama. Pemilik wajib menetapkan password baru minimal 10 karakter sebelum memperoleh sesi baru. Penggunaan kode bersamaan hanya satu yang berhasil.
- Permintaan lupa password masuk antrean TU, menjadi diproses saat kode diterbitkan, dan selesai setelah kode digunakan. Kode kedaluwarsa dapat diterbitkan ulang melalui akun terkait.
- Identitas resmi hanya diubah TU. Pemilik dapat mengubah kontak/organisasi dan password; nilai kontak kosong benar-benar menghapus nilai sebelumnya.
- Perubahan akun oleh TU mencabut sesi dan kode terdahulu. Akun nonaktif dengan password yang masih sah dapat diaktifkan kembali; jika belum mempunyai password, ubah ke pending lalu terbitkan kode.
- Admin tidak dapat menonaktifkan/menurunkan peran sendiri atau menerbitkan kode reset untuk dirinya sendiri. Gunakan Ganti Password di profil. Untuk lupa password admin, perlukan admin TU lainnya.
- Audit akun mencatat aktor, target, perubahan, dan waktu. Kode/password tidak dimasukkan audit. Panel menampilkan 100 peristiwa terbaru; database menyimpan seluruh peristiwa.
- Sesi 8 jam dan rate limit disimpan di MySQL, dibagikan antar proses. Batas bawaan 300 percobaan per IP (dapat diatur melalui AUTH_IP_LIMIT untuk jaringan sekolah bersama) dan 30 per identitas/endpoint selama 15 menit. Deployment reverse proxy perlu konfigurasi alamat klien terpercaya yang sesuai; jangan mengaktifkan trust proxy sembarang.
- Ekspor CSV menetralkan formula-like text, termasuk awalan whitespace/control. Validasi hasil impor CSV pada versi Excel/LibreOffice sekolah tetap diperlukan.

## Menyiapkan instalasi atau upgrade

Migrasi belum dijalankan terhadap database aplikasi oleh pekerjaan ini. Tes integrasi memakai database sementara tersendiri.

1. Backup database lama, pastikan dapat dipulihkan, dan hentikan penulisan selama upgrade.
2. Di direktori `backend`, periksa `.env` (terutama DB_NAME dan kredensial), lalu jalankan `npm run migrate`. Untuk instalasi kosong jalankan `npm run init-db` dahulu. Init sudah mengikuti DB_NAME.
3. Migrasi menambahkan tabel sesi, kode, rate limit, audit, dan kolom status/jenis identitas/versi akun. Password plaintext lama diubah menjadi scrypt; login plaintext tidak lagi didukung.
4. Admin lama tetap aktif agar dapat meninjau data. Siswa/guru lama berstatus pending dan perlu diverifikasi serta diberi kode oleh TU. Password lama yang dikenal sebagai password demo tetap harus diganti oleh operator/pemilik; jangan memakai akun contoh untuk produksi.
5. Pada instalasi tanpa admin, jalankan `npm run bootstrap-admin` dari direktori backend. Masukkan ID dan nama petugas. Skrip menolak jika admin sudah ada, dan menghasilkan kode aktivasi sekali pakai selama 72 jam. Buka Aktivasi / Reset Akun untuk menetapkan password pertama. Kode ditampilkan di terminal operator, sehingga jangan merekam/membagikan log terminal tersebut.
6. Restart backend dan frontend. Login TU → Kelola Akun → tambah/impor identitas → pilih pemilik → verifikasi → terbitkan kode → bagikan secara pribadi lewat prosedur sekolah.
7. Saat akan menonaktifkan pengguna, periksa pinjaman yang belum selesai dan tetap tindak lanjuti pengembalian. Penonaktifan tidak menyelesaikan pinjaman.

Untuk akun admin yang kehilangan akses tanpa admin lain, pemulihan membutuhkan operator database yang berwenang; tidak ada endpoint pemulihan admin publik. Simpan akses operator dan siapkan minimal dua akun TU yang berbeda untuk menghindari ketergantungan pada satu petugas.

## Keamanan operasional

Gunakan HTTPS dan COOKIE_SECURE=true di produksi, origin yang tepat, akun DB terbatas, serta backup ke media terkontrol. Jangan mengirim kode lewat grup umum. Semua admin memiliki kewenangan pengelolaan akun, termasuk memberi role admin; bagikan peran ini hanya kepada petugas yang berwenang. Data demo frontend tidak diimpor otomatis atau dipakai sebagai sumber autentikasi.

Kode/reset dan sesi dipertahankan melalui restart. Backup database berisi hash password/kode dan data pribadi; perlakukan sebagai data terbatas. Deploy ke domain/API lintas situs membutuhkan peninjauan cookie dan CORS tersendiri.

## Verifikasi

Jalankan `npm run lint`, `npm run build`, dan `npm test` dari root. Integrasi mencakup aktivasi, kode diganti/kedaluwarsa, aktivasi bersamaan, reset dan pencabutan password/sesi lama, sesi lintas proses, rate limit lintas proses, perubahan identitas terlarang, pengosongan kontak, impor rollback, dan guru tanpa NIP. Tes stok/flow lama tetap dijalankan.

Pengujian visual menyeluruh panel TU/mobile dan uji penerimaan bersama sekolah masih diperlukan sebelum peluncuran. Fase 2–6 pada master prompt belum dilaksanakan oleh perubahan fase ini.
