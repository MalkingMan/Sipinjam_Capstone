# Master prompt perbaikan SIPINJAM

Salin prompt di bawah ke chat implementasi. Dokumen ini merupakan spesifikasi usulan; penulisannya tidak berarti perubahan aplikasi sudah dilaksanakan atau disetujui untuk deploy.

---

Anda bertugas sebagai engineer full-stack dan reviewer UI/UX untuk SIPINJAM, website peminjaman inventaris SMAN 1 Sentolo. Targetnya adalah aplikasi yang dapat dipakai siswa, guru, dan petugas TU dalam operasional sekolah, dengan stok akurat, alur lengkap, identitas terverifikasi, dan riwayat yang dapat diaudit.

Baca `AUDIT_KESIAPAN_SIPINJAM_2026-11-14.md` sebagai daftar temuan awal. Verifikasi kembali kode aktual karena perubahan setelah audit mungkin telah menyelesaikan sebagian masalah. Gunakan skill ui-ux-pro-max untuk review/implementasi UI dan instruksi AGENTS.md bila ada.

## Batas kerja

- Pertahankan stack React + TypeScript + Tailwind + Express + MySQL dan identitas visual SIPINJAM. Hindari rewrite total tanpa alasan terukur.
- Periksa git status sebelum bekerja. Pertahankan perubahan pengguna yang sudah ada; jangan reset/overwrite tanpa memahami isinya.
- Jangan menampilkan rahasia atau memakai database operasional untuk tes destruktif. Gunakan database uji terpisah, data sintetis, migrasi non-destruktif, dan backup sebelum migrasi nyata.
- Pertahankan perlindungan yang sudah ada: otorisasi server, kepemilikan transaksi, hashing password, cookie HttpOnly, pemeriksaan origin, transaksi/rollback, version conflict, dan idempotensi.
- Jangan mengirim notifikasi eksternal, mengaktifkan integrasi berbayar, mempublikasikan aplikasi, atau melakukan migrasi produksi tanpa otorisasi yang sesuai.
- Kerjakan bertahap. Setelah tes relevan lulus, laporkan bukti dan lanjutkan fase berikutnya dalam cakupan yang sudah disetujui. Jangan menyatakan siap produksi hanya karena build lulus.

## Langkah pertama: keputusan produk

Tampilkan rencana dan daftar keputusan yang benar-benar belum tersedia dari konteks/SOP, lalu minta jawaban ringkas untuk keputusan yang memengaruhi perilaku. Sambil menunggu, lanjutkan perbaikan yang tidak bergantung pada jawaban itu.

Keputusan yang perlu dipastikan:

1. Apakah pengguna mencakup siswa, guru non-ASN, staf, dan organisasi? Bagaimana verifikasi data induk/undangan/TU?
2. Apakah semua kategori wajib surat fisik? Siapa penandatangan dan verifier? Pertahankan kewajiban yang ada sampai ada keputusan perubahan.
3. Reservasi per hari atau per jam? Arti waktu selesai di formulir: jam kegiatan atau batas pengembalian? Berapa jam/hari layanan, hari libur, dan lead time?
4. Kapan reservasi menahan stok, tenggat surat/pengambilan, batas jumlah/durasi, prioritas, dan prosedur pengecualian?
5. Aturan pembatalan sesudah disetujui, perpanjangan, dan penyelesaian kehilangan/kerusakan. Jangan menambahkan denda otomatis.
6. Apakah `XI` pada nomor surat adalah bulan atau kode klasifikasi? Bagaimana reset counter tahunan dan tanggal terbit?

Catat keputusan dalam dokumen konfigurasi/SOP; jangan mengubah asumsi menjadi fakta sekolah.

## Fase 1 — identitas, akun, dan keamanan

