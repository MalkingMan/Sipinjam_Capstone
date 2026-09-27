# Perbaikan flow SIPINJAM

## Menjalankan perubahan

Tutup proses backend dan frontend SIPINJAM yang lama, lalu jalankan kembali
`jalankan_sipinjam.bat`. Buka `http://localhost:3000` dan masuk kembali menggunakan
akun yang sudah ada. Vite meneruskan `/api` ke backend pada port 3001.

Backend sekarang memverifikasi sesi HttpOnly dan role pada setiap permintaan.
Sesi berlangsung delapan jam dan disimpan dalam memori proses: restart backend
memerlukan login ulang. Login cepat dengan kredensial demo telah dihapus dari UI.
Akun yang sudah tersimpan di database tidak dihapus atau diganti passwordnya.

## Perubahan aplikasi

- Registrasi berhasil langsung membuat sesi login dan membuka dashboard siswa.
  Jika pemuatan dashboard gagal setelah akun tersimpan, pengguna dapat mencoba
  membuka dashboard kembali tanpa mengirim registrasi kedua kali.
- Endpoint massal penggantian users/kategori/barang/peminjaman dihapus. Penulisan
  sekarang per barang, kategori baru, pengajuan, dan aksi status pengajuan.
- Backend memvalidasi periode, jumlah, kategori, data surat, pemilik, role,
  ketersediaan, status asal, dan versi transaksi. Lock database mengurutkan
  penulisan agar dua pengajuan bersamaan tidak merebut stok yang sama.
- Pengajuan mempunyai ID permintaan yang digunakan kembali ketika respons
  jaringan tidak diterima. Server mengembalikan pengajuan yang sudah tersimpan.
- Stok periode dihitung dari puncak reservasi serentak. Barang yang terlambat
  belum tersedia lagi sebelum pengembalian. Pengambilan memeriksa stok fisik.
- Pengembalian, kondisi item, dan pengurangan stok rusak berat/hilang berada dalam
  satu transaksi SQL. Pengembalian dengan versi lama tidak dapat dijalankan ulang.
- Nama/kode barang disimpan pada detail pinjaman. Barang bersejarah diarsipkan
  sebagai nonaktif; API menolak penghapusan barang yang memiliki riwayat.
- Nomor surat diminta oleh halaman cetak, unik dalam penulisan yang diserialkan,
  dan tetap sama ketika diminta ulang. Pengaturan lama tidak menimpa counter baru.
- Halaman pengajuan berhasil menyediakan tombol **Cetak Surat** untuk OSIS/ekskul,
  langsung membuka surat transaksi yang baru disimpan. Kelas/pribadi tetap
  menuju verifikasi tanpa surat. Tombol **Lihat Peminjaman Saya** tetap tersedia.
- Cache bisnis berada di memori dan diperbarui setelah server menerima penulisan.
  Data pengguna lain dibatasi ke informasi reservasi tanpa identitas peminjam.
- Refresh data setiap 15 detik dan saat tab kembali aktif. Pembaruan tidak
  me-remount form yang sedang diisi. Kegagalan ditampilkan beserta pemulihan.
- Keranjang tetap per akun di localStorage, dimuat saat login, dan dibersihkan
  dari state saat logout. Respons akun sebelumnya tidak mengisi cache akun baru.
- Back/Forward dan deep link dibaca dari hash, rute tidak dikenal memiliki fallback,
  dan skip link memindahkan fokus tanpa mengubah halaman.
- Ganti password mempertahankan email/organisasi yang tidak dikirim dan
  membatalkan sesi lain akun tersebut.

## Database

Migrasi menambahkan `version` pada barang, peminjaman, dan pengaturan surat;
serta `barang_nama` dan `barang_kode` pada detail peminjaman. Nama/kode riwayat
lama diisi dari inventaris yang tersedia saat migrasi. Migrasi dapat diulang.

Migrasi telah diterapkan pada database pengembangan. Jumlah data sebelum dan
sesudah tetap: 3 pengguna, 21 barang, 4 peminjaman, dan 11 detail peminjaman.

## Verifikasi

- `npm run lint`: pemeriksaan TypeScript.
- `npm run build`: build frontend.
- `npm test`: regresi frontend dan integrasi MySQL.

Tes integrasi membuat database bernama acak `sipinjam_test_*`, menjalankan
instalasi dan migrasi dua kali, lalu memeriksa sesi, batas role, konkurensi stok,
retry, konflik versi, pengembalian, riwayat, profil, dan nomor surat. Database
uji tersebut dibersihkan setelah pengujian; tidak menggunakan isi database aplikasi.
Koneksi pengujian menggunakan konfigurasi `backend/.env` dan memerlukan hak
membuat/menghapus database uji.

Tes frontend memeriksa kesamaan perhitungan stok dengan backend, fallback rute,
keranjang per akun, kegagalan penyimpanan, dan respons terlambat lintas akun.
Pengujian ini tidak menggantikan pemeriksaan visual pada browser.

## Batas cakupan

Permintaan reset password tetap dicatat untuk TU; halaman pengelolaan reset oleh
TU belum termasuk enam tahap perbaikan ini. Konfigurasi deploy sekolah ditunda.