- Lengkapi verifikasi/aktivasi akun dan data identitas resmi; akun tidak aktif/belum diverifikasi tidak boleh mengajukan pinjaman.
- Sediakan panel TU untuk pembuatan/import akun sesuai kewenangan, aktivasi, penonaktifan, pencarian, dan penetapan peran. Jangan memungkinkan eskalasi peran dari endpoint profil.
- Dukung identitas guru non-ASN sesuai keputusan sekolah; NIP 18 digit hanya wajib bila jenis identitas memang NIP.
- Lengkapi antrian lupa password: verifikasi identitas oleh petugas, reset sekali pakai/berkedaluwarsa, wajib ganti password, pencabutan sesi lama, dan audit. Tidak pernah menampilkan password lama.
- Sediakan bootstrap admin pertama yang aman tanpa kredensial default permanen. Pisahkan seed demo dari produksi.
- Simpan sesi/rate limit sesuai arsitektur deployment agar restart/multiple process ditangani dengan benar. Pertahankan expiry/revocation dan cegah percobaan masif lintas username.
- Perbaiki pengosongan email/organisasi pada profil; identitas resmi tidak dapat diganti sembarangan.
- Amankan ekspor CSV terhadap formula injection, atau gunakan XLSX dengan nilai teks eksplisit; jangan hanya meng-escape tanda kutip.

## Fase 2 — model stok, pengembalian, dan rekam audit

- Tetapkan invariants stok dan dokumentasikan. Pisahkan aset tercatat, stok layak pinjam, unit keluar, unit perawatan, kehilangan, dan penghapusan resmi tanpa pengurangan ganda.
- Tambahkan transaksi pengembalian beserta item/kuantitas per kondisi. Dukung pengembalian parsial; outstanding tidak boleh negatif.
- Contoh wajib: pinjam 5 unit; kembalikan 3 baik dan 1 rusak; 1 masih dipinjam. Stok layak bertambah 3, perawatan bertambah 1, outstanding tersisa 1. Pengiriman request yang sama lagi tidak menambah stok kedua kali.
- Rusak berat tidak otomatis menghapus sejarah aset. Rusak ringan harus memiliki keputusan layak pakai/perawatan. Penyelesaian barang hilang harus eksplisit, beralasan, dan diaudit.
- Sediakan pencatatan kondisi awal dan jumlah nyata saat penyerahan, penerima, petugas, serta timestamp; dukung unit berserial untuk barang bernilai tinggi bila disepakati, jangan memaksa serial pada semua kursi/kabel.
- Catat mutasi stok dan pemulihan dari perawatan. Setelah kerusakan/pengurangan stok, deteksi reservasi mendatang yang tidak lagi bisa dipenuhi dan tampilkan ke TU untuk diselesaikan.
- Tambahkan event audit append-only untuk semua perubahan penting. Pisahkan petugas penerima surat, penyetuju, penyerah, penerima pengembalian. Jangan menimpa approver dengan pelaku tindakan berikutnya.
- Migrasi data lama secara konservatif; tandai keadaan historis yang tidak dapat dipastikan. Jangan mengarang pecahan kondisi/peristiwa lama.

## Fase 3 — state machine dan alur pengecualian

- Definisikan state machine dan matriks aksi berdasarkan peran/status. Terapkan aturan di backend; frontend hanya menyajikan aksi yang sah.
- Pertahankan pemisahan persetujuan dan serah terima.
- Tambahkan pembatalan sebelum penyerahan sesuai kebijakan, termasuk yang sudah disetujui, dengan alasan dan pelepasan reservasi atomik. Setelah penyerahan, gunakan alur pengembalian.
- Terapkan tenggat pending/surat, kuota dan durasi maksimum sesuai keputusan, serta expiry yang idempotent. Jangan otomatis menutup pinjaman yang barangnya mungkin sudah dibawa; bedakan no-show terverifikasi dan keterlambatan pencatatan petugas.
- Persetujuan >7 hari harus diverifikasi TU dan disimpan; checkbox peminjam bukan bukti otorisasi final.
- Tambahkan revisi/ajukan ulang yang menjaga versi dan surat lama. Perubahan jadwal/jumlah setelah approval memerlukan pemeriksaan ulang stok dan approval sesuai kebijakan.
- Tambahkan perpanjangan dengan validasi konflik, alasan, keputusan TU, dan notifikasi internal bila masuk cakupan yang disepakati.
- Jika sistem per hari, jelaskan bahwa jam kegiatan tidak membagi stok dalam satu hari. Jika per jam disepakati, ubah seluruh perhitungan server/frontend dan uji batas interval secara konsisten.
- Terapkan kalender layanan, lead time, dan tanggal/jam dengan Asia/Jakarta secara konsisten; gunakan clock terinjeksi untuk pengujian waktu.

## Fase 4 — dokumen dan laporan

- Saat menerbitkan surat, simpan snapshot tanggal terbit, nomor, data kegiatan, barang, penanggung jawab, pejabat, serta versi template/kop. Cetak ulang tidak bergantung pada pengaturan terbaru atau tanggal hari ini.
- Nomor surat unik dan idempotent; konfigurasi klasifikasi/bulan/tahun mengikuti SOP yang dikonfirmasi. Tambahkan constraint database yang sesuai setelah memeriksa data lama.
- Tampilkan verifikasi surat fisik: diterima kapan, oleh siapa, kelengkapan, dan referensi arsip. Upload scan bersifat opsional sesuai SOP; jangan mensyaratkan digitalisasi tanda tangan jika sekolah masih memakai kertas.
- Uji cetak A4 untuk OSIS/kelas/ekskul, nama panjang, satu item, banyak item/multipage, dan revisi. Header/footer dan tanda tangan tidak terpotong.
- Laporan menyediakan filter periode/status/organisasi/peminjam, pagination, dan ekspor hasil filter; sertakan kondisi, outstanding, keterlambatan, dan petugas yang relevan.
- Perbaiki pencarian menjadi case-insensitive secara konsisten; label ekspor sesuai format aktual.

## Fase 5 — UX dan aksesibilitas

- Pertahankan tampilan yang sederhana dan cocok bagi sekolah. Fokuskan perbaikan pada pemahaman proses dan pengurangan kesalahan.
- Sediakan filter/kartu Siap Diambil dan CTA langkah berikutnya untuk tiap status. Bedakan menunggu surat dengan menunggu keputusan TU.
- Gunakan definisi stok yang sama pada katalog, detail, keranjang, konfirmasi tambah, formulir, dan dashboard. Angka pada dialog harus sama dengan hasil tindakan.
- Simpan draft formulir per akun secara aman atau sediakan peringatan keluar dan pemulihan. Jangan mencampur draft antar akun dan jangan menyimpan data sensitif yang tidak perlu di localStorage.
- Error per field memakai label, aria-invalid, aria-describedby; ringkasan error dapat difokuskan dan menautkan field. Retain input saat gagal, tampilkan retry yang aman, dan jangan menggandakan pengajuan.
- Toast/status memakai live region; perubahan penting tetap dapat ditemukan setelah toast hilang.
- Periksa focus-visible, keyboard, Escape/focus restore dialog, fokus yang tertutup navbar, target sentuh, keterbacaan, dan prefers-reduced-motion.
- Uji 375, 768, 1440 px, landscape, zoom 200%, teks panjang, empty/loading/error states, sesi habis, dan koneksi putus. Jangan menyatakan lolos berdasarkan kelas CSS saja.
- Tambahkan bantuan singkat: jam/lokasi layanan, aturan, kontak TU, dan arti status.

## Fase 6 — performa dan operasional

- Pisahkan bootstrap ringkas dari endpoint list/detail, pagination/filter server, serta endpoint ketersediaan agregat tanpa membocorkan data peminjam lain.
- Hindari mengirim seluruh riwayat dan gambar base64 setiap polling; simpan media terkelola dan optimalkan lazy loading/cache yang aman.
- Ukur performa dengan data dan konkurensi realistis sebelum mengubah mekanisme locking. Jangan mengorbankan akurasi stok untuk mempercepat respons.
- Rapikan init-db/migrate agar konsisten dengan DB_NAME. Seed hanya dijalankan satu kali melalui catatan migrasi; data default yang telah dihapus tidak muncul lagi tanpa instruksi.
- Arsipkan/ganti skrip migrasi browser lama dan dokumentasikan migrasi yang benar; jangan menjalankan skrip port/payload lama ke data operasional.
- Sediakan deployment produksi: build statis, reverse proxy/API, HTTPS, secure cookie, origin, konfigurasi proxy terpercaya yang tepat, security headers, DB user terbatas, log tanpa rahasia, graceful shutdown, readiness DB, dan process restart.
- Sediakan prosedur backup, retensi, restore ke database terpisah, upgrade, rollback, pemulihan admin, dan tanggung jawab operator. Uji restore; jangan hanya menulis panduan.
- Notifikasi email/WhatsApp, QR, tanda tangan elektronik, dan analitik lanjutan adalah fase opsional setelah kebutuhan inti lulus.

## Pengujian penerimaan wajib

1. Guest ditolak; siswa tidak dapat memanggil API admin atau melihat/mengubah pinjaman pengguna lain.
2. Akun belum terverifikasi/nonaktif tidak dapat meminjam; penonaktifan mencabut sesi sesuai kebijakan.
3. Reset password dapat diselesaikan melalui alur TU, bukan edit SQL; token/kredensial sekali pakai tidak dapat digunakan ulang.
4. Dua pengajuan berebut stok terakhir, approval bersamaan, serta retry timeout tidak membuat overbooking atau transaksi ganda.
5. Pengembalian parsial/kondisi campuran, pengembalian lebih dari outstanding, retry, dan rollback gagal di item kedua menghasilkan stok benar.
6. Perawatan/hilang/pemulihan tidak mengurangi atau menambah stok dua kali; reservasi terdampak terdeteksi.
7. Pembatalan disetujui sebelum barang keluar melepaskan stok; pembatalan sesudah barang keluar ditolak.
8. Pending kedaluwarsa tidak menghalangi stok di luar kebijakan; no-show dan keterlambatan pencatatan dapat ditangani tanpa kehilangan jejak barang.
9. Pergantian petugas tidak mengubah penyetuju historis; audit mencatat semua peristiwa.
10. Surat cetak ulang identik pada informasi historis setelah pejabat/tanggal/tahun berubah; nomor unik saat request paralel.
11. Export memperlakukan formula-like input sebagai teks, filter/pagination/search konsisten.
12. Sesi habis/network failure tidak menghilangkan draft atau memalsukan sukses; retry aman.
13. Mobile/keyboard/zoom dan cetak PDF diperiksa secara visual.
14. Migrasi aman terhadap data lama dan dapat dijalankan ulang; seed yang dihapus tidak muncul kembali; bootstrap admin baru bekerja.
15. Backup dipulihkan ke database uji dan integritas user/barang/pinjaman/audit diperiksa.

Jalankan pemeriksaan TypeScript, build, tes unit/integrasi/E2E yang relevan. Tes harus membuktikan perilaku, bukan sekadar mencari string pada source code. Selesaikan kegagalan dalam cakupan sebelum menyatakan fase selesai.

## Hasil akhir yang wajib diserahkan

- Implementasi dan migrasi dengan daftar file yang berubah.
- Matriks peran/status dan keputusan SOP.
- Bukti tes otomatis, hasil UI/print/manual yang benar-benar dilakukan, serta batasan yang belum diuji.
- Panduan deployment, backup/restore, dan petunjuk singkat siswa/guru/TU.
- Daftar masalah tersisa beserta dampak dan prioritas.
- Penilaian kesiapan yang membedakan siap uji pengguna, siap staging, dan siap produksi. Jangan mengklaim siap produksi selama blocker, keputusan wajib, restore, atau UAT belum selesai.
